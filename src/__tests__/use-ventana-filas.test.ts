import { describe, it, expect } from "vitest";
import { altoEstimadoPara, ALTO_FILA_ESTIMADO, calcularVentana } from "@/hooks/use-ventana-filas";

const filas = (n: number, alto = 40) => Array.from({ length: n }, () => alto);

describe("calcularVentana", () => {
  it("lista vacía: nada que pintar", () => {
    expect(calcularVentana([], 0, 800)).toEqual({ desde: 0, hasta: 0, altoArriba: 0, altoAbajo: 0 });
  });

  it("al inicio pinta pantalla + margen y deja el resto como espaciador de abajo", () => {
    const v = calcularVentana(filas(1000), 0, 800, 200);
    expect(v.desde).toBe(0);
    expect(v.altoArriba).toBe(0);
    // 800 + 200 de margen = 1000 px = 25 filas.
    expect(v.hasta).toBe(25);
    expect(v.altoAbajo).toBe((1000 - 25) * 40);
  });

  it("a mitad de la lista deja espaciadores arriba y abajo que suman el total", () => {
    const altos = filas(1000);
    const v = calcularVentana(altos, 10000, 10800, 200);
    expect(v.desde).toBeGreaterThan(0);
    expect(v.hasta).toBeLessThan(1000);
    const pintado = (v.hasta - v.desde) * 40;
    expect(v.altoArriba + pintado + v.altoAbajo).toBe(40000);
    // Lo que se ve (10000–10800) está dentro de lo pintado.
    expect(v.altoArriba).toBeLessThanOrEqual(10000 - 200);
    expect(v.altoArriba + pintado).toBeGreaterThanOrEqual(10800 + 200);
  });

  it("respeta altos distintos (variantes desplegadas)", () => {
    const altos = [40, 40, 300, 40, 40, 40, 40, 40];
    const v = calcularVentana(altos, 0, 100, 0);
    // 0-40, 40-80, 80-380: la tercera fila cruza el borde de 100.
    expect(v.desde).toBe(0);
    expect(v.hasta).toBe(3);
    expect(v.altoAbajo).toBe(40 * 5);
  });

  it("pantalla por debajo de toda la lista: pinta la última fila", () => {
    const v = calcularVentana(filas(10), 5000, 5800, 100);
    expect(v.desde).toBe(9);
    expect(v.hasta).toBe(10);
    expect(v.altoArriba).toBe(9 * 40);
    expect(v.altoAbajo).toBe(0);
  });

  it("lista que empieza más abajo de la pantalla: pinta al menos una fila", () => {
    const v = calcularVentana(filas(10), -5000, -4200, 100);
    expect(v.desde).toBe(0);
    expect(v.hasta).toBe(1);
    expect(v.altoAbajo).toBe(9 * 40);
  });
});

describe("altoEstimadoPara", () => {
  it("sin filas medidas usa el alto por defecto", () => {
    expect(altoEstimadoPara([])).toBe(ALTO_FILA_ESTIMADO);
  });

  it("con filas medidas usa su promedio, no el valor fijo", () => {
    expect(altoEstimadoPara([60, 80, 100])).toBe(80);
  });
});
