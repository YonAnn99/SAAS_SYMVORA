"use client";

import { useRef } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight, ImagePlus, Star, X } from "lucide-react";
import { toast } from "sonner";
import { IMAGEN_PRODUCTO, validarImagenElegida } from "@/lib/imagen-validacion";
import { moverImagen } from "@/lib/imagenes-producto";

/**
 * Fotos ADICIONALES de un producto (migración 159): las que van después de la principal. La principal sigue
 * en su propio control (`FileUpload` + «Quitar fondo»); aquí se agregan, ordenan, quitan y se puede elegir
 * una como principal (el formulario las intercambia).
 *
 * Presentacional: el formulario guarda la lista y sube los archivos nuevos al guardar el producto.
 */

export interface FotoExtra {
  /** Solo para la clave de React y para enlazar la foto con su botón. */
  id: string;
  /** URL ya guardada en Storage; `null` si es una foto recién elegida. */
  url: string | null;
  /** Archivo recién elegido; se sube al guardar. */
  file: File | null;
  /** Lo que se ve: la URL guardada o una URL local del archivo. */
  preview: string;
}

export function FotosAdicionalesProducto({
  fotos,
  onChange,
  onHacerPrincipal,
  puedeAgregar,
}: {
  fotos: FotoExtra[];
  onChange: (fotos: FotoExtra[]) => void;
  onHacerPrincipal: (indice: number) => void;
  /** `false` con el tope del plan alcanzado (o sin el plan): las que hay solo se pueden quitar y ordenar. */
  puedeAgregar: boolean;
}) {
  const t = useTranslations("products.form.gallery");
  const inputRef = useRef<HTMLInputElement>(null);

  const agregar = (file: File) => {
    const valida = validarImagenElegida(file, IMAGEN_PRODUCTO);
    if (!valida.ok) {
      toast.error(valida.mensaje ?? t("invalid"));
      return;
    }
    onChange([...fotos, { id: crypto.randomUUID(), url: null, file, preview: URL.createObjectURL(file) }]);
  };

  const boton =
    "flex h-6 w-6 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm ring-1 ring-border transition-colors hover:bg-muted disabled:opacity-40 max-lg:h-8 max-lg:w-8";

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium">{t("title")}</p>
      <ul className="grid grid-cols-3 gap-2">
        {fotos.map((foto, i) => (
          <li key={foto.id} className="relative aspect-square overflow-hidden rounded-lg border border-border bg-muted/30">
            <Image src={foto.preview} alt={t("photoN", { n: i + 2 })} fill unoptimized className="object-cover" />
            <div className="absolute inset-x-1 top-1 flex justify-between">
              <button type="button" className={boton} onClick={() => onHacerPrincipal(i)} title={t("makeMain")} aria-label={t("makeMain")}>
                <Star className="h-3 w-3" />
              </button>
              <button
                type="button"
                className={boton}
                onClick={() => onChange(fotos.filter((f) => f.id !== foto.id))}
                title={t("remove")}
                aria-label={t("remove")}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            <div className="absolute inset-x-1 bottom-1 flex justify-between">
              <button
                type="button"
                className={boton}
                disabled={i === 0}
                onClick={() => onChange(moverImagen(fotos, i, -1))}
                title={t("moveLeft")}
                aria-label={t("moveLeft")}
              >
                <ArrowLeft className="h-3 w-3" />
              </button>
              <button
                type="button"
                className={boton}
                disabled={i === fotos.length - 1}
                onClick={() => onChange(moverImagen(fotos, i, 1))}
                title={t("moveRight")}
                aria-label={t("moveRight")}
              >
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </li>
        ))}
        {puedeAgregar && (
          <li>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
            >
              <ImagePlus className="h-5 w-5" aria-hidden="true" />
              {t("add")}
            </button>
          </li>
        )}
      </ul>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        data-testid="foto-adicional-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) agregar(file);
          // Sin esto, elegir la misma foto otra vez no dispara `change`.
          e.target.value = "";
        }}
      />
    </div>
  );
}
