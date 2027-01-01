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
  type DescuentoRenglon,
} from "../descuento-ticket";
import { SelectorTipoDescuento } from "./selector-tipo-descuento";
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
  const campoRef = useRef<HTMLInputElement>(null);

  const importe = item ? redondear(item.precioUnitario * item.cantidad) : 0;
  const actual = item?.descuentoItem ?? null;

  // Un solo valor y el tipo elegido (% o $), como en el descuento de toda la cuenta.
  const [tipo, setTipo] = useState<DescuentoRenglon["tipo"]>("porcentaje");
  const [valor, setValor] = useState("");

  // Cada apertura parte del descuento que ya tiene el renglon (o vacia) y deja
  // el foco en el campo. Diferido: setState sincrono en el efecto lo marca el
  // linter de React.
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      setTipo(actual?.tipo ?? "porcentaje");
      setValor(actual ? texto(actual.valor) : "");
      campoRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(id);
    // `actual` sale del renglon abierto: solo importa al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item?.productId, item?.varianteId]);

  const numero = parseFloat(valor);
  const valido = numero > 0;
  const precioActual = item?.precioUnitario ?? 0;
  const cantidad = item?.cantidad ?? 0;
  // Lo que se descuenta en pesos, para la equivalencia y para convertir entre tipos.
  const pesosDe = (t: DescuentoRenglon["tipo"], v: number) =>
    t === "precio"
      ? topeMontoRenglon((precioActual - v) * cantidad, importe)
      : t === "monto"
        ? topeMontoRenglon(v, importe)
        : montoDescuento(importe, { tipo: "porcentaje", valor: v });
  const pesos = valido ? pesosDe(tipo, numero) : 0;
  const pctEquivalente = importe > 0 ? (pesos / importe) * 100 : 0;
  // Equivalencia: «Equivale a $20.00» (%), «= 10 %» (monto) o «Descuento de $12.00 (13 %)» (precio).
  const equivalencia = !valido
    ? null
    : tipo === "porcentaje"
      ? t("equals", { valor: formatear(pesos) })
      : tipo === "monto"
        ? t("equals", { valor: `${texto(pctEquivalente)} %` })
        : t("equalsPrice", { monto: formatear(pesos), pct: texto(pctEquivalente) });

  const cambiarTipo = (nuevo: DescuentoRenglon["tipo"]) => {
    if (nuevo === tipo) return;
    // Se convierte lo escrito (10 % ↔ $40 ↔ precio $360 sobre $400) para no perderlo.
    if (valido && importe > 0 && cantidad > 0) {
      setValor(
        nuevo === "monto"
          ? texto(pesos)
          : nuevo === "porcentaje"
            ? texto(pctEquivalente)
            : texto(Math.max(precioActual - pesos / cantidad, 0))
      );
    }
    setTipo(nuevo);
  };

  const cambiarValor = (v: string) => {
    const n = parseFloat(v);
    // El monto no pasa del importe del renglón y el % no pasa de 100.
    if (!Number.isNaN(n) && tipo === "monto" && n > importe) setValor(texto(importe));
    else if (!Number.isNaN(n) && tipo === "precio" && n < 0) setValor("");
    else if (!Number.isNaN(n) && tipo === "porcentaje" && n > 100) setValor("100");
    else setValor(v);
  };

  const aplicable = valido;

  const aplicar = () => {
    if (!item || !aplicable) return;
    const propuesto: DescuentoRenglon = { tipo, valor: numero };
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
          <SelectorTipoDescuento
            tipo={tipo}
            onChange={cambiarTipo}
            opciones={[
              { tipo: "porcentaje", etiqueta: t("percent") },
              { tipo: "monto", etiqueta: t("fixed", { simbolo }) },
              { tipo: "precio", etiqueta: t("unitPrice", { simbolo }) },
            ]}
          />
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
              {tipo === "porcentaje" ? "%" : simbolo}
            </span>
            <Input
              ref={campoRef}
              type="number"
              inputMode="decimal"
              min="0"
              step={tipo === "porcentaje" ? "any" : "0.01"}
              max={tipo === "porcentaje" ? 100 : tipo === "precio" ? precioActual : importe}
              placeholder={tipo === "porcentaje" ? "10" : tipo === "precio" ? String(precioActual) : "0.00"}
              value={valor}
              onChange={(e) => cambiarValor(e.target.value)}
              className="h-11 pl-8 font-mono text-base text-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
          </div>
          {equivalencia && <p className="text-xs text-muted-foreground">{equivalencia}</p>}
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
