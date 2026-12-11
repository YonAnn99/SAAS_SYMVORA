"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { fetchPedidoPorId } from "@/features/pedidos/pedidos-service";
import { puedeEditar } from "@/features/pedidos/transiciones";
import type { Pedido } from "@/features/pedidos/types";
import { leerEdicion, soltarEdicion } from "@/features/pedidos/edicion-pos";

export interface EdicionEnCurso {
  pedidoId: string;
  folio: number;
}

/**
 * Editar los productos de un pedido desde el Punto de Venta (ver `edicion-pos.ts`).
 *
 * Cuando el catálogo y el carrito guardado están listos (`listo`), se lee el pedido y la página
 * lo carga en el carrito con `cargar`. Si el pedido ya no se puede editar (pagado, entregado,
 * cancelado) o ya no existe, la edición se descarta y se avisa. Se intenta UNA vez por montaje.
 */
export function useEdicionPedido(
  userId: string | null,
  listo: boolean,
  cargar: (pedido: Pedido) => void
) {
  const t = useTranslations("pos.pedido.edit");
  const [edicion, setEdicion] = useState<EdicionEnCurso | null>(null);
  const intentada = useRef(false);
  // `cargar` cambia en cada pintado de la página; por ref, para que el efecto no se cancele.
  const cargarRef = useRef(cargar);
  useEffect(() => {
    cargarRef.current = cargar;
  });

  useEffect(() => {
    if (!listo || intentada.current) return;
    const pendiente = leerEdicion(userId);
    if (!pendiente) return;
    intentada.current = true;
    fetchPedidoPorId(pendiente.pedidoId)
      .then((pedido) => {
        if (!pedido || !puedeEditar(pedido)) {
          soltarEdicion();
          toast.error(t("notEditable"));
          return;
        }
        cargarRef.current(pedido);
        setEdicion({ pedidoId: pedido.id, folio: pedido.folio });
      })
      .catch(() => {
        soltarEdicion();
        toast.error(t("loadError"));
      });
  }, [listo, userId, t]);

  /** Fin de la edición: al guardar o al salir con la franja. */
  const terminar = useCallback(() => {
    soltarEdicion();
    setEdicion(null);
  }, []);

  return { edicion, terminar };
}
