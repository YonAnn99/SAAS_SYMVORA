"use client";

/**
 * El boton de eliminar de todo el sistema: se MANTIENE presionado (Hold
 * Button de React Bits, `hold-button.tsx`) y, al completarse, abre la ventana
 * "¿Seguro?" (`useConfirmar`): dos pasos a proposito, porque borrar no se
 * deshace. Soltarlo antes no hace nada, y un toque corto solo avisa como se
 * usa.
 *
 * Solo para borrar datos GUARDADOS (productos, ordenes, usuarios...). Quitar
 * un renglon de un formulario sin guardar (carrito del POS, renglones de una
 * compra) sigue siendo un clic: no borra nada y se deshace volviendo a
 * agregarlo.
 */

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import HoldButton from "@/components/ui/hold-button";
import { useConfirmar } from "@/components/ui/confirmar";
import { cn } from "@/lib/utils";

interface BotonEliminarProps {
  /** Lo que se borra: va en el `aria-label` y en el `title`. */
  nombre: string;
  onEliminar: () => void | Promise<void>;
  /** Con texto ("Mantén para eliminar") en vez de solo el icono. */
  conTexto?: boolean;
  /** Aviso extra en el `title` (p. ej. "No se puede deshacer"). */
  detalle?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Versión para TABLAS LARGAS (un botón por fila). El `HoldButton` real pinta sus
 * etiquetas e íconos tres veces y usa capas con `clip-path`/`blur`: ~75 nodos por
 * fila. Con 500 filas la tabla de Productos iba a ~3 cuadros por segundo al
 * desplazarla de lado (medido: el HoldButton era ~250 de 300 ms por cuadro).
 *
 * Aquí se dibuja un botón idéntico en tamaño, color e ícono y el real se monta al
 * acercar el cursor, enfocar con el teclado o tocar. Con el mouse el cambio
 * ocurre antes de presionar, así que mantener presionado funciona igual.
 * Solo icono (sin `conTexto`).
 */
export function BotonEliminarLigero(props: Omit<BotonEliminarProps, "conTexto">) {
  const t = useTranslations("common.deleteButton");
  const [activo, setActivo] = useState(false);
  const enfocar = useRef(false);
  const envoltorio = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (activo && enfocar.current) {
      enfocar.current = false;
      envoltorio.current?.querySelector("button")?.focus();
    }
  }, [activo]);

  if (activo) {
    return (
      <span ref={envoltorio} className="inline-flex">
        <BotonEliminar {...props} />
      </span>
    );
  }

  const ayuda = t("holdToDeleteNamed", { nombre: props.nombre }) + (props.detalle ? `. ${props.detalle}` : "");
  return (
    <span title={ayuda} aria-label={ayuda} className={cn("inline-flex", props.className)}>
      <button
        type="button"
        disabled={props.disabled}
        aria-label={ayuda}
        onPointerEnter={() => setActivo(true)}
        onFocus={() => {
          enfocar.current = true;
          setActivo(true);
        }}
        onClick={() => {
          // Táctil: no hubo "enter" previo. Solo un TOQUE (click) monta el botón real y avisa cómo
          // se usa; el inicio de un arrastre/desplazamiento sobre el botón no hace nada.
          setActivo(true);
          toast.info(t("holdToDelete"));
        }}
        // 84 px: el HoldButton real mide eso (reserva el ancho de su etiqueta invisible «Deleted»);
        // así al montarlo no se mueve nada en la fila.
        className="inline-flex h-7 w-[84px] cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent px-2 text-[#e5484d] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] disabled:pointer-events-none disabled:opacity-50"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

export function BotonEliminar({
  nombre,
  onEliminar,
  conTexto = false,
  detalle,
  disabled = false,
  className,
}: BotonEliminarProps) {
  const t = useTranslations("common.deleteButton");
  const [borrando, setBorrando] = useState(false);
  const confirmar = useConfirmar();
  const ayuda = t("holdToDeleteNamed", { nombre }) + (detalle ? `. ${detalle}` : "");

  const eliminar = async () => {
    const si = await confirmar({
      titulo: t("confirmTitle", { nombre }),
      descripcion: detalle ? `${detalle}.` : undefined,
    });
    if (!si) return;
    setBorrando(true);
    try {
      await onEliminar();
    } finally {
      setBorrando(false);
    }
  };

  return (
    <span title={ayuda} aria-label={ayuda} className={cn("inline-flex", className)}>
      <HoldButton
        size="sm"
        radius={8}
        holdTime={1500}
        backgroundColor="transparent"
        fillColor="#e5484d"
        textColor="#e5484d"
        fillTextColor="#ffffff"
        icon={<Trash2 className="h-3.5 w-3.5" />}
        // Al completarse NO muestra palomita: todavia falta confirmar en la
        // ventana, y una palomita diria que ya se borro.
        doneIcon={<Trash2 className="h-3.5 w-3.5" />}
        doneLabel={conTexto ? t("deleted") : undefined}
        disabled={disabled || borrando}
        onHold={() => void eliminar()}
        onTap={() => toast.info(t("holdToDelete"))}
        className={cn(!conTexto && "!h-7 !px-2")}
      >
        {conTexto ? t("holdShort") : null}
      </HoldButton>
    </span>
  );
}
