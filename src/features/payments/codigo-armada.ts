/**
 * Código del plan especial de Armada (pago en efectivo). Formato: 8 a 32 letras y números, sin espacios.
 * Lo que la persona escribe se limpia (espacios, minúsculas) antes de mandarlo al servidor.
 */
const FORMATO = /^[A-Z0-9]{8,32}$/;

/** Devuelve el código limpio en mayúsculas, o null si no tiene la forma de un código. */
export function normalizarCodigoArmada(entrada: string): string | null {
  const limpio = entrada.replace(/\s+/g, "").toUpperCase();
  return FORMATO.test(limpio) ? limpio : null;
}
