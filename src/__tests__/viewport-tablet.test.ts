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
  it("tablet táctil de 960 px en horizontal → escritorio", () => {
    expect(viewportDeseado(tablet())).toBe("escritorio");
  });

  it("la misma tablet (600 px de lado corto) en vertical → normal: se ve como celular", () => {
    expect(viewportDeseado(tablet({ horizontal: false }))).toBe("normal");
  });

  it("tablet ancha en vertical (≥ 768 px) → celular (ancho 767 para no pasar a tablas)", () => {
    expect(viewportDeseado(tablet({ ladoCorto: 820, ladoLargo: 1180, horizontal: false }))).toBe("celular");
  });

  it("tablet cuyo lado corto ya mide 1024 px o más → normal (no hace falta escalar)", () => {
    expect(viewportDeseado(tablet({ ladoCorto: 1024, ladoLargo: 1366 }))).toBe("normal");
  });

  it("tablet Samsung de 8\" (≈533×893 px CSS): horizontal → escritorio, vertical → normal (celular)", () => {
    expect(viewportDeseado(tablet({ ladoCorto: 533, ladoLargo: 893 }))).toBe("escritorio");
    expect(viewportDeseado(tablet({ ladoCorto: 533, ladoLargo: 893, horizontal: false }))).toBe("normal");
  });

  it("celular en horizontal (lado corto < 500) → normal", () => {
    expect(viewportDeseado({ tactil: true, ladoCorto: 430, ladoLargo: 932, horizontal: true })).toBe("normal");
  });

  it("equipo sin táctil (laptop, monitor) → normal", () => {
    expect(viewportDeseado(tablet({ tactil: false }))).toBe("normal");
  });

  it("iOS y Android dan lo mismo con las mismas medidas", () => {
    expect(viewportDeseado(tablet({ ladoCorto: 820, ladoLargo: 1180 }))).toBe("escritorio");
    expect(viewportDeseado(tablet({ ladoCorto: 768, ladoLargo: 1000 }))).toBe("escritorio");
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

  it("una tablet en horizontal recibe width=1024 y guarda el original", () => {
    const meta = aplicarCon({ ancho: 960, alto: 600, tactil: true, horizontal: true, contenidoInicial: "width=device-width, initial-scale=1" });
    expect(meta.attrs.content).toBe("width=1024, initial-scale=0.937, minimum-scale=0.937, maximum-scale=5");
    expect(meta.attrs["data-original"]).toBe("width=device-width, initial-scale=1");
  });

  it("en vertical una tablet chica no se toca (ya se ve como celular)", () => {
    const meta = aplicarCon({ ancho: 600, alto: 960, tactil: true, horizontal: false, contenidoInicial: "width=device-width, initial-scale=1" });
    expect(meta.attrs.content).toBe("width=device-width, initial-scale=1");
  });

  it("en vertical una tablet ancha recibe width=767 ampliado a su pantalla", () => {
    const meta = aplicarCon({ ancho: 820, alto: 1180, tactil: true, horizontal: false, contenidoInicial: "width=device-width, initial-scale=1" });
    expect(meta.attrs.content).toBe("width=767, initial-scale=1.069, minimum-scale=1.069, maximum-scale=5");
  });

  it("un celular en horizontal no se toca", () => {
    const meta = aplicarCon({ ancho: 932, alto: 430, tactil: true, horizontal: true, contenidoInicial: "width=device-width, initial-scale=1" });
    expect(meta.attrs.content).toBe("width=device-width, initial-scale=1");
  });
});
