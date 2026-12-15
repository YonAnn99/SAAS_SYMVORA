import { describe, expect, it } from "vitest";
import {
  applyProductFilters,
  countActiveFilters,
  EMPTY_FILTERS,
  SIN_CATEGORIA,
} from "@/features/inventory/stock-status";

const productos = [
  { id: "1", nombre: "Filtro aceite", categoria: "NISSAN", subcategoria: "VERSA", stock_actual: 5, stock_minimo: 1, es_servicio: false },
  { id: "2", nombre: "Balata", categoria: "NISSAN", subcategoria: null, stock_actual: 5, stock_minimo: 1, es_servicio: false },
  { id: "3", nombre: "Rotula", categoria: "KIA", subcategoria: "RIO", stock_actual: 5, stock_minimo: 1, es_servicio: false },
  { id: "4", nombre: "Suelto", categoria: null, subcategoria: null, stock_actual: 5, stock_minimo: 1, es_servicio: false },
];

const lista = productos as unknown as Parameters<typeof applyProductFilters>[0];

const ids = (filtrados: { id?: string }[]) => filtrados.map((p) => p.id);

describe("filtro por subcategoría", () => {
  it("con categoría y subcategoría deja solo esa subcategoría", () => {
    const f = { ...EMPTY_FILTERS, categoria: "NISSAN", subcategoria: "VERSA" };
    expect(ids(applyProductFilters(lista, f))).toEqual(["1"]);
  });

  it("sin subcategoría, la categoría sigue mostrando todas sus piezas", () => {
    const f = { ...EMPTY_FILTERS, categoria: "NISSAN" };
    expect(ids(applyProductFilters(lista, f)).sort()).toEqual(["1", "2"]);
  });

  it("el filtro «sin categoría» no se afecta por la subcategoría", () => {
    const f = { ...EMPTY_FILTERS, categoria: SIN_CATEGORIA };
    expect(ids(applyProductFilters(lista, f))).toEqual(["4"]);
  });

  it("cuenta como filtro activo", () => {
    expect(countActiveFilters({ ...EMPTY_FILTERS, categoria: "NISSAN", subcategoria: "VERSA" })).toBe(2);
    expect(countActiveFilters(EMPTY_FILTERS)).toBe(0);
  });
});
