"use client";

import { useState } from "react";
import { Check, SlidersHorizontal } from "lucide-react";
import { Hoja } from "./hoja";

/** Botón «Filtros»: cuadrado con ícono en celular, con texto desde `sm`. */
export function BotonFiltros({
  conteo,
  color,
  onAbrir,
}: {
  conteo: number;
  color: string;
  onAbrir: () => void;
}) {
  const activo = conteo > 0;
  return (
    <button
      type="button"
      onClick={onAbrir}
      aria-label="Filtros"
      style={activo ? { borderColor: color, color } : undefined}
      className="relative flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 sm:w-auto sm:px-3.5 sm:text-sm sm:font-medium"
    >
      <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
      <span className="hidden sm:inline">Filtros</span>
      {activo && (
        <span
          style={{ backgroundColor: color }}
          className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white"
        >
          {conteo}
        </span>
      )}
    </button>
  );
}

/**
 * Modal de filtros del catálogo. Trabaja con un borrador: solo se aplica al
 * pulsar «Aplicar» (igual que el de Productos). Se monta al abrirse, así que
 * arranca con el filtro vigente.
 */
export function HojaFiltros({
  categorias,
  seleccionadas,
  color,
  tinta,
  onAplicar,
  onCerrar,
}: {
  categorias: { nombre: string }[];
  seleccionadas: string[];
  color: string;
  tinta: string;
  onAplicar: (lista: string[]) => void;
  onCerrar: () => void;
}) {
  const [borrador, setBorrador] = useState<string[]>(seleccionadas);
  const alternar = (nombre: string) =>
    setBorrador((b) => (b.includes(nombre) ? b.filter((x) => x !== nombre) : [...b, nombre]));
  return (
    <Hoja
      titulo="Filtros"
      onCerrar={onCerrar}
      pie={
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setBorrador([])}
            disabled={borrador.length === 0}
            className="h-11 rounded-full px-4 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
          >
            Limpiar
          </button>
          <button
            type="button"
            onClick={() => {
              onAplicar(borrador);
              onCerrar();
            }}
            style={{ backgroundColor: color, color: tinta }}
            className="h-11 flex-1 rounded-full px-6 text-sm font-semibold sm:flex-none"
          >
            Aplicar
          </button>
        </div>
      }
    >
      <p className="mb-1 text-sm font-medium">Categorías</p>
      <p className="mb-2 text-xs text-slate-500">Puedes elegir varias.</p>
      <ul className="max-h-[50dvh] space-y-0.5 overflow-y-auto">
        <li>
          <OpcionCategoria etiqueta="Todas las categorías" seleccionada={borrador.length === 0} onElegir={() => setBorrador([])} />
        </li>
        {categorias.map((c) => (
          <li key={c.nombre}>
            <OpcionCategoria etiqueta={c.nombre} seleccionada={borrador.includes(c.nombre)} onElegir={() => alternar(c.nombre)} />
          </li>
        ))}
      </ul>
    </Hoja>
  );
}

function OpcionCategoria({
  etiqueta,
  seleccionada,
  onElegir,
}: {
  etiqueta: string;
  seleccionada: boolean;
  onElegir: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onElegir}
      aria-pressed={seleccionada}
      className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-left text-sm hover:bg-slate-100"
    >
      <span className="truncate">{etiqueta}</span>
      {seleccionada && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
    </button>
  );
}
