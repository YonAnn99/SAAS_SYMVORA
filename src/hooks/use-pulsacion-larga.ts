"use client";

import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

/** Tiempo que hay que mantener el dedo para contar como pulsación larga. */
export const PULSACION_LARGA_MS = 450;
/** Si el dedo se mueve más que esto, es un desplazamiento y no una pulsación. */
export const TOLERANCIA_PULSACION_PX = 10;

/** Atributo que identifica la tarjeta/fila del POS tocada (`data-pos-item="<clave>"`). */
export const ATRIBUTO_ITEM = "data-pos-item";

/**
 * Pulsación larga SOLO táctil (dedo o lápiz), delegada en el CONTENEDOR: las
 * tarjetas se pintan en un `map`, así que no se puede llamar un hook por cada
 * una. La tarjeta tocada se reconoce por `data-pos-item`.
 *
 * - Con ratón no hace nada: el clic normal sigue igual.
 * - Tras dispararse, el clic que llega al soltar se anula (la pulsación larga no
 *   agrega al carrito).
 * - Si el dedo se mueve o el navegador toma el gesto (desplazar), se cancela.
 * - Sin menú contextual del sistema al mantener.
 */
export function usePulsacionLarga(onLarga: (clave: string) => void) {
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origen = useRef<{ x: number; y: number } | null>(null);
  const suprimirClic = useRef(false);
  const onLargaRef = useRef(onLarga);

  useEffect(() => {
    onLargaRef.current = onLarga;
  }, [onLarga]);

  const cancelar = useCallback(() => {
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = null;
    origen.current = null;
  }, []);

  useEffect(() => cancelar, [cancelar]);

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
      const clave = (e.target as HTMLElement).closest<HTMLElement>(`[${ATRIBUTO_ITEM}]`)?.getAttribute(ATRIBUTO_ITEM);
      if (!clave) return;
      suprimirClic.current = false;
      origen.current = { x: e.clientX, y: e.clientY };
      temporizador.current = setTimeout(() => {
        temporizador.current = null;
        origen.current = null;
        suprimirClic.current = true;
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(15);
        onLargaRef.current(clave);
      }, PULSACION_LARGA_MS);
    },
    []
  );

  const onPointerMove = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const o = origen.current;
      if (!o) return;
      if (Math.hypot(e.clientX - o.x, e.clientY - o.y) > TOLERANCIA_PULSACION_PX) cancelar();
    },
    [cancelar]
  );

  const onClickCapture = useCallback((e: MouseEvent<HTMLElement>) => {
    if (suprimirClic.current) {
      suprimirClic.current = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const onContextMenu = useCallback((e: MouseEvent<HTMLElement>) => {
    e.preventDefault();
  }, []);

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: cancelar,
    onPointerCancel: cancelar,
    onPointerLeave: cancelar,
    onClickCapture,
    onContextMenu,
  } as const;
}
