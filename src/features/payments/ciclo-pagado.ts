/**
 * ¿El periodo ya pagado sigue vigente? Un cobro RECHAZADO después de un pago confirmado no debe mandar la
 * cuenta a mora: el periodo pagado (`current_period_end`) cubre el acceso hasta esa fecha.
 *
 * Devuelve `true` si el periodo pagado aún tiene más de `margenDias` por delante. Si ya vence o está por
 * vencer, `false`: ahí el fallo sí es el cobro del siguiente ciclo y corre la gracia normal.
 */
export function cicloYaPagado(
  periodoFin: string | Date | null | undefined,
  ahora: Date = new Date(),
  margenDias = 3
): boolean {
  if (!periodoFin) return false;
  const fin = periodoFin instanceof Date ? periodoFin : new Date(periodoFin);
  if (Number.isNaN(fin.getTime())) return false;
  return fin.getTime() - ahora.getTime() > margenDias * 86_400_000;
}
