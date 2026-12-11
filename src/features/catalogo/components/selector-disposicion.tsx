"use client";

import { GalleryVertical, LayoutGrid, List } from "lucide-react";
import type { DisposicionProductos } from "../disposicion";

const OPCIONES: { valor: DisposicionProductos; etiqueta: string; Icono: typeof LayoutGrid }[] = [
  { valor: "cuadricula", etiqueta: "Cuadrícula", Icono: LayoutGrid },
  { valor: "lista", etiqueta: "Lista", Icono: List },
  { valor: "grande", etiqueta: "Grande", Icono: GalleryVertical },
];

/** Elige cómo se ven los productos del catálogo (cuadrícula, lista o grande). */
export function SelectorDisposicion({
  valor,
  onCambiar,
  color,
  tinta,
}: {
  valor: DisposicionProductos;
  onCambiar: (d: DisposicionProductos) => void;
  color: string;
  tinta: string;
}) {
  return (
    <div role="group" aria-label="Cómo ver los productos" className="flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
      {OPCIONES.map(({ valor: v, etiqueta, Icono }) => {
        const activo = valor === v;
        return (
          <button
            key={v}
            type="button"
            onClick={() => onCambiar(v)}
            aria-pressed={activo}
            aria-label={etiqueta}
            title={etiqueta}
            style={activo ? { backgroundColor: color, color: tinta } : undefined}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200"
          >
            <Icono className="h-4 w-4" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
