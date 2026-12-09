"use client";

import { useTranslations } from "next-intl";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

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

/** Color de cada método: tinte suave sin elegir, más fuerte al elegirlo. */
const COLOR_METODO: Record<string, { base: string; elegido: string }> = {
  EFECTIVO: {
    base: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    elegido: "border-emerald-500 bg-emerald-500/25 ring-2 ring-emerald-500/50",
  },
  TARJETA: {
    base: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    elegido: "border-blue-500 bg-blue-500/25 ring-2 ring-blue-500/50",
  },
  TRANSFERENCIA: {
    base: "border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
    elegido: "border-cyan-500 bg-cyan-500/25 ring-2 ring-cyan-500/50",
  },
  TARJETA_TERMINAL: {
    base: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    elegido: "border-violet-500 bg-violet-500/25 ring-2 ring-violet-500/50",
  },
  CREDITO: {
    base: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    elegido: "border-amber-500 bg-amber-500/25 ring-2 ring-amber-500/50",
  },
};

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
        const color = COLOR_METODO[method.key];
        const elegido = selectedPayment === method.key;
        return (
          <button
            key={method.key}
            type="button"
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
            className={cn(
              "flex h-12 w-full items-center gap-2 rounded-xl border px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              color?.base ?? "border-input",
              elegido && color?.elegido
            )}
          >
            <method.icon className="h-5 w-5 shrink-0" />
            <span className="truncate">{method.label}</span>
            {tarjetaDisabled && (
              <span className="ml-auto text-[11px] font-normal lg:hidden">· {t("noTerminalShort")}</span>
            )}
          </button>
        );
      })}
      {extra}
    </div>
  );
}
