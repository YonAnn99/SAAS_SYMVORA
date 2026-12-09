/**
 * Totales cobrados por método en una caja (cobro dividido, migración 163).
 *
 * El saldo esperado del corte cuenta SOLO el efectivo (lo que de verdad queda en
 * el cajón: lo que cubrió el efectivo, sin el cambio). Tarjeta, transferencia y
 * fiado se muestran aparte, para conciliar contra la terminal y el banco.
 */

export interface TotalesMetodo {
  efectivo: number;
  tarjetaDebito: number;
  tarjetaCredito: number;
  /** Tarjeta sin tipo (ventas de antes) y terminal de Mercado Pago. */
  tarjetaOtra: number;
  transferencia: number;
  credito: number;
}

export const TOTALES_METODO_VACIOS: TotalesMetodo = {
  efectivo: 0,
  tarjetaDebito: 0,
  tarjetaCredito: 0,
  tarjetaOtra: 0,
  transferencia: 0,
  credito: 0,
};

const aNumero = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

/** Lo que devuelve `totales_ventas_por_metodo` (jsonb), normalizado. */
export function totalesDesdeRpc(raw: unknown): TotalesMetodo {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    efectivo: aNumero(r.efectivo),
    tarjetaDebito: aNumero(r.tarjeta_debito),
    tarjetaCredito: aNumero(r.tarjeta_credito),
    tarjetaOtra: aNumero(r.tarjeta),
    transferencia: aNumero(r.transferencia),
    credito: aNumero(r.credito),
  };
}

/** Lo que se guarda en `cajas.totales_metodo` al cerrar. */
export function totalesParaGuardar(t: TotalesMetodo) {
  return {
    efectivo: t.efectivo,
    tarjeta_debito: t.tarjetaDebito,
    tarjeta_credito: t.tarjetaCredito,
    tarjeta: t.tarjetaOtra,
    transferencia: t.transferencia,
    credito: t.credito,
  };
}

/** Todo lo vendido que NO es efectivo (informativo en el corte). */
export function totalNoEfectivo(t: TotalesMetodo): number {
  return aNumero(t.tarjetaDebito + t.tarjetaCredito + t.tarjetaOtra + t.transferencia + t.credito);
}
