import * as Sentry from "@sentry/nextjs";

/**
 * Códigos de Supabase Auth que significan que la sesión se perdió de verdad
 * (el refresh token ya no sirve o la sesión fue revocada). Un visitante sin
 * sesión NO entra aquí: `AuthSessionMissingError` es lo normal en una página
 * pública y no es un problema.
 */
const CODIGOS_SESION_PERDIDA = new Set([
  "refresh_token_not_found",
  "refresh_token_already_used",
  "session_not_found",
  "session_expired",
]);

/** `true` si el error de `auth.getUser()` / `auth.getSession()` es una sesión perdida. */
export function esSesionPerdida(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const codigo = (error as { code?: unknown }).code;
  return typeof codigo === "string" && CODIGOS_SESION_PERDIDA.has(codigo);
}

/**
 * Lo reporta a Sentry (sin correo ni ids) para saber si los cierres de sesión
 * vienen del servidor (middleware o API) y en qué ruta. Nunca lanza.
 */
export function reportarSesionPerdida(origen: "middleware" | "api", ruta: string, error: unknown) {
  try {
    const codigo = (error as { code?: unknown } | null)?.code;
    Sentry.captureMessage("Sesion perdida", {
      level: "warning",
      tags: {
        origen,
        codigo: typeof codigo === "string" ? codigo : "desconocido",
        ruta: ruta.slice(0, 120),
      },
    });
  } catch {
    // Sentry caído o sin configurar: no debe tumbar la petición.
  }
}
