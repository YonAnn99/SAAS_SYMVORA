import { describe, expect, it } from "vitest";
import {
  metodosValidos,
  metodosParaEntrega,
  calcularAdelanto,
  preferenciaCompleta,
  validarPagosCatalogo,
  esMetodoPagoCatalogo,
} from "@/features/catalogo/metodos-pago";

describe("metodosValidos", () => {
  it("descarta lo que no es método, quita repetidos y respeta el orden canónico", () => {
    expect(metodosValidos(["DIFERIDO", "EFECTIVO", "BITCOIN", "EFECTIVO", null])).toEqual(["EFECTIVO", "DIFERIDO"]);
  });
  it("sin lista o con basura devuelve vacío (no se pregunta)", () => {
    expect(metodosValidos(undefined)).toEqual([]);
    expect(metodosValidos("EFECTIVO")).toEqual([]);
  });
});

describe("esMetodoPagoCatalogo", () => {
  it("acepta solo los cuatro métodos", () => {
    expect(esMetodoPagoCatalogo("TRANSFERENCIA")).toBe(true);
    expect(esMetodoPagoCatalogo("CREDITO")).toBe(false);
  });
});

describe("validarPagosCatalogo", () => {
  it("transferencia sin datos bancarios no se guarda", () => {
    expect(validarPagosCatalogo(["TRANSFERENCIA"], "   ", false)).toEqual({ ok: false, codigo: "transferencia-sin-instrucciones" });
  });
  it("transferencia con datos sí", () => {
    expect(validarPagosCatalogo(["TRANSFERENCIA"], "BBVA · CLABE 1", false)).toEqual({ ok: true });
  });
  it("pago a plazo sin plazos configurados no se guarda", () => {
    expect(validarPagosCatalogo(["DIFERIDO"], "", false)).toEqual({ ok: false, codigo: "diferido-sin-plazos" });
    expect(validarPagosCatalogo(["DIFERIDO"], "BBVA · CLABE 1", true)).toEqual({ ok: true });
  });
  it("sin métodos no hay nada que validar", () => {
    expect(validarPagosCatalogo([], "", false)).toEqual({ ok: true });
  });
});

describe("preferenciaCompleta", () => {
  it("sin métodos configurados no se pide nada", () => {
    expect(preferenciaCompleta([], null)).toBe(true);
  });
  it("con métodos hay que elegir uno ofrecido", () => {
    expect(preferenciaCompleta(["EFECTIVO"], null)).toBe(false);
    expect(preferenciaCompleta(["EFECTIVO"], { pago: "TARJETA", plazoId: null })).toBe(false);
    expect(preferenciaCompleta(["EFECTIVO"], { pago: "EFECTIVO", plazoId: null })).toBe(true);
  });
  it("a plazo exige el plazo", () => {
    expect(preferenciaCompleta(["DIFERIDO"], { pago: "DIFERIDO", plazoId: null })).toBe(false);
    expect(preferenciaCompleta(["DIFERIDO"], { pago: "DIFERIDO", plazoId: "p15" })).toBe(true);
  });
});

describe("metodosParaEntrega", () => {
  it("recoger ofrece todos los métodos del negocio", () => {
    expect(metodosParaEntrega(["EFECTIVO", "TRANSFERENCIA", "DIFERIDO"], "recoger")).toEqual(["EFECTIVO", "TRANSFERENCIA", "DIFERIDO"]);
  });
  it("a domicilio transferencia o pago a plazo, nunca efectivo ni tarjeta", () => {
    expect(metodosParaEntrega(["EFECTIVO", "TRANSFERENCIA", "TARJETA", "DIFERIDO"], "domicilio")).toEqual(["TRANSFERENCIA", "DIFERIDO"]);
  });
  it("a domicilio sin transferencia ni plazo no ofrece nada", () => {
    expect(metodosParaEntrega(["EFECTIVO", "TARJETA"], "domicilio")).toEqual([]);
  });
});

describe("calcularAdelanto", () => {
  it("es el porcentaje del total, a centavos", () => {
    expect(calcularAdelanto(490, 30)).toBe(147);
    expect(calcularAdelanto(333.33, 30)).toBe(100);
    expect(calcularAdelanto(490, 0)).toBe(0);
  });
});

describe("validarPagosCatalogo con pago a plazo", () => {
  it("a plazo exige datos de transferencia para el adelanto", () => {
    expect(validarPagosCatalogo(["DIFERIDO"], "", true)).toEqual({ ok: false, codigo: "diferido-sin-datos" });
    expect(validarPagosCatalogo(["DIFERIDO"], "BBVA · CLABE 1", true)).toEqual({ ok: true });
  });
});
