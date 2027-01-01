import { afterEach, describe, expect, it, vi } from "vitest";
import { modoCompartir, compartirArchivo, esSistemaMovil, puedeCompartirArchivos, usarMenuNativo, enlaceChatWhatsApp, telefonoClienteParaWhatsApp, nombreArchivoTicket, telefonoParaWhatsApp } from "@/features/pos/ticket-whatsapp";

describe("ticket por WhatsApp", () => {
  it("nombra el archivo con el número de operación", () => {
    expect(nombreArchivoTicket("057e33f3-aaaa-bbbb")).toBe("ticket-057E33F3.png");
    expect(nombreArchivoTicket(null)).toBe("ticket.png");
  });
  it("arma el enlace al chat solo con dígitos", () => {
    expect(enlaceChatWhatsApp("+52 55 1234 5678")).toBe("https://wa.me/525512345678");
    expect(enlaceChatWhatsApp("123")).toBeNull();
    expect(enlaceChatWhatsApp(null)).toBeNull();
  });
  it("normaliza el número tecleado con su lada", () => {
    expect(telefonoParaWhatsApp("MX", "55 1234 5678")).toBe("+525512345678");
    expect(telefonoParaWhatsApp("MX", "12")).toBeNull();
  });
  it("al celular guardado sin lada le pone +52", () => {
    expect(telefonoClienteParaWhatsApp("5588070809")).toBe("+525588070809");
    expect(telefonoClienteParaWhatsApp("+34 612 345 678")).toBe("+34 612 345 678");
    expect(telefonoClienteParaWhatsApp("")).toBeNull();
  });
});

describe("menú de compartir del sistema", () => {
  const archivo = () => new File(["x"], "t.png", { type: "image/png" });
  afterEach(() => vi.unstubAllGlobals());

  it("sin canShare no se puede compartir archivos", () => {
    vi.stubGlobal("navigator", {});
    expect(puedeCompartirArchivos(archivo())).toBe(false);
    expect(usarMenuNativo()).toBe(false);
  });
  it("con canShare de archivos sí", () => {
    vi.stubGlobal("navigator", { canShare: () => true });
    expect(puedeCompartirArchivos(archivo())).toBe(true);
  });
  it("cerrar el menú (AbortError) no es un error", async () => {
    vi.stubGlobal("navigator", { share: () => Promise.reject(new DOMException("x", "AbortError")) });
    expect(await compartirArchivo(archivo())).toBe(false);
  });
  it("compartir con éxito devuelve true y otros fallos se propagan", async () => {
    vi.stubGlobal("navigator", { share: () => Promise.resolve() });
    expect(await compartirArchivo(archivo())).toBe(true);
    vi.stubGlobal("navigator", { share: () => Promise.reject(new Error("boom")) });
    await expect(compartirArchivo(archivo())).rejects.toThrow("boom");
  });
  it("reconoce iPhone, iPad y Android, y no un Windows táctil", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", maxTouchPoints: 5 });
    expect(esSistemaMovil()).toBe(true);
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)", maxTouchPoints: 5 });
    expect(esSistemaMovil()).toBe(true);
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 });
    expect(esSistemaMovil()).toBe(true); // iPadOS
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", maxTouchPoints: 10 });
    expect(esSistemaMovil()).toBe(false);
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 });
    expect(esSistemaMovil()).toBe(false);
  });
});

describe("modoCompartir", () => {
  it("celular con menú nativo: menú; celular sin él: descarga antes del chat; escritorio: chat primero", () => {
    expect(modoCompartir(true, true)).toBe("menu");
    expect(modoCompartir(true, false)).toBe("descarga-luego-chat");
    expect(modoCompartir(false, true)).toBe("chat-luego-descarga");
    expect(modoCompartir(false, false)).toBe("chat-luego-descarga");
  });
});
