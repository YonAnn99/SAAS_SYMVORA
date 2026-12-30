import { describe, expect, it } from "vitest";
import { enlaceChatWhatsApp, telefonoClienteParaWhatsApp, nombreArchivoTicket, telefonoParaWhatsApp } from "@/features/pos/ticket-whatsapp";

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
