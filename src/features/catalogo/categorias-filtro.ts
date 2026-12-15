/**
 * Filtro de categorías del catálogo público. Un elemento es una CATEGORÍA entera
 * (`{ c }`) o una SUBCATEGORÍA (`{ c, s }`). Viaja como texto: un arreglo JSON donde
 * la categoría entera va como cadena (`"BEBIDAS"`) y la subcategoría como objeto
 * (`{"c":"NISSAN","s":"VERSA"}`). Lo lee la base (`_catalogo_filtro`, migración 179).
 * Lógica pura.
 */

/** Máximo de elementos del filtro a la vez (un tope sano para la URL y la consulta). */
export const MAX_CATEGORIAS_FILTRO = 60;
const LARGO_CATEGORIA = 120;

/** Una categoría entera (sin `s`) o una subcategoría (con `s`). */
export interface FiltroCategoria {
  c: string;
  s?: string;
}

/** Clave estable para comparar elementos del filtro. */
export function claveFiltro(f: FiltroCategoria): string {
  return f.s ? `${f.c}\u0000${f.s}` : f.c;
}

/** Texto legible: «BEBIDAS» o «NISSAN › VERSA». */
export function etiquetaFiltro(f: FiltroCategoria): string {
  return f.s ? `${f.c} › ${f.s}` : f.c;
}

/** Lista del cliente → texto para la API/RPC; vacía = null (todas). */
export function codificarCategorias(filtros: readonly FiltroCategoria[]): string | null {
  const vistos = new Set<string>();
  const limpios: (string | FiltroCategoria)[] = [];
  for (const f of filtros) {
    const c = f.c.trim();
    const s = f.s?.trim();
    if (!c) continue;
    const limpio: FiltroCategoria = s ? { c, s } : { c };
    const clave = claveFiltro(limpio);
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    limpios.push(s ? { c, s } : c);
    if (limpios.length >= MAX_CATEGORIAS_FILTRO) break;
  }
  if (limpios.length === 0) return null;
  return JSON.stringify(limpios);
}

/**
 * Texto recibido (URL) → texto seguro para la base. Acepta el nombre de una
 * sola categoría (como antes), un arreglo JSON de nombres (pestañas de la 167)
 * o un arreglo con objetos `{c,s}`. Lo que no sea válido se descarta en vez de
 * romper la consulta.
 */
export function normalizarCategoriasParam(crudo: string | null | undefined): string | null {
  const texto = (crudo ?? "").trim();
  if (!texto) return null;
  if (!texto.startsWith("[")) return texto.slice(0, LARGO_CATEGORIA);
  try {
    const dato: unknown = JSON.parse(texto);
    if (!Array.isArray(dato)) return texto.slice(0, LARGO_CATEGORIA);
    const limpios: (string | FiltroCategoria)[] = [];
    for (const x of dato) {
      if (typeof x === "string") {
        const c = x.trim().slice(0, LARGO_CATEGORIA);
        if (c) limpios.push(c);
      } else if (x && typeof x === "object") {
        const o = x as { c?: unknown; s?: unknown };
        if (typeof o.c !== "string") continue;
        const c = o.c.trim().slice(0, LARGO_CATEGORIA);
        const s = typeof o.s === "string" ? o.s.trim().slice(0, LARGO_CATEGORIA) : "";
        if (c) limpios.push(s ? { c, s } : c);
      }
      if (limpios.length >= MAX_CATEGORIAS_FILTRO) break;
    }
    return limpios.length ? JSON.stringify(limpios) : null;
  } catch {
    return texto.slice(0, LARGO_CATEGORIA);
  }
}
