/**
 * Edición de productos de un pedido desde el Punto de Venta. «Editar productos» en Pedidos
 * guarda aquí qué pedido se edita y el POS lo recoge para cargar el carrito; al guardar, el
 * carrito se manda con `editar_pedido`. En `sessionStorage`: sobrevive a la navegación y a una
 * recarga, pero no pasa a otra pestaña ni a otro día (igual que la corrección de ventas).
 */

const CLAVE = "symvora-edicion-pedido";

export interface EdicionPendiente {
  pedidoId: string;
  folio: number;
  /** Quién la pidió: si cambia la sesión, se descarta. */
  userId: string;
}

export function guardarEdicion(e: EdicionPendiente): void {
  try {
    window.sessionStorage.setItem(CLAVE, JSON.stringify(e));
  } catch {
    // Almacenamiento bloqueado: el POS no la verá y no se carga nada al carrito.
  }
}

/** La edición pendiente de ESTE usuario, o `null`. */
export function leerEdicion(userId: string | null): EdicionPendiente | null {
  if (!userId) return null;
  try {
    const crudo = JSON.parse(window.sessionStorage.getItem(CLAVE) ?? "null") as Partial<EdicionPendiente> | null;
    if (
      !crudo ||
      typeof crudo.pedidoId !== "string" ||
      typeof crudo.folio !== "number" ||
      crudo.userId !== userId
    ) {
      return null;
    }
    return { pedidoId: crudo.pedidoId, folio: crudo.folio, userId: crudo.userId };
  } catch {
    return null;
  }
}

export function soltarEdicion(): void {
  try {
    window.sessionStorage.removeItem(CLAVE);
  } catch {
    // Nada que hacer.
  }
}
