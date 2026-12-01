import { describe, expect, it } from "vitest";
import { TEMA_ARMADA, debePintarTemaArmada, temaGuardado } from "@/lib/tema-plan";

describe("temaGuardado", () => {
  it("aplica el tema Armada en el panel", () => {
    expect(temaGuardado("armada", "/es/products")).toBe(TEMA_ARMADA);
    expect(temaGuardado("armada", "/en/pos")).toBe(TEMA_ARMADA);
  });

  it("ignora valores que no son Armada", () => {
    expect(temaGuardado(null, "/es/products")).toBeNull();
    expect(temaGuardado("", "/es/products")).toBeNull();
    expect(temaGuardado("ARMADA", "/es/products")).toBeNull();
    expect(temaGuardado("otro", "/es/products")).toBeNull();
  });

  it("nunca lo aplica en acceso, marketing ni páginas públicas", () => {
    for (const ruta of [
      "/",
      "/es",
      "/en/",
      "/es/auth",
      "/es/login",
      "/es/signup",
      "/es/reset-password",
      "/es/completar-registro",
      "/es/tarjeta/ABC123",
      "/es/catalogo/mi-negocio",
      "/es/aprende",
      "/es/nosotros",
    ]) {
      expect(temaGuardado("armada", ruta), ruta).toBeNull();
    }
  });
});

describe("debePintarTemaArmada", () => {
  it("pinta Armada con el plan especial y sin el interruptor de Symvora", () => {
    expect(debePintarTemaArmada("armada", null)).toBe(true);
  });

  it("no pinta con el interruptor de Symvora, aunque tenga el plan", () => {
    expect(debePintarTemaArmada("armada", "symvora")).toBe(false);
  });

  it("nunca pinta sin el plan especial", () => {
    expect(debePintarTemaArmada(null, null)).toBe(false);
    expect(debePintarTemaArmada(null, "symvora")).toBe(false);
  });
});
