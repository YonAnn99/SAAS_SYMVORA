/**
 * Variantes dentro de «Crear producto» (lista rápida). Lógica pura: detección de
 * sugerencias por el nombre, parseo de lo que escribe el usuario y armado de las
 * tarjetas que ya usa «Producto con variantes» (así el guardado es el mismo).
 */
import { contenidoDesdeTexto } from "@/lib/unidades";
import { nuevaTarjeta, problemaDeTarjeta, tarjetaRepetida, type TarjetaVariante } from "./tarjetas-variante";

/** Una fila de la lista: una variante. Los precios y stock van como texto (campos). */
export interface FilaVariante {
  id: string;
  valor: string;
  precio: string;
  stock: string;
  codigo: string;
}

export type MotivoSugerencia = "bebida" | "proteina" | "ropa";

export interface SugerenciaVariantes {
  motivo: MotivoSugerencia;
  tipo: string;
  valores: string[];
}

const sinAcentos = (texto: string) =>
  texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const palabras = (texto: string) => sinAcentos(texto).split(/[^a-z0-9]+/).filter(Boolean);

const PROTEINA = ["proteina", "proteinas", "whey", "creatina", "bcaa", "caseina", "gainer", "entreno", "preentreno"];
const BEBIDA = [
  "agua", "refresco", "refrescos", "jugo", "cerveza", "soda", "bebida", "bebidas", "leche",
  "energizante", "energetica", "isotonica", "coca", "pepsi", "sprite", "fanta", "jarritos",
  "squirt", "manzanita", "boing", "gatorade", "powerade",
];
const ROPA = [
  "camisa", "playera", "pantalon", "blusa", "vestido", "calzado", "tenis", "zapato", "zapatos",
  "sudadera", "chamarra", "short", "shorts", "falda",
];

/** Presentaciones y sabores que se ofrecen con un toque (no se activan solos). */
export const PRESENTACIONES_BEBIDA = ["600 ml", "1 L", "3 L"];
export const SABORES_PROTEINA = ["Vainilla", "Chocolate", "Galleta"];
export const TALLAS_ROPA = ["S", "M", "L", "XL"];

/**
 * Sugerencia según el nombre y la categoría. Proteína antes que bebida ("Proteína
 * sabor leche" es proteína). `null` si no parece nada de esto.
 */
export function sugerenciaDeVariantes(nombre: string, categoria = ""): SugerenciaVariantes | null {
  const tokens = new Set(palabras(`${nombre} ${categoria}`));
  const tiene = (lista: string[]) => lista.some((p) => tokens.has(p));
  if (tiene(PROTEINA)) return { motivo: "proteina", tipo: "Sabor", valores: SABORES_PROTEINA };
  if (tiene(BEBIDA)) return { motivo: "bebida", tipo: "Capacidad", valores: PRESENTACIONES_BEBIDA };
  if (tiene(ROPA)) return { motivo: "ropa", tipo: "Talla", valores: TALLAS_ROPA };
  return null;
}

/** "vainilla, chocolate\ngalleta" → ["vainilla", "chocolate", "galleta"], sin vacíos ni repetidos (sin importar mayúsculas). */
export function valoresDeTexto(texto: string): string[] {
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const parte of texto.split(/[,;\n]+/)) {
    const valor = parte.trim().replace(/\s+/g, " ");
    const clave = valor.toLowerCase();
    if (!valor || vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push(valor);
  }
  return salida;
}

let siguienteFila = 1;

export function nuevaFila(valor = "", precio = "", stock = "0", codigo = ""): FilaVariante {
  return { id: `fila-${siguienteFila++}`, valor, precio, stock, codigo };
}

/** Agrega una fila por cada valor que aún no esté en la lista; el precio base se copia a todas. */
export function agregarValores(filas: FilaVariante[], texto: string, precioBase: string): FilaVariante[] {
  const existentes = new Set(filas.map((f) => f.valor.trim().toLowerCase()));
  const nuevas = valoresDeTexto(texto)
    .filter((valor) => !existentes.has(valor.toLowerCase()))
    .map((valor) => nuevaFila(valor, precioBase));
  return [...filas, ...nuevas];
}

/** Atributos que llevan una medida: su valor también llena el contenido del envase. */
const TIPOS_CON_MEDIDA = new Set(["Capacidad", "Peso"]);

/** Tarjeta de «Producto con variantes» para una fila (mismo modelo que el flujo existente). */
export function tarjetaDeFila(fila: FilaVariante, tipo: string): TarjetaVariante {
  const medida = TIPOS_CON_MEDIDA.has(tipo) ? contenidoDesdeTexto(fila.valor) : null;
  return nuevaTarjeta([tipo], {
    atributos: [{ tipo, nombre: "", valor: fila.valor.trim() }],
    precio: fila.precio,
    stock: fila.stock.trim() === "" ? "0" : fila.stock,
    stockMinimo: "0",
    codigo: fila.codigo.trim(),
    contenidoCantidad: medida ? String(medida.cantidad) : "",
    contenidoUnidad: medida ? medida.unidad : "",
  });
}

export interface ProblemaFilas {
  /** Índice de la fila con el problema; -1 si no hay filas. */
  indice: number;
  mensaje: string;
}

/**
 * Primer problema de la lista, o `null` si se puede guardar. Usa las mismas
 * reglas que «Producto con variantes» (precio > 0, atributo con valor, sin repetidos).
 */
export function problemaDeFilas(filas: FilaVariante[], tipo: string): ProblemaFilas | null {
  if (filas.length === 0) return { indice: -1, mensaje: "Agrega al menos una variante" };
  const tarjetas = filas.map((fila) => tarjetaDeFila(fila, tipo));
  for (let i = 0; i < tarjetas.length; i++) {
    const problema = problemaDeTarjeta(tarjetas[i]);
    if (problema) return { indice: i, mensaje: problema.mensaje };
  }
  const repetida = tarjetaRepetida(tarjetas);
  if (repetida >= 0) return { indice: repetida, mensaje: "Esta variante está repetida" };
  return null;
}

/** Lo que hace falta del producto para decidir si puede pasar a variantes desde «Editar». */
export interface ProductoParaConvertir {
  permite_variantes: boolean;
  es_servicio?: boolean;
  stock_actual: string | number | null | undefined;
}

export type ElegibilidadVariantes =
  | { ok: true }
  | { ok: false; motivo: "ya-tiene" | "servicio" | "con-stock"; stock?: number };

/**
 * ¿Puede un producto ya creado pasar a variantes desde «Editar»? Un producto con
 * stock no se convierte: su stock quedaría sin venderse en el POS (el general nunca
 * se vende si tiene variantes). Pura; se prueba sin navegador.
 */
export function puedeConvertirEnVariantes(producto: ProductoParaConvertir): ElegibilidadVariantes {
  if (producto.permite_variantes) return { ok: false, motivo: "ya-tiene" };
  if (producto.es_servicio) return { ok: false, motivo: "servicio" };
  const stock = Number(producto.stock_actual ?? 0);
  if (Number.isFinite(stock) && stock > 0) return { ok: false, motivo: "con-stock", stock };
  return { ok: true };
}
