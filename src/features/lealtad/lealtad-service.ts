import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { leerPorTramos } from "@/lib/leer-por-tramos";
import { inicioDeSemana, type SelloParaPanel } from "./lealtad";
import type { EstadoTarjeta, IconoSello, ProgramaLealtad, TarjetaLealtad, TipoPremio, PaletaTarjeta } from "./types";

/**
 * Acceso a datos de las tarjetas de lealtad (migracion 115).
 *
 * Lecturas directas con RLS (cada quien ve las de su negocio). Escrituras:
 * el programa por tabla (RLS `loyalty.manage`); tarjetas y sellos SOLO por
 * RPC, que generan el codigo y dejan el movimiento.
 */

export interface TarjetaConCliente extends TarjetaLealtad {
  cliente: { nombre: string; email: string | null; telefono: string | null; es_entreno?: boolean | null } | null;
}

export interface ProgramaInput {
  nombre: string;
  sellos_meta: number;
  premio_descripcion: string;
  premio_tipo: TipoPremio;
  premio_producto_id: string | null;
  premio_valor: number | null;
  compra_minima: number;
  paleta: PaletaTarjeta;
  color_acento: string | null;
  icono_sello: IconoSello;
  color_fondo: string | null;
  /** Migracion 121. `codigo_alta` no va: lo genera la base. */
  alta_publica: boolean;
  aviso_privacidad_url: string | null;
  activo: boolean;
}

export interface ResumenLealtad {
  tarjetasActivas: number;
  sellosDelMes: number;
  canjesDelMes: number;
  /** Sellos de las ultimas `SEMANAS_PANEL` semanas, para las metricas y la grafica del panel. */
  sellosRecientes: SelloParaPanel[];
}

/** Semanas que cubre la grafica del panel (y la frecuencia de visitas). */
export const SEMANAS_PANEL = 8;

export async function fetchPrograma(tenantId: string): Promise<ProgramaLealtad | null> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("programas_lealtad")
    .select("*")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw error;
  return (data as ProgramaLealtad | null) ?? null;
}

/** Crea o actualiza el programa del negocio (uno por negocio). */
export async function guardarPrograma(tenantId: string, input: ProgramaInput): Promise<ProgramaLealtad> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("programas_lealtad")
    .upsert(
      {
        tenant_id: tenantId,
        ...input,
        // El producto solo va con premio de producto y el valor con $ o %: la
        // base lo exige (CHECK de la migracion 115).
        premio_producto_id: input.premio_tipo === "producto" ? input.premio_producto_id : null,
        premio_variante_id: null,
        premio_valor: input.premio_tipo === "producto" ? null : input.premio_valor,
      },
      { onConflict: "tenant_id" }
    )
    .select("*")
    .single();
  if (error) throw error;
  return data as ProgramaLealtad;
}

export async function fetchTarjetas(tenantId: string): Promise<TarjetaConCliente[]> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("tarjetas_lealtad")
    .select("*, cliente:clientes(nombre, email, telefono, es_entreno)")
    .eq("tenant_id", tenantId)
    .order("ultima_visita", { ascending: false, nullsFirst: false })
    .order("creado_en", { ascending: false });
  if (error) throw error;
  return (data ?? []) as TarjetaConCliente[];
}

/**
 * Tarjetas activas, sellos y premios del mes en curso, y los sellos de las
 * ultimas `SEMANAS_PANEL` semanas (una sola consulta cubre las dos ventanas).
 */
export async function fetchResumen(tenantId: string, ahora = new Date()): Promise<ResumenLealtad> {
  const supabase = createSupabaseBrowserClient();
  const inicioMes = new Date(ahora.getFullYear(), ahora.getMonth(), 1);
  const inicioSemanas = inicioDeSemana(ahora);
  inicioSemanas.setDate(inicioSemanas.getDate() - 7 * (SEMANAS_PANEL - 1));
  const desde = inicioMes < inicioSemanas ? inicioMes : inicioSemanas;

  const [{ count: activas }, movimientos] = await Promise.all([
    supabase
      .from("tarjetas_lealtad")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("activa", true),
    // Antes `.limit(10000)`, pero Supabase entrega 1,000 como maximo: con mas de
    // 1,000 sellos en el periodo el panel contaba de menos. Por tramos, con tope.
    leerPorTramos(
      (desde_, hasta) =>
        supabase
          .from("movimientos_lealtad")
          .select("tipo, tarjeta_id, creado_en")
          .eq("tenant_id", tenantId)
          .in("tipo", ["sello", "canje"])
          .gte("creado_en", desde.toISOString())
          .order("creado_en", { ascending: false })
          .order("id")
          .range(desde_, hasta),
      { maximo: 10000 }
    ),
  ]);
  const filas = (movimientos ?? []) as { tipo: string; tarjeta_id: string; creado_en: string }[];
  const delMes = filas.filter((m) => new Date(m.creado_en) >= inicioMes);
  return {
    tarjetasActivas: activas ?? 0,
    sellosDelMes: delMes.filter((m) => m.tipo === "sello").length,
    canjesDelMes: delMes.filter((m) => m.tipo === "canje").length,
    sellosRecientes: filas
      .filter((m) => m.tipo === "sello" && new Date(m.creado_en) >= inicioSemanas)
      .map(({ tarjeta_id, creado_en }) => ({ tarjeta_id, creado_en })),
  };
}

export async function emitirTarjeta(clienteId: string): Promise<EstadoTarjeta> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("emitir_tarjeta_lealtad", { p_cliente_id: clienteId });
  if (error) throw error;
  return data as EstadoTarjeta;
}

/** «Cambiar codigo» del QR del mostrador: los carteles impresos dejan de servir. */
export async function regenerarCodigoAlta(tenantId: string): Promise<string> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("regenerar_codigo_alta_lealtad", { p_tenant_id: tenantId });
  if (error) throw error;
  return data as string;
}

export async function ajustarSellos(tarjetaId: string, cantidad: number, nota: string): Promise<EstadoTarjeta> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("ajustar_sellos_lealtad", {
    p_tarjeta_id: tarjetaId,
    p_cantidad: cantidad,
    p_nota: nota || null,
  });
  if (error) throw error;
  return data as EstadoTarjeta;
}

/** Tarjeta por el codigo escaneado (POS). RLS: solo las del propio negocio. */
/** Una tarjeta por su id (para volver a adjuntar la de un pedido al editarlo, migración 168). */
export async function tarjetaPorId(id: string): Promise<TarjetaConCliente | null> {
  const { data, error } = await createSupabaseBrowserClient()
    .from("tarjetas_lealtad")
    .select("*, cliente:clientes(nombre, email, telefono, es_entreno)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data as TarjetaConCliente | null) ?? null;
}

export async function tarjetaPorCodigo(codigo: string): Promise<TarjetaConCliente | null> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("tarjetas_lealtad")
    .select("*, cliente:clientes(nombre, email, telefono, es_entreno)")
    .eq("codigo", codigo)
    .maybeSingle();
  if (error) throw error;
  return (data as TarjetaConCliente | null) ?? null;
}

/**
 * Estado de las dinámicas (nivel, gasto, puntos, VIP) de una tarjeta. Solo aplica al plan especial
 * (migración 153); en otro negocio la base responde `dinamicas: false` y el POS no lo usa.
 */
export interface EstadoDinamicas {
  dinamicas: boolean;
  nivel: { nombre: string; descuento_pct: number; gasto_minimo: number } | null;
  siguiente_nivel: { nombre: string; gasto_minimo: number } | null;
  gasto_historico: number;
  puntos: number;
  nombre_puntos: string;
  cashback_activo: boolean;
  cashback_pct: number;
  puntos_por_peso: number;
  /** Puntos que valen $1 al canjear (migración 158). Una pestaña con el código viejo no lo trae: tratar como 1. */
  puntos_para_un_peso?: number;
  niveles_activos: boolean;
  mostrar_gasto_en_pase: boolean;
  regla_vip: string | null;
  permite_niveles: boolean;
  permite_cashback: boolean;
  descuento_de_nivel_aplicable: boolean;
  /** Promo relampago vigente hoy (solo se muestra; el cajero la aplica). */
  promo_texto: string | null;
  cumple_texto: string | null;
  cumple_disponible: boolean;
  /** Parte B (migracion 156). */
  compartida_activa: boolean;
  permite_compartida: boolean;
  compartida_bono_pts: number;
  cupon_disponible: boolean;
  reactivacion_pct: number;
  reactivacion_dias: number;
  reactivacion_texto: string | null;
  inactiva: boolean;
}

/** Entrega el regalo de cumpleanos de la tarjeta (una vez al ano). Devuelve el estado nuevo. */
export async function entregarCumpleLealtad(tarjetaId: string): Promise<EstadoDinamicas> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("entregar_cumple_lealtad", { p_tarjeta_id: tarjetaId });
  if (error) throw error;
  return data as EstadoDinamicas;
}

export async function estadoDinamicas(tarjetaId: string): Promise<EstadoDinamicas | null> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("estado_dinamicas_tarjeta", { p_tarjeta_id: tarjetaId });
  if (error) throw error;
  return (data as EstadoDinamicas | null) ?? null;
}

/** Tarjeta de un cliente (POS, al elegirlo en el selector). */
export async function tarjetaDeCliente(clienteId: string): Promise<TarjetaConCliente | null> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("tarjetas_lealtad")
    .select("*, cliente:clientes(nombre, email, telefono, es_entreno)")
    .eq("cliente_id", clienteId)
    .maybeSingle();
  if (error) throw error;
  return (data as TarjetaConCliente | null) ?? null;
}

/** Mensaje legible de un error de Supabase/Postgres (los RPC ya hablan en español). */
export function mensajeDeError(error: unknown, porDefecto: string): string {
  const mensaje = (error as { message?: unknown } | null)?.message;
  // Los codigos del nivel de suscripcion (migracion 140) no son para mostrarse: la interfaz ya esconde
  // lo que el nivel no incluye y esto solo cubre quien se salta la pantalla.
  if (typeof mensaje === "string" && /^plan_sin_|^limite_/.test(mensaje.trim())) return porDefecto;
  return typeof mensaje === "string" && mensaje.trim() ? mensaje : porDefecto;
}
