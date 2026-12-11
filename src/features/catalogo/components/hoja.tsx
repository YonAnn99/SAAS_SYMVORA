"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

/** Hoja inferior genérica (celular) / ventana centrada (escritorio). */
export function Hoja({
  titulo,
  onCerrar,
  children,
  pie,
}: {
  titulo: string;
  onCerrar: () => void;
  children: React.ReactNode;
  pie?: React.ReactNode;
}) {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", alTeclear);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", alTeclear);
      document.body.style.overflow = overflow;
    };
  }, [onCerrar]);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={titulo}>
      <button type="button" className="absolute inset-0 bg-slate-900/50" aria-label="Cerrar" onClick={onCerrar} />
      <div className="relative flex max-h-[88dvh] w-full max-w-md flex-col rounded-t-3xl bg-white sm:rounded-3xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h2 className="truncate text-base font-semibold">{titulo}</h2>
          <button type="button" onClick={onCerrar} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100" aria-label="Cerrar">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {pie && <div className="border-t border-slate-100 px-5 py-4 pb-[max(16px,env(safe-area-inset-bottom))]">{pie}</div>}
      </div>
    </div>
  );
}
