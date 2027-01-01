/**
 * Descuento manual a TODA la compra, en porcentaje o en monto fijo.
 *
 * La base ya guarda el descuento por renglón (`detalle_ventas.descuento`) y
 * calcula el IVA después de descontar. Así que el descuento del ticket se
 * reparte entre los renglones y viaja como ya viajaba: no hace falta tocar el
 * cobro, el ticket ni los reportes.
 *
 * En el carrito vive como INTENCIÓN ("10 %"), no horneado en los renglones:
 * si después se agrega un artículo, el 10 % sigue siendo 10 %.
 */

export type TipoDescuento = "porcentaje" | "monto";

export interface DescuentoTicket {
  tipo: TipoDescuento;
  valor: number;
}

/**
 * Descuento propio de UN renglón. Además del % y del monto, puede ser un PRECIO UNITARIO fijado solo
 * para esta venta (`tipo: "precio"`, `valor` = el precio nuevo): se guarda como intención y se
 * convierte en pesos con (precio − nuevo) × cantidad, así que si cambia la cantidad el precio se
 * mantiene. Solo baja: el servidor cobra el precio del catálogo menos este descuento.
 */
export interface DescuentoRenglon {
  tipo: TipoDescuento | "precio";
  valor: number;
}

/** Tope del cajero: el servidor lo vuelve a validar (migración 094). */
export const TOPE_DESCUENTO_CAJERO_PCT = 10;

interface LineaConImporte {
  precioUnitario: number;
  cantidad: number;
  descuento: number;
  /** Descuento propio del renglón como intención (ver `aplicarDescuentosDeRenglon`). */
  descuentoItem?: DescuentoRenglon | null;
  /** Parte del `descuento` que vino del descuento de TODO el ticket (lo fija `repartirDescuento`). */
  descuentoTicket?: number;
}

const aCentavos = (n: number) => Math.round(n * 100);

/** Importe de un renglón en centavos, igual que lo redondea el servidor. */
function importeCentavos(l: LineaConImporte): number {
  return aCentavos(l.precioUnitario * l.cantidad);
}

/**
 * Cuánto se descuenta, en pesos. El porcentaje se redondea a centavos; el
 * monto no puede pasar del subtotal (no hay tickets negativos).
 */
/**
 * Monto que puede quedar en el campo «monto» de un renglón: nunca negativo ni mayor a su importe
 * (así el porcentaje equivalente tampoco pasa de 100 %).
 */
export function topeMontoRenglon(monto: number, importe: number): number {
  if (!(monto > 0) || !(importe > 0)) return 0;
  return Math.min(monto, importe);
}

/** Monto en pesos de la intención de un renglón (% , monto o precio unitario fijado). */
export function montoDeRenglon(linea: LineaConImporte, descuento: DescuentoRenglon): number {
  const importe = importeCentavos(linea) / 100;
  if (descuento.tipo === "precio") {
    const baja = (linea.precioUnitario - descuento.valor) * linea.cantidad;
    return Math.min(Math.max(aCentavos(baja), 0), aCentavos(importe)) / 100;
  }
  return montoDescuento(importe, descuento as DescuentoTicket);
}

/** Descuento propio de un renglón en pesos, a centavos. Lo que el ticket muestra bajo el producto. */
export function descuentoDeLinea(item: { descuento?: number | null }): number {
  return Math.round((item.descuento ?? 0) * 100) / 100;
}

export function montoDescuento(
  subtotal: number,
  descuento: DescuentoTicket | null
): number {
  if (!descuento || !(descuento.valor > 0) || !(subtotal > 0)) return 0;
  const pesos =
    descuento.tipo === "porcentaje"
      ? (subtotal * Math.min(descuento.valor, 100)) / 100
      : descuento.valor;
  return Math.min(aCentavos(pesos), aCentavos(subtotal)) / 100;
}

/**
 * Convierte el descuento propio de cada renglón (la intención `descuentoItem`) en
 * pesos, sobre el importe del renglón (precio × cantidad). El monto fijo no pasa
 * del importe. Sin intención, el `descuento` que ya traía el renglón se respeta
 * (es el caso de «Corregir venta», que carga renglones con descuento horneado).
 */
export function aplicarDescuentosDeRenglon<T extends LineaConImporte>(items: T[]): T[] {
  return items.map((item) => {
    if (!item.descuentoItem) return item;
    const monto = montoDeRenglon(item, item.descuentoItem);
    return monto === (item.descuento ?? 0) ? item : { ...item, descuento: monto };
  });
}

/**
 * Descuento PROPIO de un renglón en pesos (sin la parte del descuento del ticket),
 * para mostrarlo en su línea. 0 si no tiene intención propia.
 */
export function descuentoPropioDeRenglon(item: LineaConImporte): number {
  if (!item.descuentoItem) return 0;
  return montoDeRenglon(item, item.descuentoItem);
}

/**
 * Reparte el descuento del ticket entre los renglones, proporcional a su
 * importe y en centavos enteros.
 *
 * El descuento propio de cada renglón (`descuento`, ya calculado) va PRIMERO:
 * el del ticket se reparte sobre lo que queda de cada uno y se SUMA al suyo.
 *
 * El sobrante del redondeo se asigna de a un centavo a los renglones con más
 * margen, así la suma cuadra EXACTO con el monto y ningún renglón pasa de su
 * importe (el servidor lo topa, y si lo topara la suma ya no cuadraría con lo
 * que vio el cliente).
 */
export function repartirDescuento<T extends LineaConImporte>(
  items: T[],
  descuento: DescuentoTicket | null
): T[] {
  // Base de cada renglón = su importe menos su descuento propio (nunca negativa).
  const propios = items.map((l) => Math.min(aCentavos(l.descuento || 0), importeCentavos(l)));
  const importes = items.map((l, i) => importeCentavos(l) - propios[i]);
  const subtotal = importes.reduce((a, b) => a + b, 0);
  const total = aCentavos(montoDescuento(subtotal / 100, descuento));
  if (total === 0 || subtotal === 0) return items;

  const partes = importes.map((imp) => Math.floor((total * imp) / subtotal));
  let resto = total - partes.reduce((a, b) => a + b, 0);

  // Renglones con más margen primero: ahí cabe el centavo sobrante.
  const orden = importes
    .map((imp, i) => ({ i, margen: imp - partes[i] }))
    .sort((a, b) => b.margen - a.margen);
  for (let k = 0; resto > 0 && orden.length > 0; k = (k + 1) % orden.length) {
    const { i } = orden[k];
    if (partes[i] < importes[i]) {
      partes[i] += 1;
      resto -= 1;
    }
  }

  return items.map((item, i) => ({
    ...item,
    descuento: (propios[i] + partes[i]) / 100,
    descuentoTicket: partes[i] / 100,
  }));
}

/**
 * Descuento que el ticket muestra bajo un producto: SOLO el suyo propio. El que vino del descuento de
 * todo el ticket se muestra una vez, en su propia línea del total (no repartido entre los productos).
 */
export function descuentoPropioDeLinea(item: { descuento?: number | null; descuentoTicket?: number | null }): number {
  const propio = (item.descuento ?? 0) - (item.descuentoTicket ?? 0);
  return Math.max(0, Math.round(propio * 100) / 100);
}

/** Etiqueta de la línea del carrito: "Descuento (10 %)" o "Descuento". */
export function etiquetaDescuento(descuento: DescuentoTicket | null): string {
  if (descuento?.tipo === "porcentaje") {
    return `Descuento (${Number(descuento.valor.toFixed(2))} %)`;
  }
  return "Descuento";
}

/**
 * Valida lo que se escribió antes de aplicarlo. Devuelve el mensaje de error
 * o `null` si está bien.
 */
export type ErrorDescuento =
  | { codigo: "cero" }
  | { codigo: "mas-de-100" }
  | { codigo: "mayor-que-subtotal" }
  | { codigo: "solo-bajar" }
  | { codigo: "tope"; topePct: number };

/**
 * Valida lo que se escribio antes de aplicarlo. Devuelve el codigo del error
 * (la interfaz lo traduce) o `null` si se puede aplicar.
 */
export function errorDescuento(
  descuento: DescuentoTicket,
  subtotal: number,
  topePct: number | null
): ErrorDescuento | null {
  if (!(descuento.valor > 0)) return { codigo: "cero" };
  if (descuento.tipo === "porcentaje" && descuento.valor > 100) return { codigo: "mas-de-100" };
  if (descuento.tipo === "monto" && descuento.valor > subtotal) return { codigo: "mayor-que-subtotal" };
  if (topePct !== null) {
    const pct =
      descuento.tipo === "porcentaje"
        ? descuento.valor
        : subtotal > 0
          ? (descuento.valor / subtotal) * 100
          : 0;
    if (pct > topePct + 1e-9) return { codigo: "tope", topePct };
  }
  return null;
}

/**
 * Valida un descuento de UN renglón contra su importe y contra el tope del cajero.
 *
 * El tope (10 %) se mide como lo hace el servidor (migración 094): la SUMA de todos los
 * descuentos manuales contra el subtotal del ticket. Por eso se cuentan los de los demás
 * renglones y el del ticket (calculado sobre el neto), no solo este.
 */
export function errorDescuentoRenglon(args: {
  items: LineaConImporte[];
  /** Índice del renglón que se edita. */
  indice: number;
  propuesto: DescuentoRenglon;
  descuentoTicket: DescuentoTicket | null;
  topePct: number | null;
}): ErrorDescuento | null {
  const { items, indice, propuesto, descuentoTicket, topePct } = args;
  const linea = items[indice];
  if (!linea) return { codigo: "cero" };
  const importe = importeCentavos(linea) / 100;
  // Un precio fijado solo puede BAJAR el del catálogo; se valida como el monto que equivale.
  if (propuesto.tipo === "precio" && !(propuesto.valor < linea.precioUnitario)) return { codigo: "solo-bajar" };
  const base = errorDescuento(
    propuesto.tipo === "precio"
      ? { tipo: "monto", valor: montoDeRenglon(linea, propuesto) }
      : (propuesto as DescuentoTicket),
    importe,
    null
  );
  if (base) return base;
  if (topePct === null) return null;

  const conPropuesta = items.map((l, i) => ({
    ...l,
    descuentoItem: i === indice ? propuesto : l.descuentoItem,
  }));
  const repartidos = repartirDescuento(aplicarDescuentosDeRenglon(conPropuesta), descuentoTicket);
  const subtotal = items.reduce((s, l) => s + importeCentavos(l), 0) / 100;
  const totalDescuento = repartidos.reduce((s, l) => s + aCentavos(l.descuento || 0), 0) / 100;
  if (subtotal > 0 && (totalDescuento / subtotal) * 100 > topePct + 1e-9) {
    return { codigo: "tope", topePct };
  }
  return null;
}

/** Subtotal (antes de IVA) tras los descuentos propios de los renglones: la base del descuento del ticket. */
export function netoTrasRenglones(items: LineaConImporte[]): number {
  const conRenglones = aplicarDescuentosDeRenglon(items);
  const bruto = items.reduce((s, l) => s + importeCentavos(l), 0) / 100;
  const propios = conRenglones.reduce((s, l) => s + aCentavos(Math.min(l.descuento || 0, importeCentavos(l) / 100)), 0) / 100;
  return Math.max(bruto - propios, 0);
}

/**
 * Valida el descuento de TODO el ticket teniendo en cuenta los que ya tienen los renglones.
 *
 * El del ticket se calcula sobre lo que queda tras los descuentos de renglón, pero el tope del
 * cajero se mide contra el subtotal completo y con todos los descuentos sumados (como el servidor).
 */
export function errorDescuentoTicketConRenglones(args: {
  items: LineaConImporte[];
  propuesto: DescuentoTicket;
  topePct: number | null;
}): ErrorDescuento | null {
  const { items, propuesto, topePct } = args;
  const conRenglones = aplicarDescuentosDeRenglon(items);
  const bruto = items.reduce((s, l) => s + importeCentavos(l), 0) / 100;
  const propios = conRenglones.reduce((s, l) => s + aCentavos(Math.min(l.descuento || 0, importeCentavos(l) / 100)), 0) / 100;
  const neto = Math.max(bruto - propios, 0);

  const base = errorDescuento(propuesto, neto, null);
  if (base) return base;
  if (topePct === null) return null;

  const total = propios + montoDescuento(neto, propuesto);
  if (bruto > 0 && (total / bruto) * 100 > topePct + 1e-9) return { codigo: "tope", topePct };
  return null;
}

/** El mismo error en espanol (lo usan las pruebas y quien no tiene traductor). */
export function validarDescuento(
  descuento: DescuentoTicket,
  subtotal: number,
  topePct: number | null
): string | null {
  const error = errorDescuento(descuento, subtotal, topePct);
  if (!error) return null;
  switch (error.codigo) {
    case "cero":
      return "Escribe un descuento mayor que cero";
    case "mas-de-100":
      return "El porcentaje no puede pasar de 100";
    case "mayor-que-subtotal":
      return "El descuento no puede ser mayor que el subtotal";
    case "solo-bajar":
      return "Solo puedes bajar el precio";
    case "tope":
      return `Puedes descontar como máximo ${error.topePct} % del ticket`;
  }
}
