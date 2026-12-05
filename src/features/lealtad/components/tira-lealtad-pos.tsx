"use client";

import { useMoneda } from "@/hooks/use-moneda";

import { useTranslations } from "next-intl";

import { Gift, Stamp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { progreso } from "../lealtad";
import type { EstadoDinamicas, TarjetaConCliente } from "../lealtad-service";
import type { ProgramaLealtad } from "../types";

/**
 * Tarjeta de lealtad adjunta a la venta, bajo el selector de cliente del POS:
 * sellos con barra y, si ya completo, el boton para canjear el premio.
 */
export function TiraLealtadPos({
  tarjeta,
  programa,
  canjear,
  onCanjear,
  onQuitar,
  conTerminal,
  faltaProducto,
  onAgregarProductoPremio,
  totalVenta,
  dinamicas,
  canjearPuntos,
  onCanjearPuntos,
  onEntregarCumple,
  prestada,
  onPrestada,
  usarCupon,
  onUsarCupon,
}: {
  tarjeta: TarjetaConCliente;
  programa: ProgramaLealtad;
  canjear: boolean;
  onCanjear: (canjear: boolean) => void;
  onQuitar: () => void;
  /** Cobro con «Tarjeta (terminal)»: la lealtad no aplica (se confirma sin sesion). */
  conTerminal: boolean;
  /** Premio de producto que no esta en el carrito. */
  faltaProducto: boolean;
  onAgregarProductoPremio?: () => void;
  /** Total de esta venta (con IVA y descuentos), para decir si alcanza la compra minima. */
  totalVenta: number;
  /** Plan Armada: nivel y puntos de la tarjeta (migracion 153). Null en los demas negocios. */
  dinamicas?: EstadoDinamicas | null;
  canjearPuntos?: number;
  onCanjearPuntos?: (puntos: number) => void;
  onEntregarCumple?: () => Promise<void> | void;
  prestada?: boolean;
  onPrestada?: (v: boolean) => void;
  usarCupon?: boolean;
  onUsarCupon?: (v: boolean) => void;
}) {
  const { formatear } = useMoneda();
  const t = useTranslations("customers.loyalty.pos");
  const p = progreso(tarjeta.sellos, programa.sellos_meta);
  const tienePremio = p.premiosDisponibles > 0;
  // Misma regla que el servidor: el TOTAL de la venta contra la compra minima.
  const minima = Number(programa.compra_minima) || 0;
  const faltaParaSello = Math.round((minima - totalVenta) * 100) / 100;

  return (
    <div className="mb-3 rounded-lg border border-border bg-muted/40 px-3 py-2">
      <div className="flex items-center gap-2">
        <Stamp className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium">{t("stripTitle", { nombre: tarjeta.cliente?.nombre ?? t("customerFallback") })}</span>
            <span className="shrink-0 font-mono">
              {tarjeta.sellos}/{programa.sellos_meta}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${p.pct}%` }} />
          </div>
        </div>
        <button
          type="button"
          onClick={onQuitar}
          className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
          aria-label={t("removeCardAria")}
          title={t("removeCard")}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {conTerminal ? (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          {t("noTerminal")}
        </p>
      ) : tienePremio ? (
        <div className="mt-2 flex items-center gap-2">
          <Gift className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <p className="min-w-0 flex-1 truncate text-xs">
            {canjear ? t("rewardApplied") : t("hasReward")}{" "}
            <span className="font-medium">{programa.premio_descripcion}</span>
          </p>
          {canjear ? (
            <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => onCanjear(false)}>
              {t("remove")}
            </Button>
          ) : faltaProducto && onAgregarProductoPremio ? (
            <Button type="button" size="sm" className="h-6 px-2 text-xs" onClick={onAgregarProductoPremio}>
              {t("addAndApply")}
            </Button>
          ) : (
            <Button type="button" size="sm" className="h-6 px-2 text-xs" onClick={() => onCanjear(true)}>
              {t("apply")}
            </Button>
          )}
        </div>
      ) : (
        minima > 0 && faltaParaSello > 0 ? (
          <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400">
            {t("missingForStamp", { falta: formatear(faltaParaSello), minima: formatear(minima) })}
          </p>
        ) : (
          <p className="mt-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
            {t("addsStamp")}
          </p>
        )
      )}
      {dinamicas ? (
        <div className="mt-2 space-y-1 border-t border-border pt-2 text-[11px]">
          {dinamicas.promo_texto ? <p className="text-amber-700 dark:text-amber-400">{t("dinamicas.promo", { texto: dinamicas.promo_texto })}</p> : null}
          {dinamicas.compartida_activa && dinamicas.permite_compartida && onPrestada ? (
            <div className="flex items-center justify-between gap-2">
              <p className="min-w-0 flex-1">{t("dinamicas.compartida")}</p>
              <Button type="button" variant={prestada ? "default" : "outline"} size="sm" className="h-6 px-2 text-xs" onClick={() => onPrestada(!prestada)}>
                {prestada ? t("dinamicas.quitarCompartida") : t("dinamicas.usarCompartida")}
              </Button>
            </div>
          ) : null}
          {dinamicas.cupon_disponible && onUsarCupon ? (
            <div className="flex items-center justify-between gap-2">
              <p className="min-w-0 flex-1">{t("dinamicas.cupon", { pct: dinamicas.reactivacion_pct })}</p>
              <Button type="button" variant={usarCupon ? "default" : "outline"} size="sm" className="h-6 px-2 text-xs" onClick={() => onUsarCupon(!usarCupon)}>
                {usarCupon ? t("dinamicas.quitarCupon") : t("dinamicas.usarCupon")}
              </Button>
            </div>
          ) : null}
          {dinamicas.cumple_disponible && onEntregarCumple ? (
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1">{t("dinamicas.cumple")}</p>
              <Button type="button" size="sm" className="h-6 px-2 text-xs" onClick={() => void onEntregarCumple()}>
                {t("dinamicas.entregarCumple")}
              </Button>
            </div>
          ) : null}
          <p>
            {dinamicas.regla_vip
              ? t("dinamicas.vip", { regla: dinamicas.regla_vip })
              : dinamicas.nivel
                ? t("dinamicas.nivel", { nombre: dinamicas.nivel.nombre, pct: dinamicas.nivel.descuento_pct })
                : t("dinamicas.sinNivel")}
          </p>
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate">
              {t("dinamicas.puntos", {
                nombre: dinamicas.nombre_puntos,
                puntos: dinamicas.puntos,
                pesos: formatear(Math.floor(dinamicas.puntos / Math.max(1, dinamicas.puntos_para_un_peso ?? 1))),
              })}
            </p>
            {dinamicas.puntos > 0 && onCanjearPuntos ? (
              canjearPuntos && canjearPuntos > 0 ? (
                <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => onCanjearPuntos(0)}>
                  {t("dinamicas.quitarCanje")}
                </Button>
              ) : (
                <Button type="button" size="sm" className="h-6 px-2 text-xs" onClick={() => onCanjearPuntos(dinamicas.puntos)}>
                  {t("dinamicas.canjear")}
                </Button>
              )
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
