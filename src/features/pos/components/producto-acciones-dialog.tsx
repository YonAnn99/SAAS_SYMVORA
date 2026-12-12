"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SpecularActionButton } from "@/components/ui/specular-action-button";
import { Badge } from "@/components/ui/badge";
import { useMoneda } from "@/hooks/use-moneda";
import { useCurrentTenant } from "@/hooks/use-current-tenant";
import { getInitials, cn } from "@/lib/utils";
import { useBaseCatalogo } from "@/features/catalogo/use-config-catalogo";
import { obtenerConfigCatalogo } from "@/features/catalogo/catalogo-service";
import { enlaceProductoCatalogo, type CatalogoParaEnlace } from "@/features/catalogo/enlace-producto";
import { variantLabel } from "./variant-picker-dialog";
import type { Producto, VarianteProducto } from "../types/pos.types";

/** Estado de existencias ya resuelto por el POS (el mismo que la tarjeta). */
export type EstadoExistencias = "ok" | "bajo" | "agotado" | "servicio";

export interface DatosProductoAcciones {
  product: Producto;
  variant: VarianteProducto | null;
  /** Precio con la lista de precios aplicada. */
  precio: number;
  /** Existencias: suma de sus variantes si el producto tiene variantes. */
  stock: number;
  estado: EstadoExistencias;
}

interface Props {
  datos: DatosProductoAcciones | null;
  onOpenChange: (abierto: boolean) => void;
  /** Agrega al carrito, igual que tocar la tarjeta. */
  onAgregar: () => void;
  /** Lleva a Productos a editar. `null` = el usuario no puede editar: no se muestra el botón. */
  onEditar: (() => void) | null;
}

const TONO_ESTADO: Record<EstadoExistencias, string> = {
  ok: "bg-[#EDF3EC] text-[#346538] dark:bg-[#346538]/20 dark:text-[#7BC67E]",
  bajo: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  agotado: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  servicio: "bg-muted text-muted-foreground",
};

/**
 * Lo que aparece al mantener el dedo sobre un producto en el POS (como Kyte):
 * foto grande, precio, existencias y botones de compartir, editar y agregar.
 * No cambia el carrito por sí misma: «Agregar» llama a lo mismo que el toque.
 */
export function ProductoAccionesDialog({ datos, onOpenChange, onAgregar, onEditar }: Props) {
  const t = useTranslations("pos.quickActions");
  const tStock = useTranslations("pos.grid");
  const locale = useLocale();
  const { formatear } = useMoneda();
  const { tenantId } = useCurrentTenant();
  const base = useBaseCatalogo();
  const abierto = datos !== null;

  // La configuración del catálogo se pide solo al abrir la ventana (no al cargar el POS).
  const [catalogo, setCatalogo] = useState<CatalogoParaEnlace | null>(null);
  useEffect(() => {
    if (!abierto || !tenantId) return;
    let vigente = true;
    void obtenerConfigCatalogo(tenantId)
      .then((config) => {
        if (vigente) setCatalogo(config ? { activo: config.activo, slug: config.slug } : null);
      })
      .catch(() => {
        // Sin conexión o error: no se ofrece compartir. El resto de la ventana sigue igual.
        if (vigente) setCatalogo(null);
      });
    return () => {
      vigente = false;
    };
  }, [abierto, tenantId]);

  const enlaceCatalogo = datos ? enlaceProductoCatalogo(catalogo, datos.product.nombre, locale, base) : "";

  const compartir = async () => {
    if (!datos || !enlaceCatalogo) return;
    const texto = `${datos.product.nombre} · ${formatear(datos.precio)}`;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title: datos.product.nombre, text: texto, url: enlaceCatalogo });
        return;
      }
      await navigator.clipboard.writeText(`${texto}\n${enlaceCatalogo}`);
      toast.success(t("linkCopied"));
    } catch (error) {
      // Cancelar la hoja de compartir del sistema no es un error.
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error(t("shareFailed"));
    }
  };

  const etiquetaEstado = (estado: EstadoExistencias, stock: number) => {
    if (estado === "servicio") return t("service");
    if (estado === "agotado") return t("soldOut");
    return tStock("available", { stock });
  };

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-locale={locale}>
        {datos && (
          <>
            <DialogHeader>
              <DialogTitle className="text-left">{datos.product.nombre}</DialogTitle>
              <DialogDescription className="text-left">
                {datos.variant ? variantLabel(datos.variant) : (datos.product.categoria ?? "")}
              </DialogDescription>
            </DialogHeader>

            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-muted">
              {datos.product.imagen_url ? (
                <Image
                  src={datos.product.imagen_url}
                  alt={datos.product.nombre}
                  fill
                  sizes="(max-width: 640px) 90vw, 420px"
                  className="object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-3xl font-semibold text-muted-foreground">
                  {getInitials(datos.product.nombre)}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-2xl font-bold tabular-nums">{formatear(datos.precio)}</span>
              <Badge variant="secondary" className={cn("px-2 py-0.5 text-xs", TONO_ESTADO[datos.estado])}>
                {etiquetaEstado(datos.estado, datos.stock)}
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <SpecularActionButton
                tone="neutral"
                onClick={() => void compartir()}
                disabled={!enlaceCatalogo}
                title={enlaceCatalogo ? undefined : t("noCatalogHint")}
                className="h-11 justify-center"
              >
                {t("share")}
              </SpecularActionButton>
              {onEditar && (
                <SpecularActionButton tone="neutral" onClick={onEditar} className="h-11 justify-center">
                  {t("edit")}
                </SpecularActionButton>
              )}
              <SpecularActionButton
                tone="principal"
                onClick={onAgregar}
                disabled={datos.estado === "agotado"}
                className="col-span-2 h-11 justify-center"
              >
                {t("add")}
              </SpecularActionButton>
            </div>
            {!enlaceCatalogo && <p className="text-xs text-muted-foreground">{t("noCatalogHint")}</p>}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
