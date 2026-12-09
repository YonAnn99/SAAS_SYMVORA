import { clavePagoI18n } from "@/features/pos/ticket-format";

/**
 * Clave i18n con la que se nombra la forma de pago de una venta en el historial
 * y el detalle (cobro dividido, migración 162): «Mixto», «Tarjeta débito/crédito»
 * o la de siempre. Las ventas de antes no traen `pago_mixto` ni `tarjeta_tipo`.
 */
export function claveMetodoVenta(venta: {
  metodo_pago: string;
  pago_mixto?: boolean | null;
  tarjeta_tipo?: "DEBITO" | "CREDITO" | null;
}): string {
  if (venta.pago_mixto) return "pos.split.mixed";
  if (venta.metodo_pago === "TARJETA" && venta.tarjeta_tipo === "DEBITO") return "pos.card.debitLong";
  if (venta.metodo_pago === "TARJETA" && venta.tarjeta_tipo === "CREDITO") return "pos.card.creditLong";
  return clavePagoI18n(venta.metodo_pago);
}
