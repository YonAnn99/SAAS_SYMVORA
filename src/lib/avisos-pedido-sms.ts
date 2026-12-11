import type { createSupabaseServiceRoleClient } from "@/lib/supabase/server.server";
import { consumirRateLimit } from "@/lib/rate-limit";
import { AVISOS_CELULAR_ACTIVOS } from "@/lib/avisos-celular-flag";
import { enviarSMS, smsActivo } from "@/lib/sms-api";
import { textoPedidoNuevoSMS } from "@/lib/sms-texto";
import { formatMoneda } from "@/lib/money";
import { getAppUrl } from "@/lib/site";

/**
 * Aviso por SMS (Relayion) de un pedido nuevo del catálogo en línea. SOLO SERVIDOR.
 *
 * Topes (el cupo del plan Free de Relayion es de 500 al mes para TODA la cuenta de SYMVORA):
 * - 10 SMS por hora y negocio (ráfaga).
 * - 60 SMS al mes por negocio (que un negocio no agote el cupo de los demás).
 * - 450 SMS al mes en total (margen antes de los 500 de Relayion).
 *
 * Solo se envía si el negocio lo activó (`catalogos_en_linea.sms_pedidos`), la bandera `AVISOS_CELULAR_ACTIVOS`
 * está encendida (la misma del interruptor
 * «Recibir avisos» en Mi perfil) y el dueño no apagó sus avisos. NUNCA lanza.
 */

export const LIMITE_SMS_POR_HORA_NEGOCIO = 10;
export const LIMITE_SMS_POR_MES_NEGOCIO = 60;
export const LIMITE_SMS_POR_MES_GLOBAL = 450;

type Supabase = ReturnType<typeof createSupabaseServiceRoleClient>;
type Miembro = { user_id: string; role: string };

export type DatosPedidoSMS = {
  folio: number;
  negocio: string;
  entrega: "recoger" | "domicilio";
  total: number;
  moneda: "MXN" | "USD" | "EUR";
};

/** Mes en CDMX, p. ej. "2026-12". */
function mesActual(): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date())
    .slice(0, 7);
}

const UN_MES_SEGUNDOS = 35 * 24 * 60 * 60;

/** Elige el teléfono que recibe el aviso: el celular del dueño en Mi perfil o, si no tiene, el del catálogo. */
async function telefonoDeAviso(
  supabase: Supabase,
  miembros: Miembro[],
  telefonoCatalogo: string | null
): Promise<string | null> {
  const dueno = miembros.find((m) => m.role === "SUPER_ADMIN");
  if (!dueno) return telefonoCatalogo;

  const { data: contacto } = await supabase
    .from("contacto_usuarios")
    .select("telefono, avisos_whatsapp")
    .eq("user_id", dueno.user_id)
    .maybeSingle();

  if (!contacto) return telefonoCatalogo;
  // Si el dueño tiene celular registrado pero apagó avisos en Mi perfil, se respeta.
  if (!contacto.avisos_whatsapp) return null;
  return (contacto.telefono as string | null) ?? null;
}

export async function enviarSmsPedidoNuevo(
  supabase: Supabase,
  tenantId: string,
  miembros: Miembro[],
  telefonoCatalogo: string | null,
  /** El negocio lo activó en Catálogo en línea → Personalizar (`catalogos_en_linea.sms_pedidos`). */
  activadoPorNegocio: boolean,
  datos: DatosPedidoSMS
): Promise<void> {
  if (!activadoPorNegocio || !AVISOS_CELULAR_ACTIVOS || !smsActivo()) return;

  const telefono = await telefonoDeAviso(supabase, miembros, telefonoCatalogo);
  if (!telefono) return;

  const porHora = await consumirRateLimit(`sms-pedido:${tenantId}`, LIMITE_SMS_POR_HORA_NEGOCIO, 60 * 60);
  if (!porHora.permitido) return;

  const mes = mesActual();
  const porMesNegocio = await consumirRateLimit(
    `sms-mes:${tenantId}:${mes}`,
    LIMITE_SMS_POR_MES_NEGOCIO,
    UN_MES_SEGUNDOS
  );
  if (!porMesNegocio.permitido) return;

  const global = await consumirRateLimit(`sms-global:${mes}`, LIMITE_SMS_POR_MES_GLOBAL, UN_MES_SEGUNDOS);
  if (!global.permitido) {
    console.error(`[catalogo/pedido] tope mensual global de SMS alcanzado (${mes}); no se envía el aviso`);
    return;
  }

  const texto = textoPedidoNuevoSMS({
    folio: datos.folio,
    negocio: datos.negocio,
    entrega: datos.entrega,
    total: formatMoneda(datos.total, datos.moneda),
    enlace: `${getAppUrl()}/es/orders`,
  });

  const resultado = await enviarSMS(telefono, texto);
  if (!resultado.enviado && resultado.motivo === "limite_mensual") {
    console.error("[catalogo/pedido] Relayion: cupo mensual agotado (MONTHLY_LIMIT_EXCEEDED)");
  } else if (!resultado.enviado && resultado.motivo === "error") {
    console.error(`[catalogo/pedido] fallo envio SMS Relayion (${tenantId}): ${resultado.error}`);
  }
}
