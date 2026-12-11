import type { createSupabaseServiceRoleClient } from "@/lib/supabase/server.server";
import {
  avisarDuenoPorWhatsApp,
  avisarUsuarioPorWhatsApp,
} from "@/lib/whatsapp-api";
import type { ValoresPlantilla } from "@/lib/whatsapp-plantillas";

/**
 * Aviso de corte de caja al celular. SOLO SERVIDOR.
 *
 * Actualmente envia por WhatsApp si esta configurado (`WHATSAPP_TOKEN`).
 * El respaldo por SMS esta desactivado aqui a proposito: el proveedor de SMS aun no esta
 * configurado (pendiente de Twilio).
 *
 * NUNCA lanza: quien llama ya envio su correo y un fallo aqui no debe romperlo.
 */

type Supabase = ReturnType<typeof createSupabaseServiceRoleClient>;

export type DestinoAviso = { userId: string } | { tenantId: string };

export async function avisarCorteDeCaja(
  supabase: Supabase,
  destino: DestinoAviso,
  valores: ValoresPlantilla<"corte_caja">
): Promise<{ canal: "whatsapp" | "sms" | null }> {
  const whatsapp =
    "userId" in destino
      ? await avisarUsuarioPorWhatsApp(supabase, destino.userId, "corte_caja", valores)
      : await avisarDuenoPorWhatsApp(supabase, destino.tenantId, "corte_caja", () => valores);
  if (whatsapp.enviado) return { canal: "whatsapp" };
  return { canal: null };
}
