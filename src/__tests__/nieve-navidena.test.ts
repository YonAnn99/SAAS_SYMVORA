import { describe, expect, it } from "vitest";
import { nieveActiva, rutaConNieve } from "@/lib/nieve-navidena";

// CDMX es UTC-6 todo el año (sin horario de verano desde 2022).
const cdmx = (iso: string) => new Date(iso);

describe("nieveActiva (temporada 2026, hora de CDMX)", () => {
  it("apagada antes de diciembre", () => {
    expect(nieveActiva(cdmx("2026-11-30T23:59:00-06:00"))).toBe(false);
  });
  it("activa desde el 1 de diciembre", () => {
    expect(nieveActiva(cdmx("2026-12-01T00:00:00-06:00"))).toBe(true);
    expect(nieveActiva(cdmx("2026-12-11T12:00:00-06:00"))).toBe(true);
  });
  it("activa hasta el 31 de diciembre a las 23:59 CDMX", () => {
    expect(nieveActiva(cdmx("2026-12-31T23:59:00-06:00"))).toBe(true);
  });
  it("apagada el 1 de enero de 2027 a las 00:00 CDMX", () => {
    expect(nieveActiva(cdmx("2027-01-01T00:00:00-06:00"))).toBe(false);
  });
  it("cruce de año en UTC: 2027-01-01T05:30Z es 31 de diciembre en CDMX, sigue activa", () => {
    expect(nieveActiva(cdmx("2027-01-01T05:30:00Z"))).toBe(true);
  });
  it("apagada desde 2027-01-01T06:00Z (00:00 CDMX)", () => {
    expect(nieveActiva(cdmx("2027-01-01T06:00:00Z"))).toBe(false);
  });
});

describe("rutaConNieve", () => {
  it("con nieve en la landing, el login, el panel y las páginas de SYMVORA", () => {
    for (const ruta of ["/es", "/en", "/es/aprende", "/es/login", "/es/dashboard", "/es/products", "/es/billing"]) {
      expect(rutaConNieve(ruta), ruta).toBe(true);
    }
  });
  it("sin nieve en el POS, con o sin idioma", () => {
    for (const ruta of ["/es/pos", "/en/pos", "/pos", "/es/pos/algo"]) {
      expect(rutaConNieve(ruta), ruta).toBe(false);
    }
  });
  it("sin nieve en las páginas públicas de cada negocio", () => {
    for (const ruta of ["/es/catalogo/mi-tienda", "/es/catalogo/x/pedido/abc", "/es/tarjeta/codigo", "/es/pedido/x"]) {
      expect(rutaConNieve(ruta), ruta).toBe(false);
    }
  });
  it("no confunde un segmento que solo empieza igual (/posts no es /pos)", () => {
    expect(rutaConNieve("/es/posts")).toBe(true);
  });
});

import { columnasPara, depositarNieve } from "@/lib/nieve-navidena";

describe("acumulación de la nieve", () => {
  it("el depósito sube la columna y reparte a las vecinas", () => {
    const a = new Float32Array(5);
    depositarNieve(a, 2, 8, 100);
    expect(a[2]).toBe(8);
    expect(a[1]).toBe(2);
    expect(a[3]).toBe(2);
    expect(a[0]).toBe(0);
  });
  it("nunca pasa del tope, ni la columna ni las vecinas", () => {
    const a = new Float32Array(3);
    for (let i = 0; i < 500; i++) depositarNieve(a, 1, 5, 20);
    expect(a[1]).toBeLessThanOrEqual(20);
    expect(a[0]).toBeLessThanOrEqual(20);
    expect(a[2]).toBeLessThanOrEqual(20);
  });
  it("ignora índices fuera de rango", () => {
    const a = new Float32Array(2);
    depositarNieve(a, -1, 5, 10);
    depositarNieve(a, 2, 5, 10);
    expect(Array.from(a)).toEqual([0, 0]);
  });
  it("columnasPara cubre todo el ancho", () => {
    expect(columnasPara(390, 3)).toBe(130);
    expect(columnasPara(0, 3)).toBe(1);
  });
});

import { acumulaNieve } from "@/lib/nieve-navidena";

describe("acumulaNieve", () => {
  it("solo la landing acumula", () => {
    expect(acumulaNieve("/es")).toBe(true);
    expect(acumulaNieve("/en")).toBe(true);
    expect(acumulaNieve("/")).toBe(true);
  });
  it("el panel y las demás páginas no acumulan", () => {
    for (const ruta of ["/es/dashboard", "/es/products", "/es/login", "/es/aprende"]) {
      expect(acumulaNieve(ruta), ruta).toBe(false);
    }
  });
});
