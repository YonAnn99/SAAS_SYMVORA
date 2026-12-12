/**
 * Cortes de caja del negocio (pantalla «Cortes» de Finanzas, solo dueño).
 *
 * Lógica pura, sin red: arma el resumen del periodo y clasifica cada corte.
 * Las cifras son las que ya guarda `cajas` al cerrar (la misma regla del correo
 * del corte): el saldo esperado cuenta solo el efectivo; los demás métodos son
 * informativos para conciliar contra la terminal y el banco.
 */
import {
  TOTALES_METODO_VACIOS,
  totalNoEfectivo,
  totalesDesdeRpc,
  type TotalesMetodo,
} from "./totales-metodo";

export type Cuadre = "cuadra" | "faltan" | "sobran";

/** Un número de la base (llega como texto en algunos casos) o 0. */
export function numeroDeCaja(valor: unknown): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/** Cuadra si la diferencia es cero (con centavos de tolerancia); si no, falta o sobra. */
export function cuadreDe(diferencia: number): Cuadre {
  if (Math.abs(diferencia) < 0.005) return "cuadra";
  return diferencia < 0 ? "faltan" : "sobran";
}

/**
 * El desglose por método de un corte. `null` si el cierre es anterior a la
 * migración 163 (la columna quedó en NULL): ese corte no suma a los totales por método.
 */
export function totalesDeCorte(totalesMetodo: unknown): TotalesMetodo | null {
  if (!totalesMetodo || typeof totalesMetodo !== "object") return null;
  return totalesDesdeRpc(totalesMetodo);
}

/** Lo que el resumen necesita de cada corte. */
export interface CorteParaResumen {
  /** Efectivo que entró al cajón (`total_ventas`). Vale para todos los cortes. */
  efectivo: number;
  diferencia: number;
  /** `null` si el corte no tiene desglose por método. */
  totales: TotalesMetodo | null;
}

export interface ResumenCortes {
  /** Cuántos cortes hay en el periodo (con y sin desglose). */
  cortes: number;
  /** Cuántos traen desglose por método. */
  conDesglose: number;
  /** Cuántos son de antes del desglose (no suman a `porMetodo`). */
  sinDesglose: number;
  /** Efectivo de TODOS los cortes del periodo. */
  efectivo: number;
  /** Suma por método, solo de los cortes con desglose (incluye su efectivo). */
  porMetodo: TotalesMetodo;
  /** Lo cobrado por otros medios de los cortes con desglose. */
  otrosMedios: number;
  /** Total vendido de los cortes con desglose: lo que se cobró por cualquier medio. */
  totalVendido: number;
  /** Suma de diferencias: negativa si en conjunto faltó dinero. */
  diferencias: number;
}

function sumarMetodos(a: TotalesMetodo, b: TotalesMetodo): TotalesMetodo {
  return {
    efectivo: numeroDeCaja(a.efectivo + b.efectivo),
    tarjetaDebito: numeroDeCaja(a.tarjetaDebito + b.tarjetaDebito),
    tarjetaCredito: numeroDeCaja(a.tarjetaCredito + b.tarjetaCredito),
    tarjetaOtra: numeroDeCaja(a.tarjetaOtra + b.tarjetaOtra),
    transferencia: numeroDeCaja(a.transferencia + b.transferencia),
    credito: numeroDeCaja(a.credito + b.credito),
  };
}

export function resumenCortes(cortes: readonly CorteParaResumen[]): ResumenCortes {
  let efectivo = 0;
  let diferencias = 0;
  let porMetodo: TotalesMetodo = { ...TOTALES_METODO_VACIOS };
  let conDesglose = 0;

  for (const c of cortes) {
    efectivo = numeroDeCaja(efectivo + c.efectivo);
    diferencias = numeroDeCaja(diferencias + c.diferencia);
    if (c.totales) {
      conDesglose += 1;
      porMetodo = sumarMetodos(porMetodo, c.totales);
    }
  }

  const otrosMedios = totalNoEfectivo(porMetodo);
  return {
    cortes: cortes.length,
    conDesglose,
    sinDesglose: cortes.length - conDesglose,
    efectivo,
    porMetodo,
    otrosMedios,
    totalVendido: numeroDeCaja(porMetodo.efectivo + otrosMedios),
    diferencias,
  };
}

/** Cifras de una fila de corte, ya listas para pintar. `real` y `diferencia` son null si la caja sigue abierta. */
export interface CifrasCorte {
  efectivo: number;
  entradas: number;
  salidas: number;
  esperado: number;
  real: number | null;
  diferencia: number | null;
}

/**
 * Corte cerrado: las cifras son las que se guardaron al cerrar (las mismas del correo).
 */
export function cifrasDeCorteCerrado(c: {
  fondo: number;
  efectivo: number;
  entradas: number;
  salidas: number;
  esperado: number;
  real: number;
  diferencia: number;
}): CifrasCorte {
  return {
    efectivo: c.efectivo,
    entradas: c.entradas,
    salidas: c.salidas,
    esperado: c.esperado,
    real: c.real,
    diferencia: c.diferencia,
  };
}

/**
 * Caja abierta: no hay corte todavía. El efectivo sale de las ventas en vivo y el
 * esperado usa la misma fórmula que Finanzas (fondo + efectivo + entradas - salidas).
 */
export function cifrasDeCajaAbierta(c: {
  fondo: number;
  efectivoVivo: number;
  entradas: number;
  salidas: number;
}): CifrasCorte {
  return {
    efectivo: numeroDeCaja(c.efectivoVivo),
    entradas: numeroDeCaja(c.entradas),
    salidas: numeroDeCaja(c.salidas),
    esperado: numeroDeCaja(c.fondo + c.efectivoVivo + c.entradas - c.salidas),
    real: null,
    diferencia: null,
  };
}
