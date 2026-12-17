import { describe, expect, it } from "vitest";
import { contextoDePedido, descuentoItemDePropio, lealtadParaRpc, lineasParaRpc } from "@/features/pedidos/descuento-pedido";

describe("lineasParaRpc", () => {
  it("manda el descuento de cada renglón en pesos, redondeado a centavos", () => {
    expect(
      lineasParaRpc([
        { productId: "p1", varianteId: null, cantidad: 2, descuento: 20 },
        { productId: "p2", varianteId: "v2", cantidad: 1.5, descuento: 3.333 },
      ])
    ).toEqual([
      { producto_id: "p1", variante_id: null, cantidad: 2, descuento: 20, descuento_ticket: 0 },
      { producto_id: "p2", variante_id: "v2", cantidad: 1.5, descuento: 3.33, descuento_ticket: 0 },
    ]);
  });

  it("nunca manda un descuento negativo", () => {
    expect(lineasParaRpc([{ productId: "p1", varianteId: null, cantidad: 1, descuento: -5 }])[0].descuento).toBe(0);
  });
});

describe("lealtadParaRpc", () => {
  it("sin tarjeta no manda nada", () => {
    expect(lealtadParaRpc(null)).toBeNull();
  });

  it("manda el contexto con los puntos enteros y no negativos", () => {
    expect(
      lealtadParaRpc({ tarjetaId: "t1", canjear: true, canjearPuntos: 42.9, prestada: false, usarCupon: false })
    ).toEqual({ tarjeta_id: "t1", canjear: true, canjear_puntos: 42, prestada: false, usar_cupon: false });
    expect(
      lealtadParaRpc({ tarjetaId: "t1", canjear: false, canjearPuntos: -3, prestada: true, usarCupon: true })?.canjear_puntos
    ).toBe(0);
  });
});

describe("contextoDePedido", () => {
  it("un pedido sin tarjeta no tiene contexto de lealtad", () => {
    expect(contextoDePedido({ tarjeta_lealtad_id: null })).toBeNull();
  });

  it("recupera la tarjeta y sus marcas del pedido", () => {
    expect(
      contextoDePedido({
        tarjeta_lealtad_id: "t9",
        lealtad_canjear: true,
        lealtad_canjear_puntos: 100,
        lealtad_prestada: false,
        lealtad_usar_cupon: true,
      })
    ).toEqual({ tarjetaId: "t9", canjear: true, canjearPuntos: 100, prestada: false, usarCupon: true });
  });

  it("un pedido anterior a la migración (sin campos) no rompe", () => {
    expect(contextoDePedido({ tarjeta_lealtad_id: "t9" })).toEqual({
      tarjetaId: "t9",
      canjear: false,
      canjearPuntos: 0,
      prestada: false,
      usarCupon: false,
    });
  });
});

describe("descuentoItemDePropio", () => {
  it("un monto que es porcentaje exacto vuelve como porcentaje", () => {
    expect(descuentoItemDePropio(40, 400)).toEqual({ tipo: "porcentaje", valor: 10 });
    expect(descuentoItemDePropio(1.7, 17)).toEqual({ tipo: "porcentaje", valor: 10 });
  });
  it("un monto que no es porcentaje exacto vuelve como monto", () => {
    expect(descuentoItemDePropio(30, 400)).toEqual({ tipo: "monto", valor: 30 });
  });
  it("sin descuento o sin importe no hay intención", () => {
    expect(descuentoItemDePropio(0, 400)).toBeNull();
    expect(descuentoItemDePropio(10, 0)).toBeNull();
  });
  it("nunca supera el importe del renglón", () => {
    expect(descuentoItemDePropio(500, 400)).toEqual({ tipo: "porcentaje", valor: 100 });
  });
});
