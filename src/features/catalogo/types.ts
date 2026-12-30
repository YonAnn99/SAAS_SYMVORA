/**
 * Lo que devuelven `catalogo_publico` y `catalogo_publico_productos`
 * (migraciones 124-125), y sus gemelas de vista previa. Solo lo que se pinta en
 * la página pública: nada de costos, códigos internos ni existencias exactas.
 */

export interface CatalogoEncabezado {
  /** NULL solo en la vista previa de un catálogo que nunca se ha guardado. */
  slug: string | null;
  /** Solo útil en la vista previa: el público nunca ve uno apagado. */
  activo?: boolean;
  negocio: string;
  logo_url: string | null;
  /** Premium (migración 176): el logo sirve de ícono del enlace. Ausente = no. */
  logo_en_enlace?: boolean;
  color: string | null;
  /** Imagen del encabezado (125). Ausente en la respuesta de la 124. */
  portada_url?: string | null;
  direccion: string | null;
  /** E.164 con "+": a dónde se manda el pedido. NULL en una vista previa sin configurar. */
  whatsapp: string | null;
  mensaje: string | null;
  mostrar_precios: boolean;
  /** Moneda del negocio (133). Ausente en respuestas anteriores: pesos. */
  moneda?: string | null;
  /** Pedidos guardados (141-142): el formulario de pedido en vez del envío por WhatsApp. Ausente = no. */
  recibir_pedidos?: boolean;
  /** Costo de envío a domicilio (144): null/ausente = el negocio lo confirma; 0 = gratis. */
  costo_envio?: number | null;
  /** Métodos que el cliente puede preferir (182). Ausente o vacío = no se pregunta. */
  metodos_pago?: string[];
  /** % del adelanto a domicilio con «Pago a plazo» (184). Ausente = 30. */
  adelanto_porcentaje?: number;
  /** Plazos del negocio para «Pago a plazo» (182). */
  plazos_diferidos?: { id: string; nombre: string; dias: number }[];
  total: number;
  /** Subcategorías (179) de cada categoría, solo las que tienen productos visibles. Ausente = ninguna. */
  categorias: { nombre: string; total: number; subcategorias?: { nombre: string; total: number }[] }[];
  /** Hasta 12, para la fila de arriba (125). */
  destacados?: CatalogoProducto[];
}

export interface CatalogoVariante {
  id: string;
  etiqueta: string;
  /** Migración 177: descripción propia de la variante (NULL si no tiene). */
  descripcion?: string | null;
  /** Ausente si el negocio no muestra precios. */
  precio?: number;
  imagen_url: string | null;
  unidad_medida: string;
  disponible: boolean;
}

export interface CatalogoProducto {
  id: string;
  nombre: string;
  descripcion: string | null;
  categoria: string | null;
  /** Subcategoría (179). Ausente en respuestas anteriores o si el producto no tiene. */
  subcategoria?: string | null;
  imagen_url: string | null;
  /**
   * Galería del producto (159): la principal primero y hasta 3 más. Ausente en respuestas anteriores a la
   * migración: entonces solo hay `imagen_url`.
   */
  imagenes?: string[];
  unidad_medida: string;
  contenido_cantidad: number | null;
  contenido_unidad: string | null;
  es_servicio: boolean;
  /** NULL si el negocio no muestra precios. Con variantes, el rango. */
  precio_min: number | null;
  precio_max: number | null;
  /** Precio solo del catálogo (125; sin variantes). El POS cobra el normal. */
  precio_especial?: number | null;
  disponible: boolean;
  destacado?: boolean;
  variantes: CatalogoVariante[];
}

export interface CatalogoPagina {
  total: number;
  productos: CatalogoProducto[];
}

/** La configuración que edita el negocio (tabla `catalogos_en_linea`). */
export interface CatalogoConfig {
  tenant_id: string;
  activo: boolean;
  slug: string;
  whatsapp: string | null;
  mostrar_precios: boolean;
  mostrar_agotados: boolean;
  mensaje: string | null;
  /** Color del catálogo (125); NULL = el del negocio o el azul de SYMVORA. */
  color: string | null;
  portada_url: string | null;
  /** Guarda los pedidos del cliente final (141); apagado de fábrica. Solo con el plan que lo incluye. */
  recibir_pedidos: boolean;
  /** Costo de envío a domicilio (144); NULL = «el negocio confirma el costo», 0 = gratis. */
  costo_envio: number | null;
  /** Días para recoger el pedido (146); NULL = no se muestra. */
  plazo_retiro_dias: number | null;
  /** Métodos de pago que se preguntan al cliente (182); NULL/vacío = no se pregunta. */
  metodos_pago: string[] | null;
  /** Datos para pagar por transferencia (182); solo se muestran a quien tiene el código del pedido. */
  instrucciones_transferencia: string | null;
  /** Adelanto por transferencia de «Pago a plazo» a domicilio, en % del total (184). */
  adelanto_porcentaje: number;
}

/** Ajustes de un producto en el catálogo (tabla `catalogo_productos`, 125). */
export interface AjusteProductoCatalogo {
  oculto: boolean;
  destacado: boolean;
  precio_especial: number | null;
}

/** Lo que devuelve `pedido_publico` (141-146): la página de seguimiento. Sin teléfono, dirección del cliente ni notas. */
export interface PedidoPublico {
  folio: number;
  /** Estado base del motor (`nuevo`…`cancelado`). */
  estado: string;
  /** Nombre del estado propio del negocio (146). */
  estado_nombre: string;
  estado_color: string | null;
  entrega: "recoger" | "domicilio";
  pagado: boolean;
  creado_en: string;
  actualizado_en: string | null;
  negocio: string;
  logo_url: string | null;
  /** Dirección del NEGOCIO (no del cliente): para «Cómo llegar». */
  direccion_negocio: string | null;
  moneda: string | null;
  color: string | null;
  slug: string | null;
  whatsapp: string | null;
  /** Costo de envío que vio el cliente; null = el negocio lo confirma. */
  costo_envio: number | null;
  /** Días para recoger el pedido (catálogo, 146); null = no se muestra. */
  plazo_retiro_dias: number | null;
  mensaje_cliente: string | null;
  /** Preferencia de pago del cliente (182); null = no eligió. */
  pago_preferido?: string | null;
  pago_plazo_nombre?: string | null;
  pago_plazo_dias?: number | null;
  /** Solo si pidió transferencia (182). */
  instrucciones_transferencia?: string | null;
  /** Monto del adelanto (184); null si no aplica o el negocio no muestra precios. */
  pago_adelanto?: number | null;
  /** NULL si el negocio no muestra precios. */
  total: number | null;
  eventos: { etiqueta: string; color: string | null; tipo: string; en: string }[];
  /** Descuento de TODA la compra (suma de lo que vino del ticket) y cómo se capturó (migración 202612291600). */
  descuento_ticket?: number | null;
  descuento_ticket_tipo?: string | null;
  descuento_ticket_valor?: number | null;
  items: { nombre: string; variante: string | null; unidad: string | null; cantidad: number; precio: number | null; descuento?: number | null; imagen: string | null }[];
}
