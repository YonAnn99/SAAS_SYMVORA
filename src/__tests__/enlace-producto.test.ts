import { describe, expect, it } from "vitest";
import { catalogoCompartible, enlaceProductoCatalogo } from "@/features/catalogo/enlace-producto";

const base = "https://www.symvora.com.mx";
const activo = { activo: true, slug: "mi-tienda" };

describe("catalogoCompartible", () => {
  it("solo con el catálogo encendido y un enlace válido", () => {
    expect(catalogoCompartible(activo)).toBe(true);
    expect(catalogoCompartible({ activo: false, slug: "mi-tienda" })).toBe(false);
    expect(catalogoCompartible({ activo: true, slug: "AB" })).toBe(false);
    expect(catalogoCompartible({ activo: true, slug: null })).toBe(false);
    expect(catalogoCompartible(null)).toBe(false);
  });
});

describe("enlaceProductoCatalogo", () => {
  it("arma el enlace del catálogo con el producto como búsqueda", () => {
    expect(enlaceProductoCatalogo(activo, "Agua Bonafont 1.5 lts", "es", base)).toBe(
      "https://www.symvora.com.mx/es/catalogo/mi-tienda?q=Agua%20Bonafont%201.5%20lts"
    );
  });
  it("codifica acentos y símbolos", () => {
    expect(enlaceProductoCatalogo(activo, "Café & té", "es", base)).toContain("?q=Caf%C3%A9%20%26%20t%C3%A9");
  });
  it("usa el idioma inglés cuando corresponde", () => {
    expect(enlaceProductoCatalogo(activo, "Agua", "en", base)).toBe(
      "https://www.symvora.com.mx/en/catalogo/mi-tienda?q=Agua"
    );
  });
  it("sin nombre, solo el catálogo", () => {
    expect(enlaceProductoCatalogo(activo, "   ", "es", base)).toBe("https://www.symvora.com.mx/es/catalogo/mi-tienda");
  });
  it("vacío si el catálogo no se puede compartir", () => {
    expect(enlaceProductoCatalogo({ activo: false, slug: "mi-tienda" }, "Agua", "es", base)).toBe("");
  });
});
