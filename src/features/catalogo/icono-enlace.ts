/**
 * Ícono del enlace del catálogo (migración 176): cuando el negocio es Premium,
 * el logo sustituye a la «S» de Symvora en la hoja de compartir y en la pestaña.
 *
 * Puro: sin red ni base. La ruta `/api/catalogo/[slug]/icono` y la página del
 * catálogo lo usan para decidir.
 */

/** Tamaño del `apple-touch-icon` que iOS espera. */
export const TAMANO_ICONO = 180;
/** Tope del logo de origen: un logo de más de esto no se convierte. */
export const MAX_BYTES_LOGO = 2 * 1024 * 1024;

const RUTA_LOGOS = "/storage/v1/object/public/logos/";

/**
 * ¿Es un logo de NUESTRO Storage, por https y en el bucket `logos`? Es la guarda
 * contra SSRF: la ruta pública solo descarga de Supabase, nunca de una URL que
 * llegue por la petición. `logo_url` lo escribe el propio negocio al subir.
 */
export function urlLogoPermitida(url: string | null | undefined, supabaseUrl: string): boolean {
  if (!url) return false;
  let logo: URL;
  let base: URL;
  try {
    logo = new URL(url);
    base = new URL(supabaseUrl);
  } catch {
    return false;
  }
  return logo.protocol === "https:" && logo.host === base.host && logo.pathname.startsWith(RUTA_LOGOS);
}

/** Versión (`?v=`) del logo: cambia con cada subida y rompe la caché de iOS. */
export function versionDeLogo(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).searchParams.get("v");
  } catch {
    return null;
  }
}

/** Ruta pública del ícono de un negocio. */
export function rutaIconoEnlace(slug: string, version: string | null): string {
  const base = `/api/catalogo/${encodeURIComponent(slug)}/icono`;
  return version ? `${base}?v=${encodeURIComponent(version)}` : base;
}

export interface IconosEnlace {
  icon: { url: string; sizes: string; type: string }[];
  apple: { url: string; sizes: string; type: string }[];
}

/**
 * Íconos del enlace, o `undefined` si el negocio no tiene logo en el enlace
 * (no es Premium, no tiene logo o el logo no es de nuestro Storage). En ese
 * caso NO se declara nada y siguen los íconos de Symvora.
 */
export function iconosDeEnlace(
  encabezado: { logo_url: string | null; logo_en_enlace?: boolean },
  slug: string,
  supabaseUrl: string
): IconosEnlace | undefined {
  if (!encabezado.logo_en_enlace) return undefined;
  if (!urlLogoPermitida(encabezado.logo_url, supabaseUrl)) return undefined;
  const href = rutaIconoEnlace(slug, versionDeLogo(encabezado.logo_url));
  const icono = { url: href, sizes: `${TAMANO_ICONO}x${TAMANO_ICONO}`, type: "image/png" };
  return { icon: [icono], apple: [icono] };
}
