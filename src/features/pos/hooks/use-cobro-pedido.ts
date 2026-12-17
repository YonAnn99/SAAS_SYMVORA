"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { fetchPedidoPorId } from "@/features/pedidos/pedidos-service";
import { puedePagar } from "@/features/pedidos/transiciones";
import type { Pedido } from "@/features/pedidos/types";
import { leerCobro, soltarCobro } from "@/features/pedidos/cobro-pos";

export interface CobroEnCurso {
  pedidoId: string;
  folio: number;
}

/**
 * Cobrar un pedido desde el Punto de Venta (ver `cobro-pos.ts`).
 *
 * «Marcar pagado» en Pedidos deja el cobro pendiente. Cuando el catálogo y el carrito guardado están
 * listos (`listo`), se lee el pedido y la página lo carga en el carrito con `cargar`. Si el pedido ya no
 * se puede cobrar (pagado, cancelado, sin aceptar o ya no existe), el cobro se descarta y se avisa.
 * Se intenta UNA vez por montaje.
 */
export function useCobroPedido(
  userId: string | null,
  listo: boolean,
  cargar: (pedido: Pedido) => void
) {
  const t = useTranslations("pos.pedido.charge");
  const [cobro, setCobro] = useState<CobroEnCurso | null>(null);
  const intentada = useRef(false);
  // `cargar` cambia en cada pintado de la página; por ref, para que el efecto no se cancele.
  const cargarRef = useRef(cargar);
  useEffect(() => {
    cargarRef.current = cargar;
  });

  useEffect(() => {
    if (!listo || intentada.current) return;
    const pendiente = leerCobro(userId);
    if (!pendiente) return;
    intentada.current = true;
    fetchPedidoPorId(pendiente.pedidoId)
      .then((pedido) => {
        if (!pedido || !puedePagar(pedido)) {
          soltarCobro();
          toast.error(t("notAvailable"));
          return;
        }
        cargarRef.current(pedido);
        setCobro({ pedidoId: pedido.id, folio: pedido.folio });
      })
      .catch(() => {
        soltarCobro();
        toast.error(t("loadError"));
      });
  }, [listo, userId, t]);

  /** Fin del cobro: al cobrarlo o al salir con la franja. */
  const terminar = useCallback(() => {
    soltarCobro();
    setCobro(null);
  }, []);

  return { cobro, terminar };
}
