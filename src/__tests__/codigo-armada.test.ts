import { describe, expect, it } from "vitest";
import { normalizarCodigoArmada } from "@/features/payments/codigo-armada";

describe("normalizarCodigoArmada", () => {
  it("limpia espacios y mayúsculas", () => {
    expect(normalizarCodigoArmada("  ab12 cd34 ")).toBe("AB12CD34");
  });
  it("rechaza lo que no tiene la forma de un código", () => {
    expect(normalizarCodigoArmada("corto")).toBeNull();
    expect(normalizarCodigoArmada("tiene-guion-1")).toBeNull();
    expect(normalizarCodigoArmada("")).toBeNull();
  });
});
