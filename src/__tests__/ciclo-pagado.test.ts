import { describe, expect, it } from "vitest";
import { cicloYaPagado } from "@/features/payments/ciclo-pagado";

const DIA = 86_400_000;
const ahora = new Date("2026-12-09T12:00:00Z");

describe("cicloYaPagado", () => {
  it("periodo pagado que aún dura 30 días (caso Clarabella) → true: no pasa a mora", () => {
    expect(cicloYaPagado("2027-01-08T05:16:43Z", ahora)).toBe(true);
  });

  it("periodo que vence en 2 días (dentro del margen de 3) → false: corre la gracia normal", () => {
    const fin = new Date(ahora.getTime() + 2 * DIA).toISOString();
    expect(cicloYaPagado(fin, ahora)).toBe(false);
  });

  it("periodo ya vencido → false", () => {
    expect(cicloYaPagado("2026-12-01T00:00:00Z", ahora)).toBe(false);
  });

  it("sin fecha, fecha inválida o null → false (comportamiento de siempre)", () => {
    expect(cicloYaPagado(null, ahora)).toBe(false);
    expect(cicloYaPagado(undefined, ahora)).toBe(false);
    expect(cicloYaPagado("no-es-fecha", ahora)).toBe(false);
  });

  it("acepta Date además de texto ISO", () => {
    expect(cicloYaPagado(new Date("2027-01-08T00:00:00Z"), ahora)).toBe(true);
  });
});
