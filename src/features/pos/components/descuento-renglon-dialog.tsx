"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMoneda } from "@/hooks/use-moneda";
import { usePermissions } from "@/hooks/use-permissions";
import { cartLineKey, useCartStore } from "../stores/cart";
import {
  TOPE_DESCUENTO_CAJERO_PCT,
  errorDescuentoRenglon,
  montoDescuento,
  topeMontoRenglon,
  type DescuentoTicket,
} from "../descuento-ticket";
import type { CartItem } from "../types/pos.types";

/**
 * "Agregar descuento" de UN producto del carrito: monto ($) o porcentaje (%),
 * sobre el importe del renglon (precio × cantidad). Los dos campos van
 * sincronizados: se escribe uno y el otro muestra su equivalente. Vale el que se
 * tecleo ultimo (queda como intencion: un 10 % sigue siendo 10 % si cambia la
 * cantidad).
 *
 * Como `DescuentoTicketControl`, lee y escribe el store directamente. El tope del
 * cajero se valida contra la SUMA de todos los descuentos del ticket, igual que
 * el servidor (migracion 094): este dialogo solo decide que se deja aplicar.
 */

const redondear = (n: number) => Math.round(n * 100) / 100;
const texto = (n: number) => (n > 0 ? String(redondear(n)) : "");

export function DescuentoRenglonDialog({
  item,
  open,
  onOpenChange,
}: {
  /** Renglon al que se le pone el descuento (`null` mientras esta cerrado). */
  item: CartItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { simbolo, formatear } = useMoneda();
  const t = useTranslations("pos.lineDiscount");
  const { can } = usePermissions();
  const tope = can("sales.discount_unlimited") ? null : TOPE_DESCUENTO_CAJERO_PCT;
  const montoRef = useRef<HTMLInputElement>(null);

  const importe = item ? redondear(item.precioUnitario * item.cantidad) : 0;
  const actual = item?.descuentoItem ?? null;

  const [monto, setMonto] = useState("");
  const [pct, setPct] = useState("");
  const [ultimo, setUltimo] = useState<"monto" | "pct" | null>(null);

  // Cada apertura parte del descuento que ya tiene el renglon (o vacia) y deja
  // el foco en el campo de monto. Diferido: setState sincrono en el efecto lo
  // marca el linter de React.
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      if (actual?.tipo === "porcentaje") {
        setPct(texto(actual.valor));
        setMonto(texto(montoDescuento(importe, actual)));
        setUltimo("pct");
      } else if (actual) {
        setMonto(texto(actual.valor));
        setPct(texto(importe > 0 ? (actual.valor / importe) * 100 : 0));
        setUltimo("monto");
      } else {
        setMonto("");
        setPct("");
        setUltimo(null);
      }
      montoRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(id);
    // `actual` e `importe` salen del renglon abierto: solo importa al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item?.productId, item?.varianteId]);

  const cambiarMonto = (v: string) => {
    // El monto no pasa del importe del renglón: así el % nunca supera 100.
    const n = parseFloat(v);
    const topado = Number.isNaN(n) ? n : topeMontoRenglon(n, importe);
    setMonto(Number.isNaN(n) || topado === n ? v : texto(topado));
    setUltimo("monto");
    setPct(topado > 0 && importe > 0 ? texto((topado / importe) * 100) : "");
  };

  const cambiarPct = (v: string) => {
    setPct(v);
    setUltimo("pct");
    const n = parseFloat(v);
    setMonto(n > 0 ? texto((importe * Math.min(n, 100)) / 100) : "");
  };

  const valor = ultimo === "pct" ? parseFloat(pct) : ultimo === "monto" ? parseFloat(monto) : 0;
  const aplicable = ultimo !== null && valor > 0;

  const aplicar = () => {
    if (!item || ultimo === null) return;
    const propuesto: DescuentoTicket = {
      tipo: ultimo === "pct" ? "porcentaje" : "monto",
      valor: valor || 0,
    };
    const { items, descuentoTicket } = useCartStore.getState();
    const clave = cartLineKey(item.productId, item.varianteId);
    const indice = items.findIndex((i) => cartLineKey(i.productId, i.varianteId) === clave);
    const error = errorDescuentoRenglon({ items, indice, propuesto, descuentoTicket, topePct: tope });
    if (error) {
      toast.error(error.codigo === "tope" ? t("errors.tope", { tope: error.topePct }) : t(`errors.${error.codigo}`));
      return;
    }
    useCartStore.getState().setDescuentoRenglon(clave, propuesto);
    onOpenChange(false);
  };

  const quitar = () => {
    if (!item) return;
    useCartStore.getState().setDescuentoRenglon(cartLineKey(item.productId, item.varianteId), null);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title", { importe: formatear(importe) })}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (aplicable) aplicar();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1.5 text-xs text-muted-foreground">
              {t("amount")}
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm">{simbolo}</span>
                <Input
                  ref={montoRef}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  max={importe}
                  placeholder="0.00"
                  value={monto}
                  onChange={(e) => cambiarMonto(e.target.value)}
                  className="h-11 pl-7 font-mono text-base text-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
              </div>
            </label>
            <label className="space-y-1.5 text-xs text-muted-foreground">
              {t("percent")}
              <div className="relative">
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm">%</span>
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="100"
                  step="any"
                  placeholder="0"
                  value={pct}
                  onChange={(e) => cambiarPct(e.target.value)}
                  className="h-11 pr-7 font-mono text-base text-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
              </div>
            </label>
          </div>
          {tope !== null && <p className="text-[11px] text-muted-foreground">{t("max", { tope })}</p>}
          <DialogFooter className="gap-2 sm:justify-between">
            {actual ? (
              <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={quitar}>
                {t("remove")}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                {t("cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={!aplicable}>
                {t("apply")}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
