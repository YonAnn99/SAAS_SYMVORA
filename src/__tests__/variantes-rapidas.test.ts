import { describe, it, expect } from "vitest";
import {
  agregarValores,
  nuevaFila,
  problemaDeFilas,
  puedeConvertirEnVariantes,
  sugerenciaDeVariantes,
  tarjetaDeFila,
  valoresDeTexto,
} from "@/features/inventory/variantes-rapidas";

describe("sugerenciaDeVariantes", () => {
  it("proteína: sabores", () => {
    expect(sugerenciaDeVariantes("Whey Gold Standard")?.motivo).toBe("proteina");
    expect(sugerenciaDeVariantes("Proteína isolada")?.tipo).toBe("Sabor");
    expect(sugerenciaDeVariantes("Pre-entreno C4")?.motivo).toBe("proteina");
  });

  it("bebida: presentaciones", () => {
    const s = sugerenciaDeVariantes("Agua Ciel");
    expect(s?.motivo).toBe("bebida");
    expect(s?.valores).toEqual(["600 ml", "1 L", "3 L"]);
    expect(sugerenciaDeVariantes("Refresco de cola")?.motivo).toBe("bebida");
  });

  it("ropa: tallas", () => {
    expect(sugerenciaDeVariantes("Playera deportiva")?.tipo).toBe("Talla");
    expect(sugerenciaDeVariantes("Pantalón de mezclilla")?.motivo).toBe("ropa");
  });

  it("sin coincidencia: null; mayúsculas y acentos no cuentan", () => {
    expect(sugerenciaDeVariantes("Tornillo 1/2")).toBeNull();
    expect(sugerenciaDeVariantes("AGUACATE")).toBeNull();
    expect(sugerenciaDeVariantes("CERVEZA")?.motivo).toBe("bebida");
  });

  it("la categoría también cuenta", () => {
    expect(sugerenciaDeVariantes("Producto 12", "Proteína")?.motivo).toBe("proteina");
  });

  it("proteína gana sobre bebida (leche de proteína)", () => {
    expect(sugerenciaDeVariantes("Proteína sabor leche")?.motivo).toBe("proteina");
  });
});

describe("valoresDeTexto", () => {
  it("separa por coma, punto y coma o salto de línea; quita vacíos y repetidos", () => {
    expect(valoresDeTexto("vainilla, chocolate\n galleta;; Vainilla ,")).toEqual([
      "vainilla",
      "chocolate",
      "galleta",
    ]);
  });

  it("texto vacío: lista vacía", () => {
    expect(valoresDeTexto("  ,  ")).toEqual([]);
  });
});

describe("agregarValores", () => {
  it("agrega solo los valores nuevos y copia el precio base", () => {
    const filas = [nuevaFila("Vainilla", "450")];
    const res = agregarValores(filas, "vainilla, chocolate, galleta", "450");
    expect(res.map((f) => f.valor)).toEqual(["Vainilla", "chocolate", "galleta"]);
    expect(res[1].precio).toBe("450");
    expect(res).toHaveLength(3);
  });
});

describe("tarjetaDeFila", () => {
  it("capacidad: el valor llena el contenido del envase", () => {
    const t = tarjetaDeFila(nuevaFila("600 ml", "18"), "Capacidad");
    expect(t.atributos[0]).toEqual({ tipo: "Capacidad", nombre: "", valor: "600 ml" });
    expect(t.contenidoCantidad).toBe("600");
    expect(t.contenidoUnidad).not.toBe("");
  });

  it("sabor: sin contenido y stock vacío = 0", () => {
    const t = tarjetaDeFila(nuevaFila("Chocolate", "500", ""), "Sabor");
    expect(t.contenidoCantidad).toBe("");
    expect(t.stock).toBe("0");
    expect(t.precio).toBe("500");
  });
});

describe("problemaDeFilas", () => {
  it("lista vacía", () => {
    expect(problemaDeFilas([], "Sabor")?.indice).toBe(-1);
  });

  it("precio 0 o vacío marca la fila", () => {
    const filas = [nuevaFila("Vainilla", "450"), nuevaFila("Galleta", "")];
    expect(problemaDeFilas(filas, "Sabor")).toEqual({
      indice: 1,
      mensaje: "El precio de venta debe ser mayor a 0",
    });
  });

  it("valores repetidos (sin importar mayúsculas)", () => {
    const filas = [nuevaFila("Vainilla", "450"), nuevaFila("vainilla", "450")];
    expect(problemaDeFilas(filas, "Sabor")?.indice).toBe(1);
  });

  it("lista correcta: null", () => {
    const filas = [nuevaFila("Vainilla", "450"), nuevaFila("Chocolate", "450")];
    expect(problemaDeFilas(filas, "Sabor")).toBeNull();
  });
});

describe("puedeConvertirEnVariantes", () => {
  const base = { permite_variantes: false, es_servicio: false, stock_actual: "0" };
  it("un producto sin stock se puede convertir", () => {
    expect(puedeConvertirEnVariantes(base)).toEqual({ ok: true });
  });
  it("texto vacío o nulo cuenta como sin stock", () => {
    expect(puedeConvertirEnVariantes({ ...base, stock_actual: "" })).toEqual({ ok: true });
    expect(puedeConvertirEnVariantes({ ...base, stock_actual: null })).toEqual({ ok: true });
  });
  it("stock negativo no bloquea", () => {
    expect(puedeConvertirEnVariantes({ ...base, stock_actual: "-3" })).toEqual({ ok: true });
  });
  it("con stock positivo se bloquea y dice cuánto", () => {
    expect(puedeConvertirEnVariantes({ ...base, stock_actual: "12.5" })).toEqual({
      ok: false,
      motivo: "con-stock",
      stock: 12.5,
    });
  });
  it("ya tiene variantes", () => {
    expect(puedeConvertirEnVariantes({ ...base, permite_variantes: true })).toEqual({ ok: false, motivo: "ya-tiene" });
  });
  it("un servicio no se convierte", () => {
    expect(puedeConvertirEnVariantes({ ...base, es_servicio: true })).toEqual({ ok: false, motivo: "servicio" });
  });
});
