import { describe, it, expect } from "vitest";
import {
  iconosDeEnlace,
  rutaIconoEnlace,
  urlLogoPermitida,
  versionDeLogo,
} from "@/features/catalogo/icono-enlace";

const SUPABASE = "https://abcdefgh.supabase.co";
const LOGO = `${SUPABASE}/storage/v1/object/public/logos/u-1/logo.webp?v=1765000000000`;

describe("urlLogoPermitida", () => {
  it("acepta un logo https del bucket logos de nuestro Supabase", () => {
    expect(urlLogoPermitida(LOGO, SUPABASE)).toBe(true);
  });

  it("rechaza http, otro host, otro bucket y otra ruta", () => {
    expect(urlLogoPermitida(LOGO.replace("https://", "http://"), SUPABASE)).toBe(false);
    expect(urlLogoPermitida(LOGO.replace("abcdefgh", "evil"), SUPABASE)).toBe(false);
    expect(urlLogoPermitida(LOGO.replace("/logos/", "/otro/"), SUPABASE)).toBe(false);
    expect(urlLogoPermitida(`${SUPABASE}/rest/v1/tenants`, SUPABASE)).toBe(false);
  });

  it("rechaza nulos y URLs que no se pueden leer", () => {
    expect(urlLogoPermitida(null, SUPABASE)).toBe(false);
    expect(urlLogoPermitida("no es una url", SUPABASE)).toBe(false);
  });
});

describe("versionDeLogo", () => {
  it("saca el ?v= del logo", () => {
    expect(versionDeLogo(LOGO)).toBe("1765000000000");
  });

  it("sin versión o nulo, devuelve null", () => {
    expect(versionDeLogo(`${SUPABASE}/storage/v1/object/public/logos/u/logo.webp`)).toBeNull();
    expect(versionDeLogo(null)).toBeNull();
  });
});

describe("rutaIconoEnlace", () => {
  it("arma la ruta con la versión y escapa el slug", () => {
    expect(rutaIconoEnlace("armada", "123")).toBe("/api/catalogo/armada/icono?v=123");
    expect(rutaIconoEnlace("a b", null)).toBe("/api/catalogo/a%20b/icono");
  });
});

describe("iconosDeEnlace", () => {
  it("con logo en el enlace y logo permitido, declara ícono y apple-touch-icon de 180 px", () => {
    const iconos = iconosDeEnlace({ logo_url: LOGO, logo_en_enlace: true }, "armada", SUPABASE);
    expect(iconos).toEqual({
      icon: [{ url: "/api/catalogo/armada/icono?v=1765000000000", sizes: "180x180", type: "image/png" }],
      apple: [{ url: "/api/catalogo/armada/icono?v=1765000000000", sizes: "180x180", type: "image/png" }],
    });
  });

  it("sin logo_en_enlace (no Premium) no declara nada: siguen los íconos de Symvora", () => {
    expect(iconosDeEnlace({ logo_url: LOGO }, "x", SUPABASE)).toBeUndefined();
    expect(iconosDeEnlace({ logo_url: LOGO, logo_en_enlace: false }, "x", SUPABASE)).toBeUndefined();
  });

  it("sin logo o con un logo ajeno no declara nada aunque sea Premium", () => {
    expect(iconosDeEnlace({ logo_url: null, logo_en_enlace: true }, "x", SUPABASE)).toBeUndefined();
    expect(
      iconosDeEnlace({ logo_url: "https://otro.com/logo.png", logo_en_enlace: true }, "x", SUPABASE)
    ).toBeUndefined();
  });
});
