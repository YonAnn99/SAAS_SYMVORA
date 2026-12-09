/**
 * Cobro dividido (migración 161): una venta se paga con varias formas de pago.
 *
 * Lógica PURA (sin React, sin red): el POS arma las líneas, esta función dice si
 * cubren el total y cuánto es el cambio, y `pagosParaServidor` las convierte en
 * los tramos que valida y guarda el RPC (`p_pagos`). El servidor vuelve a validar
 * todo: aquí solo se evita mandar un cobro que ya se sabe inválido.
 *
 * Reglas:
 *  - Cada forma de pago (con su tipo de tarjeta) va a lo más una vez.
 *  - Tarjeta, transferencia y crédito/fiado cubren EXACTAMENTE el monto que se
 *    escribe y nunca pasan del total.
 *  - El EFECTIVO es lo que entregó el cliente: cubre lo que falta y el resto es
 *    el cambio (el cambio solo sale del efectivo).
 *  - Crédito/fiado exige cliente.
 *  - Los errores son CÓDIGOS (la pantalla los traduce).
 */

export type MetodoLinea = "EFECTIVO" | "TARJETA" | "TRANSFERENCIA" | "CREDITO";
export type TipoTarjeta = "DEBITO" | "CREDITO";

/** Una forma de pago tal como se captura en pantalla. */
export interface PagoLinea {
  /** Clave de la línea: método + tipo de tarjeta (una sola vez cada una). */
  id: string;
  metodo: MetodoLinea;
  tarjetaTipo: TipoTarjeta | null;
  /** Lo escrito: en efectivo, lo RECIBIDO; en lo demás, lo que cubre. */
  monto: string;
  /** Folio o últimos 4 dígitos de la terminal (opcional, solo tarjeta). */
  referencia?: string;
}

/** Un tramo tal como lo recibe `p_pagos`. */
export interface PagoServidor {
  metodo_pago: MetodoLinea;
  tarjeta_tipo?: TipoTarjeta;
  monto: number;
  /** Solo efectivo: lo que entregó el cliente. */
  recibido?: number;
  referencia?: string;
}

export type CodigoErrorPagos =
  | "sin-lineas"
  | "monto-invalido"
  | "tarjeta-sin-tipo"
  | "excede"
  | "insuficiente"
  | "credito-sin-cliente";

export interface ResumenPagos {
  total: number;
  /** Todo lo capturado (en efectivo, lo recibido). */
  abonado: number;
  /** Lo que aún falta por cubrir (nunca negativo). */
  restante: number;
  /** Cambio a devolver (solo si hay efectivo de sobra). */
  cambio: number;
  /** Lo que el efectivo cubre del total. */
  efectivoAplicado: number;
  cubierto: boolean;
  /** Primer problema que impide cobrar; null = se puede cobrar. */
  error: CodigoErrorPagos | null;
}

export const MAX_LINEAS_PAGO = 5;

const redondear = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Número capturado; "" o inválido → null. */
export function montoDe(texto: string): number | null {
  if (texto.trim() === "") return null;
  const n = Number(texto);
  return Number.isFinite(n) ? redondear(n) : null;
}

export function idLinea(metodo: MetodoLinea, tarjetaTipo: TipoTarjeta | null): string {
  return metodo === "TARJETA" ? `TARJETA:${tarjetaTipo ?? "?"}` : metodo;
}

export function resumenPagos(
  total: number,
  lineas: readonly PagoLinea[],
  opciones: { hayCliente: boolean }
): ResumenPagos {
  const totalR = redondear(total);
  let noEfectivo = 0;
  let recibido = 0;
  let error: CodigoErrorPagos | null = lineas.length === 0 ? "sin-lineas" : null;

  for (const l of lineas) {
    const monto = montoDe(l.monto);
    if (monto === null || monto <= 0) {
      error ??= "monto-invalido";
      continue;
    }
    if (l.metodo === "TARJETA" && l.tarjetaTipo === null) error ??= "tarjeta-sin-tipo";
    if (l.metodo === "CREDITO" && !opciones.hayCliente) error ??= "credito-sin-cliente";
    if (l.metodo === "EFECTIVO") recibido = redondear(recibido + monto);
    else noEfectivo = redondear(noEfectivo + monto);
  }

  const faltaTrasOtros = redondear(totalR - noEfectivo);
  const efectivoAplicado = Math.max(0, Math.min(recibido, faltaTrasOtros));
  const abonado = redondear(noEfectivo + recibido);
  const restante = Math.max(0, redondear(totalR - noEfectivo - recibido));
  const cambio = recibido > 0 ? Math.max(0, redondear(recibido - efectivoAplicado)) : 0;
  const cubierto = lineas.length > 0 && restante === 0 && faltaTrasOtros >= 0;

  // Tarjeta, transferencia y fiado no dan cambio: no pueden pasar del total, ni
  // dejar un efectivo que sobra por completo.
  if (noEfectivo > totalR || (recibido > 0 && faltaTrasOtros <= 0)) error ??= "excede";
  if (lineas.length > 0 && restante > 0) error ??= "insuficiente";

  return { total: totalR, abonado, restante, cambio, efectivoAplicado, cubierto, error };
}

/**
 * Los tramos para el RPC. Solo tiene sentido con `resumenPagos(...).error === null`.
 * El efectivo manda lo que cubre (`monto`) y lo que entregó el cliente (`recibido`).
 */
export function pagosParaServidor(total: number, lineas: readonly PagoLinea[]): PagoServidor[] {
  const resumen = resumenPagos(total, lineas, { hayCliente: true });
  return lineas.map((l): PagoServidor => {
    const escrito = montoDe(l.monto) ?? 0;
    if (l.metodo === "EFECTIVO") {
      return { metodo_pago: "EFECTIVO", monto: resumen.efectivoAplicado, recibido: escrito };
    }
    const referencia = l.referencia?.trim();
    return {
      metodo_pago: l.metodo,
      ...(l.metodo === "TARJETA" && l.tarjetaTipo ? { tarjeta_tipo: l.tarjetaTipo } : {}),
      monto: escrito,
      ...(l.metodo === "TARJETA" && referencia ? { referencia: referencia.slice(0, 40) } : {}),
    };
  });
}

/**
 * El cobro de un solo método (el flujo de siempre) como una línea: así el POS
 * manda siempre `p_pagos` y el ticket, el historial y el corte distinguen
 * débito de crédito también en ventas sin dividir.
 */
export function lineasDeMetodoUnico(
  total: number,
  datos: {
    metodo: MetodoLinea;
    tarjetaTipo: TipoTarjeta | null;
    montoRecibido: string;
    referencia?: string;
  }
): PagoLinea[] {
  const monto = datos.metodo === "EFECTIVO" ? datos.montoRecibido : String(redondear(total));
  return [
    {
      id: idLinea(datos.metodo, datos.tarjetaTipo),
      metodo: datos.metodo,
      tarjetaTipo: datos.metodo === "TARJETA" ? datos.tarjetaTipo : null,
      monto,
      referencia: datos.referencia,
    },
  ];
}

/** Método principal (el de mayor monto): el que se guarda en `ventas.metodo_pago`. */
export function metodoPrincipal(
  total: number,
  lineas: readonly PagoLinea[]
): MetodoLinea | null {
  const tramos = pagosParaServidor(total, lineas);
  let mejor: PagoServidor | null = null;
  for (const t of tramos) if (!mejor || t.monto > mejor.monto) mejor = t;
  return mejor?.metodo_pago ?? null;
}

/** Cuánto falta, para el botón «Completar» de una línea (lo que cubre el resto). */
export function restanteParaLinea(
  total: number,
  lineas: readonly PagoLinea[],
  idExcluida: string
): number {
  const otras = lineas.filter((l) => l.id !== idExcluida);
  return resumenPagos(total, otras, { hayCliente: true }).restante;
}
