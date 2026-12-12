/**
 * ¿El evento de Conekta habla de la suscripción que la base tiene guardada para el cliente?
 *
 * Un cliente puede tener dos suscripciones en Conekta (una vieja y una nueva). Si el evento
 * `subscription.canceled` o `subscription.payment_failed` viene de la VIEJA, no debe tocar el
 * estado de la NUEVA, que es la que vigente. Caso real: Clarabella Store (11-dic-2026).
 *
 * Si falta alguno de los dos ids, devuelve `true` (compatibilidad: se conserva el comportamiento de antes).
 */
export function eventoDeSuscripcionVigente(
  idEvento: string | null | undefined,
  idLocal: string | null | undefined
): boolean {
  if (!idEvento || !idLocal) return true;
  return idEvento === idLocal;
}
