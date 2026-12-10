import { describe, expect, it } from "vitest";
import { textoDescripcion } from "@/features/catalogo/descripcion";

describe("textoDescripcion", () => {
  it("sin texto (null, vacío o solo espacios) → null: no se muestra la sección", () => {
    expect(textoDescripcion(null)).toBeNull();
    expect(textoDescripcion(undefined)).toBeNull();
    expect(textoDescripcion("")).toBeNull();
    expect(textoDescripcion("   \n  \n ")).toBeNull();
  });

  it("conserva los párrafos (saltos simples y dobles)", () => {
    expect(textoDescripcion("Primer párrafo.\n\nSegundo párrafo.")).toBe("Primer párrafo.\n\nSegundo párrafo.");
  });

  it("normaliza saltos de Windows (\\r\\n) a \\n", () => {
    expect(textoDescripcion("Uno\r\n\r\nDos")).toBe("Uno\n\nDos");
  });

  it("colapsa tres o más saltos seguidos a dos", () => {
    expect(textoDescripcion("Uno\n\n\n\n\nDos")).toBe("Uno\n\nDos");
  });

  it("quita espacios al inicio, al final y en cada línea", () => {
    expect(textoDescripcion("  Hola  \n   mundo  ")).toBe("Hola\nmundo");
  });
});
