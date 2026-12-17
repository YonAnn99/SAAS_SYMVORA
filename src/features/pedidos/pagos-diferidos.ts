/**
 * Pagos diferidos de un pedido: los plazos que el negocio configura de antemano
 * (Configuración → Métodos de pago) y que salen al marcar un pedido como pagado
 * con crédito. Lógica PURA (sin React, sin red).
 *
 * El servidor vuelve a validar el plazo contra `pos_config.pagos_diferidos` del
 * negocio: aquí solo se normaliza lo que se guarda y se calcula la fecha que se
 * muestra. Los errores son CÓDIGOS (la pantalla los traduce).
 */

export interface PlazoDiferido {
  /** Estable: un pedido guarda este id aunque el nombre cambie después. */
  id: string;
  /** Nombre libre que ve el equipo, p. ej. «A 15 días». */
  nombre: string;
  /** Días hasta el vencimiento. */
  dias: number;
}

export const MAX_PLAZOS_DIFERIDOS = 10;
export const LARGO_NOMBRE_PLAZO = 40;
export const DIAS_MIN = 1;
export const DIAS_MAX = 365;

export type CodigoErrorPlazo = "nombre-vacio" | "nombre-largo" | "dias-invalidos" | "demasiados";

/** Una fila capturada en pantalla antes de validarla. */
export interface PlazoCapturado {
  id: string;
  nombre: string;
  dias: string;
}

export type ResultadoPlazos =
  | { ok: true; plazos: PlazoDiferido[] }
  | { ok: false; error: CodigoErrorPlazo; indice: number };

/** Id corto y estable para un plazo nuevo. */
export function nuevoIdPlazo(): string {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Valida y normaliza la lista que captura el negocio. Vacía es válida (no hay
 * plazos = no se ofrece pago diferido). Recorta espacios y conserva el orden.
 */
export function validarPlazos(capturados: readonly PlazoCapturado[]): ResultadoPlazos {
  if (capturados.length > MAX_PLAZOS_DIFERIDOS) {
    return { ok: false, error: "demasiados", indice: MAX_PLAZOS_DIFERIDOS };
  }
  const plazos: PlazoDiferido[] = [];
  for (let i = 0; i < capturados.length; i++) {
    const fila = capturados[i];
    const nombre = fila.nombre.trim();
    if (nombre === "") return { ok: false, error: "nombre-vacio", indice: i };
    if (nombre.length > LARGO_NOMBRE_PLAZO) return { ok: false, error: "nombre-largo", indice: i };
    const texto = fila.dias.trim();
    const dias = Number(texto);
    if (texto === "" || !Number.isInteger(dias) || dias < DIAS_MIN || dias > DIAS_MAX) {
      return { ok: false, error: "dias-invalidos", indice: i };
    }
    plazos.push({ id: fila.id, nombre, dias });
  }
  return { ok: true, plazos };
}

/**
 * Lee lo guardado en `pos_config.pagos_diferidos` sin confiar en su forma: lo
 * que no sea un plazo válido se descarta en vez de romper la pantalla.
 */
export function plazosDeConfig(crudo: unknown): PlazoDiferido[] {
  if (!Array.isArray(crudo)) return [];
  const plazos: PlazoDiferido[] = [];
  for (const x of crudo) {
    if (!x || typeof x !== "object") continue;
    const o = x as { id?: unknown; nombre?: unknown; dias?: unknown };
    const nombre = typeof o.nombre === "string" ? o.nombre.trim() : "";
    const dias = typeof o.dias === "number" ? o.dias : Number(o.dias);
    if (typeof o.id !== "string" || !o.id || !nombre) continue;
    if (!Number.isInteger(dias) || dias < DIAS_MIN || dias > DIAS_MAX) continue;
    plazos.push({ id: o.id, nombre, dias });
    if (plazos.length >= MAX_PLAZOS_DIFERIDOS) break;
  }
  return plazos;
}

/**
 * Fecha de vencimiento `AAAA-MM-DD` = hoy (día CDMX, recibido como texto) + días.
 * Aritmética en UTC para no depender de la zona del navegador.
 */
export function fechaVencimiento(hoyYmd: string, dias: number): string {
  const [y, m, d] = hoyYmd.split("-").map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d + dias));
  return fecha.toISOString().slice(0, 10);
}
