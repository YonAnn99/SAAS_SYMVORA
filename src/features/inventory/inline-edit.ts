/**
 * Reglas de la edicion express del catalogo: dar clic sobre una celda y
 * cambiarla sin abrir el dialogo.
 *
 * Vive aparte del componente, como `stock-status.ts` y `profit.ts`, porque es
 * lo unico con logica (que unidades ofrecer, como parsear el texto, si hubo
 * cambio) y lo unico que merece test. El JSX solo pinta lo que sale de aqui.
 */

import { productSchema } from "@/lib/validations/schemas";
import type { Producto } from "./types/inventory.types";
import type { UnidadMedida } from "@/lib/types/database";
import { UNIDADES_FISICAS } from "@/lib/unidades";
import { unidadesOfrecidas, type Modulos } from "@/lib/modulos";

/**
 * Los campos que se pueden tocar desde la tabla.
 *
 * El codigo de barras SI entra (2026-12-10): un inventario importado con un 0
 * de mas al inicio no escanea, y editar producto por producto no escala. Un
 * clic accidental se evita porque Esc cancela y, sin cambio, no se guarda; y
 * antes de guardar se revisa que el codigo no lo use otro producto o variante.
 * Margen y Estado NO estan aqui porque no son columnas: se calculan en el
 * cliente a partir del precio, el costo y el stock minimo.
 */
export type CampoInline =
  | "nombre"
  | "unidad_medida"
  | "precio_venta"
  | "stock_actual"
  | "codigo_barras";

export type ValorInline = string | number;


/**
 * Las unidades que tiene sentido ofrecer para ESTE producto.
 *
 * Un servicio no se mide en kilos y un refresco no se mide en "servicio". El
 * enum de la base tiene los cinco valores para todo el catalogo; aqui se acota
 * al que corresponde segun `es_servicio`.
 */
export function unidadesPermitidas(
  producto: Pick<Producto, "es_servicio" | "unidad_medida">,
  modulos?: Modulos
): UnidadMedida[] {
  // Sin "venta por peso o medida" se quitan kg, g, l, ml y m (ver
  // `@/lib/modulos`). La unidad actual se reincorpora abajo igualmente.
  const fisicas = modulos
    ? unidadesOfrecidas(modulos).filter((u) => u !== "SERVICIO")
    : [...UNIDADES_FISICAS];
  const base: UnidadMedida[] = producto.es_servicio
    ? ["SERVICIO"]
    : fisicas;

  // La unidad actual SIEMPRE entra, aunque contradiga `es_servicio`. Hay
  // productos con datos inconsistentes (marcados como servicio pero en PIEZA,
  // o al reves tras cambiar el switch en el dialogo). Sin esta linea el
  // desplegable abriria en blanco y el primer clic le cambiaria la unidad al
  // producto sin que nadie lo pidiera.
  return base.includes(producto.unidad_medida)
    ? base
    : [producto.unidad_medida, ...base];
}

export type Parseo =
  | { ok: true; valor: ValorInline }
  | { ok: false; error: string };

/**
 * Convierte lo que se escribio en la celda al valor que espera la base.
 *
 * Las reglas no se reescriben: se piden campo a campo a `productSchema`, el
 * mismo esquema que valida el dialogo. Si algun dia cambia el minimo de un
 * precio, cambia en los dos sitios a la vez.
 */
export function parsearCampo(campo: CampoInline, texto: string): Parseo {
  if (campo === "codigo_barras") {
    // Vacio = quitar el codigo (la base lo guarda como NULL). Sin espacios
    // por dentro: un lector de codigos no los produce.
    const limpio = texto.trim();
    if (limpio.length > 64) return { ok: false, error: "El código es demasiado largo" };
    if (/\s/.test(limpio)) return { ok: false, error: "El código no puede tener espacios" };
    return { ok: true, valor: limpio };
  }

  if (campo === "nombre" || campo === "unidad_medida") {
    const r = productSchema.shape[campo].safeParse(texto.trim());
    return r.success
      ? { ok: true, valor: r.data }
      : { ok: false, error: r.error.issues[0].message };
  }

  const limpio = texto.trim();
  if (limpio === "") {
    return { ok: false, error: "Escribe un número" };
  }

  // `Number("")` es 0 y `Number("12 pesos")` es NaN: sin esta guarda, "abc"
  // llegaria al esquema como NaN y `z.number().min(0)` lo dejaria pasar
  // (NaN >= 0 es false, pero el mensaje resultante no diria nada util).
  const numero = Number(limpio);
  if (!Number.isFinite(numero)) {
    return { ok: false, error: "Escribe un número válido" };
  }

  const r = productSchema.shape[campo].safeParse(numero);
  return r.success
    ? { ok: true, valor: r.data }
    : { ok: false, error: r.error.issues[0].message };
}

/** Si el valor es el que ya tenia, no hay nada que mandar al servidor. */
export function hayCambio(
  producto: Producto,
  campo: CampoInline,
  valor: ValorInline
): boolean {
  if (campo === "codigo_barras") return (producto.codigo_barras ?? "") !== valor;
  return producto[campo] !== valor;
}

/**
 * La diferencia que espera `ajustar_inventario`.
 *
 * El RPC recibe un AJUSTE, no un total: quien escribe "42" sobre un stock de
 * 50 esta pidiendo un -8. Mandar el total sumaria 42 a los 50 existentes.
 */
export function deltaStock(actual: number, nuevo: number): number {
  // Los stocks son DECIMAL(10,3) y la resta en coma flotante deja colas
  // (50.1 - 50 = 0.09999999999999432). Se redondea a los 3 decimales que
  // admite la columna para que el ajuste registrado sea el que se ve.
  return Math.round((nuevo - actual) * 1000) / 1000;
}

/** El texto con el que se abre el campo al entrar en edicion. */
export function valorParaEditar(
  producto: Producto,
  campo: CampoInline
): string {
  if (campo === "codigo_barras") return producto.codigo_barras ?? "";
  return String(producto[campo]);
}
