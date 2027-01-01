"use client";

import { useMoneda } from "@/hooks/use-moneda";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FlaskConical, Minus, Plus, Tag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import type { CartItem, SaleTotals } from "../types/pos.types";
import { cartLineKey } from "@/features/pos/stores/cart";
import { DescuentoTicketControl } from "./descuento-ticket-control";
import { DescuentoRenglonDialog } from "./descuento-renglon-dialog";
import { descuentoPropioDeRenglon } from "../descuento-ticket";
import { esFraccionable, formatearCantidad, normalizarCantidad } from "@/lib/unidades";
import {
  COLOR_ELIMINAR,
  FilaDeslizable,
  noArrastrar,
  usePistaDeslizar,
} from "@/components/ui/fila-deslizable";
import { useEsEscritorio } from "@/hooks/use-es-movil";
import { textoInsumos, type InsumoLinea } from "@/features/inventory/insumos";

/**
 * Cantidad de una linea: se toca para escribirla. Sirve para 0.750 kg y
 * tambien para 24 piezas sin pulsar "+" veinticuatro veces. Lo invalido se
 * descarta y vuelve el valor anterior.
 */
function CantidadEditable({
  item,
  onChange,
}: {
  item: CartItem;
  onChange: (cantidad: number) => void;
}) {
  const t = useTranslations("pos.cartLine");
  const [editando, setEditando] = useState<string | null>(null);
  const fraccionable = esFraccionable(item.unidad_medida);

  const aplicar = () => {
    if (editando === null) return;
    const n = normalizarCantidad(editando, item.unidad_medida);
    if (n !== null && n !== item.cantidad) onChange(n);
    setEditando(null);
  };

  if (editando !== null) {
    return (
      <input
        autoFocus
        inputMode={fraccionable ? "decimal" : "numeric"}
        value={editando}
        onChange={(e) => setEditando(e.target.value)}
        onBlur={aplicar}
        onKeyDown={(e) => {
          if (e.key === "Enter") aplicar();
          if (e.key === "Escape") setEditando(null);
        }}
        aria-label={t("quantityOf", { nombre: item.nombre })}
        className={`${fraccionable ? "w-16" : "w-10"} h-6 max-lg:h-10 rounded border border-input bg-background px-1 text-center text-xs max-lg:text-base font-mono`}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditando(String(item.cantidad))}
      title={t("tapToType")}
      className={`${fraccionable ? "min-w-16 px-1" : "w-6 max-lg:w-8"} h-6 max-lg:h-10 rounded text-center text-xs max-lg:text-[15px] max-lg:font-bold font-mono hover:bg-muted`}
    >
      {fraccionable ? formatearCantidad(item.cantidad, item.unidad_medida) : item.cantidad}
    </button>
  );
}

interface PosCartProps {
  items: CartItem[];
  totals: SaleTotals;
  itemCount: number;
  includeIva: boolean;
  // Reciben la CLAVE de línea (producto+variante), no el productId: dos tallas
  // del mismo producto son dos líneas distintas.
  onUpdateQuantity: (key: string, cantidad: number) => void;
  onRemove: (key: string) => void;
  onToggleIva: (checked: boolean) => void;
  /**
   * Premio de lealtad aplicado (migracion 115). Ya viene dentro de
   * `totals.descuento`: aqui se separa para que el descuento manual muestre
   * solo lo suyo.
   */
  premioLealtad?: { etiqueta: string; monto: number } | null;
  /** Insumos que usara un servicio del carrito (117); `null` si no lleva. */
  insumosDe?: (item: CartItem) => InsumoLinea[] | null;
  onEditarInsumos?: (item: CartItem) => void;
  /** Junto al título (p. ej. «Vaciar carrito»). */
  accionEncabezado?: React.ReactNode;
}

export function PosCart({
  items,
  totals,
  itemCount,
  includeIva,
  onUpdateQuantity,
  onRemove,
  onToggleIva,
  premioLealtad = null,
  insumosDe,
  onEditarInsumos,
  accionEncabezado,
}: PosCartProps) {
  const { formatear } = useMoneda();
  const t = useTranslations();
  // Celular y tablet (la hoja del carrito): cada linea es una pastilla que se
  // desliza a la izquierda para quitarla, el mismo gesto de Productos.
  const esEscritorio = useEsEscritorio();
  const { verPista, alAbrir } = usePistaDeslizar();
  // Renglon al que se le esta poniendo descuento (dialogo compartido).
  const [clavePorDescontar, setClavePorDescontar] = useState<string | null>(null);
  const itemPorDescontar =
    items.find((i) => cartLineKey(i.productId, i.varianteId) === clavePorDescontar) ?? null;

  return (
    // `overflow-visible` (la Card trae `overflow-hidden`): con overflow oculto
    // su alto minimo es 0 y, en pantallas bajas, el panel la aplastaba hasta
    // no ver ningun articulo. Asi su minimo es el de la lista (3 renglones) y
    // lo que se desplaza es el panel.
    <Card className="flex-1 flex flex-col min-h-0 overflow-hidden [--card-spacing:--spacing(2.5)]">
      <CardHeader className="shrink-0 pb-0">
        <CardTitle className="flex items-center justify-between text-sm font-medium">
          <span>{t("pos.cart")}</span>
          {/* `data-conteo-carrito`: salta cuando aterriza el vuelo al carrito. */}
          <span className="flex items-center gap-2">
            {accionEncabezado}
            {/* `data-conteo-carrito`: salta cuando aterriza el vuelo al carrito. */}
            <span data-conteo-carrito className="inline-block text-xs font-normal text-muted-foreground font-mono">
              {itemCount}
            </span>
          </span>
        </CardTitle>
      </CardHeader>

      <CardContent className="flex-1 flex flex-col min-h-0 overflow-y-auto pt-0">
        {items.length === 0 ? (
          <div className="flex-1 flex items-center justify-center">
            <p className="text-sm text-muted-foreground">
              {t("pos.emptyCart")}
            </p>
          </div>
        ) : (
          <div className="flex-1 min-h-24 overflow-y-auto overscroll-y-contain space-y-3" data-testid="lista-carrito">
            {items.map((item) => {
              const clave = cartLineKey(item.productId, item.varianteId);
              const insumos = insumosDe?.(item) ?? null;
              // Solo lo suyo: `item.descuento` ya trae tambien su parte del descuento del ticket.
              const descuentoPropio = descuentoPropioDeRenglon(item);
              const fila = (
                <>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">
                    {item.nombre}
                    {item.varianteLabel && (
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        {item.varianteLabel}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground font-mono">
                    {formatear(item.precioUnitario)} x {formatearCantidad(item.cantidad, item.unidad_medida)}
                  </p>
                  <div className="mt-0.5 flex items-center gap-1 text-[11px]" onPointerDown={noArrastrar}>
                    <button
                      type="button"
                      onClick={() => setClavePorDescontar(clave)}
                      className={
                        descuentoPropio > 0
                          ? "flex items-center gap-1 text-destructive hover:underline"
                          : "flex items-center gap-1 text-muted-foreground hover:text-foreground"
                      }
                    >
                      <Tag className="h-3 w-3 shrink-0" aria-hidden="true" />
                      {item.descuentoItem
                        ? item.descuentoItem.tipo === "porcentaje"
                          ? t("pos.lineDiscount.labelPct", { valor: Number(item.descuentoItem.valor.toFixed(2)) })
                          : item.descuentoItem.tipo === "precio"
                            ? t("pos.lineDiscount.labelPrice", { precio: formatear(item.descuentoItem.valor) })
                            : t("pos.lineDiscount.label")
                        : t("pos.lineDiscount.add")}
                    </button>
                    {item.descuentoItem && (
                      <button
                        type="button"
                        onClick={() => setClavePorDescontar(clave)}
                        className="font-mono text-destructive"
                      >
                        -{formatear(descuentoPropio)}
                      </button>
                    )}
                  </div>
                  {insumos && (
                    <button
                      type="button"
                      onPointerDown={noArrastrar}
                      onClick={() => onEditarInsumos?.(item)}
                      disabled={!onEditarInsumos}
                      title={t("pos.cartLine.adjustSupplies")}
                      className="mt-0.5 flex max-w-full items-center gap-1 text-left text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      <FlaskConical className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {item.insumos ? t("pos.cartLine.adjusted") : t("pos.cartLine.uses")}
                        {textoInsumos(insumos)}
                      </span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1 max-lg:gap-0.5 max-lg:rounded-xl max-lg:bg-background max-lg:p-0.5" onPointerDown={noArrastrar}>
                  {/* Por medida (kg, m…) no hay ±1: 0.750 kg + 1 no es lo que
                      se quiere. Se toca la cantidad y se escribe. */}
                  {!esFraccionable(item.unidad_medida) && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground hover:text-foreground max-lg:h-10 max-lg:w-10 max-lg:rounded-lg max-lg:bg-muted max-lg:text-foreground"
                      onClick={() =>
                        onUpdateQuantity(cartLineKey(item.productId, item.varianteId), item.cantidad - 1)
                      }
                    >
                      <Minus className="h-3 w-3 max-lg:h-4 max-lg:w-4" />
                    </Button>
                  )}
                  <CantidadEditable
                    item={item}
                    onChange={(n) => onUpdateQuantity(cartLineKey(item.productId, item.varianteId), n)}
                  />
                  {!esFraccionable(item.unidad_medida) && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground hover:text-foreground max-lg:h-10 max-lg:w-10 max-lg:rounded-lg max-lg:bg-muted max-lg:text-foreground"
                      onClick={() =>
                        onUpdateQuantity(cartLineKey(item.productId, item.varianteId), item.cantidad + 1)
                      }
                    >
                      <Plus className="h-3 w-3 max-lg:h-4 max-lg:w-4" />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 text-muted-foreground hover:text-destructive max-lg:hidden"
                    onClick={() => onRemove(cartLineKey(item.productId, item.varianteId))}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
                </>
              );
              if (!esEscritorio) {
                return (
                  <FilaDeslizable
                    key={clave}
                    label={item.nombre}
                    alto={insumos ? 100 : 84}
                    onOpenChange={alAbrir}
                    acciones={[
                      {
                        id: "quitar",
                        etiqueta: t("pos.cartLine.remove"),
                        color: COLOR_ELIMINAR,
                        icono: <Trash2 size={18} strokeWidth={2} />,
                        alElegir: () => onRemove(clave),
                      },
                    ]}
                  >
                    {fila}
                  </FilaDeslizable>
                );
              }
              return (
                // `data-linea-carrito`: aqui aterriza el vuelo del producto
                // tocado (`vuelo-al-carrito.ts`) y destella.
                <div
                  key={clave}
                  data-linea-carrito={clave}
                  className="flex items-center justify-between gap-2 rounded-md py-1 animate-fade-in-up"
                >
                  {fila}
                </div>
              );
            })}
            {!esEscritorio && verPista && (
              <p className="text-center text-xs text-muted-foreground">
                {t("pos.cartLine.swipeHint")}
              </p>
            )}
          </div>
        )}

        {items.length > 0 && (
          <div className="mt-1.5 shrink-0 space-y-1">
            <Separator className="my-0.5" />
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">{t("pos.subtotal")}</span>
              <span className="font-mono">{formatear(totals.subtotal)}</span>
            </div>
            {premioLealtad && premioLealtad.monto > 0 && (
              <div className="flex justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                <span className="truncate">{premioLealtad.etiqueta}</span>
                <span className="shrink-0 font-mono">-{formatear(premioLealtad.monto)}</span>
              </div>
            )}
            {/* Descuento manual a toda la compra (% o monto fijo) e IVA, en una sola fila. */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <DescuentoTicketControl
                  subtotal={totals.subtotal}
                  monto={
                    Math.round(
                      (totals.descuento -
                        (premioLealtad?.monto ?? 0) -
                        items.reduce((s, i) => s + descuentoPropioDeRenglon(i), 0)) *
                        100
                    ) / 100
                  }
                />
              </div>
            <div className="flex shrink-0 items-center gap-2 pt-0.5 text-xs">
              <label className="flex items-center gap-1.5 text-muted-foreground cursor-pointer select-none">
                <Checkbox
                  checked={includeIva}
                  onCheckedChange={(checked) => onToggleIva(checked === true)}
                />
                {t("pos.includeIva")}
              </label>
              {includeIva && (
                <span className="font-mono">{formatear(totals.impuesto)}</span>
              )}
            </div>
            </div>
            <Separator className="my-0.5" />
            <div className="flex items-baseline justify-between" data-testid="total-carrito">
              <span className="text-sm font-medium">{t("pos.total")}</span>
              <span className="font-mono text-xl font-semibold">{formatear(totals.total)}</span>
            </div>
          </div>
        )}
      </CardContent>
      <DescuentoRenglonDialog
        item={itemPorDescontar}
        open={itemPorDescontar !== null}
        onOpenChange={(o) => {
          if (!o) setClavePorDescontar(null);
        }}
      />
    </Card>
  );
}