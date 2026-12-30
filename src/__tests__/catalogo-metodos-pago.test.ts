import { describe, expect, it } from "vitest";
import {
  metodosValidos,
  metodosParaEntrega,
  preferenciaCompleta,
  validarPagosCatalogo,
  esMetodoPagoCatalogo,
} from "@/features/catalogo/metodos-pago";

describe("metodosValidos", () => {
  it("descarta lo que no es método (incluido «DIFERIDO», retirado), quita repetidos y respeta el orden", () => {
    expect(metodosValidos(["DIFERIDO", "TARJETA", "EFECTIVO", "BITCOIN", "EFECTIVO", null])).toEqual(["EFECTIVO", "TARJETA"]);
  });
  it("sin lista o con basura devuelve vacío (no se pregunta)", () => {
    expect(metodosValidos(undefined)).toEqual([]);
    expect(metodosValidos("EFECTIVO")).toEqual([]);
  });
});

describe("esMetodoPagoCatalogo", () => {
  it("acepta solo los tres métodos", () => {
    expect(esMetodoPagoCatalogo("TRANSFERENCIA")).toBe(true);
    expect(esMetodoPagoCatalogo("DIFERIDO")).toBe(false);
    expect(esMetodoPagoCatalogo("CREDITO")).toBe(false);
  });
});

describe("validarPagosCatalogo", () => {
  it("transferencia sin datos bancarios no se guarda", () => {
    expect(validarPagosCatalogo(["TRANSFERENCIA"], "   ")).toEqual({ ok: false, codigo: "transferencia-sin-instrucciones" });
  });
  it("transferencia con datos, o sin métodos, es válido", () => {
    expect(validarPagosCatalogo(["TRANSFERENCIA"], "BBVA · CLABE 1")).toEqual({ ok: true });
    expect(validarPagosCatalogo([], "")).toEqual({ ok: true });
  });
});

describe("preferenciaCompleta", () => {
  it("sin métodos configurados no se pregunta nada", () => {
    expect(preferenciaCompleta([], null)).toBe(true);
  });
  it("con métodos hay que elegir uno de ellos", () => {
    expect(preferenciaCompleta(["EFECTIVO"], null)).toBe(false);
    expect(preferenciaCompleta(["EFECTIVO"], { pago: "TARJETA" })).toBe(false);
    expect(preferenciaCompleta(["EFECTIVO"], { pago: "EFECTIVO" })).toBe(true);
  });
});

describe("metodosParaEntrega", () => {
  it("recoger = todos los que activó el negocio", () => {
    expect(metodosParaEntrega(["EFECTIVO", "TRANSFERENCIA"], "recoger")).toEqual(["EFECTIVO", "TRANSFERENCIA"]);
  });
  it("a domicilio = solo transferencia", () => {
    expect(metodosParaEntrega(["EFECTIVO", "TRANSFERENCIA", "TARJETA"], "domicilio")).toEqual(["TRANSFERENCIA"]);
    expect(metodosParaEntrega(["EFECTIVO", "TARJETA"], "domicilio")).toEqual([]);
  });
});
