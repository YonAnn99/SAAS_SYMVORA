import { urlCatalogo, slugValido } from "./slug";

/**
 * Lo que hace falta para compartir UN producto desde el POS: el enlace del
 * catálogo digital del negocio, con el nombre del producto como búsqueda (el
 * catálogo lo abre directo si es el único resultado).
 *
 * Puro: sin React ni red. El enlace solo sale si el catálogo está activo y su
 * enlace es válido; si no, no hay nada que compartir.
 */

export interface CatalogoParaEnlace {
  activo: boolean;
  slug: string | null | undefined;
}

/** ¿Se puede compartir un producto? Solo con el catálogo encendido y su enlace válido. */
export function catalogoCompartible(catalogo: CatalogoParaEnlace | null | undefined): boolean {
  return Boolean(catalogo?.activo && catalogo.slug && slugValido(catalogo.slug));
}

/** `…/es/catalogo/<slug>?q=<nombre>`. Vacío si el catálogo no se puede compartir. */
export function enlaceProductoCatalogo(
  catalogo: CatalogoParaEnlace | null | undefined,
  nombre: string,
  locale: string,
  base: string
): string {
  if (!catalogoCompartible(catalogo) || !catalogo?.slug) return "";
  const busqueda = nombre.trim().slice(0, 80);
  const base_ = urlCatalogo(catalogo.slug, locale, base);
  return busqueda ? `${base_}?q=${encodeURIComponent(busqueda)}` : base_;
}
