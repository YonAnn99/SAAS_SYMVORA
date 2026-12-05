import { describe, expect, it } from "vitest";
import {
  calcularDescuentos,
  nivelDe,
  puntosGanados,
  type ConfigDinamicas,
  type NivelLealtad,
  type TarjetaDinamicas,
} from "@/features/lealtad/dinamicas";

const NIVELES: NivelLealtad[] = [
  { nombre: "Principiante", descuento_pct: 5, gasto_minimo: 0 },
  { nombre: "Atleta", descuento_pct: 10, gasto_minimo: 3000 },
  { nombre: "Culturista", descuento_pct: 15, gasto_minimo: 10000 },
];
const CONFIG: ConfigDinamicas = { niveles_activos: true, cashback_activo: true, cashback_pct: 5, puntos_por_peso: 1 };
const TARJETA: TarjetaDinamicas = { permite_niveles: true, permite_cashback: true, regla_vip: null };

describe("nivelDe", () => {
  it("usa el mayor mínimo ya cubierto", () => {
    expect(nivelDe(0, NIVELES)?.nombre).toBe("Principiante");
    expect(nivelDe(2999, NIVELES)?.nombre).toBe("Principiante");
    expect(nivelDe(3000, NIVELES)?.nombre).toBe("Atleta");
    expect(nivelDe(12000, NIVELES)?.nombre).toBe("Culturista");
  });
  it("sin niveles devuelve null", () => {
    expect(nivelDe(5000, [])).toBeNull();
  });
});

describe("puntosGanados", () => {
  it("5 % del total, por punto de $1", () => {
    expect(puntosGanados(1000, CONFIG)).toBe(50);
    expect(puntosGanados(199.99, CONFIG)).toBe(9); // floor(9.99)
  });
  it("cashback apagado o total nulo no gana puntos", () => {
    expect(puntosGanados(1000, { ...CONFIG, cashback_activo: false })).toBe(0);
    expect(puntosGanados(0, CONFIG)).toBe(0);
  });
});

describe("calcularDescuentos", () => {
  const base = {
    subtotal: 1000,
    descuentoManual: 0,
    premioSellos: 0,
    nivel: null as NivelLealtad | null,
    tarjeta: TARJETA,
    config: CONFIG,
    puntosDisponibles: 500,
    puntosACanjear: 0,
  };

  it("aplica el % del nivel sobre lo que queda después del manual y del premio", () => {
    const r = calcularDescuentos({
      ...base,
      descuentoManual: 100,
      premioSellos: 200,
      nivel: NIVELES[1], // 10 %
    });
    // (1000 - 100 - 200) × 10 % = 70
    expect(r.nivelMonto).toBe(70);
    expect(r.totalAPagar).toBe(630);
  });

  it("con regla VIP no hay descuento automático de nivel", () => {
    const r = calcularDescuentos({
      ...base,
      nivel: NIVELES[2],
      tarjeta: { ...TARJETA, regla_vip: "Regla VIP" },
    });
    expect(r.nivelMonto).toBe(0);
    expect(r.totalAPagar).toBe(1000);
  });

  it("el canje de puntos se topa con lo que falta por pagar", () => {
    const r = calcularDescuentos({
      ...base,
      subtotal: 100,
      nivel: NIVELES[0], // 5 % => 5
      puntosACanjear: 500,
    });
    // queda 95 después del nivel; el canje se topa en 95
    expect(r.nivelMonto).toBe(5);
    expect(r.canjePuntos).toBe(95);
    expect(r.totalAPagar).toBe(0);
  });

  it("no canjea más puntos de los que tiene", () => {
    const r = calcularDescuentos({ ...base, puntosDisponibles: 30, puntosACanjear: 80 });
    expect(r.canjePuntos).toBe(30);
    expect(r.totalAPagar).toBe(970);
  });

  it("sin cashback activo, el canje es 0", () => {
    const r = calcularDescuentos({
      ...base,
      config: { ...CONFIG, cashback_activo: false },
      puntosACanjear: 100,
    });
    expect(r.canjePuntos).toBe(0);
  });

  it("con 1 punto = $1 (por defecto) canjeMonto y canjePuntos coinciden", () => {
    const r = calcularDescuentos({ ...base, puntosACanjear: 120 });
    expect(r.canjeMonto).toBe(120);
    expect(r.canjePuntos).toBe(120);
    expect(r.totalAPagar).toBe(880);
  });

  describe("conversión al canjear (migración 158): 50 puntos = $1", () => {
    const config50: ConfigDinamicas = { ...CONFIG, puntos_para_un_peso: 50 };

    it("500 puntos descuentan $10 y se gastan los 500", () => {
      const r = calcularDescuentos({ ...base, config: config50, puntosDisponibles: 500, puntosACanjear: 500 });
      expect(r.canjeMonto).toBe(10);
      expect(r.canjePuntos).toBe(500);
      expect(r.totalAPagar).toBe(990);
    });

    it("75 puntos dan $1 y solo se descuentan 50 (los 25 sobrantes se quedan)", () => {
      const r = calcularDescuentos({ ...base, config: config50, puntosDisponibles: 75, puntosACanjear: 75 });
      expect(r.canjeMonto).toBe(1);
      expect(r.canjePuntos).toBe(50);
      expect(r.totalAPagar).toBe(999);
    });

    it("menos de 50 puntos no descuentan nada", () => {
      const r = calcularDescuentos({ ...base, config: config50, puntosDisponibles: 49, puntosACanjear: 49 });
      expect(r.canjeMonto).toBe(0);
      expect(r.canjePuntos).toBe(0);
      expect(r.totalAPagar).toBe(1000);
    });

    it("se topa con lo que falta por pagar y descuenta solo los puntos de esos pesos", () => {
      const r = calcularDescuentos({
        ...base,
        config: config50,
        subtotal: 100,
        nivel: NIVELES[0], // 5 % => 5; quedan 95
        puntosDisponibles: 100000,
        puntosACanjear: 100000,
      });
      expect(r.canjeMonto).toBe(95);
      expect(r.canjePuntos).toBe(4750);
      expect(r.totalAPagar).toBe(0);
    });

    it("no canjea más puntos de los que tiene", () => {
      const r = calcularDescuentos({ ...base, config: config50, puntosDisponibles: 120, puntosACanjear: 500 });
      expect(r.canjeMonto).toBe(2);
      expect(r.canjePuntos).toBe(100);
    });
  });
  it("el total nunca es negativo", () => {
    const r = calcularDescuentos({ ...base, subtotal: 50, descuentoManual: 80, puntosACanjear: 10 });
    expect(r.totalAPagar).toBe(0);
  });
});

import { calcularCupon } from "@/features/lealtad/dinamicas";

describe("calcularCupon (parte B)", () => {
  it("descuenta el porcentaje de lo que queda tras manual y premio", () => {
    expect(calcularCupon({ subtotal: 1000, descuentoManual: 100, premioSellos: 200, pct: 25, cuponDisponible: true, reglaVip: null })).toBe(175);
  });
  it("sin cupon disponible o con VIP no hay descuento", () => {
    expect(calcularCupon({ subtotal: 1000, descuentoManual: 0, premioSellos: 0, pct: 25, cuponDisponible: false, reglaVip: null })).toBe(0);
    expect(calcularCupon({ subtotal: 1000, descuentoManual: 0, premioSellos: 0, pct: 25, cuponDisponible: true, reglaVip: "VIP" })).toBe(0);
  });
});
