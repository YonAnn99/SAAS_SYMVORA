"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Calculator, X } from "lucide-react";
import { useMoneda } from "@/hooks/use-moneda";
import { SpecularActionButton } from "@/components/ui/specular-action-button";
import { localeIntl } from "@/lib/idioma";
import { cn } from "@/lib/utils";
import type { TotalesInventario } from "../../valor-inventario";

interface Props {
  totales: TotalesInventario;
  /** Cuántos productos componen el total (los marcados, o la lista filtrada). */
  cantidad: number;
  /** `true` si el total es de lo marcado; `false` si es de la lista filtrada. */
  marcados: boolean;
  /** Costo de stock solo para quien gestiona inventario (`inventory.manage`). */
  mostrarCosto: boolean;
  /** Quita la selección (solo cuando hay productos marcados). */
  onLimpiar?: () => void;
}

/**
 * Totales de inventario de Productos (como Kyte): valor de venta, costo de stock y
 * unidades en stock de lo marcado o de la lista filtrada. Cálculo en
 * `features/inventory/valor-inventario.ts`.
 *
 * Escritorio: barra al pie del catálogo. Celular: un botón flotante a la IZQUIERDA
 * (a la altura del «+» del dock, que está a la derecha), que abre un panel con
 * los mismos datos. El panel va debajo de las capas del dock, así que «Más» lo tapa.
 */
export function BarraTotalesInventario({ totales, cantidad, marcados, mostrarCosto, onLimpiar }: Props) {
  const t = useTranslations("products.totales");
  const [abiertoMovil, setAbiertoMovil] = useState(false);

  const limpiar = onLimpiar
    ? () => {
        onLimpiar();
        setAbiertoMovil(false);
      }
    : undefined;

  return (
    <>
      {/* Escritorio y tablet */}
      <div
        role="status"
        aria-live="polite"
        className="sticky bottom-2 z-20 mt-4 hidden flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-border bg-popover px-4 py-3 text-popover-foreground shadow-md lg:flex"
      >
        <Resumen totales={totales} cantidad={cantidad} marcados={marcados} mostrarCosto={mostrarCosto} />
        {marcados && limpiar && (
          <SpecularActionButton tone="neutral" className="ml-auto h-8 px-3 text-xs" onClick={limpiar}>
            {t("limpiar")}
          </SpecularActionButton>
        )}
      </div>

      {/* Celular: botón flotante a la izquierda, a la altura del «+» del dock */}
      <button
        type="button"
        aria-expanded={abiertoMovil}
        aria-label={abiertoMovil ? t("cerrar") : t("abrir")}
        onClick={() => setAbiertoMovil((v) => !v)}
        className={cn(
          "fixed left-4 z-[42] flex h-14 w-14 items-center justify-center rounded-full ring-1 transition-[transform,background-color,color,box-shadow] duration-[250ms] active:scale-95 lg:hidden",
          "bottom-[calc(4rem+env(safe-area-inset-bottom)+0.75rem)]",
          abiertoMovil
            ? "bg-popover text-popover-foreground ring-transparent"
            : "bg-[var(--nav-bg)] text-white ring-white/15 shadow-[0_6px_24px_rgba(0,0,0,0.28)]"
        )}
      >
        <Calculator className="h-6 w-6" aria-hidden="true" />
        {marcados && !abiertoMovil && (
          <span className="absolute -right-1 -top-1 rounded bg-primary px-1.5 text-[10px] font-medium text-primary-foreground ring-2 ring-background">
            {cantidad}
          </span>
        )}
      </button>

      {abiertoMovil && (
        <>
          {/* Toque fuera: cierra el panel (queda debajo del dock y de «Más»). */}
          <div className="fixed inset-0 z-[41] lg:hidden" onClick={() => setAbiertoMovil(false)} aria-hidden="true" />
          <div
            role="status"
            aria-live="polite"
            className="fixed left-3 z-[42] flex w-[min(18rem,calc(100vw-1.5rem))] flex-col gap-3 overflow-y-auto rounded-3xl rounded-bl-none bg-popover p-4 pb-11 text-popover-foreground shadow-md lg:hidden bottom-[calc(4rem+env(safe-area-inset-bottom)+2.5rem)] max-h-[calc(100dvh-9.25rem-env(safe-area-inset-bottom))]"
          >
            <button
              type="button"
              onClick={() => setAbiertoMovil(false)}
              aria-label={t("cerrar")}
              className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-95"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            <Resumen totales={totales} cantidad={cantidad} marcados={marcados} mostrarCosto={mostrarCosto} vertical />
            {marcados && limpiar && (
              <SpecularActionButton tone="neutral" className="h-9 w-full text-xs" onClick={limpiar}>
                {t("limpiar")}
              </SpecularActionButton>
            )}
          </div>
        </>
      )}
    </>
  );
}

/** Los mismos datos en la barra de escritorio y en el panel del celular. */
function Resumen({
  totales,
  cantidad,
  marcados,
  mostrarCosto,
  vertical = false,
}: Pick<Props, "totales" | "cantidad" | "marcados" | "mostrarCosto"> & { vertical?: boolean }) {
  const t = useTranslations("products.totales");
  const { formatear } = useMoneda();
  const locale = useLocale();
  const nf = new Intl.NumberFormat(localeIntl(locale), { maximumFractionDigits: 2 });

  return (
    <>
      <div className={cn("min-w-0", vertical && "space-y-0.5")}>
        <p className="text-xs text-muted-foreground">
          {marcados ? t("marcados", { count: cantidad }) : t("filtrados", { count: cantidad })}
        </p>
        {totales.sinCosto > 0 && mostrarCosto && (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">{t("sinCosto", { count: totales.sinCosto })}</p>
        )}
      </div>

      <div className={cn("flex flex-wrap items-center gap-x-6 gap-y-1", vertical && "flex-col items-stretch gap-3")}>
        <div>
          <p className="text-xs text-muted-foreground">{t("valorVenta")}</p>
          <p className="text-base font-semibold tabular-nums">{formatear(totales.valorVenta)}</p>
        </div>
        {mostrarCosto && (
          <div>
            <p className="text-xs text-muted-foreground">{t("costoStock")}</p>
            <p className="text-base font-semibold tabular-nums">{formatear(totales.costoStock)}</p>
          </div>
        )}
        <div>
          <p className="text-xs text-muted-foreground">{t("enStock")}</p>
          <p className="text-base font-semibold tabular-nums">{nf.format(totales.unidades)}</p>
        </div>
      </div>
    </>
  );
}
