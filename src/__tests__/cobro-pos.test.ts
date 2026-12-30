import { beforeEach, describe, expect, it } from "vitest";
import { clienteDelPedido, cobroInicialDelPedido, guardarCobro, leerCobro, soltarCobro } from "@/features/pedidos/cobro-pos";

const pedido = { pedidoId: "11111111-1111-4111-8111-111111111111", folio: 42, userId: "user-a" };

describe("cobro de pedidos desde el POS (sessionStorage)", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("guarda y lee el cobro del mismo usuario", () => {
    guardarCobro(pedido);
    expect(leerCobro("user-a")).toEqual(pedido);
  });

  it("no devuelve el cobro a otro usuario", () => {
    guardarCobro(pedido);
    expect(leerCobro("user-b")).toBeNull();
  });

  it("sin usuario no hay cobro", () => {
    guardarCobro(pedido);
    expect(leerCobro(null)).toBeNull();
  });

  it("ignora datos corruptos o con forma incorrecta", () => {
    window.sessionStorage.setItem("symvora-cobro-pedido", "{no-json");
    expect(leerCobro("user-a")).toBeNull();
    window.sessionStorage.setItem(
      "symvora-cobro-pedido",
      JSON.stringify({ pedidoId: 5, folio: "42", userId: "user-a" })
    );
    expect(leerCobro("user-a")).toBeNull();
  });

  it("soltar borra el cobro pendiente", () => {
    guardarCobro(pedido);
    soltarCobro();
    expect(leerCobro("user-a")).toBeNull();
  });
});

describe("cliente del pedido al cobrar", () => {
  const clientes = [
    { id: "c1", telefono: "+52 55 1234 5678" },
    { id: "c2", telefono: "5599887766" },
    { id: "c3", telefono: null },
  ];

  it("prefiere el cliente ya ligado al pedido", () => {
    expect(clienteDelPedido({ cliente_id: "c2", cliente_telefono: "5512345678" }, clientes)).toBe("c2");
  });

  it("si el ligado ya no existe, busca por teléfono", () => {
    expect(clienteDelPedido({ cliente_id: "x", cliente_telefono: "+52 55 1234 5678" }, clientes)).toBe("c1");
  });

  it("empareja teléfonos con y sin lada", () => {
    expect(clienteDelPedido({ cliente_id: null, cliente_telefono: "55-1234-5678" }, clientes)).toBe("c1");
    expect(clienteDelPedido({ cliente_id: null, cliente_telefono: "+525599887766" }, clientes)).toBe("c2");
  });

  it("sin coincidencia o sin teléfono devuelve null", () => {
    expect(clienteDelPedido({ cliente_id: null, cliente_telefono: "5500000000" }, clientes)).toBeNull();
    expect(clienteDelPedido({ cliente_id: null, cliente_telefono: null }, clientes)).toBeNull();
    expect(clienteDelPedido({ cliente_id: null, cliente_telefono: "" }, clientes)).toBeNull();
  });

  it("un cliente sin teléfono nunca empareja con un pedido sin teléfono", () => {
    expect(clienteDelPedido({ cliente_id: null, cliente_telefono: "" }, [{ id: "c3", telefono: null }])).toBeNull();
  });
});

describe("método inicial del cobro según el pedido", () => {
  it("efectivo, transferencia y tarjeta se preseleccionan tal cual", () => {
    expect(cobroInicialDelPedido({ pago_preferido: "EFECTIVO" }).metodo).toBe("EFECTIVO");
    expect(cobroInicialDelPedido({ pago_preferido: "TRANSFERENCIA" }).metodo).toBe("TRANSFERENCIA");
    expect(cobroInicialDelPedido({ pago_preferido: "TARJETA" }).metodo).toBe("TARJETA");
  });

  it("un pedido viejo con «a plazo» (función retirada) o sin preferencia no preselecciona nada", () => {
    expect(cobroInicialDelPedido({ pago_preferido: "DIFERIDO" })).toEqual({ metodo: null });
    expect(cobroInicialDelPedido({ pago_preferido: null }).metodo).toBeNull();
  });
});
