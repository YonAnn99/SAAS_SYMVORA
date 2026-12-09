import type { MotivoBloqueo } from "../venta-bloqueada";

/** Lo que dice el deslizador mientras no se puede cobrar (clave en `pos.checkout.blocked`). */
export const CLAVE_BLOQUEO: Record<MotivoBloqueo, string> = {
  "sin-productos": "noProducts",
  "sin-metodo": "noMethod",
  "monto-insuficiente": "amountMissing",
  "sin-terminal": "noTerminal",
  "tarjeta-sin-tipo": "cardType",
  "pagos-incompletos": "splitIncomplete",
  "pagos-invalidos": "splitInvalid",
  // Solo cuando NO es el propio cobro: mientras se registra la venta el
  // deslizador muestra su giro, y bloquearlo a mitad cortaria la animacion.
  procesando: "processing",
};
