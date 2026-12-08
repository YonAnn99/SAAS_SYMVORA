/**
 * Fotos de un producto (migración 159): hasta 4 en Pro, Premium y heredado; 1 en Básico.
 *
 * Lógica pura, sin React ni Supabase. `productos.imagen_url` es la foto PRINCIPAL (la que leen el POS, los
 * pedidos y las tablas) y `productos.imagenes_extra` guarda hasta 3 más: la galería es
 * `[imagen_url, ...imagenes_extra]` y la primera es siempre la principal.
 */

import type { FuncionesPlan } from "@/lib/niveles";

/** Total por producto (la principal + 3 adicionales). Lo exige también el CHECK de la base. */
export const MAX_IMAGENES = 4;

/** Cuántas fotos admite el plan, sin pasar nunca del tope absoluto. */
export function limiteDeImagenes(plan: Pick<FuncionesPlan, "imagenesMax">): number {
  return Math.min(Math.max(Math.floor(plan.imagenesMax), 1), MAX_IMAGENES);
}

/** Galería de un producto en orden: la principal primero; sin vacíos ni repetidas. */
export function galeriaDeProducto(p: {
  imagen_url?: string | null;
  imagenes_extra?: readonly string[] | null;
}): string[] {
  const vistas = new Set<string>();
  const lista: string[] = [];
  for (const url of [p.imagen_url ?? null, ...(p.imagenes_extra ?? [])]) {
    const limpia = typeof url === "string" ? url.trim() : "";
    if (!limpia || vistas.has(limpia)) continue;
    vistas.add(limpia);
    lista.push(limpia);
  }
  return lista.slice(0, MAX_IMAGENES);
}

/** Lo contrario de `galeriaDeProducto`: de una lista ordenada saca lo que se guarda en la base. */
export function separarGaleria(urls: readonly string[]): { imagen_url: string | null; imagenes_extra: string[] } {
  const [principal, ...resto] = urls;
  return { imagen_url: principal ?? null, imagenes_extra: resto.slice(0, MAX_IMAGENES - 1) };
}

/** Pone la foto `indice` al frente (la principal). */
export function hacerPrincipal<T>(lista: readonly T[], indice: number): T[] {
  if (indice <= 0 || indice >= lista.length) return [...lista];
  return [lista[indice], ...lista.slice(0, indice), ...lista.slice(indice + 1)];
}

/** Mueve una foto una posición a la izquierda (`-1`) o a la derecha (`1`). */
export function moverImagen<T>(lista: readonly T[], indice: number, delta: -1 | 1): T[] {
  const destino = indice + delta;
  if (indice < 0 || indice >= lista.length || destino < 0 || destino >= lista.length) return [...lista];
  const copia = [...lista];
  [copia[indice], copia[destino]] = [copia[destino], copia[indice]];
  return copia;
}

/** Las URL que estaban antes y ya no están: sus archivos de Storage quedaron sin dueño. */
export function urlsQuitadas(antes: readonly string[], despues: readonly string[]): string[] {
  const siguen = new Set(despues);
  return antes.filter((u) => !siguen.has(u));
}

const BUCKET = "product-images";

/**
 * Ruta del archivo dentro del bucket (`<negocio>/<uuid>.webp`) a partir de su URL pública, o `null` si la URL
 * no es del bucket de productos o es de la carpeta de OTRO negocio (esas nunca se borran desde aquí).
 */
export function rutaDeStorage(url: string, tenantId: string): string | null {
  const marca = `/${BUCKET}/${tenantId}/`;
  const i = url.indexOf(marca);
  if (i < 0) return null;
  const resto = url.slice(i + marca.length).split(/[?#]/)[0];
  if (!resto || resto.includes("/") || resto.includes("..")) return null;
  return `${tenantId}/${decodeURIComponent(resto)}`;
}
