import type { DescuentoTicket } from "@/features/pos/descuento-ticket";
import type { LealtadPedidoRpc, Pedido } from "./types";

/**
 * Descuento de un pedido del POS (migración 168). El descuento MANUAL del ticket ya viene repartido en cada
 * renglón (`repartirDescuento`), así que aquí solo se traduce al formato de la base. Los descuentos de la
 * tarjeta de Armada (nivel, puntos, cupón) NO se guardan como monto: se guarda el contexto y la base los
 * calcula al cobrar.
 */

/** Renglón del carrito del POS que se guarda en un pedido. */
export interface LineaCarrito {
  productId: string;
  varianteId: string | null;
  cantidad: number;
  /** Descuento total del renglón en pesos (propio + parte del ticket). */
  descuento: number;
  /** La parte de `descuento` que vino del descuento de TODO el ticket (migración 188). */
  descuentoTicket?: number;
}

/** Contexto de la tarjeta de lealtad del carrito del POS (solo plan Armada). */
export interface ContextoLealtadPedido {
  tarjetaId: string;
  canjear: boolean;
  canjearPuntos: number;
  prestada: boolean;
  usarCupon: boolean;
}

const centavos = (n: number) => Math.round(n * 100) / 100;

export function lineasParaRpc(items: LineaCarrito[]) {
  return items.map((i) => ({
    producto_id: i.productId,
    variante_id: i.varianteId,
    cantidad: i.cantidad,
    descuento: centavos(Math.max(0, i.descuento)),
    descuento_ticket: centavos(Math.max(0, Math.min(i.descuentoTicket ?? 0, i.descuento))),
  }));
}

/** El descuento de TODO el ticket tal como se capturó, para guardarlo en el pedido (migración 188). */
export function descuentoTicketParaRpc(descuento: DescuentoTicket | null): {
  tipo: "porcentaje" | "monto" | null;
  valor: number | null;
} {
  if (!descuento || !(descuento.valor > 0)) return { tipo: null, valor: null };
  return { tipo: descuento.tipo, valor: centavos(descuento.valor) };
}

/**
 * Intención del descuento PROPIO de un renglón guardado, para que el carrito lo muestre como el
 * descuento que se capturó («Descuento (10 %)») y no como un monto suelto. Si el monto equivale a un
 * porcentaje entero del importe (400 → 40 = 10 %), vuelve como porcentaje y se escala si cambia la
 * cantidad; si no, vuelve como monto fijo. `null` si no hay descuento propio.
 */
export function descuentoItemDePropio(propio: number, importe: number): DescuentoTicket | null {
  if (!(propio > 0) || !(importe > 0)) return null;
  const monto = Math.min(propio, importe);
  const pct = Math.round((monto / importe) * 100);
  if (pct >= 1 && pct <= 100 && centavos(importe * pct / 100) === centavos(monto)) {
    return { tipo: "porcentaje", valor: pct };
  }
  return { tipo: "monto", valor: centavos(monto) };
}

/** Descuento del ticket de un pedido guardado, listo para volver a cargarlo en el carrito. */
export function descuentoTicketDePedido(
  pedido: Pick<Pedido, "descuento_ticket_tipo" | "descuento_ticket_valor">
): DescuentoTicket | null {
  if (!pedido.descuento_ticket_tipo || !(Number(pedido.descuento_ticket_valor) > 0)) return null;
  return { tipo: pedido.descuento_ticket_tipo, valor: Number(pedido.descuento_ticket_valor) };
}

export function lealtadParaRpc(contexto: ContextoLealtadPedido | null): LealtadPedidoRpc | null {
  if (!contexto) return null;
  return {
    tarjeta_id: contexto.tarjetaId,
    canjear: contexto.canjear,
    canjear_puntos: Math.max(0, Math.floor(contexto.canjearPuntos)),
    prestada: contexto.prestada,
    usar_cupon: contexto.usarCupon,
  };
}

/** El contexto de lealtad guardado en un pedido, para volver a adjuntarlo al cargarlo al carrito. */
export function contextoDePedido(pedido: Pick<Pedido, "tarjeta_lealtad_id" | "lealtad_canjear" | "lealtad_canjear_puntos" | "lealtad_prestada" | "lealtad_usar_cupon">): ContextoLealtadPedido | null {
  if (!pedido.tarjeta_lealtad_id) return null;
  return {
    tarjetaId: pedido.tarjeta_lealtad_id,
    canjear: Boolean(pedido.lealtad_canjear),
    canjearPuntos: Number(pedido.lealtad_canjear_puntos ?? 0),
    prestada: Boolean(pedido.lealtad_prestada),
    usarCupon: Boolean(pedido.lealtad_usar_cupon),
  };
}
