// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ATRIBUTO_ITEM, PULSACION_LARGA_MS, usePulsacionLarga } from "@/hooks/use-pulsacion-larga";

/** Un evento de puntero mínimo: el hook solo mira tipo, coordenadas y objetivo. */
function puntero(tipo: "touch" | "mouse", x: number, y: number, clave: string | null) {
  const target = document.createElement("button");
  if (clave) target.setAttribute(ATRIBUTO_ITEM, clave);
  return {
    pointerType: tipo,
    clientX: x,
    clientY: y,
    target,
  } as unknown as React.PointerEvent<HTMLElement>;
}

function clicFalso() {
  return {
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as React.MouseEvent<HTMLElement>;
}

describe("usePulsacionLarga (táctil, delegada en el contenedor)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("dispara al mantener el dedo sobre una tarjeta", () => {
    const onLarga = vi.fn();
    const { result } = renderHook(() => usePulsacionLarga(onLarga));
    act(() => result.current.onPointerDown(puntero("touch", 10, 10, "prod-1")));
    act(() => vi.advanceTimersByTime(PULSACION_LARGA_MS - 1));
    expect(onLarga).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onLarga).toHaveBeenCalledWith("prod-1");
  });

  it("con ratón no dispara nunca", () => {
    const onLarga = vi.fn();
    const { result } = renderHook(() => usePulsacionLarga(onLarga));
    act(() => result.current.onPointerDown(puntero("mouse", 10, 10, "prod-1")));
    act(() => vi.advanceTimersByTime(PULSACION_LARGA_MS * 3));
    expect(onLarga).not.toHaveBeenCalled();
  });

  it("si se suelta antes, no dispara", () => {
    const onLarga = vi.fn();
    const { result } = renderHook(() => usePulsacionLarga(onLarga));
    act(() => result.current.onPointerDown(puntero("touch", 10, 10, "prod-1")));
    act(() => result.current.onPointerUp());
    act(() => vi.advanceTimersByTime(PULSACION_LARGA_MS * 2));
    expect(onLarga).not.toHaveBeenCalled();
  });

  it("si el dedo se mueve (desplazar), se cancela", () => {
    const onLarga = vi.fn();
    const { result } = renderHook(() => usePulsacionLarga(onLarga));
    act(() => result.current.onPointerDown(puntero("touch", 10, 10, "prod-1")));
    act(() => result.current.onPointerMove(puntero("touch", 10, 40, "prod-1")));
    act(() => vi.advanceTimersByTime(PULSACION_LARGA_MS * 2));
    expect(onLarga).not.toHaveBeenCalled();
  });

  it("un pequeño temblor del dedo no cancela", () => {
    const onLarga = vi.fn();
    const { result } = renderHook(() => usePulsacionLarga(onLarga));
    act(() => result.current.onPointerDown(puntero("touch", 10, 10, "prod-1")));
    act(() => result.current.onPointerMove(puntero("touch", 13, 12, "prod-1")));
    act(() => vi.advanceTimersByTime(PULSACION_LARGA_MS));
    expect(onLarga).toHaveBeenCalledWith("prod-1");
  });

  it("tras dispararse, el clic que sigue se anula (no agrega al carrito)", () => {
    const onLarga = vi.fn();
    const { result } = renderHook(() => usePulsacionLarga(onLarga));
    act(() => result.current.onPointerDown(puntero("touch", 10, 10, "prod-1")));
    act(() => vi.advanceTimersByTime(PULSACION_LARGA_MS));
    const clic = clicFalso();
    act(() => result.current.onClickCapture(clic));
    expect(clic.stopPropagation).toHaveBeenCalled();
    expect(clic.preventDefault).toHaveBeenCalled();
    // El siguiente toque normal sí cuenta.
    const otro = clicFalso();
    act(() => result.current.onClickCapture(otro));
    expect(otro.stopPropagation).not.toHaveBeenCalled();
  });

  it("un toque corto deja pasar el clic normal", () => {
    const onLarga = vi.fn();
    const { result } = renderHook(() => usePulsacionLarga(onLarga));
    act(() => result.current.onPointerDown(puntero("touch", 10, 10, "prod-1")));
    act(() => result.current.onPointerUp());
    const clic = clicFalso();
    act(() => result.current.onClickCapture(clic));
    expect(clic.stopPropagation).not.toHaveBeenCalled();
  });

  it("no dispara si el toque no es sobre una tarjeta (p. ej. el hueco entre ellas)", () => {
    const onLarga = vi.fn();
    const { result } = renderHook(() => usePulsacionLarga(onLarga));
    act(() => result.current.onPointerDown(puntero("touch", 10, 10, null)));
    act(() => vi.advanceTimersByTime(PULSACION_LARGA_MS * 2));
    expect(onLarga).not.toHaveBeenCalled();
  });

  it("bloquea el menú contextual del sistema", () => {
    const { result } = renderHook(() => usePulsacionLarga(() => {}));
    const e = { preventDefault: vi.fn() } as unknown as React.MouseEvent<HTMLElement>;
    result.current.onContextMenu(e);
    expect(e.preventDefault).toHaveBeenCalled();
  });
});
