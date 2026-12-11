import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aGSM7, MAX_SMS, textoCorteCajaSMS, textoPedidoNuevoSMS } from "@/lib/sms-texto";
import { enviarSMS, smsActivo } from "@/lib/sms-api";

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

describe("enviarSMS (Relayion)", () => {
  const ENV = { ...process.env };
  const fetchMock = vi.fn();

  beforeEach(() => {
    process.env.RELAYION_API_KEY = "rlyn_test_key_123";
    delete process.env.RELAYION_API_URL;
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    process.env = { ...ENV };
    vi.unstubAllGlobals();
  });

  it("está apagado sin RELAYION_API_KEY", async () => {
    delete process.env.RELAYION_API_KEY;
    expect(smsActivo()).toBe(false);
    expect(await enviarSMS("+525512345678", "hola")).toEqual({ enviado: false, motivo: "desactivado" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("devuelve sin_contacto si el teléfono está vacío", async () => {
    expect(await enviarSMS("   ", "hola")).toEqual({ enviado: false, motivo: "sin_contacto" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("llama a la API outbound de Relayion con Bearer token y payload JSON", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: "msg_abc123", status: "DISPATCHED" } }), {
        status: 202,
      })
    );

    expect(await enviarSMS("+525512345678", "SYMVORA: Nuevo pedido #14")).toEqual({
      enviado: true,
      id: "msg_abc123",
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.relayion.com/api/v1/outbound");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer rlyn_test_key_123");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({
      recipientNumber: "+525512345678",
      body: "SYMVORA: Nuevo pedido #14",
    });
  });

  it("distingue el cupo mensual agotado (429 MONTHLY_LIMIT_EXCEEDED)", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: { message: "Monthly message limit reached.", code: "MONTHLY_LIMIT_EXCEEDED" } }), {
        status: 429,
      })
    );
    expect(await enviarSMS("+525512345678", "x")).toMatchObject({ enviado: false, motivo: "limite_mensual" });
  });

  it("devuelve el error de Relayion sin lanzar", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: { message: "No active device paired" } }), {
        status: 422,
      })
    );
    expect(await enviarSMS("+525512345678", "x")).toEqual({
      enviado: false,
      motivo: "error",
      error: "No active device paired",
    });
  });
});
