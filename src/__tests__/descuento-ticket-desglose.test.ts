import { describe, expect, it } from "vitest";
import { descuentoPropioDeLinea, repartirDescuento } from "@/features/pos/descuento-ticket";
import { lineasParaRpc, descuentoTicketParaRpc } from "@/features/pedidos/descuento-pedido";

const linea = (precioUnitario: number, cantidad: number, descuento = 0) =>
  ({ precioUnitario, cantidad, descuento, descuentoItem: null }) as {
    precioUnitario: number;
    cantidad: number;
    descuento: number;
    descuentoItem: null;
    descuentoTicket?: number;
  };

describe("descuento del ticket separado del propio de cada producto", () => {
  it("un 10 % global no deja descuento propio en ningún producto", () => {
    const [a, b] = repartirDescuento([linea(530, 1), linea(530, 1)], { tipo: "porcentaje", valor: 10 });
    expect((a.descuentoTicket ?? 0) + (b.descuentoTicket ?? 0)).toBeCloseTo(106, 2);
    expect(descuentoPropioDeLinea(a)).toBe(0);
    expect(descuentoPropioDeLinea(b)).toBe(0);
  });

  it("un descuento propio en un solo producto se ve solo en ese producto", () => {
    const [a, b] = repartirDescuento([linea(400, 1, 40), linea(400, 1)], null);
    expect(descuentoPropioDeLinea(a)).toBe(40);
    expect(descuentoPropioDeLinea(b)).toBe(0);
    expect(a.descuentoTicket ?? 0).toBe(0);
  });

  it("con ambos: el propio queda en su producto y el del ticket se reparte aparte", () => {
    const [a, b] = repartirDescuento([linea(400, 1, 40), linea(400, 1)], { tipo: "porcentaje", valor: 10 });
    // Base tras el propio: A = 360, B = 400. Ticket 10 % de 760 = 76.
    expect((a.descuentoTicket ?? 0) + (b.descuentoTicket ?? 0)).toBeCloseTo(76, 2);
    expect(descuentoPropioDeLinea(a)).toBe(40);
    expect(descuentoPropioDeLinea(b)).toBe(0);
    expect(a.descuento + b.descuento).toBeCloseTo(116, 2);
  });

  it("sin descuento de ticket, el ticket vale 0 en cada renglón", () => {
    const items = repartirDescuento([linea(100, 2, 5)], null);
    expect(items[0].descuentoTicket ?? 0).toBe(0);
    expect(descuentoPropioDeLinea(items[0])).toBe(5);
  });
});

describe("cuerpo que se envía a la base", () => {
  it("manda la parte del ticket por renglón, sin pasarse del descuento total", () => {
    const rpc = lineasParaRpc([
      { productId: "p1", varianteId: null, cantidad: 1, descuento: 76, descuentoTicket: 36 },
      { productId: "p2", varianteId: null, cantidad: 1, descuento: 40, descuentoTicket: 99 },
    ]);
    expect(rpc[0].descuento_ticket).toBe(36);
    expect(rpc[1].descuento_ticket).toBe(40);
  });

  it("el descuento de ticket se traduce a tipo y valor, o nulos si no hay", () => {
    expect(descuentoTicketParaRpc({ tipo: "porcentaje", valor: 10 })).toEqual({ tipo: "porcentaje", valor: 10 });
    expect(descuentoTicketParaRpc({ tipo: "monto", valor: 30 })).toEqual({ tipo: "monto", valor: 30 });
    expect(descuentoTicketParaRpc(null)).toEqual({ tipo: null, valor: null });
  });
});
