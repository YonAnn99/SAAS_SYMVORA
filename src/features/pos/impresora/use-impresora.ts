"use client";

/**
 * La impresora de tickets de ESTE equipo: cual es, el ancho del papel y si
 * imprime sola al cobrar. Se guarda en `localStorage` (la impresora es del
 * equipo, no del negocio: la caja 1 tiene la suya y el celular del repartidor
 * la suya).
 *
 * La conexion vive en memoria del modulo, compartida por el POS, el ticket y
 * Reportes. Al recargar, o cuando la impresora se duerme y vuelve, se reabre
 * SOLA (`reconectarImpresora`, sin selector). El selector del navegador solo
 * se abre con un toque del usuario (`conGesto`): la impresion automatica al
 * cobrar nunca lo abre.
 */

import { useSyncExternalStore } from "react";
import * as Sentry from "@sentry/nextjs";
import {
  conexionesDisponibles,
  elegirImpresora,
  reconectarImpresora,
  type AlPerderse,
  type Conexion,
  type TipoConexion,
} from "./conexiones";
import type { AnchoPapel } from "./escpos";

export interface ConfigImpresora {
  tipo: TipoConexion;
  nombre: string | null;
  /** Id del dispositivo (Bluetooth). Ausente en configuraciones anteriores. */
  id?: string | null;
  ancho: AnchoPapel;
  /** Imprimir sola al completar una venta. */
  auto: boolean;
  baudios: number;
}

export type EstadoConexion = "sin-configurar" | "desconectada" | "conectando" | "lista" | "error";

export interface EstadoImpresora {
  config: ConfigImpresora | null;
  estado: EstadoConexion;
  mensaje: string | null;
  soportadas: TipoConexion[];
}

const CLAVE = "symvora_impresora_tickets";
/** Espera antes de reintentar sola tras perder el enlace. */
const ESPERA_REINTENTO_MS = 1500;
/** Minimo entre reintentos al volver la pestana a primer plano. */
const ESPERA_VUELTA_MS = 10_000;

let conexion: Conexion | null = null;
/** Identifica la conexion vigente: un aviso de una conexion ya cerrada se ignora. */
let marcaConexion: object | null = null;
let reconexionPendiente = false;
let ultimoIntentoSolo = 0;
const oyentes = new Set<() => void>();

function leerConfig(): ConfigImpresora | null {
  try {
    const crudo = window.localStorage.getItem(CLAVE);
    return crudo ? (JSON.parse(crudo) as ConfigImpresora) : null;
  } catch {
    return null;
  }
}

function guardarConfig(config: ConfigImpresora | null) {
  try {
    if (config) window.localStorage.setItem(CLAVE, JSON.stringify(config));
    else window.localStorage.removeItem(CLAVE);
  } catch {
    // Sin almacenamiento (modo privado): vale para esta sesion.
  }
}

const SIN_VENTANA: EstadoImpresora = {
  config: null,
  estado: "sin-configurar",
  mensaje: null,
  soportadas: [],
};

let actual: EstadoImpresora = SIN_VENTANA;
let inicializado = false;

function publicar(parcial: Partial<EstadoImpresora>) {
  actual = { ...actual, ...parcial };
  oyentes.forEach((avisar) => avisar());
}

function inicializar() {
  if (inicializado || typeof window === "undefined") return;
  inicializado = true;
  const config = leerConfig();
  actual = {
    config,
    estado: config ? "desconectada" : "sin-configurar",
    mensaje: null,
    soportadas: conexionesDisponibles(),
  };
  // Al volver a la pestana (o al despertar el equipo) se intenta reabrir sola.
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible" || conexion || !actual.config) return;
      if (Date.now() - ultimoIntentoSolo < ESPERA_VUELTA_MS) return;
      void reconectarSola();
    });
  }
}

/** Aviso de que la impresora de ESTA conexion se desconecto por su cuenta. */
function alPerder(marca: object): AlPerderse {
  return () => {
    if (marcaConexion !== marca) return;
    conexion = null;
    marcaConexion = null;
    publicar({ estado: "desconectada", mensaje: null });
    setTimeout(() => void reconectarSola(), ESPERA_REINTENTO_MS);
  };
}

/**
 * Reabre la impresora guardada SIN selector. `true` si quedo lista. Nunca
 * abre el selector del navegador (eso necesita un toque).
 */
async function reconectarSola(): Promise<boolean> {
  inicializar();
  const config = actual.config;
  if (!config) return false;
  if (conexion) return true;
  if (reconexionPendiente) return false;
  reconexionPendiente = true;
  ultimoIntentoSolo = Date.now();
  publicar({ estado: "conectando" });
  try {
    const marca = {};
    const c = await reconectarImpresora(
      config.tipo,
      { nombre: config.nombre, id: config.id ?? null },
      config.baudios,
      alPerder(marca)
    );
    if (c) {
      conexion = c;
      marcaConexion = marca;
      publicar({ estado: "lista", mensaje: null });
      return true;
    }
    publicar({ estado: "desconectada", mensaje: null });
    return false;
  } finally {
    reconexionPendiente = false;
  }
}

/** Reabre la impresora guardada sin selector (lo usa el boton «Reconectar»). */
export async function reconectarImpresoraGuardada(): Promise<boolean> {
  return reconectarSola();
}

function suscribir(avisar: () => void) {
  inicializar();
  oyentes.add(avisar);
  // Una vez por carga: reabre sola la impresora guardada.
  if (!ultimoIntentoSolo && actual.config && !conexion) void reconectarSola();
  return () => oyentes.delete(avisar);
}

export function useImpresora(): EstadoImpresora {
  return useSyncExternalStore(
    suscribir,
    () => {
      inicializar();
      return actual;
    },
    () => SIN_VENTANA
  );
}

/** Elige y conecta una impresora (necesita el toque del usuario). */
export async function conectarImpresora(tipo: TipoConexion): Promise<void> {
  inicializar();
  publicar({ estado: "conectando", mensaje: null });
  try {
    marcaConexion = null;
    await conexion?.cerrar().catch(() => {});
    const baudios = actual.config?.baudios ?? 9600;
    const marca = {};
    conexion = await elegirImpresora(tipo, baudios, alPerder(marca));
    marcaConexion = marca;
    const config: ConfigImpresora = {
      tipo,
      nombre: conexion.nombre,
      id: conexion.id ?? null,
      ancho: actual.config?.ancho ?? 58,
      auto: actual.config?.auto ?? true,
      baudios,
    };
    guardarConfig(config);
    publicar({ config, estado: "lista", mensaje: null });
  } catch (e) {
    conexion = null;
    marcaConexion = null;
    // Cerrar el selector sin elegir no es un error que haya que mostrar.
    const cancelado = e instanceof Error && /cancel|chosen|No port selected|No device selected/i.test(e.message);
    publicar({
      estado: actual.config ? "desconectada" : "sin-configurar",
      mensaje: cancelado ? null : e instanceof Error ? e.message : "No se pudo conectar",
    });
    if (!cancelado) throw e;
  }
}

export function ajustarImpresora(cambios: Partial<Pick<ConfigImpresora, "ancho" | "auto" | "baudios">>) {
  inicializar();
  if (!actual.config) return;
  const config = { ...actual.config, ...cambios };
  guardarConfig(config);
  publicar({ config });
}

export async function olvidarImpresora() {
  marcaConexion = null;
  await conexion?.cerrar().catch(() => {});
  conexion = null;
  guardarConfig(null);
  publicar({ config: null, estado: "sin-configurar", mensaje: null });
}

/**
 * Manda bytes a la impresora. Si no hay conexion, la reabre sin selector. Solo
 * con `conGesto` (un toque del usuario) puede abrir el selector del navegador.
 * Lanza si no se pudo, para que quien llama ofrezca la ventana de impresion de
 * respaldo.
 */
export async function imprimirBytes(datos: Uint8Array, conGesto = false): Promise<void> {
  inicializar();
  const config = actual.config;
  if (!config) throw new Error("No hay impresora configurada");

  try {
    let activa = conexion;
    if (!activa) {
      publicar({ estado: "conectando" });
      if (await reconectarSola()) {
        activa = conexion;
      } else if (conGesto) {
        const marca = {};
        activa = await elegirImpresora(config.tipo, config.baudios, alPerder(marca));
        conexion = activa;
        marcaConexion = marca;
      }
    }
    if (!activa) {
      throw new Error("La impresora no responde: reconéctala en Configuración");
    }
    await activa.escribir(datos);
    publicar({ estado: "lista", mensaje: null });
  } catch (e) {
    // Sin esto los fallos de impresion no llegan a ningun lado: se reporta
    // el tipo, el paso y el error (sin datos del negocio ni del cliente).
    Sentry.captureMessage("Impresora fallo", {
      level: "warning",
      tags: {
        tipo: config.tipo,
        paso: conexion ? "escribir" : "reconectar",
        con_gesto: String(conGesto),
        error: e instanceof Error ? e.name : "desconocido",
      },
    });
    // Apagada, fuera de alcance, desconectada: la proxima vez se reabre.
    const previa = conexion;
    conexion = null;
    marcaConexion = null;
    await previa?.cerrar().catch(() => {});
    publicar({
      estado: "error",
      mensaje: e instanceof Error ? e.message : "No se pudo imprimir",
    });
    throw e;
  }
}
