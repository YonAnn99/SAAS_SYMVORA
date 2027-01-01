import { fireEvent, render, screen, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }));
let ilimitado = false;
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({ can: (p: string) => (p === "sales.discount_unlimited" ? ilimitado : true) }),
}));

import { NextIntlClientProvider } from "next-intl";
import { DescuentoRenglonDialog } from "@/features/pos/components/descuento-renglon-dialog";
import { useCartStore } from "@/features/pos/stores/cart";
import mensajes from "@/messages/es.json";
import type { CartItem } from "@/features/pos/types/pos.types";

const item = {
  productId: "p1",
  varianteId: null,
  nombre: "Whey",
  precioUnitario: 400,
  cantidad: 1,
  descuento: 0,
  descuentoItem: null,
} as unknown as CartItem;

function abrir() {
  useCartStore.setState({ items: [item], descuentoTicket: null } as never);
  return render(
    <NextIntlClientProvider locale="es" messages={mensajes}>
      <DescuentoRenglonDialog item={item} open onOpenChange={() => undefined} />
    </NextIntlClientProvider>
  );
}

const campo = () => document.querySelector('input[type="number"]') as HTMLInputElement;
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });

beforeEach(() => {
  ilimitado = false;
  // jsdom no trae matchMedia y el Dialog lo usa (useEsMovil).
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addEventListener: () => undefined, removeEventListener: () => undefined,
    addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => { toastError.mockReset(); });

describe("DescuentoRenglonDialog: selector % / $", () => {
  it("un solo campo con el selector y la equivalencia", async () => {
    abrir();
    await tick();
    expect(document.querySelectorAll('input[type="number"]')).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Porcentaje %" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Monto fijo $" })).toBeTruthy();
    fireEvent.change(campo(), { target: { value: "5" } });
    expect(screen.getByText(/Equivale a \$20\.00/)).toBeTruthy();
  });

  it("al cambiar de % a $ convierte lo escrito con el importe del renglón", async () => {
    abrir();
    await tick();
    fireEvent.change(campo(), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Monto fijo $" }));
    expect(campo().value).toBe("40");
    expect(screen.getByText(/Equivale a 10 %/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Porcentaje %" }));
    expect(campo().value).toBe("10");
  });

  it("aplica el descuento como intención (% o monto) en el carrito", async () => {
    abrir();
    await tick();
    fireEvent.change(campo(), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar descuento" }));
    expect(useCartStore.getState().items[0].descuentoItem).toEqual({ tipo: "porcentaje", valor: 5 });
  });

  it("el cajero no pasa del tope del 10 %", async () => {
    abrir();
    await tick();
    fireEvent.change(campo(), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar descuento" }));
    expect(toastError).toHaveBeenCalled();
    expect(useCartStore.getState().items[0].descuentoItem ?? null).toBeNull();
  });

  it("modo precio unitario: 400 → 350 guarda el precio como intención y muestra el descuento", async () => {
    abrir();
    await tick();
    fireEvent.click(screen.getByRole("button", { name: "Precio unitario $" }));
    fireEvent.change(campo(), { target: { value: "380" } });
    expect(screen.getByText(/Descuento de \$20\.00 \(5 %\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Aplicar descuento" }));
    expect(useCartStore.getState().items[0].descuentoItem).toEqual({ tipo: "precio", valor: 380 });
  });

  it("no deja subir el precio por encima del del catálogo", async () => {
    abrir();
    await tick();
    fireEvent.click(screen.getByRole("button", { name: "Precio unitario $" }));
    fireEvent.change(campo(), { target: { value: "450" } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar descuento" }));
    expect(toastError).toHaveBeenCalled();
    expect(useCartStore.getState().items[0].descuentoItem ?? null).toBeNull();
  });

  it("el tope del cajero también rige para el precio (10 % de 400 = 360)", async () => {
    abrir();
    await tick();
    fireEvent.click(screen.getByRole("button", { name: "Precio unitario $" }));
    fireEvent.change(campo(), { target: { value: "300" } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar descuento" }));
    expect(toastError).toHaveBeenCalled();
  });
});
