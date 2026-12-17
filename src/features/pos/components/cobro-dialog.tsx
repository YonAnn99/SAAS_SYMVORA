"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SpecularActionButton } from "@/components/ui/specular-action-button";
import { DeslizarParaConfirmar } from "@/components/ui/deslizar-para-confirmar";
import { useMoneda } from "@/hooks/use-moneda";
import { cn } from "@/lib/utils";
import { Split } from "lucide-react";
import { CLASE_METODO, PaymentMethodPicker, type PaymentMethodOption } from "./payment-method-picker";
import {
  PagosDivididosPanel,
  SelectorTipoTarjeta,
  type PagosDivididosProps,
} from "./pagos-divididos-panel";
import { montosRapidos } from "../montos-rapidos";
import type { MotivoBloqueo } from "../venta-bloqueada";
import { CLAVE_BLOQUEO } from "./clave-bloqueo";

interface CobroDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  total: number;
  itemCount?: number;
  /** Acciones extra del cobro (p. ej. «Guardar pedido»), bajo el deslizador. */
  accionesExtra?: ReactNode;

  paymentMethods: PaymentMethodOption[];
  selectedPayment: string;
  onSelectPayment: (key: string) => void;
  mpReady: boolean | null;
  tarjetaLista: boolean | null;

  isEfectivo: boolean;
  montoRecibido: string;
  onMontoRecibidoChange: (value: string) => void;
  cambio: number | null;

  pagosDivididos?: PagosDivididosProps;

  /** Cobro de un pedido (185): plazo del pago diferido, si hay crédito y el negocio tiene plazos. */
  plazos?: { id: string; nombre: string; dias: number }[];
  mostrarPlazo?: boolean;
  plazoId?: string | null;
  onPlazo?: (id: string | null) => void;

  processingSale: boolean;
  motivoBloqueo: MotivoBloqueo | null;
  /** Registra la venta: se resuelve si quedó y se rechaza si no. */
  onCobrar: () => Promise<void>;
  onVentaConfirmada: (origen: DOMRect | null) => void;
  /** Sube con cada venta cobrada: reinicia el deslizador. */
  ventasCobradas: number;
}

/**
 * Ventana de cobro: solo lo del pago (método, tarjeta débito/crédito, cobro
 * dividido, efectivo y cambio) y la confirmación. El carrito queda atrás con su
 * Total y «Cobrar» siempre a la vista; cerrar esta ventana no pierde nada.
 * Se confirma deslizando (como antes), con «Esc» se cierra.
 */
/** Plazo del pago diferido de un pedido cobrado en el POS (185). Opcional: sin plazo es un fiado normal. */
function SelectorPlazo({
  plazos,
  plazoId,
  onPlazo,
}: {
  plazos: { id: string; nombre: string; dias: number }[];
  plazoId: string | null;
  onPlazo?: (id: string | null) => void;
}) {
  const t = useTranslations("pos.pedido.charge");
  return (
    <div className="mt-2 space-y-1">
      <label htmlFor="cobro-plazo" className="text-xs font-medium text-muted-foreground">
        {t("plazoLabel")}
      </label>
      <select
        id="cobro-plazo"
        value={plazoId ?? ""}
        onChange={(e) => onPlazo?.(e.target.value || null)}
        className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
      >
        <option value="">{t("plazoNone")}</option>
        {plazos.map((p) => (
          <option key={p.id} value={p.id}>
            {`${p.nombre} · ${p.dias} días`}
          </option>
        ))}
      </select>
    </div>
  );
}

export function CobroDialog({
  open,
  onOpenChange,
  total: totalNum,
  itemCount = 0,
  accionesExtra,
  paymentMethods,
  selectedPayment,
  onSelectPayment,
  mpReady,
  tarjetaLista,
  isEfectivo,
  montoRecibido,
  onMontoRecibidoChange,
  cambio,
  pagosDivididos,
  plazos = [],
  mostrarPlazo = false,
  plazoId = null,
  onPlazo,
  processingSale,
  motivoBloqueo,
  onCobrar,
  onVentaConfirmada,
  ventasCobradas,
}: CobroDialogProps) {
  const { formatear, entero, moneda } = useMoneda();
  const t = useTranslations();
  const dividido = Boolean(pagosDivididos?.activo);
  const total = formatear(totalNum);
  const bloqueoDeslizador =
    motivoBloqueo === "procesando" && processingSale ? null : motivoBloqueo;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg" data-testid="cobro-dialog">
        <DialogHeader>
          <DialogTitle className="text-lg">{t("pos.checkout.dialogTitle")}</DialogTitle>
          <DialogDescription className="sr-only">{t("pos.checkout.totalToPay")}</DialogDescription>
        </DialogHeader>
        <div className="border-t pt-3">
          <p className="text-sm text-muted-foreground">{t("pos.checkout.totalToPay")}</p>
          <div className="mt-1 flex items-center gap-2">
            <span className="font-mono text-3xl font-bold tracking-tight">{total}</span>
            <span className="rounded-md border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              {moneda}
            </span>
            {itemCount > 0 && (
              <span className="ml-auto text-sm text-muted-foreground">
                {t("pos.msg.itemCount", { count: itemCount })}
              </span>
            )}
          </div>
        </div>

        {dividido && pagosDivididos ? (
          <div>
            <PagosDivididosPanel
              lineas={pagosDivididos.lineas}
              onLineas={pagosDivididos.onLineas}
              resumen={pagosDivididos.resumen}
              permiteCredito={pagosDivididos.permiteCredito}
              total={pagosDivididos.total}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-1 h-8 w-full text-xs text-muted-foreground"
              onClick={() => pagosDivididos.onActivar(false)}
            >
              {t("pos.split.back")}
            </Button>
            {mostrarPlazo && <SelectorPlazo plazos={plazos} plazoId={plazoId} onPlazo={onPlazo} />}
          </div>
        ) : (
          <div>
            <PaymentMethodPicker
              methods={paymentMethods}
              selectedPayment={selectedPayment}
              onSelect={onSelectPayment}
              mpReady={mpReady}
              tarjetaLista={tarjetaLista}
              extra={
                pagosDivididos?.disponible && totalNum > 0 && selectedPayment !== "TARJETA_TERMINAL" ? (
                  <SpecularActionButton
                    tone="neutral"
                    onClick={() => pagosDivididos.onActivar(true)}
                    className={CLASE_METODO}
                  >
                    <Split className="h-5 w-5 shrink-0" />
                    <span className="truncate">{t("pos.split.button")}</span>
                  </SpecularActionButton>
                ) : null
              }
            />

            {mostrarPlazo && <SelectorPlazo plazos={plazos} plazoId={plazoId} onPlazo={onPlazo} />}

            {selectedPayment === "TARJETA" && pagosDivididos && (
              <SelectorTipoTarjeta
                tipo={pagosDivididos.tarjetaTipo}
                onTipo={pagosDivididos.onTarjetaTipo}
              />
            )}

            {isEfectivo && (
              <div className="mt-2 space-y-1.5">
                <label className="text-xs text-muted-foreground">{t("pos.amountReceived")}</label>
                {/* Montos rápidos: un toque en vez de teclear el billete. */}
                {totalNum > 0 && (
                  <div className="flex gap-1.5">
                    {[
                      { etiqueta: t("pos.checkout.exact"), monto: totalNum },
                      ...montosRapidos(totalNum, 3, moneda).map((m) => ({ etiqueta: entero(m), monto: m })),
                    ].map(({ etiqueta, monto }) => {
                      const elegido = Number(montoRecibido) === Number(monto.toFixed(2));
                      return (
                        <button
                          key={etiqueta}
                          type="button"
                          onClick={() => onMontoRecibidoChange(monto.toFixed(2))}
                          aria-pressed={elegido}
                          className={cn(
                            "h-9 flex-1 rounded-full border font-mono text-xs font-semibold transition-colors max-lg:h-11 max-lg:text-sm",
                            elegido
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-input bg-transparent text-foreground hover:bg-muted"
                          )}
                        >
                          {etiqueta}
                        </button>
                      );
                    })}
                  </div>
                )}
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  placeholder={formatear(0)}
                  value={montoRecibido}
                  onChange={(e) => onMontoRecibidoChange(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm max-lg:h-11 max-lg:rounded-xl max-lg:text-base shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
                {cambio != null && (
                  <div className="flex justify-between text-xs font-medium">
                    <span className="text-muted-foreground">{t("pos.change")}</span>
                    <span className="font-mono">{formatear(Math.max(0, cambio))}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Se cobra deslizando: deslizar hasta el final es la confirmación. Con la
            terminal de Mercado Pago, un botón: iniciar el cobro no es la venta
            terminada (la confirma la terminal en su propia ventana). */}
        <div>
          {selectedPayment === "TARJETA_TERMINAL" ? (
            <SpecularActionButton
              tone="money"
              className="w-full h-11 active:scale-[0.98] transition-transform max-lg:h-14 max-lg:rounded-2xl max-lg:text-base"
              disabled={motivoBloqueo !== null}
              onClick={() => void onCobrar().catch(() => {})}
            >
              {processingSale ? t("common.loading") : t("pos.checkout.chargeTerminal", { total })}
            </SpecularActionButton>
          ) : (
            <DeslizarParaConfirmar
              key={ventasCobradas}
              label={
                bloqueoDeslizador
                  ? t(`pos.checkout.blocked.${CLAVE_BLOQUEO[bloqueoDeslizador]}`)
                  : t("pos.checkout.slideToCharge", { total })
              }
              doneLabel={t("pos.checkout.saleDone")}
              errorLabel={t("pos.checkout.notCompleted")}
              successColor="#22c55e"
              disabled={bloqueoDeslizador !== null}
              onConfirm={onCobrar}
              onDone={onVentaConfirmada}
            />
          )}
        </div>
        {accionesExtra && <div>{accionesExtra}</div>}
      </DialogContent>
    </Dialog>
  );
}
