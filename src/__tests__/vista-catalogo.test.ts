import { describe, it, expect } from "vitest";
import {
  VISTA_CATALOGO_INICIAL,
  clasesCuadricula,
  densidadLista,
  leerVistaCatalogo,
  serializarVistaCatalogo,
} from "@/features/pos/vista-catalogo";

describe("vista del catálogo del POS", () => {
  it("sin nada guardado o con basura: la vista de siempre", () => {
    expect(leerVistaCatalogo(null)).toEqual(VISTA_CATALOGO_INICIAL);
    expect(leerVistaCatalogo("no es json")).toEqual(VISTA_CATALOGO_INICIAL);
    expect(leerVistaCatalogo('{"viewMode":"x","viewSize":9}')).toEqual(VISTA_CATALOGO_INICIAL);
    expect(leerVistaCatalogo("null")).toEqual(VISTA_CATALOGO_INICIAL);
  });

  it("guarda y lee con las claves viewMode y viewSize", () => {
    const crudo = serializarVistaCatalogo({ disposicion: "list", tamano: "large" });
    expect(JSON.parse(crudo)).toEqual({ viewMode: "list", viewSize: "large" });
    expect(leerVistaCatalogo(crudo)).toEqual({ disposicion: "list", tamano: "large" });
  });

  it("si solo una parte es válida, conserva esa y completa la otra", () => {
    expect(leerVistaCatalogo('{"viewMode":"list"}')).toEqual({ disposicion: "list", tamano: "normal" });
  });

  it("columnas: compacto tiene más, grande menos, normal es la de siempre", () => {
    expect(clasesCuadricula("normal")).toContain("minmax(150px,1fr)");
    expect(clasesCuadricula("compact")).toContain("minmax(110px,1fr)");
    expect(clasesCuadricula("large")).toContain("minmax(210px,1fr)");
  });

  it("lista compacta sin miniatura; las demás con ella", () => {
    expect(densidadLista("compact").miniatura).toBeNull();
    expect(densidadLista("normal").miniatura).toBeTruthy();
    expect(densidadLista("large").miniatura).toBeTruthy();
  });
});
