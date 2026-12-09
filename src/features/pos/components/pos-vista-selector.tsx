"use client";

import { memo } from "react";
import { useTranslations } from "next-intl";
import { Grid2x2, Rows3 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  type DisposicionCatalogo,
  type TamanoCatalogo,
  type VistaCatalogo,
} from "../vista-catalogo";

interface Props {
  vista: VistaCatalogo;
  onVistaChange: (cambio: Partial<VistaCatalogo>) => void;
  /** `hoja`: botones grandes para el dedo (hoja de ajustes del celular). */
  variante?: "barra" | "hoja";
}

const TAMANOS: { valor: TamanoCatalogo; letra: string }[] = [
  { valor: "compact", letra: "S" },
  { valor: "normal", letra: "M" },
  { valor: "large", letra: "L" },
];

/** Cuadrícula/lista y tamaño del catálogo del POS. */
export const PosVistaSelector = memo(function PosVistaSelector({
  vista,
  onVistaChange,
  variante = "barra",
}: Props) {
  const t = useTranslations("pos.vista");
  const hoja = variante === "hoja";

  const boton = (activo: boolean) =>
    cn(
      "flex items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-all",
      hoja ? "h-11 text-sm" : "px-2.5 py-1.5",
      activo ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
    );
  const grupo = cn(
    "flex items-center rounded-lg border border-border bg-muted/40 p-0.5 shrink-0",
    hoja && "grid gap-1 rounded-xl bg-background p-1"
  );

  const disposicion = (valor: DisposicionCatalogo, Icono: typeof Grid2x2) => {
    const etiqueta = t(valor === "grid" ? "grid" : "list");
    return (
      <button
        type="button"
        onClick={() => onVistaChange({ disposicion: valor })}
        aria-pressed={vista.disposicion === valor}
        aria-label={etiqueta}
        title={t(valor === "grid" ? "gridTitle" : "listTitle")}
        className={boton(vista.disposicion === valor)}
      >
        <Icono className="h-3.5 w-3.5" aria-hidden="true" />
        {hoja && etiqueta}
      </button>
    );
  };

  return (
    <div className={cn("flex shrink-0 items-center gap-2", hoja && "flex-col items-stretch gap-4")}>
      <div className={grupo} style={hoja ? { gridTemplateColumns: "repeat(2, 1fr)" } : undefined} role="group" aria-label={t("layout")}>
        {disposicion("grid", Grid2x2)}
        {disposicion("list", Rows3)}
      </div>
      <div className={grupo} style={hoja ? { gridTemplateColumns: "repeat(3, 1fr)" } : undefined} role="group" aria-label={t("size")}>
        {TAMANOS.map(({ valor, letra }) => {
          const etiqueta = t(valor);
          return (
            <button
              key={valor}
              type="button"
              onClick={() => onVistaChange({ tamano: valor })}
              aria-pressed={vista.tamano === valor}
              aria-label={etiqueta}
              title={t("sizeTitle", { tamano: etiqueta })}
              className={boton(vista.tamano === valor)}
            >
              {hoja ? etiqueta : letra}
            </button>
          );
        })}
      </div>
    </div>
  );
});
