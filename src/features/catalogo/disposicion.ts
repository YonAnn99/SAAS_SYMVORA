/**
 * Cómo ve el cliente los productos del catálogo público: cuadrícula (la de
 * siempre), lista o tarjeta grande. Lógica pura: se prueba sin React.
 * Se guarda por negocio en el navegador del cliente (no es un ajuste del dueño).
 */

export type DisposicionProductos = "cuadricula" | "lista" | "grande";

export const DISPOSICIONES_PRODUCTOS: readonly DisposicionProductos[] = ["cuadricula", "lista", "grande"];

/** Lo de siempre: quien no toca nada ve la cuadrícula de antes. */
export const DISPOSICION_INICIAL: DisposicionProductos = "cuadricula";

/** Clave de localStorage por negocio (como el carrito, `symvora-catalogo:<slug>`). */
export function claveDisposicion(slug: string): string {
  return `symvora-catalogo-vista:${slug}`;
}

/** Lee lo guardado; cualquier valor raro vuelve a la inicial (nunca lanza). */
export function leerDisposicion(crudo: string | null | undefined): DisposicionProductos {
  if (!crudo) return DISPOSICION_INICIAL;
  return DISPOSICIONES_PRODUCTOS.find((d) => d === crudo) ?? DISPOSICION_INICIAL;
}

/**
 * Clases del contenedor de productos. Van completas (Tailwind no ve las que se
 * arman con texto). La cuadrícula es exactamente la de antes.
 */
export function clasesContenedor(disposicion: DisposicionProductos): string {
  switch (disposicion) {
    case "lista":
      return "flex flex-col gap-2";
    case "grande":
      return "grid grid-cols-1 gap-4 sm:grid-cols-2";
    default:
      return "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4";
  }
}
