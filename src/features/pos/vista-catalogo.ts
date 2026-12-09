/**
 * Cómo se ve el catálogo del POS: cuadrícula o lista, y de qué tamaño.
 * Es independiente de «Agrupado / Desglosado» (`PosViewMode`), que decide si las
 * variantes van juntas o sueltas. Aquí solo cambia la presentación.
 */

export type DisposicionCatalogo = "grid" | "list";
export type TamanoCatalogo = "compact" | "normal" | "large";

export interface VistaCatalogo {
  disposicion: DisposicionCatalogo;
  tamano: TamanoCatalogo;
}

/** Clave de localStorage (una por navegador, como la impresora). */
export const CLAVE_VISTA_CATALOGO = "pos_product_view_preferences";

/** Lo de siempre: quien no toca nada ve el POS como antes. */
export const VISTA_CATALOGO_INICIAL: VistaCatalogo = { disposicion: "grid", tamano: "normal" };

export const DISPOSICIONES: readonly DisposicionCatalogo[] = ["grid", "list"];
export const TAMANOS: readonly TamanoCatalogo[] = ["compact", "normal", "large"];

/** Lee lo guardado; cualquier valor raro vuelve al inicial (nunca lanza). */
export function leerVistaCatalogo(crudo: string | null | undefined): VistaCatalogo {
  if (!crudo) return VISTA_CATALOGO_INICIAL;
  try {
    const dato = JSON.parse(crudo) as { viewMode?: unknown; viewSize?: unknown } | null;
    const disposicion = DISPOSICIONES.find((d) => d === dato?.viewMode);
    const tamano = TAMANOS.find((t) => t === dato?.viewSize);
    if (!disposicion && !tamano) return VISTA_CATALOGO_INICIAL;
    return {
      disposicion: disposicion ?? VISTA_CATALOGO_INICIAL.disposicion,
      tamano: tamano ?? VISTA_CATALOGO_INICIAL.tamano,
    };
  } catch {
    return VISTA_CATALOGO_INICIAL;
  }
}

export function serializarVistaCatalogo(vista: VistaCatalogo): string {
  return JSON.stringify({ viewMode: vista.disposicion, viewSize: vista.tamano });
}

export function mismaVista(a: VistaCatalogo, b: VistaCatalogo): boolean {
  return a.disposicion === b.disposicion && a.tamano === b.tamano;
}

/**
 * Columnas de la cuadrícula según el tamaño. Las clases van completas (Tailwind
 * no ve las que se arman con texto). «normal» es la cuadrícula de siempre.
 * Celular: 2 columnas (3 en compacto y 1 en grande, tarjetas anchas para el dedo).
 */
export function clasesCuadricula(tamano: TamanoCatalogo): string {
  switch (tamano) {
    case "compact":
      return [
        "grid gap-2 grid-cols-3",
        "@md:gap-1.5 @md:grid-cols-[repeat(auto-fill,minmax(110px,1fr))]",
        "@3xl:grid-cols-[repeat(auto-fill,minmax(130px,1fr))]",
        "@5xl:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]",
      ].join(" ");
    case "large":
      return [
        "grid gap-3 grid-cols-1",
        "@md:gap-3 @md:grid-cols-[repeat(auto-fill,minmax(210px,1fr))]",
        "@3xl:grid-cols-[repeat(auto-fill,minmax(250px,1fr))]",
        "@5xl:grid-cols-[repeat(auto-fill,minmax(290px,1fr))]",
      ].join(" ");
    default:
      return [
        "grid gap-3 grid-cols-2",
        "@md:gap-2 @md:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]",
        "@3xl:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]",
        "@5xl:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]",
      ].join(" ");
  }
}

/** Ajustes de la lista según el tamaño. */
export function densidadLista(tamano: TamanoCatalogo): {
  contenedor: string;
  fila: string;
  miniatura: string | null;
  nombre: string;
  precio: string;
} {
  switch (tamano) {
    case "compact":
      return {
        contenedor: "gap-1",
        fila: "min-h-9 gap-2 px-2 py-1",
        miniatura: null,
        nombre: "text-[13px]",
        precio: "text-[13px]",
      };
    case "large":
      return {
        contenedor: "gap-2",
        fila: "min-h-20 gap-4 px-4 py-3",
        miniatura: "h-16 w-16",
        nombre: "text-base",
        precio: "text-lg",
      };
    default:
      return {
        contenedor: "gap-1.5",
        fila: "min-h-14 gap-3 px-3 py-2",
        miniatura: "h-10 w-10",
        nombre: "text-sm",
        precio: "text-sm",
      };
  }
}
