/**
 * Desglose de descuentos del seguimiento público de un pedido (`pedido_publico`). El cliente ve lo mismo que el
 * panel: el descuento PROPIO de cada producto y, una sola vez, el descuento de TODA la compra. Si el negocio no
 * muestra precios, la base devuelve null y no se pinta nada.
 */

export interface RenglonPublico {
  cantidad: number | string;
  precio: number | null;
  /** Descuento propio del producto (sin la parte del ticket). */
  descuento?: number | null;
}

export interface DescuentoTicketPublico {
  descuento_ticket?: number | null;
  descuento_ticket_tipo?: string | null;
  descuento_ticket_valor?: number | string | null;
}

const centavos = (n: number) => Math.round(n * 100) / 100;

/** Descuento propio de un renglón (0 si no hay o la base no lo manda: pestañas y bases viejas). */
export function descuentoPropioRenglon(r: Pick<RenglonPublico, "descuento">): number {
  const d = Number(r.descuento ?? 0);
  return Number.isFinite(d) && d > 0 ? centavos(d) : 0;
}

/** Descuento de todo el ticket en pesos (0 si no hay). */
export function descuentoTicketPublico(p: DescuentoTicketPublico): number {
  const d = Number(p.descuento_ticket ?? 0);
  return Number.isFinite(d) && d > 0 ? centavos(d) : 0;
}

/** «Descuento (10 %)» si se capturó como porcentaje; «Descuento» si fue un monto. */
export function etiquetaDescuentoTicket(p: DescuentoTicketPublico): string {
  const valor = Number(p.descuento_ticket_valor ?? 0);
  if (p.descuento_ticket_tipo === "porcentaje" && valor > 0) {
    return `Descuento (${Number.isInteger(valor) ? valor : valor.toFixed(2)} %)`;
  }
  return "Descuento";
}

/** Importe de la línea ANTES de descuentos (el descuento se enseña aparte). */
export function importeRenglon(r: RenglonPublico): number | null {
  if (r.precio == null) return null;
  return centavos(r.precio * Number(r.cantidad));
}

/** Subtotal, descuentos y total del producto (sin envío). null si el negocio no muestra precios. */
export function resumenDescuentos(
  items: RenglonPublico[],
  p: DescuentoTicketPublico
): { subtotal: number; descuentoProductos: number; descuentoTicket: number; total: number } | null {
  if (items.some((i) => i.precio == null)) return null;
  const subtotal = centavos(items.reduce((s, i) => s + (importeRenglon(i) ?? 0), 0));
  const descuentoProductos = centavos(items.reduce((s, i) => s + descuentoPropioRenglon(i), 0));
  const descuentoTicket = descuentoTicketPublico(p);
  return {
    subtotal,
    descuentoProductos,
    descuentoTicket,
    total: centavos(subtotal - descuentoProductos - descuentoTicket),
  };
}
