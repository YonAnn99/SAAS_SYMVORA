"use client";

import { useTranslations } from "next-intl";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { SpecularActionButton } from "@/components/ui/specular-action-button";

export interface PaymentMethodOption {
  key: string;
  label: string;
  icon: LucideIcon;
}

interface PaymentMethodPickerProps {
  methods: PaymentMethodOption[];
  selectedPayment: string;
  onSelect: (key: string) => void;
  mpReady: boolean | null;
  /** «Tarjeta» manual: hay terminal con que cobrar (`tarjetaManualDisponible`). */
  tarjetaLista: boolean | null;
  /** Una casilla más al final de la cuadrícula (p. ej. «Dividir pago»). */
  extra?: ReactNode;
}

/**
 * Identidad visual de Symvora: el método principal (Efectivo) va en azul Symvora y los demás en
 * blanco (claro) o negro (oscuro). Todos se llenan al pasar el cursor, como los botones de
 * Productos (`SpecularActionButton`: `principal` y `neutral`). Nada de colores por método.
 */
export const CLASE_METODO = "h-12 w-full justify-start gap-2 rounded-xl px-3 py-0 text-sm";
/** Método elegido: anillo con el azul de Symvora (blanco en oscuro). */
const CLASE_ELEGIDO = "ring-2 ring-[#1E3A8A] ring-offset-2 ring-offset-background dark:ring-white";

export function PaymentMethodPicker({
  methods,
  selectedPayment,
  onSelect,
  mpReady,
  tarjetaLista,
  extra,
}: PaymentMethodPickerProps) {
  const t = useTranslations("pos.checkout");
  return (
    // En la hoja del celular (debajo de `lg`) los botones crecen: es lo que el
    // cajero toca con el pulgar en cada venta.
    <div className="grid grid-cols-2 gap-2">
      {methods.map((method) => {
        const terminalDisabled =
          method.key === "TARJETA_TERMINAL" && mpReady !== true;
        const tarjetaDisabled = method.key === "TARJETA" && tarjetaLista !== true;
        const elegido = selectedPayment === method.key;
        return (
          <SpecularActionButton
            key={method.key}
            tone={method.key === "EFECTIVO" ? "principal" : "neutral"}
            aria-pressed={elegido}
            disabled={terminalDisabled || tarjetaDisabled}
            title={
              terminalDisabled
                ? t("setupMercadoPago")
                : tarjetaDisabled
                  ? t("enableTerminal")
                  : undefined
            }
            onClick={() => onSelect(method.key)}
            className={cn(CLASE_METODO, elegido && CLASE_ELEGIDO)}
          >
            <method.icon className="h-5 w-5 shrink-0" />
            <span className="truncate">{method.label}</span>
            {tarjetaDisabled && (
              <span className="ml-auto text-[11px] font-normal lg:hidden">· {t("noTerminalShort")}</span>
            )}
          </SpecularActionButton>
        );
      })}
      {extra}
    </div>
  );
}
