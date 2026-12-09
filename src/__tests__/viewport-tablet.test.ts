import { afterEach, describe, expect, it, vi } from "vitest";
import { aplicarViewport, viewportDeseado, type EntradaViewport } from "@/lib/viewport-tablet";

const tablet = (extra: Partial<EntradaViewport> = {}): EntradaViewport => ({
  tactil: true,
  ladoCorto: 600,
  ladoLargo: 960,
  horizontal: true,
  ...extra,
});

describe("viewportDeseado", () => {
  it("tablet táctil en horizontal → escritorio", () => {
    expect(viewportDeseado(tablet())).toBe("escritorio");
  });

  it("la misma tablet en vertical también → escritorio (ya no se ve como celular estirado)", () => {
    expect(viewportDeseado(tablet({ horizontal: false }))).toBe("escritorio");
  });

  it("tablet de 10\" en vertical (800 px de lado corto) → escritorio", () => {
    expect(viewportDeseado(tablet({ ladoCorto: 800, ladoLargo: 1280, horizontal: false }))).toBe("escritorio");
  });

  it("tablet Samsung de 8\" (≈533×893 px CSS) → escritorio en vertical y en horizontal", () => {
    expect(viewportDeseado(tablet({ ladoCorto: 533, ladoLargo: 893, horizontal: false }))).toBe("escritorio");
    expect(viewportDeseado(tablet({ ladoCorto: 533, ladoLargo: 893, horizontal: true }))).toBe("escritorio");
  });

  it("tablet cuyo lado corto ya mide 1024 px o más → normal (no hace falta escalar)", () => {
    expect(viewportDeseado(tablet({ ladoCorto: 1024, ladoLargo: 1366, horizontal: false }))).toBe("normal");
  });

  it("celular (lado corto < 500) → normal, en horizontal y en vertical", () => {
    expect(viewportDeseado({ tactil: true, ladoCorto: 430, ladoLargo: 932, horizontal: true })).toBe("normal");
    expect(viewportDeseado({ tactil: true, ladoCorto: 430, ladoLargo: 932, horizontal: false })).toBe("normal");
  });

  it("equipo sin táctil (laptop, monitor) → normal", () => {
    expect(viewportDeseado(tablet({ tactil: false }))).toBe("normal");
  });
});

/** Corre `aplicarViewport` con `document`, `window`, `screen` y `navigator` simulados. */
function aplicarCon(config: { ancho: number; alto: number; tactil: boolean; horizontal: boolean; contenidoInicial: string }) {
  const meta = {
    attrs: { content: config.contenidoInicial } as Record<string, string>,
    getAttribute(n: string) {
      return this.attrs[n] ?? null;
    },
    setAttribute(n: string, v: string) {
      this.attrs[n] = v;
    },
  };
  vi.stubGlobal("document", { querySelector: (sel: string) => (sel === 'meta[name="viewport"]' ? meta : null) });
  vi.stubGlobal("screen", { width: config.ancho, height: config.alto });
  vi.stubGlobal("navigator", { maxTouchPoints: config.tactil ? 5 : 0 });
  vi.stubGlobal("window", {
    matchMedia: (q: string) => ({
      matches: q === "(orientation: landscape)" ? config.horizontal : q === "(pointer: coarse)" ? config.tactil : false,
    }),
  });
  aplicarViewport(viewportDeseado, 1024);
  return meta;
}

describe("aplicarViewport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("tablet en horizontal: width=1024 y escala para caber en el lado largo", () => {
    const meta = aplicarCon({ ancho: 960, alto: 600, tactil: true, horizontal: true, contenidoInicial: "width=device-width, initial-scale=1" });
    expect(meta.attrs.content).toBe("width=1024, initial-scale=0.937, minimum-scale=0.937, maximum-scale=5");
    expect(meta.attrs["data-original"]).toBe("width=device-width, initial-scale=1");
  });

  it("tablet de 8\" en vertical (533 px de ancho): width=1024 y escala 0.52", () => {
    const meta = aplicarCon({ ancho: 533, alto: 893, tactil: true, horizontal: false, contenidoInicial: "width=device-width, initial-scale=1" });
    expect(meta.attrs.content).toBe("width=1024, initial-scale=0.52, minimum-scale=0.52, maximum-scale=5");
  });

  it("tablet de 10\" en vertical (800 px de ancho): width=1024 y escala 0.781", () => {
    const meta = aplicarCon({ ancho: 800, alto: 1280, tactil: true, horizontal: false, contenidoInicial: "width=device-width, initial-scale=1" });
    expect(meta.attrs.content).toBe("width=1024, initial-scale=0.781, minimum-scale=0.781, maximum-scale=5");
  });

  it("un celular no se toca, en horizontal ni en vertical", () => {
    const enHorizontal = aplicarCon({ ancho: 932, alto: 430, tactil: true, horizontal: true, contenidoInicial: "width=device-width, initial-scale=1" });
    expect(enHorizontal.attrs.content).toBe("width=device-width, initial-scale=1");
    const enVertical = aplicarCon({ ancho: 430, alto: 932, tactil: true, horizontal: false, contenidoInicial: "width=device-width, initial-scale=1" });
    expect(enVertical.attrs.content).toBe("width=device-width, initial-scale=1");
  });
});
