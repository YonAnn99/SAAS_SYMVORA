import { describe, it, expect } from "vitest";
import {
  MAX_CATEGORIAS_FILTRO,
  codificarCategorias,
  normalizarCategoriasParam,
} from "@/features/catalogo/categorias-filtro";

describe("filtro de categorías del catálogo", () => {
  it("sin categorías = todas (null)", () => {
    expect(codificarCategorias([])).toBeNull();
    expect(codificarCategorias(["  ", ""])).toBeNull();
    expect(normalizarCategoriasParam(null)).toBeNull();
    expect(normalizarCategoriasParam("   ")).toBeNull();
  });

  it("codifica varias categorías como arreglo JSON y la API lo vuelve a leer igual", () => {
    const crudo = codificarCategorias(["BEBIDAS", " ACCESORIOS "]);
    expect(crudo).toBe('["BEBIDAS","ACCESORIOS"]');
    expect(normalizarCategoriasParam(crudo)).toBe('["BEBIDAS","ACCESORIOS"]');
  });

  it("una sola categoría por nombre sigue funcionando (pestañas viejas)", () => {
    expect(normalizarCategoriasParam("BEBIDAS")).toBe("BEBIDAS");
  });

  it("JSON roto o que no es arreglo no rompe la consulta", () => {
    expect(normalizarCategoriasParam('{"a":1}')).toBe('{"a":1}'); // nombre literal: no coincide con nada
    expect(normalizarCategoriasParam("[malo")).toBe("[malo");
  });

  it("topa la cantidad de categorías", () => {
    const muchas = Array.from({ length: MAX_CATEGORIAS_FILTRO + 10 }, (_, i) => `C${i}`);
    const dato = JSON.parse(codificarCategorias(muchas) ?? "[]") as string[];
    expect(dato).toHaveLength(MAX_CATEGORIAS_FILTRO);
  });
});
