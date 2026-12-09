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

export type ModoViewport = "escritorio" | "celular" | "normal";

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
 * - Tablet táctil en HORIZONTAL (lado corto ≥ 500 px y < 1024) → "escritorio": se ve como una laptop.
 *   Las tablets de 8" (Samsung Tab A) miden ~530–600 px de lado corto en px CSS (por eso el mínimo es 500).
 * - Tablet táctil en VERTICAL → se ve como el CELULAR, del tamaño que sea: si su ancho llega a 768 px (iPad,
 *   tablets de 10") el diseño pasaría a tablas, así que se fija un ancho de 767 px ("celular") y el navegador
 *   lo amplía para llenar la pantalla. Las de ancho menor ya se ven como celular: "normal".
 * - Celular (lado corto < 500 px), equipos sin táctil y tablets con lado corto ≥ 1024 → "normal".
 */
export function viewportDeseado(e: EntradaViewport, ancho = 1024, ladoMinimo = 500): ModoViewport {
  if (!e.tactil || e.ladoCorto < ladoMinimo || e.ladoCorto >= ancho) return "normal";
  if (e.horizontal) return "escritorio";
  return e.ladoCorto >= 768 ? "celular" : "normal";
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
  // `initial-scale=1` con `width=1024` NO encoge la página: una tablet de 800 px muestra solo un pedazo del
  // diseño de 1024 (cortado a la derecha, medido en una Samsung de 8"). La escala debe ser lo que cabe:
  // ancho visible de la pantalla en su orientación actual / ancho del diseño, sin pasar de 1 (en "celular"
  // sí puede pasar de 1: se amplía el diseño de 767 px para llenar la pantalla).
  const visible = horizontal ? ladoLargo : ladoCorto;
  const base = modo === "celular" ? 767 : ancho;
  const escala = Math.floor((visible / base) * 1000) / 1000;
  const fija = modo === "celular" ? escala : Math.min(1, escala);
  const nuevo =
    modo === "escritorio" || modo === "celular"
      ? "width=" + base + ", initial-scale=" + fija + ", minimum-scale=" + fija + ", maximum-scale=5"
      : original;
  if (meta.getAttribute("content") !== nuevo) meta.setAttribute("content", nuevo);
}
