import { describe, it, expect } from "vitest";
import {
  MAX_CATEGORIAS_FILTRO,
  claveFiltro,
  codificarCategorias,
  etiquetaFiltro,
  normalizarCategoriasParam,
} from "@/features/catalogo/categorias-filtro";

describe("filtro de categorías y subcategorías del catálogo", () => {
  it("sin elementos = todas (null)", () => {
    expect(codificarCategorias([])).toBeNull();
    expect(codificarCategorias([{ c: "  " }, { c: "" }])).toBeNull();
    expect(normalizarCategoriasParam(null)).toBeNull();
    expect(normalizarCategoriasParam("   ")).toBeNull();
  });

  it("categorías enteras van como cadena (compatible con la 167)", () => {
    const crudo = codificarCategorias([{ c: "BEBIDAS" }, { c: " ACCESORIOS " }]);
    expect(crudo).toBe('["BEBIDAS","ACCESORIOS"]');
    expect(normalizarCategoriasParam(crudo)).toBe('["BEBIDAS","ACCESORIOS"]');
  });

  it("una subcategoría va como objeto {c,s} y la API lo vuelve a leer igual", () => {
    const crudo = codificarCategorias([{ c: "NISSAN", s: "VERSA" }, { c: "KIA" }]);
    expect(crudo).toBe('[{"c":"NISSAN","s":"VERSA"},"KIA"]');
    expect(normalizarCategoriasParam(crudo)).toBe('[{"c":"NISSAN","s":"VERSA"},"KIA"]');
  });

  it("quita duplicados y subcategorías vacías se tratan como categoría entera", () => {
    expect(codificarCategorias([{ c: "KIA" }, { c: "KIA" }])).toBe('["KIA"]');
    expect(codificarCategorias([{ c: "NISSAN", s: "  " }])).toBe('["NISSAN"]');
  });

  it("una sola categoría por nombre sigue funcionando (pestañas viejas)", () => {
    expect(normalizarCategoriasParam("BEBIDAS")).toBe("BEBIDAS");
  });

  it("descarta objetos sin categoría y basura en el arreglo", () => {
    expect(normalizarCategoriasParam('[{"s":"VERSA"},42,null,"KIA"]')).toBe('["KIA"]');
    expect(normalizarCategoriasParam('[{"c":"  ","s":"X"}]')).toBeNull();
  });

  it("JSON roto o que no es arreglo no rompe la consulta", () => {
    expect(normalizarCategoriasParam('{"a":1}')).toBe('{"a":1}'); // nombre literal: no coincide con nada
    expect(normalizarCategoriasParam("[malo")).toBe("[malo");
  });

  it("topa la cantidad de elementos", () => {
    const muchos = Array.from({ length: MAX_CATEGORIAS_FILTRO + 10 }, (_, i) => ({ c: `C${i}` }));
    const dato = JSON.parse(codificarCategorias(muchos) ?? "[]") as string[];
    expect(dato).toHaveLength(MAX_CATEGORIAS_FILTRO);
  });

  it("la clave distingue una categoría de su subcategoría con el mismo nombre", () => {
    expect(claveFiltro({ c: "NISSAN" })).not.toBe(claveFiltro({ c: "NISSAN", s: "VERSA" }));
    expect(etiquetaFiltro({ c: "NISSAN", s: "VERSA" })).toBe("NISSAN › VERSA");
    expect(etiquetaFiltro({ c: "KIA" })).toBe("KIA");
  });
});
