import { describe, expect, it } from "vitest";
import {
  cifrasDeCajaAbierta,
  cifrasDeCorteCerrado,
  cuadreDe,
  numeroDeCaja,
  resumenCortes,
  totalesDeCorte,
} from "@/features/cash-register/cortes";

describe("cuadreDe", () => {
  it("cuadra con diferencia cero (con centavos de tolerancia)", () => {
    expect(cuadreDe(0)).toBe("cuadra");
    expect(cuadreDe(0.001)).toBe("cuadra");
  });
  it("falta si la diferencia es negativa y sobra si es positiva", () => {
    expect(cuadreDe(-50)).toBe("faltan");
    expect(cuadreDe(12.5)).toBe("sobran");
  });
});

describe("numeroDeCaja", () => {
  it("acepta números y texto de la base; lo inválido es 0", () => {
    expect(numeroDeCaja("4941.00")).toBe(4941);
    expect(numeroDeCaja(7)).toBe(7);
    expect(numeroDeCaja(null)).toBe(0);
    expect(numeroDeCaja("abc")).toBe(0);
  });
});

describe("totalesDeCorte", () => {
  it("sin desglose (NULL, cierre anterior a la 163) devuelve null", () => {
    expect(totalesDeCorte(null)).toBeNull();
    expect(totalesDeCorte(undefined)).toBeNull();
  });
  it("normaliza las claves del jsonb", () => {
    expect(
      totalesDeCorte({ efectivo: 4941, tarjeta: 2625, transferencia: 1495, tarjeta_debito: 0, tarjeta_credito: 0, credito: 0 })
    ).toEqual({
      efectivo: 4941,
      tarjetaDebito: 0,
      tarjetaCredito: 0,
      tarjetaOtra: 2625,
      transferencia: 1495,
      credito: 0,
    });
  });
});

describe("resumenCortes", () => {
  const conTarjeta = {
    efectivo: 4941,
    diferencia: 0,
    totales: { efectivo: 4941, tarjetaDebito: 0, tarjetaCredito: 0, tarjetaOtra: 2625, transferencia: 1495, credito: 0 },
  };
  const otro = {
    efectivo: 700,
    diferencia: -30,
    totales: { efectivo: 700, tarjetaDebito: 150, tarjetaCredito: 0, tarjetaOtra: 0, transferencia: 0, credito: 200 },
  };
  const viejo = { efectivo: 300, diferencia: 10, totales: null };

  it("suma por método solo de los cortes con desglose", () => {
    const r = resumenCortes([conTarjeta, otro, viejo]);
    expect(r.cortes).toBe(3);
    expect(r.conDesglose).toBe(2);
    expect(r.sinDesglose).toBe(1);
    expect(r.porMetodo.efectivo).toBe(5641);
    expect(r.porMetodo.tarjetaOtra).toBe(2625);
    expect(r.porMetodo.tarjetaDebito).toBe(150);
    expect(r.porMetodo.credito).toBe(200);
  });

  it("efectivo cuenta todos los cortes; otros medios y total vendido solo los desglosados", () => {
    const r = resumenCortes([conTarjeta, otro, viejo]);
    expect(r.efectivo).toBe(5941);
    expect(r.otrosMedios).toBe(2625 + 1495 + 150 + 200);
    expect(r.totalVendido).toBe(5641 + 2625 + 1495 + 150 + 200);
  });

  it("suma las diferencias del periodo", () => {
    expect(resumenCortes([conTarjeta, otro, viejo]).diferencias).toBe(-20);
  });

  it("sin cortes todo es cero", () => {
    const r = resumenCortes([]);
    expect(r.cortes).toBe(0);
    expect(r.totalVendido).toBe(0);
    expect(r.diferencias).toBe(0);
  });
});

describe("cifrasDeCajaAbierta", () => {
  it("el esperado sigue la fórmula de Finanzas: fondo + efectivo + entradas - salidas", () => {
    const c = cifrasDeCajaAbierta({ fondo: 1000, efectivoVivo: 4941, entradas: 200, salidas: 50 });
    expect(c.esperado).toBe(6091);
    expect(c.efectivo).toBe(4941);
  });
  it("no hay real ni diferencia mientras la caja está abierta", () => {
    const c = cifrasDeCajaAbierta({ fondo: 0, efectivoVivo: 0, entradas: 0, salidas: 0 });
    expect(c.real).toBeNull();
    expect(c.diferencia).toBeNull();
  });
});

describe("cifrasDeCorteCerrado", () => {
  it("conserva las cifras guardadas al cerrar", () => {
    const c = cifrasDeCorteCerrado({ fondo: 1000, efectivo: 4941, entradas: 0, salidas: 0, esperado: 5941, real: 5941, diferencia: 0 });
    expect(c).toEqual({ efectivo: 4941, entradas: 0, salidas: 0, esperado: 5941, real: 5941, diferencia: 0 });
  });
});
