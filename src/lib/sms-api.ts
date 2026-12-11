import { TIMEOUTS, timeoutSignal } from "@/lib/http/timeout";

/**
 * Envio de avisos por SMS (Relayion — Android SMS Gateway). SOLO SERVIDOR.
 *
 * Hoy se usa exclusivamente para avisar al dueño cuando entra un nuevo pedido
 * desde el catalogo en linea (`app/api/catalogo/[slug]/pedido/route.ts`), para
 * cuidar el cupo mensual del plan de Relayion.
 *
 * APAGADO mientras no exista `RELAYION_API_KEY` (prefijo `rlyn_...`).
 * Endpoint por defecto: `https://api.relayion.com/api/v1/outbound` (se puede
 * sobreescribir con `RELAYION_API_URL` en pruebas o proxies).
 */

const RELAYION_DEFAULT_URL = "https://api.relayion.com/api/v1/outbound";

export type ResultadoSMS =
  | { enviado: true; id: string | null }
  | { enviado: false; motivo: "desactivado" | "sin_contacto" | "limite_mensual" | "error"; error?: string };

export function smsActivo(): boolean {
  return Boolean(process.env.RELAYION_API_KEY?.trim());
}

/** Envia un SMS a un numero E.164 (`+525512345678`) via Relayion. Nunca lanza. */
export async function enviarSMS(telefono: string, texto: string): Promise<ResultadoSMS> {
  const apiKey = process.env.RELAYION_API_KEY?.trim();
  if (!apiKey) return { enviado: false, motivo: "desactivado" };

  const destino = telefono.trim();
  if (!destino) return { enviado: false, motivo: "sin_contacto" };

  const url = process.env.RELAYION_API_URL?.trim() || RELAYION_DEFAULT_URL;

  try {
    const respuesta = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        recipientNumber: destino,
        body: texto,
      }),
      signal: timeoutSignal(TIMEOUTS.sms),
    });

    const datos = (await respuesta.json().catch(() => null)) as {
      success?: boolean;
      id?: string;
      data?: { id?: string; messageId?: string; status?: string };
      message?: string;
      error?: string | { message?: string; code?: string };
    } | null;

    if (!respuesta.ok) {
      // Plan Free de Relayion: 500 mensajes al mes en TODA la cuenta (429 MONTHLY_LIMIT_EXCEEDED).
      const codigo = typeof datos?.error === "object" ? datos.error?.code : undefined;
      if (respuesta.status === 429 && codigo === "MONTHLY_LIMIT_EXCEEDED") {
        return { enviado: false, motivo: "limite_mensual", error: "Cupo mensual de Relayion agotado" };
      }
      const detalleError =
        typeof datos?.error === "string"
          ? datos.error
          : datos?.error?.message ?? datos?.message ?? `HTTP ${respuesta.status}`;
      return { enviado: false, motivo: "error", error: detalleError };
    }

    const id = datos?.data?.id ?? datos?.data?.messageId ?? datos?.id ?? null;
    return { enviado: true, id };
  } catch (err) {
    return { enviado: false, motivo: "error", error: err instanceof Error ? err.message : String(err) };
  }
}
