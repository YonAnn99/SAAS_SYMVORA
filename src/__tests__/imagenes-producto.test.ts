import { describe, expect, it } from "vitest";
import {
  MAX_IMAGENES,
  galeriaDeProducto,
  hacerPrincipal,
  limiteDeImagenes,
  moverImagen,
  rutaDeStorage,
  separarGaleria,
  urlsQuitadas,
} from "@/lib/imagenes-producto";
import { FUNCIONES_HEREDADO, FUNCIONES_POR_NIVEL } from "@/lib/niveles";

const T = "ab77a437-4493-4312-a8f1-8504d93f76d9";
const url = (n: string) => `https://x.supabase.co/storage/v1/object/public/product-images/${T}/${n}.webp`;

describe("límite por plan", () => {
  it("Básico 1; Pro, Premium y heredado 4", () => {
    expect(limiteDeImagenes(FUNCIONES_POR_NIVEL.basico)).toBe(1);
    expect(limiteDeImagenes(FUNCIONES_POR_NIVEL.pro)).toBe(MAX_IMAGENES);
    expect(limiteDeImagenes(FUNCIONES_POR_NIVEL.premium)).toBe(4);
    expect(limiteDeImagenes(FUNCIONES_HEREDADO)).toBe(4);
  });
  it("nunca pasa de 4 ni baja de 1", () => {
    expect(limiteDeImagenes({ imagenesMax: 99 })).toBe(4);
    expect(limiteDeImagenes({ imagenesMax: 0 })).toBe(1);
  });
});

describe("galería", () => {
  it("un producto de antes (solo imagen_url) tiene galería de 1", () => {
    expect(galeriaDeProducto({ imagen_url: url("a") })).toEqual([url("a")]);
    expect(galeriaDeProducto({ imagen_url: url("a"), imagenes_extra: [] })).toEqual([url("a")]);
  });
  it("principal primero; sin vacíos ni repetidas; máximo 4", () => {
    expect(
      galeriaDeProducto({
        imagen_url: url("a"),
        imagenes_extra: [url("b"), "", url("a"), url("c"), url("d"), url("e")],
      })
    ).toEqual([url("a"), url("b"), url("c"), url("d")]);
  });
  it("sin nada, vacía", () => {
    expect(galeriaDeProducto({ imagen_url: null })).toEqual([]);
    expect(galeriaDeProducto({})).toEqual([]);
  });
  it("separar es lo contrario de armar", () => {
    expect(separarGaleria([url("a"), url("b"), url("c")])).toEqual({
      imagen_url: url("a"),
      imagenes_extra: [url("b"), url("c")],
    });
    expect(separarGaleria([])).toEqual({ imagen_url: null, imagenes_extra: [] });
    expect(separarGaleria([url("a")])).toEqual({ imagen_url: url("a"), imagenes_extra: [] });
  });
});

describe("orden", () => {
  it("hacer principal pone la elegida al frente y respeta el resto", () => {
    expect(hacerPrincipal(["a", "b", "c", "d"], 2)).toEqual(["c", "a", "b", "d"]);
    expect(hacerPrincipal(["a", "b"], 0)).toEqual(["a", "b"]);
    expect(hacerPrincipal(["a", "b"], 5)).toEqual(["a", "b"]);
  });
  it("mover intercambia con el vecino y no se sale", () => {
    expect(moverImagen(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moverImagen(["a", "b", "c"], 1, 1)).toEqual(["a", "c", "b"]);
    expect(moverImagen(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(moverImagen(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
  });
  it("no muta la lista original", () => {
    const l = ["a", "b"];
    moverImagen(l, 0, 1);
    hacerPrincipal(l, 1);
    expect(l).toEqual(["a", "b"]);
  });
});

describe("limpieza de Storage", () => {
  it("las quitadas son las que ya no están", () => {
    expect(urlsQuitadas([url("a"), url("b"), url("c")], [url("a"), url("c")])).toEqual([url("b")]);
    expect(urlsQuitadas([url("a")], [url("a")])).toEqual([]);
  });
  it("la ruta sale de la URL pública del propio negocio", () => {
    expect(rutaDeStorage(url("abc"), T)).toBe(`${T}/abc.webp`);
    expect(rutaDeStorage(`${url("abc")}?t=1`, T)).toBe(`${T}/abc.webp`);
  });
  it("nunca devuelve rutas de otro negocio, de otro bucket ni con trucos", () => {
    expect(rutaDeStorage(url("abc"), "otro-negocio")).toBeNull();
    expect(rutaDeStorage("https://x/storage/v1/object/public/logos/" + T + "/a.png", T)).toBeNull();
    expect(rutaDeStorage("https://cdn.ejemplo.com/foto.jpg", T)).toBeNull();
    expect(rutaDeStorage(`https://x/product-images/${T}/../otro/a.webp`, T)).toBeNull();
    expect(rutaDeStorage(`https://x/product-images/${T}/sub/a.webp`, T)).toBeNull();
  });
});
