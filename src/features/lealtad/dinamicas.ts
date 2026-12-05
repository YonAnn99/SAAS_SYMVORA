/**
 * Dinámicas de lealtad del plan especial (niveles por gasto histórico, cashback en puntos, regla VIP).
 * Lógica pura: sin React ni Supabase.
 *
 * ESPEJO de `complete_sale_dinamicas` (migración 153). Si cambia una cifra o el orden de los descuentos
 * allá, cambia aquí, y viceversa. El orden es el mismo: manual -> premio de sellos -> nivel (% de lo que
 * queda) -> canje de puntos. La regla VIP no aplica descuento automático (lo aplica el cajero a mano).
 */

export interface NivelLealtad {
  nombre: string;
  descuento_pct: number;
  gasto_minimo: number;
}

export interface ConfigDinamicas {
  niveles_activos: boolean;
  cashback_activo: boolean;
  cashback_pct: number;
  puntos_por_peso: number;
  /** Puntos que valen $1 al CANJEAR (migración 158). Ausente = 1, como antes. */
  puntos_para_un_peso?: number;
}

export interface TarjetaDinamicas {
  permite_niveles: boolean;
  permite_cashback: boolean;
  regla_vip: string | null;
}

/** Nivel alcanzado con un gasto dado: el de mayor mínimo que ya se cubrió. Null si no hay niveles. */
export function nivelDe(gasto: number, niveles: NivelLealtad[]): NivelLealtad | null {
  const g = Number.isFinite(gasto) ? gasto : 0;
  let actual: NivelLealtad | null = null;
  for (const n of [...niveles].sort((a, b) => a.gasto_minimo - b.gasto_minimo)) {
    if (n.gasto_minimo <= g) actual = n;
  }
  return actual;
}

/** Puntos ganados por una compra: floor(total × pct / 100) × puntos por peso. */
export function puntosGanados(totalPagado: number, config: ConfigDinamicas): number {
  if (!config.cashback_activo || totalPagado <= 0) return 0;
  return Math.floor((totalPagado * config.cashback_pct) / 100) * config.puntos_por_peso;
}

export interface DesglosePago {
  /** Descuento de nivel en pesos (0 si no aplica). */
  nivelMonto: number;
  /** Puntos que se descuentan de la tarjeta al canjear (siempre múltiplo de `puntos_para_un_peso`). */
  canjePuntos: number;
  /** Pesos de descuento que dan esos puntos (entero). */
  canjeMonto: number;
  /** Total a cobrar después de nivel y puntos, nunca negativo. */
  totalAPagar: number;
}

/**
 * Calcula el descuento de nivel y el canje de puntos sobre lo que queda después del descuento manual y
 * del premio de sellos. El canje se topa con lo que falta por pagar.
 */
export function calcularDescuentos(args: {
  subtotal: number;
  descuentoManual: number;
  premioSellos: number;
  nivel: NivelLealtad | null;
  tarjeta: TarjetaDinamicas;
  config: ConfigDinamicas;
  puntosDisponibles: number;
  puntosACanjear: number;
}): DesglosePago {
  const { subtotal, descuentoManual, premioSellos, nivel, tarjeta, config, puntosDisponibles, puntosACanjear } = args;
  const baseNivel = Math.max(subtotal - descuentoManual - premioSellos, 0);

  let nivelMonto = 0;
  if (nivel && config.niveles_activos && tarjeta.permite_niveles && tarjeta.regla_vip === null) {
    nivelMonto = Math.round(((baseNivel * nivel.descuento_pct) / 100) * 100) / 100;
  }

  // ESPEJO de la migración 158: pesos = min(floor(puntos / N), floor(restante)); se descuentan pesos × N puntos.
  const n = Math.max(1, Math.floor(config.puntos_para_un_peso ?? 1));
  let canjeMonto = 0;
  if (puntosACanjear > 0 && config.cashback_activo && tarjeta.permite_cashback) {
    const restante = Math.max(baseNivel - nivelMonto, 0);
    canjeMonto = Math.min(Math.floor(Math.min(puntosACanjear, puntosDisponibles) / n), Math.floor(restante));
  }
  const canjePuntos = canjeMonto * n;

  const totalAPagar = Math.max(baseNivel - nivelMonto - canjeMonto, 0);
  return { nivelMonto, canjePuntos, canjeMonto, totalAPagar };
}

/**
 * Cupon de regreso (migracion 156): reemplaza al nivel. Descuenta `pct` de lo que queda despues del
 * descuento manual y del premio. Sin cupon disponible o con regla VIP, devuelve 0.
 * ESPEJO de la rama `p_usar_cupon` de `complete_sale_dinamicas`.
 */
export function calcularCupon(args: {
  subtotal: number;
  descuentoManual: number;
  premioSellos: number;
  pct: number;
  cuponDisponible: boolean;
  reglaVip: string | null;
}): number {
  if (!args.cuponDisponible || args.reglaVip !== null) return 0;
  const base = Math.max(args.subtotal - args.descuentoManual - args.premioSellos, 0);
  return Math.round(((base * args.pct) / 100) * 100) / 100;
}
