/**
 * Método de pago que el cliente final PREFIERE al pedir desde el catálogo en línea (migración 182).
 * Es una preferencia: nada se cobra en línea. El negocio la ve en su pedido y decide al cobrar.
 * Lógica pura, sin I/O. La base la vuelve a validar (`crear_pedido_publico_v2`), que es la que manda.
 */

export const METODOS_PAGO_CATALOGO = ["EFECTIVO", "TRANSFERENCIA", "TARJETA"] as const;
export type MetodoPagoCatalogo = (typeof METODOS_PAGO_CATALOGO)[number];

/** Valor guardado de `adelanto_porcentaje` (columna de la 184, ya sin uso: «Pago a plazo» se retiró). */
export const ADELANTO_PORCENTAJE_DEFAULT = 30;

/** Mismo tope que la columna `instrucciones_transferencia` (CHECK de la 182). */
export const INSTRUCCIONES_MAX = 400;

export function esMetodoPagoCatalogo(valor: unknown): valor is MetodoPagoCatalogo {
  return typeof valor === "string" && (METODOS_PAGO_CATALOGO as readonly string[]).includes(valor);
}

/** Quita lo que no sea un método válido (incluido «DIFERIDO», retirado) y los repetidos, en el orden de `METODOS_PAGO_CATALOGO`. */
export function metodosValidos(lista: unknown): MetodoPagoCatalogo[] {
  if (!Array.isArray(lista)) return [];
  return METODOS_PAGO_CATALOGO.filter((m) => lista.includes(m));
}

/** Texto para el cliente final (la página pública del catálogo va en español, como el resto). */
export const ETIQUETA_METODO_CLIENTE: Record<MetodoPagoCatalogo, string> = {
  EFECTIVO: "Efectivo",
  TRANSFERENCIA: "Transferencia",
  TARJETA: "Tarjeta al recibir",
};

/** Para el panel del negocio (Personalizar): clave de traducción. */
export const CLAVE_METODO_PANEL: Record<MetodoPagoCatalogo, string> = {
  EFECTIVO: "payCash",
  TRANSFERENCIA: "payTransfer",
  TARJETA: "payCard",
};

export type CodigoErrorPagosCatalogo = "transferencia-sin-instrucciones";

/**
 * Reglas de la configuración que edita el negocio. Devuelve un código (el texto lo pone la pantalla).
 * - Transferencia necesita sus instrucciones (banco, titular, CLABE), o el cliente no sabría a dónde pagar.
 */
export function validarPagosCatalogo(
  metodos: MetodoPagoCatalogo[],
  instrucciones: string
): { ok: true } | { ok: false; codigo: CodigoErrorPagosCatalogo } {
  if (metodos.includes("TRANSFERENCIA") && instrucciones.trim() === "") {
    return { ok: false, codigo: "transferencia-sin-instrucciones" };
  }
  return { ok: true };
}

/** Qué puede elegir el cliente según cómo recibe el pedido: recoger = todos los que activó el negocio; a domicilio = transferencia. */
export function metodosParaEntrega(metodos: MetodoPagoCatalogo[], entrega: "recoger" | "domicilio"): MetodoPagoCatalogo[] {
  return entrega === "domicilio" ? metodos.filter((m) => m === "TRANSFERENCIA") : metodos;
}

/** Lo que el formulario manda: el método elegido. */
export interface PreferenciaPago {
  pago: MetodoPagoCatalogo;
}

/** ¿Está completa la elección del cliente? Si el negocio ofrece métodos, hay que elegir uno. Sin métodos no se pregunta nada. */
export function preferenciaCompleta(metodos: MetodoPagoCatalogo[], eleccion: PreferenciaPago | null): boolean {
  if (metodos.length === 0) return true;
  return Boolean(eleccion && metodos.includes(eleccion.pago));
}
