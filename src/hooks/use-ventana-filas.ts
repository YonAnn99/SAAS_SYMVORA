"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** Alto que se supone de una fila que aún no se ha pintado ni medido. */
export const ALTO_FILA_ESTIMADO = 41;
/** Cuánto por encima y por debajo de la pantalla se siguen pintando filas. */
export const MARGEN_VENTANA = 700;
/** Filas que se pintan antes de medir nada (primer cuadro). */
const FILAS_INICIALES = 40;

export interface Ventana {
  /** Primera fila que se pinta. */
  desde: number;
  /** Una después de la última que se pinta. */
  hasta: number;
  /** Alto (px) de las filas que quedan arriba sin pintar. */
  altoArriba: number;
  /** Alto (px) de las filas que quedan abajo sin pintar. */
  altoAbajo: number;
}

/**
 * Qué filas pintar. `altos` es el alto de cada fila; `arriba`/`abajo` son los
 * bordes de la pantalla medidos desde el inicio de la lista (px, pueden ser
 * negativos si la lista empieza más abajo). Se pinta lo que cae entre ambos
 * bordes más `margen` por cada lado, y siempre al menos una fila.
 */
export function calcularVentana(
  altos: readonly number[],
  arriba: number,
  abajo: number,
  margen = MARGEN_VENTANA
): Ventana {
  const n = altos.length;
  if (n === 0) return { desde: 0, hasta: 0, altoArriba: 0, altoAbajo: 0 };
  const limiteSuperior = arriba - margen;
  const limiteInferior = abajo + margen;

  let inicio = 0;
  let desde = -1;
  let hasta = n;
  for (let i = 0; i < n; i++) {
    const fin = inicio + altos[i];
    if (desde < 0 && fin > limiteSuperior) desde = i;
    if (inicio >= limiteInferior) {
      hasta = i;
      break;
    }
    inicio = fin;
  }
  // La pantalla quedó por debajo de toda la lista: se pinta la última fila.
  if (desde < 0) desde = n - 1;
  if (hasta <= desde) hasta = Math.min(n, desde + 1);

  let altoArriba = 0;
  for (let i = 0; i < desde; i++) altoArriba += altos[i];
  let altoAbajo = 0;
  for (let i = hasta; i < n; i++) altoAbajo += altos[i];
  return { desde, hasta, altoArriba, altoAbajo };
}

/**
 * Alto que se supone de una fila NO medida todavía: el promedio de las ya
 * medidas. Con 41 px fijos, las filas reales (nombre en dos líneas, foto,
 * variantes desplegadas) quedaban más altas de lo supuesto; al medirlas, los
 * espaciadores cambiaban de golpe y la lista saltaba durante el scroll táctil.
 */
export function altoEstimadoPara(medidos: readonly number[]): number {
  if (medidos.length === 0) return ALTO_FILA_ESTIMADO;
  let suma = 0;
  for (const alto of medidos) suma += alto;
  return suma / medidos.length;
}

function iguales(a: Ventana, b: Ventana) {
  return (
    a.desde === b.desde &&
    a.hasta === b.hasta &&
    Math.abs(a.altoArriba - b.altoArriba) < 1 &&
    Math.abs(a.altoAbajo - b.altoAbajo) < 1
  );
}

/**
 * Pinta solo las filas cercanas a la pantalla de una tabla larga.
 *
 * Por qué: con cientos de filas montadas, desplazar la tabla de lado iba a ~3
 * cuadros por segundo (medido el 2026-12-08 con 541 filas), sobre todo con el
 * táctil. El costo crece con las filas dibujadas, no con las que se ven.
 *
 * Uso: cada elemento de la lista va en su propio `<tbody ref={medir} data-id>`;
 * antes de ellos un `<tbody ref={inicioRef}>` con una fila de `altoArriba` y,
 * después, otra de `altoAbajo`. El desplazamiento vertical puede ser el de la
 * página o el de cualquier contenedor: se escucha `scroll` en captura.
 *
 * Nunca hace `setState` por cuadro de scroll: solo cuando cambia el rango.
 */
export function useVentanaFilas(ids: readonly string[], activo = true) {
  const altos = useRef(new Map<string, number>());
  const inicioRef = useRef<HTMLTableSectionElement | null>(null);
  const idsRef = useRef(ids);
  const ultimoTop = useRef<number | null>(null);
  const [ventana, setVentana] = useState<Ventana>(() => ({
    desde: 0,
    hasta: Math.min(ids.length, FILAS_INICIALES),
    altoArriba: 0,
    altoAbajo: Math.max(ids.length - FILAS_INICIALES, 0) * ALTO_FILA_ESTIMADO,
  }));

  useLayoutEffect(() => {
    idsRef.current = ids;
  });

  const recalcular = useCallback(
    (forzar: boolean) => {
      if (!activo) return;
      const inicio = inicioRef.current;
      if (!inicio) return;
      const top = -inicio.getBoundingClientRect().top;
      // Desplazar de lado no mueve la lista hacia arriba/abajo: sin trabajo.
      if (!forzar && ultimoTop.current !== null && Math.abs(top - ultimoTop.current) < 1) return;
      ultimoTop.current = top;
      const lista = idsRef.current;
      const estimado = altoEstimadoPara([...altos.current.values()]);
      const altosLista = lista.map((id) => altos.current.get(id) ?? estimado);
      const siguiente = calcularVentana(altosLista, top, top + window.innerHeight);
      setVentana((previa) => (iguales(previa, siguiente) ? previa : siguiente));
    },
    [activo]
  );

  // La lista cambió (búsqueda, filtros, otro tramo): se recalcula.
  useLayoutEffect(() => {
    recalcular(true);
  }, [ids, recalcular]);

  useEffect(() => {
    if (!activo) return;
    let pendiente = 0;
    const planear = () => {
      if (pendiente) return;
      pendiente = requestAnimationFrame(() => {
        pendiente = 0;
        recalcular(false);
      });
    };
    document.addEventListener("scroll", planear, { capture: true, passive: true });
    window.addEventListener("resize", planear);
    return () => {
      document.removeEventListener("scroll", planear, true);
      window.removeEventListener("resize", planear);
      if (pendiente) cancelAnimationFrame(pendiente);
    };
  }, [activo, recalcular]);

  const observador = useRef<ResizeObserver | null>(null);
  /** `ref` de cada elemento: guarda su alto y avisa si cambia (variantes que se abren, etc.). */
  const medir = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      const id = el.dataset.id;
      if (id) altos.current.set(id, el.getBoundingClientRect().height);
      if (typeof ResizeObserver === "undefined") return;
      observador.current ??= new ResizeObserver((entradas) => {
        let cambio = false;
        for (const e of entradas) {
          const eid = (e.target as HTMLElement).dataset.id;
          if (!eid) continue;
          const alto = e.borderBoxSize?.[0]?.blockSize ?? e.contentRect.height;
          if (Math.abs((altos.current.get(eid) ?? 0) - alto) > 0.5) {
            altos.current.set(eid, alto);
            cambio = true;
          }
        }
        if (cambio) recalcular(true);
      });
      observador.current.observe(el);
      return () => observador.current?.unobserve(el);
    },
    [recalcular]
  );

  useEffect(
    () => () => {
      observador.current?.disconnect();
      observador.current = null;
    },
    []
  );

  return { ventana, medir, inicioRef };
}
