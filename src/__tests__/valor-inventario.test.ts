import { describe, expect, it } from "vitest";
import { totalesInventario, type ProductoParaTotales } from "@/features/inventory/valor-inventario";

const prod = (over: Partial<ProductoParaTotales> & { id: string }): ProductoParaTotales => ({
  precio_venta: 100,
  costo_compra: 60,
  stock_actual: 0,
  ...over,
});

describe("totalesInventario", () => {
  it("suma unidades, valor de venta y costo de productos simples", () => {
    const t = totalesInventario(
      [prod({ id: "a", precio_venta: 100, costo_compra: 60, stock_actual: 10 }), prod({ id: "b", precio_venta: 50, costo_compra: 20, stock_actual: 4 })],
      {}
    );
    expect(t).toEqual({ productos: 2, unidades: 14, valorVenta: 1200, costoStock: 680, sinCosto: 0 });
  });

  it("los servicios no suman", () => {
    const t = totalesInventario([prod({ id: "s", es_servicio: true, stock_actual: 99 })], {});
    expect(t).toEqual({ productos: 0, unidades: 0, valorVenta: 0, costoStock: 0, sinCosto: 0 });
  });

  it("stock negativo cuenta como cero y sin stock no cuenta el producto", () => {
    const t = totalesInventario([prod({ id: "n", stock_actual: -3 })], {});
    expect(t.unidades).toBe(0);
    expect(t.productos).toBe(0);
  });

  it("costo 0 = sin costo: entra en unidades y valor, no en el costo", () => {
    const t = totalesInventario([prod({ id: "z", precio_venta: 40, costo_compra: 0, stock_actual: 5 })], {});
    expect(t).toEqual({ productos: 1, unidades: 5, valorVenta: 200, costoStock: 0, sinCosto: 1 });
  });

  it("suma el stock propio y el de cada variante, con precio y costo propios o heredados", () => {
    const padre = prod({ id: "p", precio_venta: 100, costo_compra: 60, stock_actual: 2 });
    const t = totalesInventario([padre], {
      p: [
        { precio_venta: 150, costo_compra: 90, stock_actual: 3 },
        // Precio 0 y costo 0: heredan los del producto.
        { precio_venta: 0, costo_compra: 0, stock_actual: 4 },
      ],
    });
    // Propio: 2 × 100 / 2 × 60. V1: 3 × 150 / 3 × 90. V2: 4 × 100 / 4 × 60.
    expect(t.unidades).toBe(9);
    expect(t.valorVenta).toBe(200 + 450 + 400);
    expect(t.costoStock).toBe(120 + 270 + 240);
    expect(t.productos).toBe(1);
    expect(t.sinCosto).toBe(0);
  });

  it("producto con variantes sin stock propio no cuenta su línea propia", () => {
    const t = totalesInventario([prod({ id: "p", precio_venta: 100, costo_compra: 60, stock_actual: 0 })], {
      p: [{ precio_venta: 100, costo_compra: 60, stock_actual: 1 }],
    });
    expect(t.unidades).toBe(1);
  });

  it("decimales en granel: redondea a dos decimales", () => {
    const t = totalesInventario([prod({ id: "g", precio_venta: 33.33, costo_compra: 10, stock_actual: 1.333 })], {});
    expect(t.unidades).toBe(1.33);
    // 1.333 × 33.33 = 44.42889 → 44.43 (el redondeo va sobre el total, no sobre las unidades).
    expect(t.valorVenta).toBe(44.43);
  });
});
