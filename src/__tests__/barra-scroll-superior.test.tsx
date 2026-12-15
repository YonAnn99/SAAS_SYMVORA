import { describe, it, expect, beforeAll } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { BarraScrollSuperior } from "@/components/ui/barra-scroll-superior";

beforeAll(() => {
  class RO {
    constructor(private cb: () => void) {}
    observe() {
      this.cb();
    }
    disconnect() {}
    unobserve() {}
  }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
});

function montar(scrollWidth: number, clientWidth: number) {
  const proto = HTMLElement.prototype;
  const sw = Object.getOwnPropertyDescriptor(proto, "scrollWidth");
  const cw = Object.getOwnPropertyDescriptor(proto, "clientWidth");
  Object.defineProperty(proto, "scrollWidth", { configurable: true, get: () => scrollWidth });
  Object.defineProperty(proto, "clientWidth", { configurable: true, get: () => clientWidth });
  const r = render(
    <BarraScrollSuperior>
      <div data-slot="table-container" data-testid="tabla">
        <table />
      </div>
    </BarraScrollSuperior>
  );
  const restaurar = () => {
    if (sw) Object.defineProperty(proto, "scrollWidth", sw);
    else delete (proto as unknown as Record<string, unknown>).scrollWidth;
    if (cw) Object.defineProperty(proto, "clientWidth", cw);
    else delete (proto as unknown as Record<string, unknown>).clientWidth;
  };
  return { ...r, restaurar };
}

describe("BarraScrollSuperior", () => {
  it("se muestra cuando la tabla desborda y copia su ancho", () => {
    const { restaurar } = montar(2000, 800);
    const barra = screen.getByTestId("barra-scroll-superior");
    expect(barra.classList.contains("hidden")).toBe(false);
    expect((barra.firstChild as HTMLElement).style.width).toBe("2000px");
    restaurar();
  });

  it("se oculta si no hay desborde", () => {
    const { restaurar } = montar(800, 800);
    expect(screen.getByTestId("barra-scroll-superior").classList.contains("hidden")).toBe(true);
    restaurar();
  });

  it("sincroniza el desplazamiento en ambos sentidos", () => {
    const { restaurar } = montar(2000, 800);
    const barra = screen.getByTestId("barra-scroll-superior");
    const tabla = screen.getByTestId("tabla");
    act(() => {
      barra.scrollLeft = 300;
      barra.dispatchEvent(new Event("scroll"));
    });
    expect(tabla.scrollLeft).toBe(300);
    restaurar();
  });

  it("no reescribe la tabla por una diferencia menor a 1 px (evita el rebote táctil)", () => {
    const { restaurar } = montar(2000, 800);
    const barra = screen.getByTestId("barra-scroll-superior");
    const tabla = screen.getByTestId("tabla");
    let escrituras = 0;
    let valor = 300;
    Object.defineProperty(tabla, "scrollLeft", {
      configurable: true,
      get: () => valor,
      set: (v: number) => {
        escrituras++;
        valor = v;
      },
    });
    act(() => {
      barra.scrollLeft = 300.4;
      barra.dispatchEvent(new Event("scroll"));
    });
    expect(escrituras).toBe(0);
    restaurar();
  });
});
