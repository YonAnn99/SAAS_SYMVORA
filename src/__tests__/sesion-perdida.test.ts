import { beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({ captureMessage: vi.fn() }));
vi.mock("@sentry/nextjs", () => sentry);

import { esSesionPerdida, reportarSesionPerdida } from "@/lib/supabase/sesion-perdida";

describe("esSesionPerdida", () => {
  it("reconoce los códigos de sesión perdida", () => {
    for (const code of [
      "refresh_token_not_found",
      "refresh_token_already_used",
      "session_not_found",
      "session_expired",
    ]) {
      expect(esSesionPerdida({ code })).toBe(true);
    }
  });

  it("un visitante sin sesión NO es sesión perdida", () => {
    expect(esSesionPerdida({ name: "AuthSessionMissingError", code: "" })).toBe(false);
    expect(esSesionPerdida(null)).toBe(false);
    expect(esSesionPerdida(undefined)).toBe(false);
    expect(esSesionPerdida("refresh_token_not_found")).toBe(false);
  });
});

describe("reportarSesionPerdida", () => {
  beforeEach(() => sentry.captureMessage.mockReset());

  it("manda a Sentry el origen, el código y la ruta, sin correo ni ids", () => {
    reportarSesionPerdida("middleware", "/es/pos", { code: "refresh_token_not_found", message: "x@y.com" });
    expect(sentry.captureMessage).toHaveBeenCalledWith("Sesion perdida", {
      level: "warning",
      tags: { origen: "middleware", codigo: "refresh_token_not_found", ruta: "/es/pos" },
    });
  });

  it("nunca lanza aunque Sentry falle", () => {
    sentry.captureMessage.mockImplementationOnce(() => {
      throw new Error("sentry caído");
    });
    expect(() => reportarSesionPerdida("api", "/api/x", { code: "session_expired" })).not.toThrow();
  });
});
