import { describe, expect, it } from "vitest";
import {
  armarArbol,
  nombreRepetido,
  validarNombreCategoria,
  MAX_LARGO_CATEGORIA,
} from "@/features/inventory/arbol-categorias";

const filas = [
  { id: "n", nombre: "NISSAN", padre_id: null },
  { id: "k", nombre: "KIA", padre_id: null },
  { id: "v", nombre: "VERSA", padre_id: "n" },
  { id: "r", nombre: "RIO", padre_id: "k" },
  { id: "a", nombre: "ACEITES", padre_id: null },
];

describe("armarArbol", () => {
  it("ordena raíces y subcategorías, y cuenta productos por nivel", () => {
    const arbol = armarArbol(filas, [
      { categoria: "Nissan", subcategoria: "versa" },
      { categoria: "NISSAN", subcategoria: "Versa" },
      { categoria: "nissan", subcategoria: null },
      { categoria: "KIA", subcategoria: "RIO" },
      { categoria: null, subcategoria: null },
    ]);
    expect(arbol.map((n) => n.nombre)).toEqual(["ACEITES", "KIA", "NISSAN"]);
    const nissan = arbol.find((n) => n.nombre === "NISSAN")!;
    expect(nissan.total).toBe(3);
    expect(nissan.hijos).toEqual([{ id: "v", nombre: "VERSA", total: 2, hijos: [] }]);
    const kia = arbol.find((n) => n.nombre === "KIA")!;
    expect(kia.total).toBe(1);
    expect(kia.hijos[0].total).toBe(1);
  });

  it("muestra categorías sin productos con total 0", () => {
    const arbol = armarArbol(filas, []);
    expect(arbol.every((n) => n.total === 0)).toBe(true);
  });
});

describe("nombreRepetido", () => {
  it("compara sin mayúsculas ni espacios sobrantes", () => {
    expect(nombreRepetido("  nissan ", filas)).toBe(true);
    expect(nombreRepetido("TOYOTA", filas)).toBe(false);
  });

  it("ignora la propia fila al renombrarla", () => {
    expect(nombreRepetido("nissan", filas, "n")).toBe(false);
    expect(nombreRepetido("kia", filas, "n")).toBe(true);
  });
});

describe("validarNombreCategoria", () => {
  it("limpia espacios y colapsa los internos", () => {
    expect(validarNombreCategoria("  Frenos   de disco ")).toEqual({ ok: true, nombre: "Frenos de disco" });
  });

  it("rechaza vacío y nombres largos", () => {
    expect(validarNombreCategoria("   ")).toEqual({ ok: false, motivo: "vacio" });
    expect(validarNombreCategoria("x".repeat(MAX_LARGO_CATEGORIA + 1))).toEqual({ ok: false, motivo: "largo" });
  });
});
