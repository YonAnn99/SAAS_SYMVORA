/**
 * Reconstruye el ticket de una venta ya cobrada.
 *
 * El `SaleReceipt` que pinta `TicketReceipt` se construia en el Punto de Venta
 * a partir del carrito que estaba en memoria. Para reimprimir una venta vieja
 * ese carrito ya no existe: hay que rehacerlo desde lo guardado.
 *
 * Es logica pura a proposito. Toda la fidelidad del ticket reimpreso depende de
 * este mapeo —importes, variantes, nombre del cliente— y un fallo aqui produce
 * un papel que no coincide con lo que se cobro. Eso se prueba sin red.
 *
 * LIMITE CONOCIDO, decidido con el dueno: `detalle_ventas` no guarda copia del
 * nombre del producto al momento de vender. El ticket reimpreso usa el nombre
 * ACTUAL del catalogo; si el producto se renombro, saldra el nuevo, y si se
 * borro, "Producto eliminado" (lo resuelve el RPC `detalle_venta`). Para el uso
 * normal —reimprimir el ticket de hoy o de esta semana— es suficiente.
 */

import type { CartItem, PagoTicket, SaleReceipt } from "@/features/pos/types/pos.types";
import type { UnidadMedida } from "@/lib/types/database";

/** Un renglon tal y como lo devuelve el RPC `detalle_venta`. */
export interface RenglonVenta {
  producto_id: string;
  variante_id: string | null;
  nombre: string;
  unidad_medida: string;
  talla: string | null;
  color: string | null;
  cantidad: number | string;
  precio_unitario: number | string;
  descuento: number | string;
  subtotal: number | string;
}

/** Un tramo de pago tal y como lo devuelve `detalle_venta` (migración 162). */
export interface PagoVenta {
  metodo_pago: string;
  tarjeta_tipo: "DEBITO" | "CREDITO" | null;
  monto: number | string;
  monto_recibido: number | string | null;
  cambio: number | string | null;
  referencia: string | null;
}

/** La cabecera tal y como la devuelve el RPC `detalle_venta`. */
export interface VentaGuardada {
  id: string;
  fecha_venta: string;
  usuario_id: string | null;
  cajero_email: string | null;
  /** Migracion 101. Opcional: una respuesta anterior no lo trae. */
  cajero_nombre?: string | null;
  cliente_nombre: string | null;
  cliente_telefono: string | null;
  metodo_pago: string;
  estado: string;
  subtotal: number | string | null;
  impuesto: number | string | null;
  descuento: number | string | null;
  total: number | string;
  monto_recibido: number | string | null;
  cambio: number | string | null;
  notas: string | null;
  origen: string | null;
  requiere_revision: boolean | null;
  renglones: RenglonVenta[];
  // Migración 137. Opcionales: una respuesta anterior no los trae.
  cliente_id?: string | null;
  lista_precio_id?: string | null;
  sucursal_id?: string | null;
  facturada?: boolean;
  pagada_con_terminal?: boolean;
  cancelada_en?: string | null;
  cancelada_por_nombre?: string | null;
  motivo_cancelacion?: string | null;
  /** En la venta corregida: a cuál reemplaza. */
  corrige_venta_id?: string | null;
  /** En la cancelada por corrección: la venta que la reemplazó. */
  corregida_por_venta_id?: string | null;
  // Migración 162 (cobro dividido). Opcionales: una respuesta anterior no los trae.
  pago_mixto?: boolean;
  pagos?: PagoVenta[] | null;
}

/**
 * Desglose para el ticket: solo cuando aporta (venta dividida o con tarjeta
 * débito/crédito). Una venta de un solo método sin tarjeta se imprime como siempre.
 */
export function pagosParaTicket(venta: Pick<VentaGuardada, "pago_mixto" | "pagos">): PagoTicket[] | null {
  const pagos = venta.pagos ?? [];
  if (pagos.length === 0) return null;
  const aporta = Boolean(venta.pago_mixto) || pagos.some((p) => p.tarjeta_tipo);
  if (!aporta) return null;
  return pagos.map((p) => ({
    metodo: p.metodo_pago,
    tarjetaTipo: p.tarjeta_tipo ?? null,
    monto: aNumero(p.monto),
    recibido: p.monto_recibido === null || p.monto_recibido === undefined ? null : aNumero(p.monto_recibido),
    referencia: p.referencia ?? null,
  }));
}

/**
 * Las columnas son `DECIMAL` y PostgREST las entrega como cadena ("116.00").
 * Sin esta conversion, `toFixed` del ticket reventaria y las sumas
 * concatenarian texto en vez de sumar.
 */
function aNumero(valor: number | string | null | undefined): number {
  if (valor === null || valor === undefined) return 0;
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Como se lee una variante en el ticket: "M · ROJO".
 *
 * ⚠️ Repite a proposito `variantLabel()` de `variant-picker-dialog.tsx`, que
 * vive en un componente cliente y arrastraria React a este modulo puro. El
 * formato TIENE que ser el mismo o el ticket reimpreso no se leeria igual que
 * el original; hay un test que compara las dos salidas.
 */
export function etiquetaVariante(
  talla: string | null,
  color: string | null
): string | null {
  const partes = [talla, color].filter(Boolean);
  if (partes.length === 0) return null;
  return partes.join(" · ");
}

/** Cliente general cuando la venta no llevaba cliente asociado. */
export const CLIENTE_GENERAL = "Cliente general";

/**
 * De lo guardado al ticket.
 *
 * `esReimpresion` se marca siempre: esta funcion solo se usa para volver a
 * sacar una venta que ya se cobro, y un ticket reimpreso sin distintivo sirve
 * para justificar una devolucion falsa.
 */
export function construirReceiptDesdeVenta(venta: VentaGuardada): SaleReceipt {
  const items: CartItem[] = (venta.renglones ?? []).map((r) => ({
    productId: r.producto_id,
    varianteId: r.variante_id,
    varianteLabel: etiquetaVariante(r.talla, r.color),
    nombre: r.nombre,
    cantidad: aNumero(r.cantidad),
    precioUnitario: aNumero(r.precio_unitario),
    descuento: aNumero(r.descuento),
    unidad_medida: (r.unidad_medida || "PIEZA") as UnidadMedida,
  }));

  return {
    items,
    total: aNumero(venta.total),
    paymentMethod: venta.metodo_pago,
    // El ticket original imprime "Cliente general" cuando no hay cliente; si
    // aqui se dejara `null` el reimpreso saldria sin esa linea.
    customerName: venta.cliente_nombre ?? CLIENTE_GENERAL,
    customerPhone: venta.cliente_telefono ?? null,
    // Solo tienen sentido en efectivo; el ticket ya decide si los pinta.
    montoRecibido: venta.monto_recibido === null ? null : aNumero(venta.monto_recibido),
    cambio: venta.cambio === null ? null : aNumero(venta.cambio),
    pagos: pagosParaTicket(venta),
    reference: venta.id,
    // La fecha de la VENTA, no la de hoy: es lo que distingue una reimpresion
    // fiel de un papel que miente sobre cuando se cobro.
    fecha: new Date(venta.fecha_venta),
    // "Atendió:" con el nombre; sin nombre, el correo como antes.
    cajero: venta.cajero_nombre?.trim() || venta.cajero_email || null,
    esReimpresion: true,
    cancelada: venta.estado === "CANCELADA",
  };
}
