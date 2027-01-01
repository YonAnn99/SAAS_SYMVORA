import { describe, expect, it } from "vitest";
import {
  aplicarDescuentosDeRenglon,
  descuentoPropioDeRenglon,
  errorDescuentoRenglon,
  netoTrasRenglones,
  validarDescuento,
} from "@/features/pos/descuento-ticket";

const linea = (cantidad: number, descuentoItem: { tipo: "precio"; valor: number } | null = { tipo: "precio", valor: 40 }) => ({
  precioUnitario: 46,
  cantidad,
  descuento: 0,
  descuentoItem,
});

describe("precio unitario fijado para una venta", () => {
  it("46 → 40 con cantidad 2 descuenta 12, y con 3 descuenta 18 (el precio se mantiene)", () => {
    expect(aplicarDescuentosDeRenglon([linea(2)])[0].descuento).toBe(12);
    expect(aplicarDescuentosDeRenglon([linea(3)])[0].descuento).toBe(18);
    expect(descuentoPropioDeRenglon(linea(2))).toBe(12);
  });

  it("rechaza un precio igual o mayor al del catálogo", () => {
    for (const valor of [46, 50]) {
      expect(
        errorDescuentoRenglon({ items: [linea(2, null)], indice: 0, propuesto: { tipo: "precio", valor }, descuentoTicket: null, topePct: null })
      ).toEqual({ codigo: "solo-bajar" });
    }
  });

  it("respeta el tope del cajero", () => {
    const args = { items: [linea(2, null)], indice: 0, descuentoTicket: null, topePct: 10 };
    expect(errorDescuentoRenglon({ ...args, propuesto: { tipo: "precio", valor: 40 } })).toEqual({ codigo: "tope", topePct: 10 });
    expect(errorDescuentoRenglon({ ...args, propuesto: { tipo: "precio", valor: 42 } })).toBeNull();
    expect(errorDescuentoRenglon({ ...args, topePct: null, propuesto: { tipo: "precio", valor: 1 } })).toBeNull();
  });

  it("el neto del ticket cuenta el precio fijado (base para «Total a pagar»)", () => {
    expect(netoTrasRenglones([linea(2)])).toBe(80);
    expect(netoTrasRenglones([linea(2, null)])).toBe(92);
  });

  it("el mensaje en español del error nuevo", () => {
    expect(validarDescuento({ tipo: "monto", valor: 1 }, 10, null)).toBeNull();
  });
});
