import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server.server";
import { requireTenantAccess } from "@/lib/supabase/auth";
import { assertNotDemo } from "@/lib/supabase/demo-guard";
import { consumirRateLimit } from "@/lib/rate-limit";
import { normalizarCodigoArmada } from "@/features/payments/codigo-armada";

const esquema = z.object({
  tenant_id: z.string().uuid(),
  codigo: z.string().max(64),
});

/**
 * Canje del código mensual del plan especial de Armada (pago en efectivo, fuera del sistema).
 * La base hace todo en una transacción (`canjear_codigo_plan_armada`): valida el código, suma los meses
 * desde su prueba y lo marca como usado. Solo el dueño (SUPER_ADMIN) puede canjear; el límite evita
 * adivinar códigos.
 */
export async function POST(request: Request) {
  try {
    const parsed = esquema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "peticion_invalida" }, { status: 400 });
    }
    const { tenant_id } = parsed.data;
    const codigo = normalizarCodigoArmada(parsed.data.codigo);
    if (!codigo) {
      return NextResponse.json({ error: "codigo_invalido" }, { status: 400 });
    }

    const auth = await requireTenantAccess(request, {
      tenantId: tenant_id,
      permission: "subscription.manage",
    });
    if (!auth.ok) return auth.response;

    const demo = await assertNotDemo();
    if (!demo.ok) return demo.response;

    const limite = await consumirRateLimit(`canje-armada:${tenant_id}`, 10, 60 * 60);
    if (!limite.permitido) {
      return NextResponse.json({ error: "demasiados_intentos" }, { status: 429 });
    }

    const supabase = createSupabaseServiceRoleClient();
    const { data, error } = await supabase.rpc("canjear_codigo_plan_armada", {
      p_tenant_id: tenant_id,
      p_codigo: codigo,
    });
    if (error) {
      console.error("[armada] canje fallo:", error.message);
      return NextResponse.json({ error: "error_servidor" }, { status: 500 });
    }

    const resultado = data as { ok: boolean; error?: string; meses?: number; activo_hasta?: string };
    if (!resultado.ok) {
      const status = resultado.error === "plan_no_disponible" ? 403 : 400;
      return NextResponse.json({ error: resultado.error }, { status });
    }
    return NextResponse.json({ ok: true, meses: resultado.meses, activo_hasta: resultado.activo_hasta });
  } catch (error) {
    console.error("[armada] error inesperado:", error);
    return NextResponse.json({ error: "error_servidor" }, { status: 500 });
  }
}
