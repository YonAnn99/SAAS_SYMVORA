import { describe, it, expect } from "vitest";
import {
  DISPOSICION_INICIAL,
  clasesContenedor,
  claveDisposicion,
  leerDisposicion,
} from "@/features/catalogo/disposicion";

describe("disposición de productos del catálogo público", () => {
  it("sin nada guardado o con basura: la cuadrícula de siempre", () => {
    expect(DISPOSICION_INICIAL).toBe("cuadricula");
    expect(leerDisposicion(null)).toBe("cuadricula");
    expect(leerDisposicion("")).toBe("cuadricula");
    expect(leerDisposicion("otra-cosa")).toBe("cuadricula");
    expect(leerDisposicion('{"viewMode":"list"}')).toBe("cuadricula");
  });

  it("lee las tres disposiciones válidas", () => {
    expect(leerDisposicion("cuadricula")).toBe("cuadricula");
    expect(leerDisposicion("lista")).toBe("lista");
    expect(leerDisposicion("grande")).toBe("grande");
  });

  it("la clave es por negocio", () => {
    expect(claveDisposicion("symvora")).toBe("symvora-catalogo-vista:symvora");
    expect(claveDisposicion("symvora")).not.toBe(claveDisposicion("otro"));
  });

  it("la cuadrícula conserva las clases de antes; cada vista es distinta", () => {
    expect(clasesContenedor("cuadricula")).toBe("grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4");
    expect(clasesContenedor("lista")).toBe("flex flex-col gap-2");
    expect(clasesContenedor("grande")).toBe("grid grid-cols-1 gap-4 sm:grid-cols-2");
  });
});
