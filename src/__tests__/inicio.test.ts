import { describe, expect, it } from "vitest";
import { inicioPara } from "@/lib/inicio";

describe("inicioPara: a dónde cae cada persona", () => {
  it("quien ve las cifras va al dashboard", () => {
    expect(inicioPara(["sales.view_reports", "sales.create"])).toBe("/dashboard");
  });
  it("quien vende va al POS", () => {
    expect(inicioPara(["sales.create"])).toBe("/pos");
  });
  it("un cajero sin POS ni cifras NO cae en el catálogo (ya no es de todos) sino en Clientes", () => {
    expect(inicioPara([])).toBe("/customers");
    expect(inicioPara(["inventory.view"])).toBe("/customers");
  });
});
