import { beforeEach, describe, expect, it } from "vitest";
import { guardarEdicion, leerEdicion, soltarEdicion } from "@/features/pedidos/edicion-pos";

const pedido = { pedidoId: "11111111-1111-4111-8111-111111111111", folio: 42, userId: "user-a" };

describe("edición de pedidos desde el POS (sessionStorage)", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("guarda y lee la edición del mismo usuario", () => {
    guardarEdicion(pedido);
    expect(leerEdicion("user-a")).toEqual(pedido);
  });

  it("no devuelve la edición a otro usuario", () => {
    guardarEdicion(pedido);
    expect(leerEdicion("user-b")).toBeNull();
  });

  it("sin usuario no hay edición", () => {
    guardarEdicion(pedido);
    expect(leerEdicion(null)).toBeNull();
  });

  it("ignora datos corruptos o con forma incorrecta", () => {
    window.sessionStorage.setItem("symvora-edicion-pedido", "{no-json");
    expect(leerEdicion("user-a")).toBeNull();
    window.sessionStorage.setItem(
      "symvora-edicion-pedido",
      JSON.stringify({ pedidoId: 5, folio: "42", userId: "user-a" })
    );
    expect(leerEdicion("user-a")).toBeNull();
  });

  it("soltar borra la edición pendiente", () => {
    guardarEdicion(pedido);
    soltarEdicion();
    expect(leerEdicion("user-a")).toBeNull();
  });
});
