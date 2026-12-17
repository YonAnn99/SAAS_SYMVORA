import { describe, it, expect } from "vitest";
import {
  MAX_PLAZOS_DIFERIDOS,
  fechaVencimiento,
  plazosDeConfig,
  validarPlazos,
} from "@/features/pedidos/pagos-diferidos";

const fila = (nombre: string, dias: string, id = "a1") => ({ id, nombre, dias });

describe("validarPlazos", () => {
  it("lista vacía es válida (sin pago diferido)", () => {
    expect(validarPlazos([])).toEqual({ ok: true, plazos: [] });
  });

  it("recorta el nombre, convierte días a número y conserva el orden", () => {
    const r = validarPlazos([fila("  A 15 días ", "15", "x"), fila("A 30 días", "30", "y")]);
    expect(r).toEqual({
      ok: true,
      plazos: [
        { id: "x", nombre: "A 15 días", dias: 15 },
        { id: "y", nombre: "A 30 días", dias: 30 },
      ],
    });
  });

  it("rechaza nombre vacío indicando la fila", () => {
    expect(validarPlazos([fila("ok", "5"), fila("   ", "5")])).toEqual({ ok: false, error: "nombre-vacio", indice: 1 });
  });

  it("rechaza nombre de más de 40 caracteres", () => {
    expect(validarPlazos([fila("x".repeat(41), "5")])).toEqual({ ok: false, error: "nombre-largo", indice: 0 });
  });

  it("rechaza días fuera de 1–365, decimales o vacíos", () => {
    for (const malo of ["0", "366", "2.5", "", "abc", "-3"]) {
      expect(validarPlazos([fila("Plazo", malo)])).toEqual({ ok: false, error: "dias-invalidos", indice: 0 });
    }
    expect(validarPlazos([fila("Plazo", "1")]).ok).toBe(true);
    expect(validarPlazos([fila("Plazo", "365")]).ok).toBe(true);
  });

  it("topa la cantidad de plazos", () => {
    const muchos = Array.from({ length: MAX_PLAZOS_DIFERIDOS + 1 }, (_, i) => fila(`P${i}`, "5", `i${i}`));
    expect(validarPlazos(muchos)).toEqual({ ok: false, error: "demasiados", indice: MAX_PLAZOS_DIFERIDOS });
  });
});

describe("plazosDeConfig", () => {
  it("descarta lo que no es un plazo válido sin romper", () => {
    expect(plazosDeConfig(undefined)).toEqual([]);
    expect(plazosDeConfig("basura")).toEqual([]);
    expect(
      plazosDeConfig([
        { id: "a", nombre: "A 15 días", dias: 15 },
        { id: "", nombre: "sin id", dias: 5 },
        { id: "b", nombre: "", dias: 5 },
        { id: "c", nombre: "malo", dias: 0 },
        null,
        { id: "d", nombre: "Quincenal", dias: "30" },
      ])
    ).toEqual([
      { id: "a", nombre: "A 15 días", dias: 15 },
      { id: "d", nombre: "Quincenal", dias: 30 },
    ]);
  });
});

describe("fechaVencimiento", () => {
  it("suma días sobre el día CDMX recibido, incluso al cruzar el año", () => {
    expect(fechaVencimiento("2026-12-16", 15)).toBe("2026-12-31");
    expect(fechaVencimiento("2026-12-20", 15)).toBe("2027-01-04");
    expect(fechaVencimiento("2026-02-27", 2)).toBe("2026-03-01");
  });
});
