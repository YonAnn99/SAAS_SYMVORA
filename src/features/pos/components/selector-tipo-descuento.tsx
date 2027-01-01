"use client";

import { cn } from "@/lib/utils";

/**
 * Selector segmentado de un descuento manual ("% | $ | precio"). Lo comparten el descuento de TODA la
 * cuenta (`DescuentoTicketControl`) y el de UN producto (`DescuentoRenglonDialog`), para que se vean
 * y se usen igual: eliges el tipo y escribes un solo valor.
 */
export function SelectorTipoDescuento<T extends string>({
  tipo,
  onChange,
  opciones,
}: {
  tipo: T;
  onChange: (tipo: T) => void;
  opciones: { tipo: T; etiqueta: string }[];
}) {
  return (
    <div className="flex rounded-lg border border-border bg-muted/40 p-0.5" role="group">
      {opciones.map((opcion) => (
        <button
          key={opcion.tipo}
          type="button"
          aria-pressed={tipo === opcion.tipo}
          onClick={() => onChange(opcion.tipo)}
          className={cn(
            "flex-1 rounded-md px-2 py-1 text-xs font-medium transition-all",
            tipo === opcion.tipo ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {opcion.etiqueta}
        </button>
      ))}
    </div>
  );
}
