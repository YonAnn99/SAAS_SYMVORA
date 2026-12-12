import { describe, expect, it } from "vitest";
import {
  descuentoDeLinea,
  etiquetaDescuento,
  montoDescuento,
  repartirDescuento,
  topeMontoRenglon,
  validarDescuento,
} from "@/features/pos/descuento-ticket";

const linea = (precioUnitario: number, cantidad = 1) => ({
  precioUnitario,
  cantidad,
  descuento: 0,
});

describe("montoDescuento", () => {
  it("porcentaje redondeado a centavos", () => {
    expect(montoDescuento(25, { tipo: "porcentaje", valor: 10 })).toBe(2.5);
    expect(montoDescuento(33.33, { tipo: "porcentaje", valor: 15 })).toBe(5);
  });

  it("un monto fijo no pasa del subtotal", () => {
    expect(montoDescuento(40, { tipo: "monto", valor: 50 })).toBe(40);
  });

  it("sin descuento o con valor inválido es cero", () => {
    expect(montoDescuento(40, null)).toBe(0);
    expect(montoDescuento(40, { tipo: "monto", valor: 0 })).toBe(0);
  });
});

describe("repartirDescuento", () => {
  it("la suma de los renglones cuadra exacto con el descuento", () => {
    // Tres renglones iguales y $10 de descuento: 3.33 + 3.33 + 3.34.
    const items = [linea(10), linea(10), linea(10)];
    const r = repartirDescuento(items, { tipo: "monto", valor: 10 });
    const suma = r.reduce((a, b) => a + Math.round(b.descuento * 100), 0);
    expect(suma).toBe(1000);
  });

  it("reparte proporcional al importe", () => {
    const r = repartirDescuento([linea(75), linea(25)], {
      tipo: "porcentaje",
      valor: 10,
    });
    expect(r.map((x) => x.descuento)).toEqual([7.5, 2.5]);
  });

  it("ningún renglón pasa de su importe", () => {
    const r = repartirDescuento([linea(0.01), linea(99.99)], {
      tipo: "monto",
      valor: 100,
    });
    expect(r[0].descuento).toBeLessThanOrEqual(0.01);
    expect(r[1].descuento).toBeLessThanOrEqual(99.99);
    expect(r[0].descuento + r[1].descuento).toBeCloseTo(100, 2);
  });

  it("considera la cantidad (precio × cantidad)", () => {
    const r = repartirDescuento([linea(10, 3), linea(10, 1)], {
      tipo: "monto",
      valor: 4,
    });
    expect(r.map((x) => x.descuento)).toEqual([3, 1]);
  });

  it("sin descuento devuelve los mismos renglones", () => {
    const items = [linea(10)];
    expect(repartirDescuento(items, null)).toBe(items);
  });
});

describe("validarDescuento", () => {
  it("el cajero no pasa del 10 %", () => {
    expect(validarDescuento({ tipo: "porcentaje", valor: 10 }, 100, 10)).toBeNull();
    expect(validarDescuento({ tipo: "porcentaje", valor: 11 }, 100, 10)).toMatch(/10 %/);
    // $15 de $100 es 15 %: también se rechaza.
    expect(validarDescuento({ tipo: "monto", valor: 15 }, 100, 10)).toMatch(/10 %/);
  });

  it("sin tope (dueño) solo se limitan los imposibles", () => {
    expect(validarDescuento({ tipo: "porcentaje", valor: 50 }, 100, null)).toBeNull();
    expect(validarDescuento({ tipo: "porcentaje", valor: 101 }, 100, null)).not.toBeNull();
    expect(validarDescuento({ tipo: "monto", valor: 120 }, 100, null)).not.toBeNull();
    expect(validarDescuento({ tipo: "monto", valor: 0 }, 100, null)).not.toBeNull();
  });
});

describe("etiquetaDescuento", () => {
  it("muestra el porcentaje solo si lo es", () => {
    expect(etiquetaDescuento({ tipo: "porcentaje", valor: 10 })).toBe("Descuento (10 %)");
    expect(etiquetaDescuento({ tipo: "monto", valor: 50 })).toBe("Descuento");
  });
});

import {
  aplicarDescuentosDeRenglon,
  errorDescuentoRenglon,
  errorDescuentoTicketConRenglones,
} from "@/features/pos/descuento-ticket";

describe("descuento por renglon", () => {
  it("convierte la intencion en pesos sobre el importe del renglon", () => {
    const [a, b] = aplicarDescuentosDeRenglon([
      { ...linea(500, 2), descuentoItem: { tipo: "porcentaje" as const, valor: 10 } },
      { ...linea(300), descuentoItem: { tipo: "monto" as const, valor: 999 } },
    ]);
    expect(a.descuento).toBe(100);
    expect(b.descuento).toBe(300); // no pasa del importe
  });

  it("la intencion sigue valiendo si cambia la cantidad", () => {
    const base = { ...linea(100, 1), descuentoItem: { tipo: "porcentaje" as const, valor: 10 } };
    expect(aplicarDescuentosDeRenglon([base])[0].descuento).toBe(10);
    expect(aplicarDescuentosDeRenglon([{ ...base, cantidad: 3 }])[0].descuento).toBe(30);
  });

  it("sin intencion respeta el descuento ya horneado (corregir venta)", () => {
    const l = { ...linea(100), descuento: 7 };
    expect(aplicarDescuentosDeRenglon([l])[0].descuento).toBe(7);
  });

  it("el del ticket se reparte sobre lo que queda y se suma al propio", () => {
    const items = aplicarDescuentosDeRenglon([
      { ...linea(100), descuentoItem: { tipo: "monto" as const, valor: 50 } },
      linea(50),
    ]);
    // base: 50 + 50 = 100; 10 % del ticket = 10 -> 5 y 5
    const r = repartirDescuento(items, { tipo: "porcentaje", valor: 10 });
    expect(r[0].descuento).toBe(55);
    expect(r[1].descuento).toBe(5);
    expect(r.reduce((s, l) => s + l.descuento, 0)).toBe(60);
  });

  it("el tope del cajero cuenta la suma de todos los descuentos", () => {
    const items = [linea(100), linea(100)];
    const ok = errorDescuentoRenglon({
      items, indice: 0, propuesto: { tipo: "porcentaje", valor: 20 },
      descuentoTicket: null, topePct: 10,
    });
    expect(ok).toBeNull(); // 20 de 200 = 10 %
    const mal = errorDescuentoRenglon({
      items, indice: 0, propuesto: { tipo: "monto", valor: 30 },
      descuentoTicket: null, topePct: 10,
    });
    expect(mal).toEqual({ codigo: "tope", topePct: 10 });
    const conTicket = errorDescuentoRenglon({
      items, indice: 0, propuesto: { tipo: "monto", valor: 20 },
      descuentoTicket: { tipo: "monto", valor: 5 }, topePct: 10,
    });
    expect(conTicket).toEqual({ codigo: "tope", topePct: 10 });
    expect(
      errorDescuentoRenglon({
        items, indice: 0, propuesto: { tipo: "monto", valor: 150 },
        descuentoTicket: null, topePct: null,
      })
    ).toEqual({ codigo: "mayor-que-subtotal" });
  });

  it("el descuento del ticket tambien respeta lo ya descontado por renglon", () => {
    const items = aplicarDescuentosDeRenglon([
      { ...linea(100), descuentoItem: { tipo: "monto" as const, valor: 8 } },
      linea(100),
    ]);
    expect(
      errorDescuentoTicketConRenglones({ items, propuesto: { tipo: "monto", valor: 15 }, topePct: 10 })
    ).toEqual({ codigo: "tope", topePct: 10 });
    expect(
      errorDescuentoTicketConRenglones({ items, propuesto: { tipo: "monto", valor: 2 }, topePct: 10 })
    ).toBeNull();
  });
});

import { descuentoPropioDeRenglon } from "@/features/pos/descuento-ticket";

describe("descuentoPropioDeRenglon", () => {
  it("devuelve solo lo propio, sin la parte del ticket", () => {
    const [item] = repartirDescuento(
      aplicarDescuentosDeRenglon([{ ...linea(100), descuentoItem: { tipo: "monto" as const, valor: 10 } }]),
      { tipo: "porcentaje", valor: 10 }
    );
    expect(item.descuento).toBe(19); // 10 propio + 9 del ticket
    expect(descuentoPropioDeRenglon(item)).toBe(10);
    expect(descuentoPropioDeRenglon(linea(100))).toBe(0);
  });
});

describe("topeMontoRenglon", () => {
  it("un monto dentro del importe pasa tal cual", () => {
    expect(topeMontoRenglon(5, 17)).toBe(5);
  });

  it("un monto mayor al importe se topa al importe (nunca más de 100 %)", () => {
    expect(topeMontoRenglon(20, 17)).toBe(17);
  });

  it("negativo, cero o sin importe da 0", () => {
    expect(topeMontoRenglon(-3, 17)).toBe(0);
    expect(topeMontoRenglon(0, 17)).toBe(0);
    expect(topeMontoRenglon(5, 0)).toBe(0);
  });
});

describe("descuentoDeLinea", () => {
  it("es el descuento propio del renglón a centavos", () => {
    expect(descuentoDeLinea({ descuento: 1.7 })).toBe(1.7);
    expect(descuentoDeLinea({ descuento: 0.333 })).toBe(0.33);
  });

  it("sin descuento o nulo es cero", () => {
    expect(descuentoDeLinea({ descuento: 0 })).toBe(0);
    expect(descuentoDeLinea({ descuento: null })).toBe(0);
    expect(descuentoDeLinea({})).toBe(0);
  });
});
