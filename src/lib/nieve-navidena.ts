/**
 * Nieve navideña: cuándo se ve y en qué pantallas.
 *
 * Temporada 2026: se ve del 1 de diciembre de 2026 al 31 de diciembre de 2026
 * (hora de la Ciudad de México). `NIEVE_HASTA` es EXCLUYENTE: el 1 de enero de
 * 2027 ya no sale. Para retirarla de vez: borrar este archivo, el componente
 * `components/marketing/nieve-navidena.tsx`, su prueba y su línea en
 * `app/layout.tsx` (ver CLAUDE.md).
 *
 * Pura: la fecha llega por parámetro, así se prueba sin reloj.
 */
import { hoyMx } from "@/lib/novedades";

/** Primer día con nieve (CDMX, `YYYY-MM-DD`). */
export const NIEVE_DESDE = "2026-12-01";
/** Primer día SIN nieve (CDMX, `YYYY-MM-DD`; excluyente). */
export const NIEVE_HASTA = "2027-01-01";

/** Hay nieve en la fecha dada (instante absoluto, se compara en CDMX). */
export function nieveActiva(ahora: Date): boolean {
  const hoy = hoyMx(ahora);
  return hoy >= NIEVE_DESDE && hoy < NIEVE_HASTA;
}

/**
 * Pantallas donde cae la nieve. Fuera: el POS (cobro, tablets económicas) y las
 * páginas públicas de cada negocio (catálogo, tarjeta de lealtad, seguimiento
 * de pedido), que llevan la marca del cliente y no la de SYMVORA.
 * Recibe la ruta completa con idioma (`/es/pos`) o sin él (`/pos`).
 */
export function rutaConNieve(pathname: string): boolean {
  const sinIdioma = pathname.replace(/^\/(es|en)(?=\/|$)/, "") || "/";
  const primero = sinIdioma.split("/")[1] ?? "";
  const sinNieve = ["pos", "catalogo", "tarjeta", "pedido", "api"];
  return !sinNieve.includes(primero);
}

/**
 * Acumulación: la nieve que cae se queda en el borde inferior, columna por
 * columna. `alturas[i]` es cuánta nieve hay en la columna `i` (px). Depositar
 * sube esa columna y reparte una parte a las vecinas, para que el montón se
 * vea suave y no en escalones. Nunca pasa de `tope` (px): un montón muy alto
 * tapa el contenido.
 */
export function depositarNieve(
  alturas: Float32Array,
  indice: number,
  cantidad: number,
  tope: number
): void {
  if (indice < 0 || indice >= alturas.length) return;
  const libre = Math.max(0, tope - alturas[indice]);
  const aporte = Math.min(cantidad, libre);
  if (aporte <= 0) return;
  alturas[indice] += aporte;
  const vecino = aporte * 0.25;
  if (indice > 0) alturas[indice - 1] = Math.min(tope, alturas[indice - 1] + vecino);
  if (indice < alturas.length - 1) alturas[indice + 1] = Math.min(tope, alturas[indice + 1] + vecino);
}

/** Cuántas columnas caben en `ancho` px con columnas de `paso` px. */
export function columnasPara(ancho: number, paso: number): number {
  return Math.max(1, Math.ceil(ancho / paso));
}

/**
 * Interruptor de la acumulación. Desactivada en TODAS las páginas (2026-12-11): la landing
 * se ve igual que el panel, con la nieve cayendo a la velocidad de la app y sin montón en
 * el borde. Para volver al montón de la landing, devolver `true` cuando `sinIdioma === "/"`.
 */
export function acumulaNieve(): boolean {
  return false;
}
