import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { leerPorTramos } from "@/lib/leer-por-tramos";
import type { Caja } from "@/lib/types/database";
import { fetchMovements, fetchTotalesPorMetodo } from "./cash-register-service";
import {
  cifrasDeCajaAbierta,
  cifrasDeCorteCerrado,
  numeroDeCaja,
  totalesDeCorte,
  type CifrasCorte,
} from "../cortes";
import type { TotalesMetodo } from "../totales-metodo";

/** Una caja del negocio con lo necesario para la pantalla de Cortes. */
export interface FilaCorte {
  caja: Caja;
  sucursalNombre: string | null;
  cajero: string;
  /** Desglose por método: guardado al cerrar, o en vivo si la caja sigue abierta. `null` en cierres anteriores a la 163. */
  totales: TotalesMetodo | null;
  /** Caja todavía abierta: no tiene real ni diferencia. */
  abierta: boolean;
  cifras: CifrasCorte;
}

export interface FiltrosCortes {
  /** Periodo de cierre (cajas cerradas). */
  desde: Date;
  hasta: Date;
  usuarioId: string | null;
  sucursalId: string | null;
}

export interface CajeroCortes {
  user_id: string;
  etiqueta: string;
}

/** Nombre a mostrar de los miembros del negocio (lo mismo que en Ventas). */
export async function fetchCajerosDelNegocio(tenantId: string): Promise<CajeroCortes[]> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("get_tenant_members", { p_tenant_id: tenantId });
  if (error) throw error;
  return (
    (data ?? []) as { user_id: string; user_email: string; user_nombre: string | null }[]
  ).map((m) => ({
    user_id: m.user_id,
    etiqueta: m.user_nombre?.trim() || m.user_email,
  }));
}

function aplicarFiltros<Q extends { eq: (c: string, v: string) => Q }>(
  consulta: Q,
  filtros: { usuarioId: string | null; sucursalId: string | null }
): Q {
  let q = consulta;
  if (filtros.usuarioId) q = q.eq("usuario_id", filtros.usuarioId);
  if (filtros.sucursalId) q = q.eq("sucursal_id", filtros.sucursalId);
  return q;
}

type CajaConSucursal = Caja & {
  sucursal: { nombre: string } | null;
  /** Desglose por método al cerrar (jsonb; NULL en cierres anteriores a la 163). */
  totales_metodo?: unknown;
};

/**
 * Cortes cerrados del periodo, más recientes primero. Se leen por tramos: un
 * negocio con muchos cierres no debe ver la lista cortada en silencio.
 */
export async function fetchCortesCerrados(
  tenantId: string,
  filtros: FiltrosCortes
): Promise<CajaConSucursal[]> {
  const supabase = createSupabaseBrowserClient();
  return leerPorTramos<CajaConSucursal>((desde, hasta) => {
    const consulta = supabase
      .from("cajas")
      .select("*, sucursal:sucursales!sucursal_id(nombre)")
      .eq("tenant_id", tenantId)
      .eq("estado", "CERRADA")
      .gte("fecha_cierre", filtros.desde.toISOString())
      .lte("fecha_cierre", filtros.hasta.toISOString());
    return aplicarFiltros(consulta, filtros)
      .order("fecha_cierre", { ascending: false })
      .order("id")
      .range(desde, hasta);
  });
}

/** Cajas abiertas ahora, con sus totales por método calculados en vivo. */
async function fetchCajasAbiertas(
  tenantId: string,
  filtros: Pick<FiltrosCortes, "usuarioId" | "sucursalId">
): Promise<CajaConSucursal[]> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await aplicarFiltros(
    supabase
      .from("cajas")
      .select("*, sucursal:sucursales!sucursal_id(nombre)")
      .eq("tenant_id", tenantId)
      .eq("estado", "ABIERTA"),
    filtros
  ).order("fecha_apertura", { ascending: false });
  if (error) throw error;
  return (data as unknown as CajaConSucursal[] | null) ?? [];
}

/**
 * Arma las filas de la pantalla: cierres del periodo y las cajas abiertas
 * (estas últimas, arriba y con totales al momento).
 */
export async function fetchFilasCortes(
  tenantId: string,
  filtros: FiltrosCortes,
  cajeros: CajeroCortes[]
): Promise<FilaCorte[]> {
  const nombres = new Map(cajeros.map((c) => [c.user_id, c.etiqueta]));
  const nombreDe = (usuarioId: string) => nombres.get(usuarioId) ?? "—";

  const [abiertas, cerradas] = await Promise.all([
    fetchCajasAbiertas(tenantId, filtros),
    fetchCortesCerrados(tenantId, filtros),
  ]);

  // Caja abierta: efectivo en vivo (mismo RPC que Finanzas) y entradas/salidas sumadas de sus movimientos.
  const filasAbiertas = await Promise.all(
    abiertas.map(async (c): Promise<FilaCorte> => {
      const [totales, movimientos] = await Promise.all([
        fetchTotalesPorMetodo(tenantId, c.usuario_id, c.fecha_apertura, c.sucursal_id),
        fetchMovements(c.id),
      ]);
      const entradas = movimientos
        .filter((m) => m.tipo === "ENTRADA")
        .reduce((s, m) => s + numeroDeCaja(m.monto), 0);
      const salidas = movimientos
        .filter((m) => m.tipo === "SALIDA")
        .reduce((s, m) => s + numeroDeCaja(m.monto), 0);
      return {
        caja: c,
        sucursalNombre: c.sucursal?.nombre ?? null,
        cajero: nombreDe(c.usuario_id),
        totales,
        abierta: true,
        cifras: cifrasDeCajaAbierta({
          fondo: numeroDeCaja(c.fondo_inicial),
          efectivoVivo: totales.efectivo,
          entradas,
          salidas,
        }),
      };
    })
  );

  const filasCerradas: FilaCorte[] = cerradas.map((c) => ({
    caja: c,
    sucursalNombre: c.sucursal?.nombre ?? null,
    cajero: nombreDe(c.usuario_id),
    totales: totalesDeCorte(c.totales_metodo),
    abierta: false,
    cifras: cifrasDeCorteCerrado({
      fondo: numeroDeCaja(c.fondo_inicial),
      efectivo: numeroDeCaja(c.total_ventas),
      entradas: numeroDeCaja(c.total_entradas),
      salidas: numeroDeCaja(c.total_salidas),
      esperado: numeroDeCaja(c.saldo_esperado),
      real: numeroDeCaja(c.saldo_real),
      diferencia: numeroDeCaja(c.diferencia),
    }),
  }));

  return [...filasAbiertas, ...filasCerradas];
}
