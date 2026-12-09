"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  CLAVE_VISTA_CATALOGO,
  VISTA_CATALOGO_INICIAL,
  leerVistaCatalogo,
  mismaVista,
  serializarVistaCatalogo,
  type VistaCatalogo,
} from "./vista-catalogo";

/**
 * Vista del catálogo del POS recordada en este navegador. Mismo patrón que la
 * vista Agrupado/Desglosado: con `useSyncExternalStore` el servidor y la
 * hidratación pintan la vista inicial y la guardada entra justo después, sin
 * error de hidratación.
 */
const oyentes = new Set<() => void>();
// Una sola referencia mientras la vista no cambie (si no, React repinta en bucle).
let actual: VistaCatalogo | null = null;

function leer(): VistaCatalogo {
  if (actual) return actual;
  let crudo: string | null = null;
  try {
    crudo = localStorage.getItem(CLAVE_VISTA_CATALOGO);
  } catch {
    // localStorage bloqueado: vista inicial.
  }
  actual = leerVistaCatalogo(crudo);
  return actual;
}

function suscribir(avisar: () => void) {
  oyentes.add(avisar);
  // Otra pestaña cambió la vista: se relee.
  const alCambiar = (e: StorageEvent) => {
    if (e.key !== CLAVE_VISTA_CATALOGO) return;
    const nueva = leerVistaCatalogo(e.newValue);
    if (actual && mismaVista(actual, nueva)) return;
    actual = nueva;
    avisar();
  };
  window.addEventListener("storage", alCambiar);
  return () => {
    oyentes.delete(avisar);
    window.removeEventListener("storage", alCambiar);
  };
}

export function useVistaCatalogo(): [VistaCatalogo, (cambio: Partial<VistaCatalogo>) => void] {
  const vista = useSyncExternalStore(suscribir, leer, () => VISTA_CATALOGO_INICIAL);
  const cambiar = useCallback((cambio: Partial<VistaCatalogo>) => {
    const siguiente = { ...leer(), ...cambio };
    if (mismaVista(leer(), siguiente)) return;
    actual = siguiente;
    try {
      localStorage.setItem(CLAVE_VISTA_CATALOGO, serializarVistaCatalogo(siguiente));
    } catch {
      // Sin localStorage no se recuerda, pero se cambia igual.
    }
    oyentes.forEach((avisar) => avisar());
  }, []);
  return [vista, cambiar];
}
