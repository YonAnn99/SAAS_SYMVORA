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
  const plazos = [{ id: "p15" }];
  const base = { pago_plazo_id: null, pago_adelanto: null };
  const abierto = { permiteCredito: true, plazos };

  it("efectivo, transferencia y tarjeta se preseleccionan tal cual", () => {
    expect(cobroInicialDelPedido({ ...base, pago_preferido: "EFECTIVO" }, abierto).metodo).toBe("EFECTIVO");
    expect(cobroInicialDelPedido({ ...base, pago_preferido: "TRANSFERENCIA" }, abierto).metodo).toBe("TRANSFERENCIA");
    expect(cobroInicialDelPedido({ ...base, pago_preferido: "TARJETA" }, abierto).metodo).toBe("TARJETA");
  });

  it("diferido sin adelanto: fiado con el plazo del pedido si el negocio lo ofrece", () => {
    expect(cobroInicialDelPedido({ ...base, pago_preferido: "DIFERIDO", pago_plazo_id: "p15" }, abierto)).toEqual({
      metodo: "CREDITO",
      plazoId: "p15",
      dividido: null,
    });
  });

  it("plazo ya retirado: fiado sin plazo", () => {
    expect(cobroInicialDelPedido({ ...base, pago_preferido: "DIFERIDO", pago_plazo_id: "x" }, abierto).plazoId).toBeNull();
  });

  it("diferido con adelanto (domicilio): dividido con transferencia por el adelanto y el resto a crédito", () => {
    const r = cobroInicialDelPedido({ pago_preferido: "DIFERIDO", pago_plazo_id: "p15", pago_adelanto: 147 }, abierto);
    expect(r.metodo).toBeNull();
    expect(r.dividido).toEqual([
      { metodo: "TRANSFERENCIA", monto: "147.00" },
      { metodo: "CREDITO", monto: "" },
    ]);
    expect(r.plazoId).toBe("p15");
  });

  it("sin módulo de crédito o sin preferencia: no preselecciona nada", () => {
    expect(cobroInicialDelPedido({ ...base, pago_preferido: "DIFERIDO" }, { permiteCredito: false, plazos })).toEqual({
      metodo: null,
      plazoId: null,
      dividido: null,
    });
    expect(cobroInicialDelPedido({ ...base, pago_preferido: null }, abierto).metodo).toBeNull();
  });
});
