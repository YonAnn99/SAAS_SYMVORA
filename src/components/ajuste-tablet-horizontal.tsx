"use client";

import { useLayoutEffect } from "react";
import { aplicarViewport, viewportDeseado } from "@/lib/viewport-tablet";

/**
 * Tablet en horizontal → vista de escritorio, en el panel y en el login. Corre antes del primer
 * pintado (`useLayoutEffect`), sin `<script>`. Al desmontarse (salir del panel) vuelve el viewport normal.
 * La landing y el catálogo público no lo montan.
 */
export function AjusteTabletHorizontal() {
  useLayoutEffect(() => {
    const aplicar = () => aplicarViewport(viewportDeseado, 1024);
    aplicar();
    // Además de `resize`: al girar la tablet y al volver a la página desde el caché de ida y vuelta
    // (Safari/iPad) el navegador puede conservar el viewport anterior y la página se ve estirada.
    // Un segundo pase tras el giro cubre los navegadores que actualizan `screen` con retraso.
    let tardio = 0;
    const alGirar = () => {
      aplicar();
      window.clearTimeout(tardio);
      tardio = window.setTimeout(aplicar, 300);
    };
    window.addEventListener("resize", aplicar);
    window.addEventListener("orientationchange", alGirar);
    window.addEventListener("pageshow", alGirar);
    return () => {
      window.clearTimeout(tardio);
      window.removeEventListener("resize", aplicar);
      window.removeEventListener("orientationchange", alGirar);
      window.removeEventListener("pageshow", alGirar);
      aplicarViewport(() => "normal", 1024);
    };
  }, []);
  return null;
}
