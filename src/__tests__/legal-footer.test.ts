import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * El pie legal del panel.
 *
 * Se inspecciona el fuente en vez de renderizar porque lo que se quiere fijar
 * son decisiones de CLASES y de estructura, no comportamiento: un render no
 * distinguiría `bg-neutral-50` de `bg-muted/30`, que es exactamente el defecto
 * que hacía salir una franja blanca sobre el panel oscuro.
 */
/**
 * Quita comentarios antes de inspeccionar.
 *
 * Hace falta: los comentarios de estos componentes EXPLICAN qué se evitó
 * ("no uses `bg-neutral-50`", "no el Link de @/i18n/navigation"), así que
 * buscar esas cadenas en el fuente crudo da un falso positivo contra la propia
 * documentación del arreglo.
 */
function soloCodigo(fuente: string): string {
  return fuente
    .replace(/\/\*[\s\S]*?\*\//g, "") // bloque, incluidos los {/* */} de JSX
    .replace(/^\s*\/\/.*$/gm, ""); // línea
}

const leer = (ruta: string) =>
  soloCodigo(readFileSync(join(process.cwd(), ruta), "utf8"));

const footer = leer("src/components/dashboard/legal-footer.tsx");
const shell = leer("src/components/dashboard/dashboard-shell.tsx");

describe("colores del pie legal", () => {
  it("no usa colores fijos: sigue al tema", () => {
    // EL DEFECTO CONCRETO: `bg-neutral-50` y `border-neutral-200` no tienen
    // variante oscura, así que el pie salía como una franja blanca sobre el
    // panel en modo oscuro.
    for (const clase of ["bg-neutral-", "border-neutral-", "text-neutral-"]) {
      expect(
        footer.includes(clase),
        `${clase} es un color fijo; usa un token del tema (bg-muted, border-border, text-muted-foreground)`
      ).toBe(false);
    }
  });

  it("usa los tokens del tema", () => {
    // Sin borde superior desde el rediseño del panel; el fondo sigue siendo
    // un token del tema.
    expect(footer).toContain("bg-muted/30");
    expect(footer).toContain("text-muted-foreground");
  });

  it("ya no lleva la línea divisoria de arriba", () => {
    // `alto-panel.ts` ya no cuenta ese píxel: si vuelve, el POS desplaza.
    expect(footer).not.toMatch(/\bborder-t\b/);
  });
});

describe("los enlaces legales siguen ahí", () => {
  it("apuntan a las tres páginas en el dominio de marketing", () => {
    for (const ruta of ["terminos", "aviso-privacidad", "politica-cookies"]) {
      expect(footer, `falta ${ruta}`).toContain(ruta);
    }
    expect(footer).toContain("https://www.symvora.com.mx");
  });

  it("abren fuera, sin filtrar la sesión", () => {
    expect(footer).toContain('target="_blank"');
    expect(footer).toContain('rel="noopener noreferrer"');
  });

  it("son <a> normales, NO el Link de i18n", () => {
    // Son URLs absolutas a otro dominio. El `Link` de `@/i18n/navigation` es
    // para rutas internas y les antepone el idioma; pasarle algo que no es un
    // pathname interno ya provocó un 404 en este proyecto.
    expect(footer).not.toContain("@/i18n/navigation");
  });
});

describe("el pie se desplaza con el contenido", () => {
  it("se monta DENTRO de <main>, no como hermano", () => {
    // `main` es el único elemento que hace scroll del shell. Fuera de él, el
    // pie queda clavado abajo y se come ~65px permanentes en un teléfono.
    const dentroDeMain = /<main[^>]*>[\s\S]*<LegalFooter \/>[\s\S]*<\/main>/.test(
      shell
    );
    expect(
      dentroDeMain,
      "LegalFooter debe ir dentro de <main> para que haga scroll con el contenido"
    ).toBe(true);
  });

  it("main es columna flex y el contenido crece: el pie cae al fondo", () => {
    // LA REGRESIÓN CONCRETA: al meter el pie dentro de `main` sin más, en una
    // pantalla con poco contenido quedaba plantado justo debajo del contenido,
    // a media página, con ~319px vacíos por debajo — medido en /es/finances.
    // El patrón de "sticky footer" lo corrige: `main` en columna flex y el
    // contenido en un envoltorio `flex-1` que se come el espacio sobrante.
    const etiquetaMain = shell.match(/<main[^>]*>/)?.[0] ?? "";
    expect(etiquetaMain, "main debe ser flex").toMatch(/\bflex\b/);
    expect(etiquetaMain, "main debe apilar en columna").toContain("flex-col");

    const envoltorio = shell.match(/<main[^>]*>\s*(<div[^>]*>)\s*\{children\}/);
    expect(
      envoltorio,
      "{children} debe ir en un <div> propio entre <main> y <LegalFooter />"
    ).not.toBeNull();
    expect(
      envoltorio?.[1],
      "el envoltorio de {children} necesita flex-1 para empujar el pie al fondo"
    ).toContain("flex-1");
  });
});

describe("el pie queda pegado al fondo y el POS no desplaza la página", () => {
  // EL DEFECTO (2026-09-24): el POS media `100vh - 3.5rem` pero alrededor tenia
  // encabezado (64), relleno de main arriba y ABAJO (24 + 24) y el pie (~65).
  // Sobraban ~120 px: la pagina se desplazaba, la barra de busqueda quedaba
  // cortada y el pie flotaba 24 px sobre el fondo. `alto-panel.ts` hace la
  // cuenta; estos tests fijan las piezas de las que depende.
  const alto = leer("src/components/dashboard/alto-panel.ts");
  const header = leer("src/components/layout/header.tsx");

  it("main solo deja relleno abajo para el dock de celular", () => {
    const etiquetaMain = shell.match(/<main[^>]*>/)?.[0] ?? "";
    expect(etiquetaMain).not.toMatch(/\b(md:)?p-\d/); // p-4 / md:p-6 incluyen el de abajo
    // Escritorio: sin relleno inferior. Celular/tablet: el hueco exacto del
    // dock, que es lo que descuenta `alto-panel.ts`.
    expect(etiquetaMain).toContain("lg:pb-0");
    expect(etiquetaMain).toContain("pb-[calc(4rem+env(safe-area-inset-bottom))]");
    expect(etiquetaMain).not.toMatch(/\bmd:pb-/);
    expect(etiquetaMain).toContain("pt-4");
    expect(etiquetaMain).toContain("md:pt-6");
  });

  it("el panel mide el alto VISIBLE (dvh), no el de la barra del navegador escondida", () => {
    // EL DEFECTO (2026-10-06): con `h-screen`/`100vh`, en Chrome de Android la
    // pagina se desplazaba y "Ver carrito" quedaba detras del dock.
    expect(shell).toMatch(/<div className="flex h-\[calc\(100dvh-var\(--alto-avisos,0px\)\)\] overflow-hidden/);
    expect(alto).not.toMatch(/100vh/);
  });

  it("los avisos de arriba (demo, fin de prueba) se descuentan del alto", () => {
    // EL DEFECTO (2026-10-07): en la demo, la franja morada empujaba el panel
    // y en el POS del celular "Ver carrito" quedaba debajo del dock.
    // Y quedan fijos arriba (fin de prueba en «testr», 2026-10-07: el aviso se
    // iba con el scroll).
    expect(shell).toContain('<div ref={avisosRef} className="sticky top-0 z-40">');
    expect(shell).toContain('"--alto-avisos"');
    for (const corte of alto.match(/h-\[calc\([^\]]+\]/g) ?? []) {
      expect(corte).toContain("var(--alto-avisos,0px)");
    }
    expect(alto.match(/h-\[calc\(/g)).toHaveLength(7);
  });

  it("las medidas que asume alto-panel.ts siguen siendo esas", () => {
    expect(header).toMatch(/<header className="[^"]*\bh-16\b/);
    expect(footer).toContain("mt-6");
    expect(footer).toContain("py-2");
    expect(footer).toContain("md:py-3");
    expect(footer).toContain("leading-4");
    expect(alto).toContain("h-[calc(100dvh-var(--alto-avisos,0px)-200px-env(safe-area-inset-bottom))]");
    expect(alto).toContain("md:h-[calc(100dvh-var(--alto-avisos,0px)-216px-env(safe-area-inset-bottom))]");
    expect(alto).toContain("lg:h-[calc(100dvh-var(--alto-avisos,0px)-152px)]");
  });

  it.each([
    "src/features/cash-register/components/register-required-notice.tsx",
  ])("%s usa ALTO_PANEL_COMPLETO y no un calc escrito a mano", (ruta) => {
    const fuente = leer(ruta);
    expect(fuente).toContain("ALTO_PANEL_COMPLETO");
    expect(fuente).not.toMatch(/h-\[calc\(100d?vh/);
  });

  // El POS, por debajo de `lg`, no lleva pie (rediseño móvil del 2026-10-06):
  // su alto suma esos 56/64 px. Si el pie vuelve a verse ahí, el POS desplaza.
  it.each([
    "src/app/(dashboard)/[locale]/pos/page.tsx",
    "src/app/(dashboard)/[locale]/pos/loading.tsx",
  ])("%s usa ALTO_PANEL_POS y no un calc escrito a mano", (ruta) => {
    const fuente = leer(ruta);
    expect(fuente).toContain("ALTO_PANEL_POS");
    expect(fuente).not.toMatch(/h-\[calc\(100d?vh/);
  });

  it("el pie se oculta en el POS por debajo de lg, y ALTO_PANEL_POS lo descuenta", () => {
    expect(footer).toContain("hidden lg:block");
    expect(alto).toContain("h-[calc(100dvh-var(--alto-avisos,0px)-144px-env(safe-area-inset-bottom))]");
    expect(alto).toContain("md:h-[calc(100dvh-var(--alto-avisos,0px)-152px-env(safe-area-inset-bottom))]");
  });

  it("en pantalla baja (corto) el POS descuenta encabezado 44 + relleno 8 + dock 64 = 116 px", () => {
    expect(alto).toContain("corto:h-[calc(100dvh-var(--alto-avisos,0px)-116px-env(safe-area-inset-bottom))]");
    expect(header).toMatch(/<header className="[^"]*\bcorto:h-11\b/);
  });
});
