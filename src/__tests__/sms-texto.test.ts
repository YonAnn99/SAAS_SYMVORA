import { describe, expect, it } from "vitest";
import { aGSM7, MAX_SMS, textoCorteCajaSMS, textoPedidoNuevoSMS } from "@/lib/sms-texto";

const SOLO_GSM7 = /^[@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà]*$/;

describe("aGSM7", () => {
  it("quita acentos pero conserva la ñ", () => {
    expect(aGSM7("Cerró su caja: Peña Ñandú, cuadró")).toBe("Cerro su caja: Peña Ñandu, cuadro");
  });

  it("quita emojis, cambia comillas tipográficas, traduce € y compacta espacios", () => {
    expect(aGSM7("Hola 👋  “Ana”\n—Centro… 25 €")).toBe('Hola "Ana" -Centro... 25 EUR');
  });
});

describe("textoCorteCajaSMS", () => {
  const valores = {
    negocio: "Abarrotes Ana",
    sucursal: "Centro",
    quien: "Juan cerró su caja",
    ventas: "$12,340.00",
    diferencia: "cuadró exacto",
  };

  it("arma el aviso en un solo SMS sin acentos", () => {
    const texto = textoCorteCajaSMS(valores);
    expect(texto).toBe(
      "SYMVORA: Corte de caja en Abarrotes Ana (Centro): Juan cerro su caja. Ventas $12,340.00. Diferencia: cuadro exacto. Detalle en tu correo."
    );
    expect(texto.length).toBeLessThanOrEqual(MAX_SMS);
    expect(texto).toMatch(SOLO_GSM7);
  });

  it("recorta negocio y sucursal muy largos para no pasar de 160", () => {
    const texto = textoCorteCajaSMS({
      ...valores,
      negocio: "Abarrotes y Misceláneas La Gran Señora del Barrio de Santa Úrsula Coapa",
      sucursal: "Sucursal Avenida Insurgentes Sur esquina con Periférico",
      quien: "la caja de María Fernanda se cerró automáticamente",
      diferencia: "sin conteo (cierre automático)",
    });
    expect(texto.length).toBeLessThanOrEqual(MAX_SMS);
    expect(texto).toMatch(SOLO_GSM7);
    expect(texto).toContain("...");
    expect(texto).toContain("Ventas $12,340.00");
  });
});

describe("textoPedidoNuevoSMS", () => {
  it("arma el aviso de nuevo pedido en un solo segmento GSM-7 y limpia https:// del enlace", () => {
    const texto = textoPedidoNuevoSMS({
      folio: 14,
      negocio: "Boutique Sofía",
      entrega: "domicilio",
      total: "$450.00",
      enlace: "https://app.symvora.com.mx/es/orders",
    });

    expect(texto).toBe(
      "SYMVORA: Nuevo pedido #14 en Boutique Sofia ($450.00, domicilio). Pedidos: app.symvora.com.mx/es/orders"
    );
    expect(texto.length).toBeLessThanOrEqual(MAX_SMS);
    expect(texto).toMatch(SOLO_GSM7);
  });

  it("recorta nombres largos de negocio y cliente para nunca rebasar 160 caracteres", () => {
    const texto = textoPedidoNuevoSMS({
      folio: 1892,
      negocio: "Comercializadora de Ropa, Calzado, Maquillaje y Accesorios Finos La Reina del Sur",
      entrega: "recoger",
      total: "$12,480.50",
      enlace: "https://app.symvora.com.mx/es/orders",
    });

    expect(texto.length).toBeLessThanOrEqual(MAX_SMS);
    expect(texto).toMatch(SOLO_GSM7);
    expect(texto).toContain("#1892");
    expect(texto).not.toContain("Guadalupe");
    expect(texto).toContain("app.symvora.com.mx/es/orders");
  });
});
