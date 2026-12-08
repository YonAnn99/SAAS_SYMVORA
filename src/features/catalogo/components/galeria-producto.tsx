"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Package } from "lucide-react";

/** Una foto del catálogo, o el marcador de siempre si el producto no tiene. */
export function Foto({ src, alt, className }: { src: string | null; alt: string; className?: string }) {
  if (!src) {
    return (
      <div className={`flex items-center justify-center bg-slate-100 text-slate-300 ${className ?? ""}`}>
        <Package className="h-10 w-10" aria-hidden="true" />
      </div>
    );
  }
  return (
    <Image
      src={src}
      alt={alt}
      width={400}
      height={400}
      unoptimized
      loading="lazy"
      className={`bg-white object-cover ${className ?? ""}`}
    />
  );
}

/**
 * Fotos de un producto en su hoja. Con UNA sola se ve igual que siempre (sin controles); con varias, flechas,
 * deslizar con el dedo y miniaturas. Sin librerías.
 */
export function GaleriaProducto({ imagenes, alt }: { imagenes: string[]; alt: string }) {
  const [indice, setIndice] = useState(0);
  const inicioX = useRef<number | null>(null);
  if (imagenes.length <= 1) {
    return <Foto src={imagenes[0] ?? null} alt={alt} className="mx-auto aspect-square w-40 rounded-2xl" />;
  }
  const actual = Math.min(indice, imagenes.length - 1);
  const ir = (delta: number) => setIndice((actual + delta + imagenes.length) % imagenes.length);
  return (
    <div className="mx-auto w-56 space-y-2" role="group" aria-label={alt}>
      <div
        className="relative"
        onTouchStart={(e) => {
          inicioX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const inicio = inicioX.current;
          inicioX.current = null;
          const fin = e.changedTouches[0]?.clientX;
          if (inicio == null || fin == null || Math.abs(fin - inicio) < 40) return;
          ir(fin < inicio ? 1 : -1);
        }}
      >
        <Foto src={imagenes[actual]} alt={`${alt} (${actual + 1}/${imagenes.length})`} className="aspect-square w-full rounded-2xl" />
        <button
          type="button"
          onClick={() => ir(-1)}
          aria-label="Foto anterior"
          className="absolute top-1/2 left-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => ir(1)}
          aria-label="Foto siguiente"
          className="absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex justify-center gap-1.5">
        {imagenes.map((src, i) => (
          <button
            key={src}
            type="button"
            onClick={() => setIndice(i)}
            aria-label={`Ver foto ${i + 1}`}
            aria-current={i === actual}
            className={`h-11 w-11 overflow-hidden rounded-lg border-2 ${i === actual ? "border-slate-800" : "border-transparent opacity-70"}`}
          >
            <Foto src={src} alt="" className="h-full w-full" />
          </button>
        ))}
      </div>
    </div>
  );
}
