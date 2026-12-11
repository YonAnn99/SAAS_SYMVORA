/**
 * Filtro de categorías del catálogo público: una o varias. Viaja como texto:
 * el nombre de una categoría, o un arreglo JSON (`["BEBIDAS","ACCESORIOS"]`).
 * Lo lee la base (`_catalogo_categorias`, migración 167). Lógica pura.
 */

/** Máximo de categorías a la vez (un tope sano para la URL y la consulta). */
export const MAX_CATEGORIAS_FILTRO = 60;
const LARGO_CATEGORIA = 120;

/** Lista del cliente → texto para la API/RPC; vacía = null (todas). */
export function codificarCategorias(categorias: readonly string[]): string | null {
  const limpias = categorias.map((c) => c.trim()).filter(Boolean).slice(0, MAX_CATEGORIAS_FILTRO);
  if (limpias.length === 0) return null;
  return JSON.stringify(limpias);
}

/**
 * Texto recibido (URL) → texto seguro para la base. Acepta el nombre de una
 * sola categoría (como antes) o el arreglo JSON; lo que no sea válido se
 * descarta en vez de romper la consulta.
 */
export function normalizarCategoriasParam(crudo: string | null | undefined): string | null {
  const texto = (crudo ?? "").trim();
  if (!texto) return null;
  if (texto.startsWith("[")) {
    try {
      const dato: unknown = JSON.parse(texto);
      if (!Array.isArray(dato)) return null;
      const limpias = dato
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim().slice(0, LARGO_CATEGORIA))
        .filter(Boolean)
        .slice(0, MAX_CATEGORIAS_FILTRO);
      return limpias.length ? JSON.stringify(limpias) : null;
    } catch {
      return texto.slice(0, LARGO_CATEGORIA);
    }
  }
  return texto.slice(0, LARGO_CATEGORIA);
}
