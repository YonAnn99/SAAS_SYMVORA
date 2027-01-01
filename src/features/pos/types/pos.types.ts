import type { InsumoLinea } from "@/features/inventory/insumos";
import type { Cliente, Producto } from "@/lib/types/database";
import type { DescuentoRenglon } from "../descuento-ticket";

export type { Cliente, Producto };

// Fuente unica en `@/lib/unidades` (migracion 090 agrego metro, caja, par...).
export type { UnidadMedida } from "@/lib/unidades";
import type { UnidadMedida } from "@/lib/unidades";

export interface CartItem {
  productId: string;
  /**
   * Variante vendida (talla/color). `null` = venta "general", del stock sin
   * clasificar del producto.
   *
   * Forma parte de la IDENTIDAD de la línea: dos tallas del mismo producto son
   * dos líneas distintas del carrito, con su propio precio y su propio stock.
   */
  varianteId: string | null;
  /** Etiqueta legible de la variante ("M · ROJO"), solo para mostrar. */
  varianteLabel?: string | null;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  /**
   * Descuento manual de ESTE renglón como intención ("10 %" o "$30"), no horneado:
   * si cambia la cantidad, el 10 % sigue siendo 10 %. `usePosCart` lo convierte en
   * `descuento` (ver `aplicarDescuentosDeRenglon`). Sin él, `descuento` se respeta tal cual.
   */
  descuentoItem?: DescuentoRenglon | null;
  /**
   * Parte de `descuento` que vino del descuento de TODO el ticket. Solo lo fija `usePosCart`
   * (`repartirDescuento`); en el carrito guardado no existe.
   */
  descuentoTicket?: number;
  unidad_medida: UnidadMedida;
  /**
   * Insumos de un SERVICIO ajustados para esta venta (migracion 117), en
   * cantidades TOTALES de la linea. Sin la clave, el servidor usa la receta.
   */
  insumos?: InsumoLinea[] | null;
}

export interface SaleTotals {
  subtotal: number;
  descuento: number;
  impuesto: number;
  total: number;
}

export type MetodoPago =
  | "EFECTIVO"
  | "TARJETA"
  | "TRANSFERENCIA"
  | "CREDITO"
  | "TARJETA_TERMINAL";

export type MetodoPagoDirecto = Exclude<MetodoPago, "TARJETA_TERMINAL">;

export type TerminalStatus =
  | "waiting"
  | "error"
  | "pagado"
  | "rechazada"
  | "cancelada"
  | "timeout"
  | null;

export interface TerminalOrderState {
  mpOrderId: string;
  monto: number;
}

/** Un tramo del desglose de pago que imprime el ticket (cobro dividido, mig. 161). */
export interface PagoTicket {
  metodo: string;
  tarjetaTipo?: "DEBITO" | "CREDITO" | null;
  /** Lo que cubre del total. */
  monto: number;
  /** Solo efectivo: lo que entregó el cliente. */
  recibido?: number | null;
  referencia?: string | null;
}

export interface SaleReceipt {
  items: CartItem[];
  total: number;
  paymentMethod: string;
  customerName: string | null;
  customerPhone?: string | null;
  montoRecibido?: number | null;
  cambio?: number | null;
  /**
   * Desglose del pago. Sin él, el ticket queda como siempre (ventas de antes y
   * cobros de un solo método sin tarjeta).
   */
  pagos?: PagoTicket[] | null;
  /**
   * Referencia que imprime el ticket como numero de operacion.
   *
   * Online es el `id` de `ventas`; sin conexion esa fila todavia no existe y se
   * usa la clave de idempotencia, que es con la que el servidor deduplica al
   * sincronizar — asi que sigue apuntando a la misma venta cuando suba.
   */
  reference?: string | null;
  /**
   * Cuando se cobro. Solo lo trae una REIMPRESION.
   *
   * En el cobro normal se omite y el ticket usa la hora actual, que es la
   * correcta. Al reimprimir una venta vieja hay que pasarla, o el papel
   * mentiria diciendo que se cobro hoy.
   */
  fecha?: Date | null;
  /** Quien cobro. El ticket del POS no lo traia; la reimpresion si. */
  cajero?: string | null;
  /**
   * Marca el papel como copia.
   *
   * Un ticket reimpreso sin distintivo sirve para justificar una devolucion
   * falsa: es practica estandar en punto de venta diferenciarlo del original.
   */
  esReimpresion?: boolean;
  /** La venta se canceló (migración 137): el papel lo dice en grande. */
  cancelada?: boolean;
  /**
   * Como se nombra el descuento del ticket ("Descuento (10 %)"). Solo lo trae
   * el cobro; la reimpresion no guarda el porcentaje y dice "Descuento".
   */
  descuentoEtiqueta?: string | null;
  /**
   * Linea de la tarjeta de lealtad (migracion 115): "Sellos: 9/10" o
   * "Premio canjeado: Café grande gratis". Solo la trae el cobro con tarjeta.
   */
  lealtad?: string | null;
}

/** Variante tal como la necesita el POS (subconjunto de `variantes_producto`). */
export interface VarianteProducto {
  id: string;
  producto_id: string;
  talla: string | null;
  color: string | null;
  precio_venta: number;
  stock_actual: number;
  /** Codigo propio de la talla/color: al escanearlo entra esa variante directo. */
  codigo_barras?: string | null;
  /** Foto propia de la variante; sin ella se usa la del producto. */
  imagen_url?: string | null;
  /** Unidad propia (migracion 104); sin ella, la del producto (`unidadDeVenta`). */
  unidad_medida?: UnidadMedida | null;
  /** Su minimo (migracion 103): para el estado del producto general en la tarjeta. */
  stock_minimo?: number | null;
}
