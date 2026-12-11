"use client";

import { useMoneda } from "@/hooks/use-moneda";

import { useEffect, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { SpecularActionButton } from "@/components/ui/specular-action-button";
import { CustomerSelector } from "@/features/customers/components/customer-selector";
import { PosCart } from "./pos-cart";
import { cn } from "@/lib/utils";
import type { Cliente } from "@/lib/types/database";
import type { CartItem, SaleTotals } from "../types/pos.types";
import type { InsumoLinea } from "@/features/inventory/insumos";
import { precargarSonidoVenta } from "../celebracion-venta";

interface CheckoutPanelProps {
  customers: Cliente[];
  selectedCustomer: string;
  onSelectCustomer: (id: string) => void;
  onNewCustomer: () => void;

  items: CartItem[];
  totals: SaleTotals;
  itemCount: number;
  includeIva: boolean;
  onUpdateQuantity: (key: string, cantidad: number) => void;
  onRemove: (key: string) => void;
  onToggleIva: (checked: boolean) => void;

  /** Abre la ventana de cobro (método de pago, dividido, efectivo y confirmación). */
  onAbrirCobro: () => void;
  /** Sin productos no hay qué cobrar: el botón sale deshabilitado. */
  puedeCobrar: boolean;
  /** Texto del botón cuando no es un cobro (p. ej. guardar cambios de un pedido). */
  etiquetaCobro?: string;
  onClearCart: () => void;

  /** Debajo del selector de cliente: la tarjeta de lealtad de la venta. */
  bajoCliente?: ReactNode;
  /** Acciones extra del cobro (p. ej. «Guardar pedido»), bajo el carrito. */
  accionesExtra?: ReactNode;
  /** Premio de lealtad aplicado, para separarlo del descuento manual. */
  premioLealtad?: { etiqueta: string; monto: number } | null;
  /** Insumos de los servicios del carrito (117). */
  insumosDe?: (item: CartItem) => InsumoLinea[] | null;
  onEditarInsumos?: (item: CartItem) => void;

  className?: string;
}

/**
 * Carrito del POS. Solo la LISTA de productos se desplaza; el resumen, el
 * Total y «Cobrar» quedan fijos abajo, así que el cajero nunca hace scroll para
 * cobrar, con 1 o con 30 productos. El pago se elige en `CobroDialog`.
 */
export function CheckoutPanel({
  customers,
  selectedCustomer,
  onSelectCustomer,
  onNewCustomer,
  items,
  totals,
  itemCount,
  includeIva,
  onUpdateQuantity,
  onRemove,
  onToggleIva,
  onAbrirCobro,
  puedeCobrar,
  etiquetaCobro,
  onClearCart,
  bajoCliente,
  accionesExtra,
  premioLealtad = null,
  insumosDe,
  onEditarInsumos,
  className,
}: CheckoutPanelProps) {
  const { formatear } = useMoneda();
  const t = useTranslations();
  const hayArticulos = items.length > 0;
  // El sonido de venta se precarga en cuanto hay algo que cobrar.
  useEffect(() => {
    if (hayArticulos) precargarSonidoVenta();
  }, [hayArticulos]);

  return (
    <div className={cn("min-h-0 flex flex-col", className)}>
      <div className="shrink-0">
        <CustomerSelector
          customers={customers}
          selectedCustomer={selectedCustomer}
          onSelectCustomer={onSelectCustomer}
          onNewCustomer={onNewCustomer}
        />
        {bajoCliente}
        {accionesExtra && <div className="px-1 pb-2">{accionesExtra}</div>}
      </div>

      <PosCart
        items={items}
        totals={totals}
        itemCount={itemCount}
        includeIva={includeIva}
        onUpdateQuantity={onUpdateQuantity}
        onRemove={onRemove}
        onToggleIva={onToggleIva}
        premioLealtad={premioLealtad}
        insumosDe={insumosDe}
        onEditarInsumos={onEditarInsumos}
        accionEncabezado={
          items.length > 0 ? (
            <button
              type="button"
              onClick={onClearCart}
              className="text-[11px] font-normal text-muted-foreground hover:text-destructive"
            >
              {t("pos.clearCart")}
            </button>
          ) : null
        }
      />

      {/* Fijo abajo: el Total y «Cobrar» siempre a la vista. */}
      <div className="shrink-0 bg-popover pt-1.5 lg:bg-background">
        <SpecularActionButton
          tone="money"
          className="w-full h-10 text-sm active:scale-[0.98] transition-transform max-lg:h-12 max-lg:rounded-2xl max-lg:text-base"
          disabled={!puedeCobrar}
          onClick={onAbrirCobro}
        >
          {etiquetaCobro ??
            (hayArticulos
              ? t("pos.checkout.charge", { total: formatear(totals.total) })
              : t("pos.checkout.chargeEmpty"))}
        </SpecularActionButton>
      </div>
    </div>
  );
}
