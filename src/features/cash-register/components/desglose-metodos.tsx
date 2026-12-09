"use client";

import { useTranslations } from "next-intl";
import { useMoneda } from "@/hooks/use-moneda";
import { totalNoEfectivo, type TotalesMetodo } from "../totales-metodo";

/**
 * Lo cobrado por método en la caja (cobro dividido, migración 163). Solo el
 * efectivo suma al saldo esperado: el resto se concilia contra la terminal y el banco.
 */
export function DesgloseMetodos({ totales, className }: { totales: TotalesMetodo; className?: string }) {
  const t = useTranslations("finances.close.byMethod");
  const { formatear } = useMoneda();
  const filas: Array<[string, number]> = [
    [t("debit"), totales.tarjetaDebito],
    [t("credit"), totales.tarjetaCredito],
    [t("card"), totales.tarjetaOtra],
    [t("transfer"), totales.transferencia],
    [t("onCredit"), totales.credito],
  ];
  const visibles = filas.filter(([, monto]) => monto > 0);
  if (visibles.length === 0) return null;
  return (
    <div className={className} data-testid="desglose-metodos">
      <p className="mb-1 text-xs font-medium text-muted-foreground">{t("title")}</p>
      <dl className="space-y-0.5 text-xs">
        {visibles.map(([nombre, monto]) => (
          <div key={nombre} className="flex justify-between">
            <dt className="text-muted-foreground">{nombre}</dt>
            <dd className="font-mono">{formatear(monto)}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t pt-0.5 font-medium">
          <dt>{t("total")}</dt>
          <dd className="font-mono">{formatear(totalNoEfectivo(totales))}</dd>
        </div>
      </dl>
      <p className="mt-1 text-[11px] text-muted-foreground">{t("note")}</p>
    </div>
  );
}
