"use client";

import { useEffect } from "react";
import { usePlan } from "@/hooks/use-plan";
import { useModulos } from "@/hooks/use-modulos";
import { TEMA_ARMADA, debePintarTemaArmada, olvidarTema, recordarTema } from "@/lib/tema-plan";

/**
 * Pone `data-tema="armada"` en <html> cuando el negocio tiene el plan especial Armada
 * (`tenants.plan_especial`). Los colores viven en `globals.css`. Solo cambia la paleta:
 * el logo, el menú y los textos siguen igual.
 *
 * Además recuerda el tema en este navegador (`lib/tema-plan.ts`) para que la siguiente carga lo
 * pinte desde el primer instante. Solo decide cuando el plan ya cargó (`listo`): antes no toca nada.
 */
export function TemaPlan() {
  const { planEspecial, listo } = usePlan();
  const { temaPanel, listoTema } = useModulos();

  useEffect(() => {
    if (!listo || !listoTema) return;
    const raiz = document.documentElement;
    if (debePintarTemaArmada(planEspecial, temaPanel)) {
      raiz.dataset.tema = TEMA_ARMADA;
      recordarTema(TEMA_ARMADA);
    } else {
      delete raiz.dataset.tema;
      olvidarTema();
    }
    return () => {
      delete raiz.dataset.tema;
    };
  }, [planEspecial, listo, temaPanel, listoTema]);

  return null;
}
