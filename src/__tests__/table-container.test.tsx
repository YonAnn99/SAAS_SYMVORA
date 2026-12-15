import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { Table } from "@/components/ui/table";

describe("Table containerClassName", () => {
  it("aplica la clase al contenedor de scroll, no a la tabla", () => {
    const { container } = render(
      <Table containerClassName="overscroll-contain" className="w-auto">
        <tbody />
      </Table>
    );
    const contenedor = container.querySelector("[data-slot=table-container]") as HTMLElement;
    const tabla = container.querySelector("table") as HTMLElement;
    expect(contenedor.classList.contains("overscroll-contain")).toBe(true);
    expect(contenedor.classList.contains("overflow-x-auto")).toBe(true);
    expect(tabla.classList.contains("overscroll-contain")).toBe(false);
    expect(tabla.classList.contains("w-auto")).toBe(true);
  });
});
