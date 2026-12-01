/**
 * Tema del plan especial Armada, recordado en el navegador para pintarlo ANTES del primer render
 * (sin parpadeo azul → morado). `TemaPlan` lo guarda al confirmar el plan y `scriptTemaGuardado` lo
 * aplica al cargar la página. Sin la clave, el script no hace nada y los colores son los de Symvora.
 *
 * `aplicarTemaGuardado` se serializa con `toString()` (como `decidirSplash`): no puede usar nada de
 * fuera de su cuerpo; todo le llega por parámetro.
 */

export const CLAVE_TEMA = "symvora-tema";
export const TEMA_ARMADA = "armada";

/** Rutas que nunca usan el tema: acceso, marketing y páginas públicas. Regex como texto. */
export const RUTAS_SIN_TEMA =
  "^/(es|en)?/?$|^/(es|en)/(auth|login|signup|reset-password|completar-registro|instalar|tarjeta|catalogo|aprende|nosotros|demo|eliminar-cuenta|aviso-privacidad|terminos|politica-cookies|punto-de-venta)(/|$)";

/**
 * ¿Pinta el panel el tema Armada? Solo con el plan especial y sin el interruptor de Symvora
 * (`configuracion_json.tema_panel`). Las FUNCIONES de Armada no cambian por esto, solo los colores.
 */
export function debePintarTemaArmada(planEspecial: string | null | undefined, temaPanel: string | null | undefined): boolean {
  return planEspecial === TEMA_ARMADA && temaPanel !== "symvora";
}

/** Valor que debe aplicarse en esta ruta, o `null`. Pura: se prueba sin navegador. */
export function temaGuardado(valor: string | null | undefined, ruta: string): string | null {
  if (valor !== TEMA_ARMADA) return null;
  if (new RegExp(RUTAS_SIN_TEMA).test(ruta)) return null;
  return TEMA_ARMADA;
}

/** Cuerpo del script: lee la clave y, si toca, pone `data-tema` antes de pintar. Nunca lanza. */
export function aplicarTemaGuardado(clave: string, rutasSinTema: string, tema: string): void {
  try {
    var valor = window.localStorage.getItem(clave);
    var ruta = window.location.pathname;
    if (valor === tema && !new RegExp(rutasSinTema).test(ruta)) {
      document.documentElement.dataset.tema = tema;
    }
  } catch {
    // Sin localStorage (modo privado estricto, cookies bloqueadas): los colores de siempre.
  }
}

/** Script en línea para el layout raíz: se ejecuta en el `<body>` antes del contenido. */
export function scriptTemaGuardado(): string {
  return (
    "(" +
    aplicarTemaGuardado.toString() +
    ")(" +
    JSON.stringify(CLAVE_TEMA) +
    "," +
    JSON.stringify(RUTAS_SIN_TEMA) +
    "," +
    JSON.stringify(TEMA_ARMADA) +
    ");"
  );
}

/** Guarda el tema de este navegador (se llama al confirmar el plan Armada). */
export function recordarTema(tema: string): void {
  try {
    window.localStorage.setItem(CLAVE_TEMA, tema);
  } catch {
    // Sin localStorage no hay recuerdo: solo se pierde el pre-pintado.
  }
}

/** Olvida el tema (cierre de sesión o plan que no es Armada). */
export function olvidarTema(): void {
  try {
    window.localStorage.removeItem(CLAVE_TEMA);
  } catch {
    // Nada que borrar si no hay localStorage.
  }
}
