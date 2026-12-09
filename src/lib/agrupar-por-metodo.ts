/**
 * Ventas del periodo agrupadas por método de pago (dashboard y reportes).
 *
 * Con el cobro dividido (migración 161) una venta puede traer varios tramos
 * (`venta_pagos`): cada uno suma a SU método —tarjeta débito y crédito van
 * separadas— y el total del reporte no se duplica (los tramos suman el total de
 * la venta). Una venta sin tramos (de antes de la 160, o aún sin respaldo) cae
 * al método único `ventas.metodo_pago`.
 */

export interface TramoPagoVenta {
  metodo_pago: string;
  tarjeta_tipo?: "DEBITO" | "CREDITO" | null;
  monto: number | string;
}

export interface VentaConPagos {
  total: number;
  metodo_pago: string;
  venta_pagos?: TramoPagoVenta[] | null;
}

/** Clave del grupo: tarjeta con tipo → TARJETA_DEBITO / TARJETA_CREDITO. */
export function claveMetodoGrupo(metodo: string, tipo?: "DEBITO" | "CREDITO" | null): string {
  if (metodo === "TARJETA" && tipo === "DEBITO") return "TARJETA_DEBITO";
  if (metodo === "TARJETA" && tipo === "CREDITO") return "TARJETA_CREDITO";
  return metodo;
}

export function agruparPorMetodo(ventas: readonly VentaConPagos[]): Record<string, number> {
  const acumulado: Record<string, number> = {};
  for (const v of ventas) {
    const tramos = v.venta_pagos ?? [];
    if (tramos.length === 0) {
      acumulado[v.metodo_pago] = (acumulado[v.metodo_pago] ?? 0) + Number(v.total);
      continue;
    }
    for (const p of tramos) {
      const clave = claveMetodoGrupo(p.metodo_pago, p.tarjeta_tipo);
      acumulado[clave] = (acumulado[clave] ?? 0) + Number(p.monto);
    }
  }
  for (const k of Object.keys(acumulado)) acumulado[k] = Math.round(acumulado[k] * 100) / 100;
  return acumulado;
}
