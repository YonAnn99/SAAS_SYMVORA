"use client";

import { useSyncExternalStore } from "react";
import { nieveActiva } from "@/lib/nieve-navidena";

/**
 * Gorro de Santa sobre el botón de tema, en la temporada navideña (ver
 * `lib/nieve-navidena.ts`). Solo se ve en tema claro: es la invitación a pasarse
 * al oscuro, donde cae la nieve. Fuera de temporada no sale nada.
 *
 * El gorro se apoya SOBRE LA CIRCUNFERENCIA del botón, en la parte de arriba a la
 * izquierda: su centro cae en el borde del círculo, así que la luna queda libre.
 * El botón debe ser `relative`.
 */

/** Ancho del gorro frente al diámetro del botón. */
const ANCHO_REL = 0.6;
/** Ángulo sobre el borde (grados, 0 = derecha, −90 = arriba): −120 = arriba a la izquierda. */
const ANGULO_GRADOS = -120;
/** Cuánto se separa el centro del gorro hacia afuera del borde, en px. */
const SEPARACION_PX = 1;

const sinSuscribir = () => () => {};
const enTemporada = () => nieveActiva(new Date());
// En el servidor no hay fecha: no se pinta el gorro hasta montar en el cliente.
const fueraDeServidor = () => false;

export function GorroNavideno({
  oculto,
  diametro,
}: {
  /** true en oscuro o antes de montar. */
  oculto: boolean;
  /** Diámetro del botón al que se ancla el gorro, en px. */
  diametro: number;
}) {
  const activo = useSyncExternalStore(sinSuscribir, enTemporada, fueraDeServidor);
  if (oculto || !activo) return null;

  // Centro del gorro: un punto del círculo del botón (radio D/2), un poco hacia afuera.
  const radio = diametro / 2;
  const rad = (ANGULO_GRADOS * Math.PI) / 180;
  const cx = radio + (radio + SEPARACION_PX) * Math.cos(rad);
  const cy = radio + (radio + SEPARACION_PX) * Math.sin(rad);
  const ancho = diametro * ANCHO_REL;

  return (
    // eslint-disable-next-line @next/next/no-img-element -- imagen decorativa de 4 KB; next/image no aporta aquí
    <img
      src="/navidad/gorro-santa.webp"
      alt=""
      aria-hidden="true"
      draggable={false}
      className="pointer-events-none absolute"
      style={{
        width: `${ancho}px`,
        left: `${cx - ancho / 2}px`,
        top: `${cy - ancho / 2}px`,
      }}
    />
  );
}
