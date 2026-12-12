"use client";

import type { MouseEvent, ReactNode } from "react";
import Image from "next/image";
import { Plus } from "lucide-react";
import { cn, getInitials } from "@/lib/utils";
import { densidadLista, type TamanoCatalogo } from "../vista-catalogo";

interface Props {
  tamano: TamanoCatalogo;
  nombre: string;
  /** Variante ("M · ROJO") o «Stock general». */
  detalle?: string | null;
  categoria?: string | null;
  /** Código de barras o SKU. */
  codigo?: string | null;
  imagen?: string | null;
  precio: string;
  /** Badge de estado/existencias ya resuelto por quien llama. */
  estado: ReactNode;
  /** Lo que ya va en el carrito. */
  enCarrito?: number;
  /** Borde de color de la familia (Desglosado). */
  bordeFamilia?: string;
  punteada?: boolean;
  etiquetaAgregar: string;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  /** Clave de la fila para la pulsación larga del POS (`data-pos-item`). */
  claveItem?: string;
}

/**
 * Una fila de la vista en lista del catálogo del POS. Toda la fila es el botón
 * (mismo onClick que la tarjeta). La foto lleva `data-foto-pos`: de ahí despega
 * el vuelo al carrito; en compacto, sin miniatura, despega de la fila.
 */
export function FilaProductoLista({
  tamano,
  nombre,
  detalle,
  categoria,
  codigo,
  imagen,
  precio,
  estado,
  enCarrito,
  bordeFamilia,
  punteada,
  etiquetaAgregar,
  onClick,
  claveItem,
}: Props) {
  const d = densidadLista(tamano);
  const metadatos = [categoria, codigo].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      onClick={onClick}
      data-pos-item={claveItem}
      data-foto-pos={d.miniatura ? undefined : ""}
      aria-label={`${etiquetaAgregar}: ${nombre}${detalle ? ` ${detalle}` : ""}`}
      className={cn(
        "flex w-full items-center rounded-lg border bg-background text-left transition-all duration-150 hover:border-accent-foreground/20 hover:bg-accent active:scale-[0.99]",
        punteada ? "border-dashed border-border" : "border-border",
        bordeFamilia && `border-l-4 ${bordeFamilia}`,
        d.fila
      )}
    >
      {d.miniatura && (
        <span
          data-foto-pos
          className={cn("relative shrink-0 overflow-hidden rounded-md bg-muted", d.miniatura)}
        >
          {imagen ? (
            <Image src={imagen} alt="" width={96} height={96} className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-xs font-semibold text-muted-foreground">
              {getInitials(nombre)}
            </span>
          )}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate font-medium", d.nombre)}>
          {nombre}
          {detalle && <span className="font-semibold text-muted-foreground"> · {detalle}</span>}
        </span>
        {metadatos && tamano !== "compact" && (
          <span className="truncate text-[11px] text-muted-foreground">{metadatos}</span>
        )}
      </span>
      {enCarrito && enCarrito > 0 ? (
        <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground">
          ×{Number(enCarrito.toFixed(3))}
        </span>
      ) : null}
      <span className="shrink-0">{estado}</span>
      <span className={cn("shrink-0 text-right font-mono font-semibold tabular-nums", d.precio)}>
        {precio}
      </span>
      <span
        className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-foreground text-background sm:flex"
        aria-hidden="true"
      >
        <Plus className="h-4 w-4" strokeWidth={2.4} />
      </span>
    </button>
  );
}
