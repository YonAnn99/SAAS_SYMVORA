import type { PagoTicket } from "./types/pos.types";
import type { Moneda } from "@/lib/money";
import { articulosDeLinea } from "@/lib/unidades";
import type { CartItem } from "./types/pos.types";

/**
 * Formato del ticket impreso. Vive aparte del componente porque es lo unico
 * con reglas: el resto es maquetacion.
 */

/** Metodos que imprimen las lineas de recibido y cambio. */
const METODOS_CON_EFECTIVO = new Set(["EFECTIVO"]);

/**
 * Numero de operacion del ticket: los 8 primeros caracteres del UUID.
 *
 * NO es un folio inventado: es la MISMA convencion que ya usa la base de datos.
 * `_crear_venta_desde_items` describe el movimiento de caja como
 * `'Venta #' || LEFT(v_venta_id::text, 8)`, asi que el numero del papel coincide
 * con el que el dueño ve en Finanzas y sirve para localizar la venta.
 *
 * Online se le pasa el id de `ventas`; sin conexion no existe todavia, y se usa
 * la clave de idempotencia, que es con la que el servidor deduplica al
 * sincronizar — o sea que sigue apuntando a la misma venta cuando suba.
 */
export function numeroOperacion(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const limpio = ref.replace(/-/g, "");
  if (!limpio) return null;
  return limpio.slice(0, 8).toUpperCase();
}

/**
 * Unidades vendidas, NO lineas del ticket.
 *
 * Dos productos con 3 unidades cada uno son 6 articulos, no 2. Es lo que
 * significa "Cant. total de items" en el ticket de referencia y lo que el
 * cliente cuenta en la bolsa.
 */
export function totalArticulos(items: CartItem[]): number {
  // Por medida cuenta 1 (ver `articulosDeLinea`): si no, "3.75 articulos".
  return items.reduce((suma, item) => suma + articulosDeLinea(item.cantidad, item.unidad_medida), 0);
}

/** Importe de una linea: precio unitario x cantidad, ya con su descuento. */
export function subtotalLinea(item: CartItem): number {
  return item.precioUnitario * item.cantidad - (item.descuento ?? 0);
}

/**
 * Importe de una linea SIN descontar: precio x cantidad, a centavos. Es lo que
 * imprime el ticket por renglon; el descuento va aparte, en su propia linea,
 * para que el cliente pueda cuadrar precio x cantidad con lo que lee.
 */
export function importeLinea(item: CartItem): number {
  return Math.round(item.precioUnitario * item.cantidad * 100) / 100;
}

export interface DesgloseTicket {
  /** Suma de los importes sin descontar. */
  subtotal: number;
  /** Descuento total (la suma de lo repartido entre renglones). */
  descuento: number;
  /** IVA cobrado; 0 si la venta no lo llevo. */
  impuesto: number;
}

/**
 * Subtotal, descuento e IVA del ticket a partir de los renglones y el total.
 *
 * El descuento del ticket viaja repartido en los renglones (`item.descuento`),
 * y asi lo guarda `detalle_ventas`: por eso sirve igual para la venta recien
 * cobrada que para una reimpresion. El IVA es lo que queda entre el total y lo
 * ya descontado.
 */
export function desgloseTicket(items: CartItem[], total: number): DesgloseTicket {
  const c = (n: number) => Math.round(n * 100);
  const subtotal = items.reduce((s, item) => s + c(importeLinea(item)), 0);
  const descuento = items.reduce((s, item) => s + c(item.descuento ?? 0), 0);
  const impuesto = c(total) - (subtotal - descuento);
  return {
    subtotal: subtotal / 100,
    descuento: descuento / 100,
    impuesto: impuesto > 0 ? impuesto / 100 : 0,
  };
}

/** Importes siempre con dos decimales; el ticket se lee en columna. En euros, con coma decimal. */
export function formatearImporte(valor: number, moneda: Moneda = "MXN"): string {
  const texto = valor.toFixed(2);
  return moneda === "EUR" ? texto.replace(".", ",") : texto;
}

/**
 * Lo que acompaña a cada etiqueta de monto en el ticket ("Total $").
 * `paraTermica`: las impresoras ESC/POS no siempre traen «€» en su página de
 * códigos, así que ahí el euro va como «EUR».
 */
export function marcaMonedaTicket(moneda: Moneda = "MXN", paraTermica = false): string {
  if (moneda === "EUR") return paraTermica ? "EUR" : "€";
  return "$";
}

/**
 * Si se imprimen las lineas de efectivo recibido y cambio.
 *
 * Con tarjeta o transferencia no hay cambio que devolver, y sacar un "Cambio
 * $0.00" en el papel confunde a quien lo lee.
 */
export function muestraEfectivo(
  metodoPago: string,
  montoRecibido: number | null | undefined
): boolean {
  return METODOS_CON_EFECTIVO.has(metodoPago) && montoRecibido != null;
}

/** Fecha del ticket en el formato del comprobante de referencia. */
export function fechaTicket(fecha: Date = new Date()): string {
  return fecha.toLocaleString("es-MX", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

/**
 * De la forma de pago guardada a la clave de traduccion.
 *
 * Vivia dentro de `ticket-receipt.tsx`. Se movio aqui porque el historial de
 * ventas tambien tiene que leer el metodo de pago, y una segunda copia haria
 * que la tabla y el ticket pudieran nombrar distinto la misma venta.
 */
export const PAYMENT_LABEL_KEY: Record<string, string> = {
  EFECTIVO: "CASH",
  TARJETA: "CARD",
  TRANSFERENCIA: "TRANSFER",
  CREDITO: "CREDIT",
  TARJETA_TERMINAL: "TERMINAL",
  // Solo como grupo de reportes (cobro dividido): tarjeta con su tipo.
  TARJETA_DEBITO: "CARD_DEBIT",
  TARJETA_CREDITO: "CARD_CREDIT",
};

/** La clave i18n del metodo, con respaldo si llega uno desconocido. */
export function clavePagoI18n(metodoPago: string): string {
  return `pos.paymentMethods.${PAYMENT_LABEL_KEY[metodoPago] ?? metodoPago}`;
}

/** Una fila del «Desglose de pago» del ticket. */
export interface FilaDesglosePago {
  etiqueta: string;
  monto: number;
  /** Folio o últimos 4 de la terminal, si se capturó. */
  referencia?: string | null;
}

export interface DesglosePago {
  filas: FilaDesglosePago[];
  totalPagado: number;
  /** Solo cuando hay efectivo y se entregó de más. */
  cambio: number | null;
}

const ETIQUETA_TRAMO: Record<string, string> = {
  EFECTIVO: "Efectivo",
  TRANSFERENCIA: "Transferencia",
  CREDITO: "Crédito / Fiado",
  TARJETA_TERMINAL: "Tarjeta (terminal)",
};

function etiquetaTramo(p: PagoTicket): string {
  if (p.metodo === "TARJETA") {
    if (p.tarjetaTipo === "DEBITO") return "Tarjeta Débito";
    if (p.tarjetaTipo === "CREDITO") return "Tarjeta Crédito";
    return "Tarjeta";
  }
  return ETIQUETA_TRAMO[p.metodo] ?? p.metodo;
}

/**
 * Desglose de pago del ticket (cobro dividido y tarjeta débito/crédito).
 * Devuelve `null` si el ticket no trae tramos: ahí se imprime como siempre.
 * El efectivo se muestra con lo que ENTREGÓ el cliente; el cambio sale solo de ahí.
 */
export function desglosePago(
  pagos: readonly PagoTicket[] | null | undefined,
  total: number
): DesglosePago | null {
  if (!pagos || pagos.length === 0) return null;
  const redondear = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const filas = pagos.map((p) => ({
    etiqueta: etiquetaTramo(p),
    monto: p.metodo === "EFECTIVO" ? (p.recibido ?? p.monto) : p.monto,
    referencia: p.referencia ?? null,
  }));
  const totalPagado = redondear(filas.reduce((s, f) => s + f.monto, 0));
  const hayEfectivo = pagos.some((p) => p.metodo === "EFECTIVO");
  const cambio = hayEfectivo && totalPagado > total ? redondear(totalPagado - total) : null;
  return { filas, totalPagado, cambio };
}
