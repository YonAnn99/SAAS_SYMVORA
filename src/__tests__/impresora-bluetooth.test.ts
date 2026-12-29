import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { elegirImpresora, reconectarImpresora } from "@/features/pos/impresora/conexiones";

// Sentry real tarda mas que el limite de la prueba al cargarse: se simula.
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));

/** Impresora Bluetooth simulada: se puede desconectar a voluntad. */
function fabricarImpresora(id: string, name: string) {
  const listeners = new Set<() => void>();
  let connected = false;
  let descubrimientos = 0;

  const caracteristica = {
    properties: { write: false, writeWithoutResponse: true },
    writeValueWithoutResponse: vi.fn(async () => {
      if (!connected) throw new Error("GATT Server is disconnected");
    }),
    writeValue: vi.fn(async () => {}),
  };
  const servidor = {
    get connected() {
      return connected;
    },
    getPrimaryServices: vi.fn(async () => {
      descubrimientos++;
      return [{ getCharacteristics: async () => [caracteristica] }];
    }),
    disconnect: vi.fn(() => {
      connected = false;
    }),
  };
  const dispositivo = {
    id,
    name,
    gatt: {
      get connected() {
        return connected;
      },
      connect: vi.fn(async () => {
        connected = true;
        return servidor;
      }),
    },
    addEventListener: (_tipo: "gattserverdisconnected", fn: () => void) => listeners.add(fn),
    removeEventListener: (_tipo: "gattserverdisconnected", fn: () => void) => listeners.delete(fn),
  };

  return {
    dispositivo,
    caracteristica,
    servidor,
    descubrimientos: () => descubrimientos,
    /** Lo que hace el navegador cuando la impresora se apaga o se aleja. */
    simularCaida() {
      connected = false;
      listeners.forEach((fn) => fn());
    },
  };
}

function instalarBluetooth(api: Record<string, unknown>) {
  Object.defineProperty(navigator, "bluetooth", { value: api, configurable: true });
}

describe("Bluetooth de la impresora", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, "bluetooth");
    vi.restoreAllMocks();
  });

  it("avisa cuando la impresora se desconecta por su cuenta", async () => {
    const impresora = fabricarImpresora("A", "Termica");
    instalarBluetooth({ requestDevice: vi.fn(async () => impresora.dispositivo) });
    const alPerderse = vi.fn();

    await elegirImpresora("bluetooth", 9600, alPerderse);
    expect(alPerderse).not.toHaveBeenCalled();

    impresora.simularCaida();
    expect(alPerderse).toHaveBeenCalledTimes(1);
  });

  it("tras reconectarse vuelve a buscar el canal (no reusa el viejo) y escribe", async () => {
    const impresora = fabricarImpresora("A", "Termica");
    instalarBluetooth({ requestDevice: vi.fn(async () => impresora.dispositivo) });
    const conexion = await elegirImpresora("bluetooth", 9600);
    expect(impresora.descubrimientos()).toBe(1);

    impresora.simularCaida();
    await conexion.escribir(new Uint8Array([1, 2, 3]));

    expect(impresora.dispositivo.gatt.connect).toHaveBeenCalledTimes(2);
    expect(impresora.descubrimientos()).toBe(2);
    expect(impresora.caracteristica.writeValueWithoutResponse).toHaveBeenCalled();
  });

  it("un fallo de escritura reintenta una vez con reconexion", async () => {
    const impresora = fabricarImpresora("A", "Termica");
    instalarBluetooth({ requestDevice: vi.fn(async () => impresora.dispositivo) });
    const conexion = await elegirImpresora("bluetooth", 9600);

    impresora.caracteristica.writeValueWithoutResponse.mockRejectedValueOnce(new Error("NetworkError"));
    await expect(conexion.escribir(new Uint8Array([9]))).resolves.toBeUndefined();
    expect(impresora.descubrimientos()).toBeGreaterThanOrEqual(2);
  });

  it("reconecta por id aunque otra impresora tenga el mismo nombre", async () => {
    const otra = fabricarImpresora("A", "Termica");
    const buena = fabricarImpresora("B", "Termica");
    instalarBluetooth({ getDevices: vi.fn(async () => [otra.dispositivo, buena.dispositivo]) });

    const conexion = await reconectarImpresora("bluetooth", { nombre: "Termica", id: "B" });
    expect(conexion?.id).toBe("B");
    expect(otra.dispositivo.gatt.connect).not.toHaveBeenCalled();
  });

  it("sin getDevices (Chrome Android) reconecta la impresora de esta pagina tras una caida", async () => {
    const impresora = fabricarImpresora("C", "Termica");
    // Chrome Android sin getDevices: solo queda el dispositivo en memoria.
    instalarBluetooth({ requestDevice: vi.fn(async () => impresora.dispositivo) });
    await elegirImpresora("bluetooth", 9600);

    impresora.simularCaida();
    const conexion = await reconectarImpresora("bluetooth", { nombre: "Termica", id: "C" });
    expect(conexion?.id).toBe("C");
    expect(impresora.dispositivo.gatt.connect).toHaveBeenCalledTimes(2);
  });

  it("sin id y con dos impresoras del mismo nombre no adivina", async () => {
    const a = fabricarImpresora("A", "Termica");
    const b = fabricarImpresora("B", "Termica");
    instalarBluetooth({ getDevices: vi.fn(async () => [a.dispositivo, b.dispositivo]) });

    await expect(reconectarImpresora("bluetooth", { nombre: "Termica", id: null })).resolves.toBeNull();
    expect(a.dispositivo.gatt.connect).not.toHaveBeenCalled();
    expect(b.dispositivo.gatt.connect).not.toHaveBeenCalled();
  });
});

describe("imprimir sin toque", () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, "bluetooth");
    window.localStorage.clear();
    vi.resetModules();
  });

  it("sin gesto nunca abre el selector del navegador", async () => {
    window.localStorage.setItem(
      "symvora_impresora_tickets",
      JSON.stringify({ tipo: "bluetooth", nombre: "Termica", id: null, ancho: 58, auto: true, baudios: 9600 })
    );
    const requestDevice = vi.fn();
    instalarBluetooth({ getDevices: vi.fn(async () => []), requestDevice });

    // Modulos limpios: el dispositivo de las pruebas anteriores no debe quedar en memoria.
    vi.resetModules();
    const { imprimirBytes } = await import("@/features/pos/impresora/use-impresora");
    await expect(imprimirBytes(new Uint8Array([1]), false)).rejects.toThrow();
    expect(requestDevice).not.toHaveBeenCalled();
  }, 30_000);
});
