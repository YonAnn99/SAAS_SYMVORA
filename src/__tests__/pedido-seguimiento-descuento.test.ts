import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  descuentoPropioRenglon,
  descuentoTicketPublico,
  etiquetaDescuentoTicket,
  resumenDescuentos,
} from "@/features/catalogo/desglose-pedido";

describe("seguimiento público: descuentos del pedido", () => {
  const items = [
    { cantidad: 2, precio: 100, descuento: 20 }, // propio del producto
    { cantidad: 1, precio: 300, descuento: 0 },
  ];

  it("subtotal, descuentos y total cuadran", () => {
    const r = resumenDescuentos(items, { descuento_ticket: 48 });
    expect(r).toEqual({ subtotal: 500, descuentoProductos: 20, descuentoTicket: 48, total: 432 });
  });

  it("sin descuentos todo queda como antes", () => {
    const r = resumenDescuentos([{ cantidad: 3, precio: 10 }], {});
    expect(r).toEqual({ subtotal: 30, descuentoProductos: 0, descuentoTicket: 0, total: 30 });
    expect(descuentoPropioRenglon({})).toBe(0);
    expect(descuentoTicketPublico({ descuento_ticket: null })).toBe(0);
  });

  it("sin precios (negocio que no los muestra) no hay desglose", () => {
    expect(resumenDescuentos([{ cantidad: 1, precio: null }], {})).toBeNull();
  });

  it("la etiqueta dice el porcentaje capturado o «Descuento» si fue un monto", () => {
    expect(etiquetaDescuentoTicket({ descuento_ticket_tipo: "porcentaje", descuento_ticket_valor: 10 })).toBe("Descuento (10 %)");
    expect(etiquetaDescuentoTicket({ descuento_ticket_tipo: "monto", descuento_ticket_valor: 50 })).toBe("Descuento");
    expect(etiquetaDescuentoTicket({})).toBe("Descuento");
  });

  it("la migración solo AGREGA claves a pedido_publico (sin DROP) y respeta mostrar_precios", () => {
    const sql = readFileSync(
      join(process.cwd(), "supabase/migrations/202612291600_pedido_publico_descuentos.sql"),
      "utf8"
    );
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.pedido_publico\(p_codigo text\)/);
    expect(sql).not.toMatch(/DROP\s+FUNCTION/i);
    for (const clave of ["'descuento_ticket'", "'descuento_ticket_tipo'", "'descuento_ticket_valor'", "'descuento'"]) {
      expect(sql).toContain(clave);
    }
    expect(sql.match(/mostrar_precios/g)!.length).toBeGreaterThanOrEqual(7);
    expect(sql).not.toMatch(/cliente_telefono|p\.direccion|nota_interna|p\.nota\b/);
  });
});
