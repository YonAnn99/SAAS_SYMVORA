/**
 * Árbol de categorías del catálogo (migración 178). Lógica pura: sin Supabase
 * ni React, para probarla sin base.
 *
 * `productos.categoria` y `productos.subcategoria` siguen siendo texto (la
 * fuente que leen reportes, catálogo e importación). Esta tabla solo administra
 * el árbol: nombres, conteos y renombrar o borrar.
 */

export const MAX_LARGO_CATEGORIA = 50;

export interface FilaCategoria {
  id: string;
  nombre: string;
  padre_id: string | null;
}

export interface ProductoDeCategoria {
  categoria?: string | null;
  subcategoria?: string | null;
}

export interface NodoCategoria {
  id: string;
  nombre: string;
  /** Productos en esta categoría (raíz) o en esta subcategoría. */
  total: number;
  hijos: NodoCategoria[];
}

/** Forma de comparar nombres: igual que el índice único de la base (minúsculas, sin espacios sobrantes). */
export function claveCategoria(nombre: string): string {
  return nombre.trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
}

/** Cuenta productos por categoría y subcategoría, sin distinguir mayúsculas. */
function contar(productos: ProductoDeCategoria[]) {
  const porCategoria = new Map<string, number>();
  const porPar = new Map<string, number>();
  for (const p of productos) {
    if (!p.categoria) continue;
    const c = claveCategoria(p.categoria);
    porCategoria.set(c, (porCategoria.get(c) ?? 0) + 1);
    if (p.subcategoria) {
      const par = `${c}\u0000${claveCategoria(p.subcategoria)}`;
      porPar.set(par, (porPar.get(par) ?? 0) + 1);
    }
  }
  return { porCategoria, porPar };
}

/**
 * Arma el árbol con los conteos. Las categorías van en orden alfabético y sus
 * subcategorías también. Un producto sin fila en el árbol no aparece (la base
 * las crea sola con un trigger, así que no debería pasar).
 */
export function armarArbol(
  filas: FilaCategoria[],
  productos: ProductoDeCategoria[]
): NodoCategoria[] {
  const { porCategoria, porPar } = contar(productos);
  const comparar = (a: { nombre: string }, b: { nombre: string }) =>
    a.nombre.localeCompare(b.nombre, "es");

  const raices = filas.filter((f) => !f.padre_id).sort(comparar);
  return raices.map((raiz) => {
    const clave = claveCategoria(raiz.nombre);
    const hijos = filas
      .filter((f) => f.padre_id === raiz.id)
      .sort(comparar)
      .map((hija) => ({
        id: hija.id,
        nombre: hija.nombre,
        total: porPar.get(`${clave}\u0000${claveCategoria(hija.nombre)}`) ?? 0,
        hijos: [],
      }));
    return {
      id: raiz.id,
      nombre: raiz.nombre,
      total: porCategoria.get(clave) ?? 0,
      hijos,
    };
  });
}

/** ¿Ya existe un hermano con ese nombre (sin distinguir mayúsculas)? `excluirId` es la fila que se renombra. */
export function nombreRepetido(
  nombre: string,
  hermanos: FilaCategoria[],
  excluirId?: string
): boolean {
  const clave = claveCategoria(nombre);
  return hermanos.some((h) => h.id !== excluirId && claveCategoria(h.nombre) === clave);
}

export type MotivoNombre = "vacio" | "largo";

/** Valida y limpia un nombre nuevo de categoría o subcategoría. */
export function validarNombreCategoria(
  texto: string
): { ok: true; nombre: string } | { ok: false; motivo: MotivoNombre } {
  const nombre = texto.trim().replace(/\s+/g, " ");
  if (!nombre) return { ok: false, motivo: "vacio" };
  if (nombre.length > MAX_LARGO_CATEGORIA) return { ok: false, motivo: "largo" };
  return { ok: true, nombre };
}
