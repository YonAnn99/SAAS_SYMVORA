"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useCurrentTenant } from "@/hooks/use-current-tenant";
import {
  TODOS_ENCENDIDOS,
  normalizarModulos,
  type ClaveModulo,
  type Modulos,
} from "@/lib/modulos";
import {
  TICKET_CONFIG_DEFAULT,
  normalizarTicketConfig,
} from "@/features/pos/ticket-config";
import type { TicketConfig } from "@/lib/types/database";
import { plazosDeConfig, type PlazoDiferido } from "@/features/pedidos/pagos-diferidos";

/**
 * Modulos activos del negocio (ver `@/lib/modulos`).
 *
 * Un store compartido y no un fetch por componente: los leen el POS, el
 * dialogo de producto, las pestañas de Productos y los ajustes, y todos deben
 * cambiar en cuanto el dueño mueve un interruptor en Configuracion
 * (`setModulo`), sin recargar.
 *
 * Mientras carga (o si falla) devuelve TODOS encendidos: no se esconde nada
 * por un fallo de red.
 */
interface ModulosStore {
  tenantId: string | null;
  modulos: Modulos;
  /**
   * `pos_config.terminal_externa`: el negocio declaró una terminal de tarjeta
   * no integrada. Vive aquí porque sale del mismo `configuracion_json` y así
   * el POS cambia en cuanto el dueño mueve el interruptor. `null` = cargando.
   */
  terminalExterna: boolean | null;
  /** `configuracion_json.tema_panel`: "symvora" = el panel no pinta el tema Armada. `null` = el tema sigue al plan. */
  temaPanel: string | null;
  cargando: boolean;
  cargar: (tenantId: string) => Promise<void>;
  setModulo: (clave: ClaveModulo, valor: boolean) => void;
  setTerminalExterna: (valor: boolean) => void;
  /** `pos_config.pagos_diferidos` normalizado: los plazos que ofrece el negocio en los pedidos. */
  pagosDiferidos: PlazoDiferido[];
  setPagosDiferidos: (valor: PlazoDiferido[]) => void;
  /** `configuracion_json.ticket_config` normalizado. Por defecto, el ticket de siempre. */
  ticketConfig: TicketConfig;
  setTicketConfig: (valor: TicketConfig) => void;
}

const useModulosStore = create<ModulosStore>((set, get) => ({
  tenantId: null,
  modulos: TODOS_ENCENDIDOS,
  terminalExterna: null,
  pagosDiferidos: [],
  temaPanel: null,
  ticketConfig: TICKET_CONFIG_DEFAULT,
  cargando: false,
  cargar: async (tenantId) => {
    if (get().tenantId === tenantId || get().cargando) return;
    set({ cargando: true });
    try {
      const supabase = createSupabaseBrowserClient();
      const { data } = await supabase
        .from("tenant_settings")
        .select("configuracion_json")
        .eq("tenant_id", tenantId)
        .maybeSingle();
      const json = (data?.configuracion_json ?? null) as {
        modulos_activos?: unknown;
        pos_config?: { terminal_externa?: unknown; pagos_diferidos?: unknown } | null;
        ticket_config?: unknown;
        tema_panel?: unknown;
      } | null;
      set({
        tenantId,
        modulos: normalizarModulos(json?.modulos_activos),
        terminalExterna: json?.pos_config?.terminal_externa === true,
        pagosDiferidos: plazosDeConfig(json?.pos_config?.pagos_diferidos),
        temaPanel: json?.tema_panel === "symvora" ? "symvora" : null,
        ticketConfig: normalizarTicketConfig(json?.ticket_config),
      });
    } catch {
      // Ante un fallo de red no se bloquea "Tarjeta": misma regla que los modulos.
      set({ tenantId, modulos: TODOS_ENCENDIDOS, terminalExterna: true, temaPanel: null, ticketConfig: TICKET_CONFIG_DEFAULT });
    } finally {
      set({ cargando: false });
    }
  },
  setModulo: (clave, valor) => set((s) => ({ modulos: { ...s.modulos, [clave]: valor } })),
  setTerminalExterna: (valor) => set({ terminalExterna: valor }),
  setPagosDiferidos: (valor) => set({ pagosDiferidos: valor }),
  setTicketConfig: (valor) => set({ ticketConfig: valor }),
}));

export function useModulos() {
  const { tenantId } = useCurrentTenant();
  const {
    modulos,
    terminalExterna,
    pagosDiferidos,
    temaPanel,
    ticketConfig,
    cargar,
    setModulo,
    setTerminalExterna,
    setPagosDiferidos,
    setTicketConfig,
  } = useModulosStore();

  useEffect(() => {
    if (tenantId) void cargar(tenantId);
  }, [tenantId, cargar]);

  // Ya cargó la configuración de ESTE negocio (no el valor por defecto de antes).
  const listoTema = useModulosStore((s) => s.tenantId !== null && s.tenantId === tenantId && !s.cargando);

  return { modulos, setModulo, terminalExterna, setTerminalExterna, pagosDiferidos, setPagosDiferidos, temaPanel, listoTema, ticketConfig, setTicketConfig };
}
