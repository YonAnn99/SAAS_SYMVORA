import { PAIS_POR_DEFECTO, aE164 } from "@/lib/telefono";
import { numeroOperacion } from "./ticket-format";

/**
 * Compartir el ticket por WhatsApp: se descarga como imagen y se abre el chat del cliente. WhatsApp no deja
 * adjuntar archivos desde un enlace `wa.me`, así que el cajero adjunta la imagen a mano.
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

/** Convierte el nodo del ticket en PNG (fondo blanco, doble resolución) y lo descarga. */
export async function descargarTicketPng(nodo: HTMLElement, nombre: string): Promise<void> {
  const { toPng } = await import("html-to-image");
  // Se captura el contenido completo, sin el scroll ni la altura máxima de la vista previa.
  const dataUrl = await toPng(nodo, {
    backgroundColor: "#ffffff",
    pixelRatio: 2,
    cacheBust: true,
    height: nodo.scrollHeight,
    style: { maxHeight: "none", overflow: "visible", height: `${nodo.scrollHeight}px` },
  });
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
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
