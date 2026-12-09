import { describe, expect, it } from "vitest";
import { desglosePago } from "@/features/pos/ticket-format";
import { agruparPorMetodo } from "@/lib/agrupar-por-metodo";
import { totalesDesdeRpc, totalNoEfectivo } from "@/features/cash-register/totales-metodo";
import { claveMetodoVenta } from "@/features/sales/metodo-venta";
import { pagosParaTicket } from "@/features/sales/sale-receipt-builder";
import { motivoBloqueoCobro } from "@/features/pos/venta-bloqueada";
import { avisosPrevios } from "@/features/sales/cancelar-venta";

describe("desglosePago (ticket)", () => {
  it("efectivo + débito + crédito: total pagado y cambio solo del efectivo", () => {
    const d = desglosePago(
      [
        { metodo: "EFECTIVO", monto: 40, recibido: 50 },
        { metodo: "TARJETA", tarjetaTipo: "DEBITO", monto: 35 },
        { metodo: "TARJETA", tarjetaTipo: "CREDITO", monto: 25, referencia: "1234" },
      ],
      100
    );
    expect(d?.filas.map((f) => [f.etiqueta, f.monto])).toEqual([
      ["Efectivo", 50],
      ["Tarjeta Débito", 35],
      ["Tarjeta Crédito", 25],
    ]);
    expect(d?.totalPagado).toBe(110);
    expect(d?.cambio).toBe(10);
    expect(d?.filas[2].referencia).toBe("1234");
  });

  it("sin efectivo no hay cambio; sin tramos no hay desglose", () => {
    const d = desglosePago([{ metodo: "TARJETA", tarjetaTipo: "DEBITO", monto: 80 }], 80);
    expect(d?.cambio).toBeNull();
    expect(desglosePago(null, 80)).toBeNull();
    expect(desglosePago([], 80)).toBeNull();
  });
});

describe("agruparPorMetodo", () => {
  it("separa débito y crédito, reparte las mixtas y cae al método único sin tramos", () => {
    const r = agruparPorMetodo([
      {
        total: 100,
        metodo_pago: "EFECTIVO",
        venta_pagos: [
          { metodo_pago: "EFECTIVO", monto: "40" },
          { metodo_pago: "TARJETA", tarjeta_tipo: "DEBITO", monto: 35 },
          { metodo_pago: "TARJETA", tarjeta_tipo: "CREDITO", monto: 25 },
        ],
      },
      { total: 50, metodo_pago: "TRANSFERENCIA", venta_pagos: [] },
      { total: 20, metodo_pago: "EFECTIVO" },
    ]);
    expect(r).toEqual({ EFECTIVO: 60, TARJETA_DEBITO: 35, TARJETA_CREDITO: 25, TRANSFERENCIA: 50 });
    // El total no se duplica.
    expect(Object.values(r).reduce((a, b) => a + b, 0)).toBe(170);
  });
});

describe("totales de caja por método", () => {
  it("normaliza la respuesta del RPC y calcula lo que no es efectivo", () => {
    const t = totalesDesdeRpc({ efectivo: "3923", tarjeta_debito: 10.5, tarjeta_credito: 0, tarjeta: 7251.04, transferencia: 132, credito: 0 });
    expect(t.efectivo).toBe(3923);
    expect(totalNoEfectivo(t)).toBe(7393.54);
    expect(totalesDesdeRpc(null).efectivo).toBe(0);
  });
});

describe("historial y detalle", () => {
  it("nombra Mixto y tarjeta débito/crédito", () => {
    expect(claveMetodoVenta({ metodo_pago: "EFECTIVO", pago_mixto: true })).toBe("pos.split.mixed");
    expect(claveMetodoVenta({ metodo_pago: "TARJETA", tarjeta_tipo: "DEBITO" })).toBe("pos.card.debitLong");
    expect(claveMetodoVenta({ metodo_pago: "TARJETA", tarjeta_tipo: "CREDITO" })).toBe("pos.card.creditLong");
    expect(claveMetodoVenta({ metodo_pago: "TARJETA" })).toBe("pos.paymentMethods.CARD");
  });

  it("la reimpresión solo trae desglose cuando aporta", () => {
    expect(pagosParaTicket({ pago_mixto: false, pagos: [{ metodo_pago: "EFECTIVO", tarjeta_tipo: null, monto: 10, monto_recibido: 10, cambio: 0, referencia: null }] })).toBeNull();
    expect(pagosParaTicket({})).toBeNull();
    const p = pagosParaTicket({
      pago_mixto: true,
      pagos: [
        { metodo_pago: "EFECTIVO", tarjeta_tipo: null, monto: "40.00", monto_recibido: "50.00", cambio: "10.00", referencia: null },
        { metodo_pago: "TARJETA", tarjeta_tipo: "DEBITO", monto: "60.00", monto_recibido: null, cambio: null, referencia: null },
      ],
    });
    expect(p?.[0]).toMatchObject({ metodo: "EFECTIVO", monto: 40, recibido: 50 });
    expect(p?.[1]).toMatchObject({ tarjetaTipo: "DEBITO", monto: 60, recibido: null });
  });

  it("cancelar una venta mixta avisa que cada medio se devuelve por el suyo", () => {
    expect(avisosPrevios({ estado: "COMPLETADA", metodo_pago: "EFECTIVO", pago_mixto: true })).toContain("mixto");
    expect(avisosPrevios({ estado: "COMPLETADA", metodo_pago: "EFECTIVO" })).toContain("efectivo");
  });
});

describe("bloqueo del cobro", () => {
  const base = { items: 1, metodoPago: "TARJETA", procesando: false, montoInsuficiente: false };
  it("tarjeta sin tipo y pagos incompletos bloquean con su motivo", () => {
    expect(motivoBloqueoCobro({ ...base, tarjetaSinTipo: true })).toBe("tarjeta-sin-tipo");
    expect(motivoBloqueoCobro({ ...base, metodoPago: "DIVIDIDO", pagosIncompletos: true })).toBe("pagos-incompletos");
    expect(motivoBloqueoCobro({ ...base, metodoPago: "DIVIDIDO", pagosInvalidos: true })).toBe("pagos-invalidos");
    expect(motivoBloqueoCobro({ ...base, tarjetaDisponible: true })).toBeNull();
  });
});
