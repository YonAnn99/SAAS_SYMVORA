import { describe, expect, it } from "vitest";
import { eventoDeSuscripcionVigente } from "@/features/payments/suscripcion-evento";

describe("eventoDeSuscripcionVigente", () => {
  it("acepta el evento de la suscripción que la base tiene como vigente", () => {
    expect(eventoDeSuscripcionVigente("sub_32DNi21JLkepFMAxb", "sub_32DNi21JLkepFMAxb")).toBe(true);
  });

  it("rechaza el evento de una suscripción vieja del mismo cliente", () => {
    expect(eventoDeSuscripcionVigente("sub_VIEJA", "sub_32DNi21JLkepFMAxb")).toBe(false);
  });

  it("conserva el comportamiento anterior si falta alguno de los dos ids", () => {
    expect(eventoDeSuscripcionVigente(null, "sub_1")).toBe(true);
    expect(eventoDeSuscripcionVigente("sub_1", null)).toBe(true);
    expect(eventoDeSuscripcionVigente(undefined, undefined)).toBe(true);
    expect(eventoDeSuscripcionVigente("", "sub_1")).toBe(true);
  });
});
