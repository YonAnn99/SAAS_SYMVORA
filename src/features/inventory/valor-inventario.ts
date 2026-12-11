/**
 * Totales de inventario de una lista de productos (la barra de Productos, como Kyte):
 * unidades en stock, valor de venta y costo del stock.
 *
 * Reglas (coherentes con el resto del módulo):
 * - Servicios y productos sin inventario no suman (no hay stock que valuar).
 * - Stock negativo cuenta como 0 (igual que `resumenConVariantes`).
 * - Un producto con variantes suma su stock propio (si tiene) y el de cada variante.
 * - Precio: el de la variante, o el del producto si la variante tiene 0 (`precioDeVariante`).
 * - Costo: el de la variante, o el del producto si la variante tiene 0. Costo 0 = «sin costo»:
 *   esas unidades cuentan en unidades y valor de venta, pero NO en el costo (regla de `lib/profit.ts`:
 *   un costo sin capturar no es 100 % de ganancia ni costo cero). Se cuentan aparte en `sinCosto`.
 * - Sin IVA: precios de lista.
 *
 * Pura: se prueba sin base de datos. El stock ya viene de la sucursal elegida (`use-products.ts`).
 */
export interface ProductoParaTotales {
  id: string;
  precio_venta: number;
  costo_compra: number | null;
  stock_actual: number;
  es_servicio?: boolean;
}

export interface VarianteParaTotales {
  precio_venta: number;
  costo_compra: number | null;
  stock_actual: number;
}

export interface TotalesInventario {
  /** Productos de la lista que tienen inventario (sin servicios). */
  productos: number;
  /** Unidades en stock (decimales en granel). */
  unidades: number;
  /** Σ stock × precio de venta. */
  valorVenta: number;
  /** Σ stock × costo, solo de lo que tiene costo capturado. */
  costoStock: number;
  /** Productos con stock que no tienen costo capturado (no entran en `costoStock`). */
  sinCosto: number;
}

const sinNegativos = (n: number) => Math.max(0, Number(n) || 0);
const costoValido = (n: number | null | undefined) => (n != null && Number(n) > 0 ? Number(n) : 0);

export function totalesInventario(
  productos: readonly ProductoParaTotales[],
  variantesPorProducto: Record<string, readonly VarianteParaTotales[] | undefined>
): TotalesInventario {
  const t: TotalesInventario = { productos: 0, unidades: 0, valorVenta: 0, costoStock: 0, sinCosto: 0 };
  for (const p of productos) {
    if (p.es_servicio) continue;
    const variantes = variantesPorProducto[p.id] ?? [];
    const precioProducto = Number(p.precio_venta) || 0;
    const costoProducto = costoValido(p.costo_compra);

    // Líneas de stock del producto: la suya (si tiene o no hay variantes) y la de cada variante.
    const lineas: { stock: number; precio: number; costo: number }[] = [];
    const stockPropio = sinNegativos(p.stock_actual);
    if (stockPropio > 0 || variantes.length === 0) {
      lineas.push({ stock: stockPropio, precio: precioProducto, costo: costoProducto });
    }
    for (const v of variantes) {
      // Precio 0 en la variante = usa el del producto (como `precioDeVariante`).
      const precioVariante = Number(v.precio_venta) > 0 ? Number(v.precio_venta) : precioProducto;
      lineas.push({
        stock: sinNegativos(v.stock_actual),
        precio: precioVariante,
        costo: costoValido(v.costo_compra) || costoProducto,
      });
    }

    let tieneStock = false;
    let sinCostoEnEste = false;
    for (const l of lineas) {
      if (l.stock <= 0) continue;
      tieneStock = true;
      t.unidades += l.stock;
      t.valorVenta += l.stock * l.precio;
      if (l.costo > 0) t.costoStock += l.stock * l.costo;
      else sinCostoEnEste = true;
    }
    if (tieneStock) t.productos++;
    if (sinCostoEnEste) t.sinCosto++;
  }
  t.unidades = Math.round(t.unidades * 100) / 100;
  t.valorVenta = Math.round(t.valorVenta * 100) / 100;
  t.costoStock = Math.round(t.costoStock * 100) / 100;
  return t;
}
