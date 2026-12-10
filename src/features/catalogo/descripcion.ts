/**
 * Texto de la descripción de un producto para el catálogo público.
 *
 * Quita espacios sobrantes de cada línea, normaliza saltos de línea de Windows, colapsa más de dos saltos
 * seguidos (para que un párrafo no se estire) y devuelve `null` si no queda texto: así la ventana del
 * producto no muestra una sección vacía. Pura: se prueba sin navegador.
 */
export function textoDescripcion(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const limpio = valor
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((linea) => linea.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return limpio.length > 0 ? limpio : null;
}
