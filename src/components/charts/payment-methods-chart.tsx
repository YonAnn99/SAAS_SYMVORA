"use client";

import { DonaConLeyenda } from "./dona-con-leyenda";

interface PaymentMethodsChartProps {
  data: { name: string; value: number }[];
  title: string;
}

/** Ventas por método de pago: porcentajes, y el selector «%» / «$» para ver montos. */
export function PaymentMethodsChart({ data, title }: PaymentMethodsChartProps) {
  return <DonaConLeyenda data={data} title={title} alternarMonto />;
}

/** Ventas por categoria del periodo (Reportes), con monto y porcentaje. */
export function TopCategoriasChart({ data, title }: PaymentMethodsChartProps) {
  return <DonaConLeyenda data={data} title={title} mostrarMonto />;
}
