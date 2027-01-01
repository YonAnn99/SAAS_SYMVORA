"use client";

import { useMoneda } from "@/hooks/use-moneda";

/**
 * La línea "Descuento" del carrito: agregar, ver y quitar un descuento manual
 * a toda la compra, en porcentaje o en monto fijo.
 *
 * Lee y escribe el store directamente (como `usePosCart`, único consumidor
 * del carrito): así no hay que pasar el descuento por la página y el panel de
 * cobro. El reparto entre renglones lo hace `usePosCart`.
 */

import { useTranslations } from "next-intl";
import { useState } from "react";
import { BadgePercent, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { usePermissions } from "@/hooks/use-permissions";
import { useCartStore } from "../stores/cart";
import { SelectorTipoDescuento } from "./selector-tipo-descuento";
import {
  TOPE_DESCUENTO_CAJERO_PCT,
  errorDescuentoTicketConRenglones,
  netoTrasRenglones,
  type TipoDescuento,
} from "../descuento-ticket";

export function DescuentoTicketControl({
  monto,
}: {
  /** Subtotal antes del descuento y del IVA (ya no se usa: el tope sale del carrito). */
  subtotal?: number;
  /** Lo que se está descontando ahora, ya repartido. */
  monto: number;
}) {
  const { simbolo, formatear } = useMoneda();
  const t = useTranslations("pos.discount");
  const descuento = useCartStore((s) => s.descuentoTicket);
  const setDescuento = useCartStore((s) => s.setDescuentoTicket);
  const { can } = usePermissions();
  // Dueño y administradores sin límite; el cajero hasta el 10 %. El servidor
  // lo vuelve a validar: esto solo decide qué se deja escribir.
  const tope = can("sales.discount_unlimited") ? null : TOPE_DESCUENTO_CAJERO_PCT;

  const [abierto, setAbierto] = useState(false);
  const [tipo, setTipo] = useState<TipoDescuento | "total">("porcentaje");
  const [valor, setValor] = useState("");

  const aplicar = () => {
    const items = useCartStore.getState().items;
    const escrito = parseFloat(valor) || 0;
    // «Total a pagar»: se escribe lo que se quiere cobrar y se guarda la diferencia como un monto
    // de todo el ticket (no se reparte a la vista entre los productos).
    const neto = netoTrasRenglones(items);
    if (tipo === "total" && !(escrito < neto)) {
      toast.error(t("errors.solo-bajar"));
      return;
    }
    const propuesto: { tipo: TipoDescuento; valor: number } =
      tipo === "total"
        ? { tipo: "monto", valor: Math.round((neto - escrito) * 100) / 100 }
        : { tipo, valor: escrito };
    const error = errorDescuentoTicketConRenglones({
      items,
      propuesto,
      topePct: tope,
    });
    if (error) {
      toast.error(
        error.codigo === "tope" ? t("errors.tope", { tope: error.topePct }) : t(`errors.${error.codigo}`)
      );
      return;
    }
    setDescuento(propuesto);
    setAbierto(false);
    setValor("");
  };

  if (descuento && monto > 0) {
    return (
      <div className="flex items-center justify-between text-xs text-destructive">
        <span className="flex items-center gap-1">
          <BadgePercent className="h-3.5 w-3.5" />
          {descuento.tipo === "porcentaje"
            ? t("labelPct", { valor: Number(descuento.valor.toFixed(2)) })
            : t("label")}
          <button
            type="button"
            onClick={() => setDescuento(null)}
            aria-label={t("remove")}
            title={t("remove")}
            className="ml-0.5 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
        <span className="font-mono">-{formatear(monto)}</span>
      </div>
    );
  }

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          />
        }
      >
        <BadgePercent className="h-3.5 w-3.5" />
        {t("add")}
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 space-y-3 p-3">
        <p className="text-sm font-medium">{t("title")}</p>
        {/* % o $: el mismo selector que el descuento de un producto. */}
        <SelectorTipoDescuento
          tipo={tipo}
          onChange={setTipo}
          opciones={[
            { tipo: "porcentaje", etiqueta: t("percent") },
            { tipo: "monto", etiqueta: t("fixed", { simbolo }) },
            { tipo: "total", etiqueta: t("totalToPay", { simbolo }) },
          ]}
        />
        <div className="relative">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
            {tipo === "porcentaje" ? "%" : simbolo}
          </span>
          <Input
            autoFocus
            type="number"
            inputMode="decimal"
            min="0"
            step={tipo === "porcentaje" ? "1" : "0.01"}
            placeholder={tipo === "porcentaje" ? "10" : tipo === "total" ? "80.00" : "50.00"}
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && aplicar()}
            className="h-8 pl-7 font-mono text-sm [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
        </div>
        {tope !== null && (
          <p className="text-[11px] text-muted-foreground">
            {t("max", { tope })}
          </p>
        )}
        <Button size="sm" className="h-8 w-full" onClick={aplicar}>
          {t("apply")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
