import { describe, expect, it } from "vitest";
import {
  idLinea,
  lineasDeMetodoUnico,
  metodoPrincipal,
  montoDe,
  pagosParaServidor,
  resumenPagos,
  restanteParaLinea,
  type PagoLinea,
} from "@/features/pos/pagos-divididos";

const linea = (
  metodo: PagoLinea["metodo"],
  monto: string,
  tarjetaTipo: PagoLinea["tarjetaTipo"] = null
): PagoLinea => ({ id: idLinea(metodo, tarjetaTipo), metodo, tarjetaTipo, monto });

const CON_CLIENTE = { hayCliente: true };

describe("montoDe", () => {
  it("lee números y descarta vacíos o inválidos", () => {
    expect(montoDe("12.5")).toBe(12.5);
    expect(montoDe("")).toBeNull();
    expect(montoDe("abc")).toBeNull();
    expect(montoDe("0.1")).toBe(0.1);
  });
});

describe("resumenPagos", () => {
  it("sin líneas: falta todo", () => {
    const r = resumenPagos(100, [], CON_CLIENTE);
    expect(r).toMatchObject({ abonado: 0, restante: 100, cambio: 0, cubierto: false, error: "sin-lineas" });
  });

  it("efectivo + débito + crédito: el cambio sale solo del efectivo", () => {
    // Total 100: débito 35 + crédito 25 → faltan 40; el cliente da 50 en efectivo.
    const r = resumenPagos(
      100,
      [linea("EFECTIVO", "50"), linea("TARJETA", "35", "DEBITO"), linea("TARJETA", "25", "CREDITO")],
      CON_CLIENTE
    );
    expect(r).toMatchObject({
      abonado: 110,
      restante: 0,
      cambio: 10,
      efectivoAplicado: 40,
      cubierto: true,
      error: null,
    });
  });

  it("muestra lo que falta mientras no se cubre", () => {
    const r = resumenPagos(100, [linea("TARJETA", "30", "DEBITO")], CON_CLIENTE);
    expect(r).toMatchObject({ abonado: 30, restante: 70, cubierto: false, error: "insuficiente" });
  });

  it("efectivo exacto no da cambio", () => {
    const r = resumenPagos(80, [linea("EFECTIVO", "80")], CON_CLIENTE);
    expect(r).toMatchObject({ cambio: 0, cubierto: true, error: null });
  });

  it("tarjeta, transferencia y fiado no pueden pasar del total", () => {
    expect(
      resumenPagos(100, [linea("TARJETA", "120", "DEBITO")], CON_CLIENTE).error
    ).toBe("excede");
    expect(
      resumenPagos(100, [linea("TRANSFERENCIA", "60"), linea("TARJETA", "50", "CREDITO")], CON_CLIENTE).error
    ).toBe("excede");
  });

  it("no acepta efectivo cuando lo demás ya cubre todo", () => {
    const r = resumenPagos(100, [linea("TARJETA", "100", "DEBITO"), linea("EFECTIVO", "20")], CON_CLIENTE);
    expect(r.error).toBe("excede");
  });

  it("la tarjeta exige elegir débito o crédito", () => {
    expect(resumenPagos(100, [linea("TARJETA", "100", null)], CON_CLIENTE).error).toBe("tarjeta-sin-tipo");
  });

  it("el crédito/fiado exige cliente", () => {
    expect(resumenPagos(100, [linea("CREDITO", "100")], { hayCliente: false }).error).toBe("credito-sin-cliente");
    expect(resumenPagos(100, [linea("CREDITO", "100")], CON_CLIENTE).error).toBeNull();
  });

  it("rechaza montos vacíos, cero o negativos", () => {
    expect(resumenPagos(100, [linea("EFECTIVO", "")], CON_CLIENTE).error).toBe("monto-invalido");
    expect(resumenPagos(100, [linea("EFECTIVO", "0")], CON_CLIENTE).error).toBe("monto-invalido");
    expect(resumenPagos(100, [linea("EFECTIVO", "-5")], CON_CLIENTE).error).toBe("monto-invalido");
  });

  it("cuadra al centavo con decimales", () => {
    const r = resumenPagos(
      100.1,
      [linea("TARJETA", "0.1", "DEBITO"), linea("TRANSFERENCIA", "50"), linea("EFECTIVO", "100")],
      CON_CLIENTE
    );
    expect(r.efectivoAplicado).toBe(50);
    expect(r.cambio).toBe(50);
    expect(r.cubierto).toBe(true);
  });
});

describe("pagosParaServidor", () => {
  it("el efectivo manda lo que cubre y lo recibido; la tarjeta, su tipo", () => {
    const tramos = pagosParaServidor(100, [
      linea("EFECTIVO", "50"),
      { ...linea("TARJETA", "35", "DEBITO"), referencia: " 1234 " },
      linea("TARJETA", "25", "CREDITO"),
    ]);
    expect(tramos).toEqual([
      { metodo_pago: "EFECTIVO", monto: 40, recibido: 50 },
      { metodo_pago: "TARJETA", tarjeta_tipo: "DEBITO", monto: 35, referencia: "1234" },
      { metodo_pago: "TARJETA", tarjeta_tipo: "CREDITO", monto: 25 },
    ]);
    // La suma de los tramos es exactamente el total (lo que valida el servidor).
    expect(tramos.reduce((s, t) => s + t.monto, 0)).toBe(100);
  });

  it("transferencia y crédito/fiado no llevan tipo ni referencia", () => {
    expect(pagosParaServidor(100, [linea("TRANSFERENCIA", "60"), linea("CREDITO", "40")])).toEqual([
      { metodo_pago: "TRANSFERENCIA", monto: 60 },
      { metodo_pago: "CREDITO", monto: 40 },
    ]);
  });
});

describe("lineasDeMetodoUnico", () => {
  it("efectivo: usa lo recibido", () => {
    const l = lineasDeMetodoUnico(80, { metodo: "EFECTIVO", tarjetaTipo: null, montoRecibido: "100" });
    expect(pagosParaServidor(80, l)).toEqual([{ metodo_pago: "EFECTIVO", monto: 80, recibido: 100 }]);
    expect(resumenPagos(80, l, CON_CLIENTE).cambio).toBe(20);
  });

  it("tarjeta débito: cubre el total con su tipo", () => {
    const l = lineasDeMetodoUnico(80, { metodo: "TARJETA", tarjetaTipo: "DEBITO", montoRecibido: "" });
    expect(pagosParaServidor(80, l)).toEqual([{ metodo_pago: "TARJETA", tarjeta_tipo: "DEBITO", monto: 80 }]);
    expect(resumenPagos(80, l, CON_CLIENTE).error).toBeNull();
  });

  it("tarjeta sin tipo elegido no se puede cobrar", () => {
    const l = lineasDeMetodoUnico(80, { metodo: "TARJETA", tarjetaTipo: null, montoRecibido: "" });
    expect(resumenPagos(80, l, CON_CLIENTE).error).toBe("tarjeta-sin-tipo");
  });
});

describe("metodoPrincipal y restanteParaLinea", () => {
  it("el principal es el de mayor monto", () => {
    expect(metodoPrincipal(100, [linea("EFECTIVO", "20"), linea("TARJETA", "80", "CREDITO")])).toBe("TARJETA");
  });

  it("el restante para una línea es lo que cubren las otras", () => {
    const lineas = [linea("TARJETA", "30", "DEBITO"), linea("EFECTIVO", "")];
    expect(restanteParaLinea(100, lineas, "EFECTIVO")).toBe(70);
  });
});
