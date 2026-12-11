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
  }));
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
