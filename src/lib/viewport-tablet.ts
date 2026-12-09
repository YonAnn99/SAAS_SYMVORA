/**
 * Tablet en horizontal = vista de escritorio.
 *
 * El panel pasa a escritorio desde 1024 px de ANCHO CSS (`lg`). Una tablet táctil de 8–10" en horizontal
 * puede medir 800–960 px y se quedaba con la vista de celular. Aquí se decide si el `viewport` debe fingir
 * 1024 px: el navegador escala la página para que quepa y todo el panel ve escritorio sin tocar componentes.
 *
 * IMPORTANTE: `viewportDeseado` y `aplicarViewport` se SERIALIZAN (`toString()`) para el script en línea, así
 * que no pueden usar nada de fuera de su cuerpo: ni constantes, ni imports, ni funciones de este archivo.
 */

export type ModoViewport = "escritorio" | "normal";

export interface EntradaViewport {
  /** Pantalla táctil (`pointer: coarse` o puntos de contacto). */
  tactil: boolean;
  /** Lado corto de la pantalla en px CSS (`min(screen.width, screen.height)`). */
  ladoCorto: number;
  /** Lado largo de la pantalla en px CSS. */
  ladoLargo: number;
  /** Orientación horizontal. */
  horizontal: boolean;
}

/**
 * Tablet táctil (lado corto entre 500 y 1023 px) → "escritorio" en CUALQUIER orientación: se ve como una
 * laptop, con el diseño de 1024 px escalado para caber. Las tablets de 8" (~533 px de lado corto) también
 * entran; el texto sale chico y se amplía con pellizco.
 * Celular (lado corto < 500), equipos sin táctil y tablets con lado corto ≥ 1024 → "normal" (sin tocar).
 */
export function viewportDeseado(e: EntradaViewport, ancho = 1024, ladoMinimo = 500): ModoViewport {
  if (!e.tactil || e.ladoCorto < ladoMinimo || e.ladoCorto >= ancho) return "normal";
  return "escritorio";
}

/**
 * Aplica el viewport según la pantalla actual. Lee `screen` (no `innerWidth`), así cambiar el viewport no
 * vuelve a disparar la decisión en un ciclo. Guarda el contenido original del meta para restaurarlo al
 * volver a vertical.
 */
export function aplicarViewport(decidir: (e: EntradaViewport, ancho: number) => ModoViewport, ancho: number) {
  const meta = document.querySelector('meta[name="viewport"]');
  if (!meta) return;
  if (!meta.getAttribute("data-original")) {
    meta.setAttribute("data-original", meta.getAttribute("content") || "");
  }
  const original = meta.getAttribute("data-original") || "";
  const ladoCorto = Math.min(screen.width, screen.height);
  const ladoLargo = Math.max(screen.width, screen.height);
  const tactil = (navigator.maxTouchPoints || 0) > 0 || window.matchMedia("(pointer: coarse)").matches;
  const horizontal = window.matchMedia("(orientation: landscape)").matches;
  const modo = decidir({ tactil, ladoCorto, ladoLargo, horizontal }, ancho);
  // La escala es lo que cabe: ancho visible de la pantalla (en su orientación actual) / 1024, sin pasar de 1.
  // Con `initial-scale=1` y `width=1024` la página se cortaba a la derecha en una tablet de 8" (≈533 px).
  const visible = horizontal ? ladoLargo : ladoCorto;
  const escala = Math.min(1, Math.floor((visible / ancho) * 1000) / 1000);
  const nuevo =
    modo === "escritorio"
      ? "width=" + ancho + ", initial-scale=" + escala + ", minimum-scale=" + escala + ", maximum-scale=5"
      : original;
  if (meta.getAttribute("content") !== nuevo) meta.setAttribute("content", nuevo);
}
