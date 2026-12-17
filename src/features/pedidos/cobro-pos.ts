/**
 * Cobro de un pedido desde el Punto de Venta. «Marcar pagado» en Pedidos guarda aquí qué pedido se cobra
 * y el POS lo recoge para cargar sus productos en el carrito; al confirmar, el cobro va con
 * `cobrar_pedido_pos`. En `sessionStorage`: sobrevive a la navegación y a una
 * recarga, pero no pasa a otra pestaña ni a otro día (igual que la corrección de ventas).
 */

const CLAVE = "symvora-cobro-pedido";

export interface CobroPendiente {
  pedidoId: string;
  folio: number;
  /** Quién la pidió: si cambia la sesión, se descarta. */
  userId: string;
}

export function guardarCobro(e: CobroPendiente): void {
  try {
    window.sessionStorage.setItem(CLAVE, JSON.stringify(e));
  } catch {
    // Almacenamiento bloqueado: el POS no la verá y no se carga nada al carrito.
  }
}

/** El cobro pendiente de ESTE usuario, o `null`. */
export function leerCobro(userId: string | null): CobroPendiente | null {
  if (!userId) return null;
  try {
    const crudo = JSON.parse(window.sessionStorage.getItem(CLAVE) ?? "null") as Partial<CobroPendiente> | null;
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

export function soltarCobro(): void {
  try {
    window.sessionStorage.removeItem(CLAVE);
  } catch {
    // Nada que hacer.
  }
}

/** Últimos 10 dígitos del teléfono (sin lada ni signos); "" si no hay. */
export function digitosTelefono(v: string | null | undefined): string {
  return (v ?? "").replace(/\D/g, "").slice(-10);
}

/**
 * Cliente registrado que corresponde al pedido: primero el ya ligado (`cliente_id`), luego el del
 * mismo teléfono. `null` si no hay ninguno (el cajero decide: crear o cobrar como cliente general).
 */
export function clienteDelPedido(
  pedido: { cliente_id: string | null; cliente_telefono: string | null },
  clientes: { id: string; telefono: string | null }[]
): string | null {
  if (pedido.cliente_id && clientes.some((c) => c.id === pedido.cliente_id)) return pedido.cliente_id;
  const digitos = digitosTelefono(pedido.cliente_telefono);
  if (!digitos) return null;
  return clientes.find((c) => digitosTelefono(c.telefono) === digitos)?.id ?? null;
}

/** Método con el que arranca el cobro de un pedido: lo que eligió el cliente en el catálogo. */
export interface CobroInicial {
  metodo: "EFECTIVO" | "TRANSFERENCIA" | "TARJETA" | "CREDITO" | null;
  /** Plazo del diferido, si el negocio aún lo ofrece. */
  plazoId: string | null;
  /** Pago dividido precargado: adelanto por transferencia y el resto a crédito (pedidos a domicilio). */
  dividido: { metodo: "TRANSFERENCIA" | "CREDITO"; monto: string }[] | null;
}

export function cobroInicialDelPedido(
  pedido: { pago_preferido?: string | null; pago_plazo_id?: string | null; pago_adelanto?: number | null },
  opciones: { permiteCredito: boolean; plazos: { id: string }[] }
): CobroInicial {
  const pref = pedido.pago_preferido ?? null;
  if (pref === "EFECTIVO" || pref === "TRANSFERENCIA" || pref === "TARJETA") {
    return { metodo: pref, plazoId: null, dividido: null };
  }
  if (pref !== "DIFERIDO" || !opciones.permiteCredito) {
    return { metodo: null, plazoId: null, dividido: null };
  }
  const plazoId =
    pedido.pago_plazo_id && opciones.plazos.some((p) => p.id === pedido.pago_plazo_id) ? pedido.pago_plazo_id : null;
  const adelanto = pedido.pago_adelanto ?? null;
  if (adelanto != null && adelanto > 0) {
    return {
      metodo: null,
      plazoId,
      dividido: [
        { metodo: "TRANSFERENCIA", monto: adelanto.toFixed(2) },
        { metodo: "CREDITO", monto: "" },
      ],
    };
  }
  return { metodo: "CREDITO", plazoId, dividido: null };
}
