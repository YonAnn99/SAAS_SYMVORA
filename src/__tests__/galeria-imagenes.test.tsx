import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }));

import { NextIntlClientProvider } from "next-intl";
import { GaleriaProducto } from "@/features/catalogo/components/galeria-producto";
import {
  FotosAdicionalesProducto,
  type FotoExtra,
} from "@/features/inventory/components/products/fotos-adicionales-producto";
import mensajes from "@/messages/es.json";

afterEach(() => {
  cleanup();
  toastError.mockReset();
});

describe("GaleriaProducto (catálogo)", () => {
  it("con una sola foto no pinta controles", () => {
    render(<GaleriaProducto imagenes={["https://x/a.webp"]} alt="Agua" />);
    expect(screen.queryByLabelText("Foto siguiente")).toBeNull();
    expect(screen.queryByLabelText("Foto anterior")).toBeNull();
    expect(screen.queryByLabelText("Ver foto 1")).toBeNull();
    expect(screen.getByAltText("Agua")).toBeTruthy();
  });

  it("sin fotos muestra el marcador de siempre, sin controles", () => {
    render(<GaleriaProducto imagenes={[]} alt="Agua" />);
    expect(screen.queryByLabelText("Foto siguiente")).toBeNull();
  });

  it("con varias: flechas circulares y miniaturas", () => {
    render(<GaleriaProducto imagenes={["https://x/a.webp", "https://x/b.webp", "https://x/c.webp"]} alt="Agua" />);
    expect(screen.getByAltText("Agua (1/3)")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Foto siguiente"));
    expect(screen.getByAltText("Agua (2/3)")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Foto anterior"));
    fireEvent.click(screen.getByLabelText("Foto anterior")); // da la vuelta
    expect(screen.getByAltText("Agua (3/3)")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Ver foto 2"));
    expect(screen.getByAltText("Agua (2/3)")).toBeTruthy();
  });

  it("deslizar con el dedo cambia de foto", () => {
    render(<GaleriaProducto imagenes={["https://x/a.webp", "https://x/b.webp"]} alt="Agua" />);
    const foto = screen.getByAltText("Agua (1/2)");
    fireEvent.touchStart(foto, { touches: [{ clientX: 200 }] });
    fireEvent.touchEnd(foto, { changedTouches: [{ clientX: 100 }] });
    expect(screen.getByAltText("Agua (2/2)")).toBeTruthy();
  });
});

const foto = (n: string): FotoExtra => ({ id: n, url: `https://x/${n}.webp`, file: null, preview: `https://x/${n}.webp` });

function Envuelto({
  inicial,
  puedeAgregar = true,
  alPrincipal = () => undefined,
}: {
  inicial: FotoExtra[];
  puedeAgregar?: boolean;
  alPrincipal?: (i: number) => void;
}) {
  const [fotos, setFotos] = useState(inicial);
  return (
    <NextIntlClientProvider locale="es" messages={mensajes}>
      <FotosAdicionalesProducto fotos={fotos} onChange={setFotos} onHacerPrincipal={alPrincipal} puedeAgregar={puedeAgregar} />
      <output data-testid="orden">{fotos.map((f) => f.id).join(",")}</output>
    </NextIntlClientProvider>
  );
}

describe("FotosAdicionalesProducto (formulario)", () => {
  it("quita y reordena", () => {
    render(<Envuelto inicial={[foto("a"), foto("b"), foto("c")]} />);
    expect(screen.getByTestId("orden").textContent).toBe("a,b,c");
    fireEvent.click(screen.getAllByLabelText("Mover a la derecha")[0]);
    expect(screen.getByTestId("orden").textContent).toBe("b,a,c");
    fireEvent.click(screen.getAllByLabelText("Quitar foto")[1]);
    expect(screen.getByTestId("orden").textContent).toBe("b,c");
  });

  it("el primero no se mueve a la izquierda ni el último a la derecha", () => {
    render(<Envuelto inicial={[foto("a"), foto("b")]} />);
    expect((screen.getAllByLabelText("Mover a la izquierda")[0] as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getAllByLabelText("Mover a la derecha")[1] as HTMLButtonElement).disabled).toBe(true);
  });

  it("avisa cuál se quiere como principal", () => {
    const alPrincipal = vi.fn();
    render(<Envuelto inicial={[foto("a"), foto("b")]} alPrincipal={alPrincipal} />);
    fireEvent.click(screen.getAllByLabelText("Usar como principal")[1]);
    expect(alPrincipal).toHaveBeenCalledWith(1);
  });

  it("sin cupo (tope del plan) no ofrece agregar", () => {
    render(<Envuelto inicial={[foto("a")]} puedeAgregar={false} />);
    expect(screen.queryByText("Agregar foto")).toBeNull();
    render(<Envuelto inicial={[]} puedeAgregar />);
    expect(screen.getByText("Agregar foto")).toBeTruthy();
  });

  it("agrega una foto válida y rechaza un formato que no sirve", () => {
    URL.createObjectURL = vi.fn(() => "blob:foto") as unknown as typeof URL.createObjectURL;
    render(<Envuelto inicial={[]} />);
    const entrada = screen.getByTestId("foto-adicional-input");
    fireEvent.change(entrada, { target: { files: [new File(["x"], "a.pdf", { type: "application/pdf" })] } });
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("orden").textContent).toBe("");
    fireEvent.change(entrada, { target: { files: [new File(["x"], "a.webp", { type: "image/webp" })] } });
    expect(screen.getByTestId("orden").textContent).not.toBe("");
  });
});
