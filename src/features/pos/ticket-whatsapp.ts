import { PAIS_POR_DEFECTO, aE164 } from "@/lib/telefono";
import { numeroOperacion } from "./ticket-format";

/**
 * Compartir el ticket por WhatsApp. En celular/tablet: menú de compartir del sistema con la imagen ya adjunta.
 * En escritorio: se descarga la imagen y se abre el chat del cliente; WhatsApp no deja adjuntar archivos desde
 * un enlace `wa.me`, así que el cajero la adjunta a mano.
 */

/** Nombre del archivo descargado: `ticket-<operación>.png`. */
export function nombreArchivoTicket(referencia: string | null | undefined): string {
  const op = numeroOperacion(referencia);
  return op ? `ticket-${op}.png` : "ticket.png";
}

/** Enlace `wa.me` al chat de un celular (E.164 con o sin «+»); null si el número no sirve. */
export function enlaceChatWhatsApp(telefono: string | null | undefined, mensaje?: string): string | null {
  const digitos = (telefono ?? "").replace(/\D/g, "");
  if (digitos.length < 10 || digitos.length > 15) return null;
  return `https://wa.me/${digitos}${mensaje ? `?text=${encodeURIComponent(mensaje)}` : ""}`;
}

/** Número tecleado con su lada → E.164, o null si no es válido para el país. */
export function telefonoParaWhatsApp(codigoPais: string, numero: string): string | null {
  return aE164(codigoPais, numero);
}

async function esperarRecursos(nodo: HTMLElement): Promise<void> {
  // Safari genera la imagen en blanco si las fuentes o el logo aún no cargaron.
  try {
    await document.fonts?.ready;
  } catch {
    /* sin API de fuentes */
  }
  const imgs = Array.from(nodo.querySelectorAll("img")).filter((i) => !i.complete);
  await Promise.all(
    imgs.map(
      (i) =>
        new Promise<void>((ok) => {
          i.addEventListener("load", () => ok(), { once: true });
          i.addEventListener("error", () => ok(), { once: true });
        })
    )
  );
}

/** Convierte el nodo del ticket en PNG (fondo blanco, doble resolución), sin el scroll de la vista previa. */
export async function generarTicketPng(nodo: HTMLElement): Promise<Blob> {
  const { toBlob } = await import("html-to-image");
  await esperarRecursos(nodo);
  const opciones = {
    backgroundColor: "#ffffff",
    pixelRatio: 2,
    cacheBust: true,
    height: nodo.scrollHeight,
    style: { maxHeight: "none", overflow: "visible", height: `${nodo.scrollHeight}px` },
  };
  // Primera pasada descartada: en Safari la primera captura puede salir vacía; la segunda ya tiene todo cargado.
  await toBlob(nodo, opciones);
  const blob = await toBlob(nodo, opciones);
  if (!blob) throw new Error("No se pudo generar la imagen del ticket");
  return blob;
}

/** Descarga un PNG ya generado (escritorio: el cajero lo adjunta a mano en el chat). */
export function descargarBlob(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Convierte el nodo del ticket en PNG y lo descarga. */
export async function descargarTicketPng(nodo: HTMLElement, nombre: string): Promise<void> {
  descargarBlob(await generarTicketPng(nodo), nombre);
}

/** ¿Puede este dispositivo abrir el menú de compartir del sistema con un archivo? */
export function puedeCompartirArchivos(archivo: File): boolean {
  return typeof navigator !== "undefined" && typeof navigator.canShare === "function" && navigator.canShare({ files: [archivo] });
}

/** iPhone, iPad (también el que se anuncia como Mac) y Android. Un Windows con pantalla táctil NO cuenta. */
export function esSistemaMovil(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent ?? "";
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1; // iPadOS
}

/**
 * Menú de compartir del sistema SOLO en celular y tablet (iOS/Android, pantalla táctil): en escritorio,
 * Chrome/Edge también lo ofrecen (menú de Windows), pero ahí es mejor abrir el chat del cliente con `wa.me`
 * y descargar la imagen.
 */
export function usarMenuNativo(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  if (!esSistemaMovil()) return false;
  if (!window.matchMedia?.("(pointer: coarse)").matches) return false;
  return puedeCompartirArchivos(new File([new Blob()], "t.png", { type: "image/png" }));
}

export type ModoCompartir = "menu" | "descarga-luego-chat" | "chat-luego-descarga";

/**
 * Orden seguro según el equipo. En iOS/Android, saltar a WhatsApp suspende la pestaña: la imagen debe estar ya
 * entregada (menú de compartir o descarga) ANTES de abrir el chat. Solo en escritorio se abre el chat primero.
 */
export function modoCompartir(movil: boolean, puedeCompartir: boolean): ModoCompartir {
  if (movil && puedeCompartir) return "menu";
  return movil ? "descarga-luego-chat" : "chat-luego-descarga";
}

/** Abre el menú de compartir con el PNG adjunto. Devuelve false si el usuario lo cerró sin elegir. */
export async function compartirArchivo(archivo: File, texto?: string): Promise<boolean> {
  try {
    await navigator.share({ files: [archivo], ...(texto ? { text: texto } : {}) });
    return true;
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return false;
    throw e;
  }
}

/**
 * Celular guardado del cliente → número para `wa.me` (que exige la lada del país). Con «+» se respeta tal cual;
 * sin ella (lo común: 10 dígitos) se le pone la del país por defecto (México). null si no sirve.
 */
export function telefonoClienteParaWhatsApp(telefono: string | null | undefined): string | null {
  const t = (telefono ?? "").trim();
  if (!t) return null;
  if (t.startsWith("+")) return enlaceChatWhatsApp(t) ? t : null;
  return aE164(PAIS_POR_DEFECTO, t);
}
