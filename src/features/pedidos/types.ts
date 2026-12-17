import type { EntregaPedido } from "@/features/catalogo/pedido-envio";

/** Estado BASE del motor (`pedidos_catalogo.estado`): lo que mueve stock, caja y cancelación. */
export type EstadoBase = "nuevo" | "confirmado" | "en_curso" | "entregado" | "cancelado";

/** Un estado que el negocio define (`pedido_estados`, migración 146). */
export interface EstadoPropio {
  id: string;
  nombre: string;
  color: string;
  base: Exclude<EstadoBase, "nuevo">;
  aplica_a: "ambos" | "recoger" | "domicilio";
  orden: number;
  activo: boolean;
  es_sistema: boolean;
}

export interface ItemPedido {
  id: string;
  producto_id: string | null;
  variante_id: string | null;
  nombre: string;
  variante: string | null;
  unidad: string | null;
  cantidad: number;
  precio_unitario: number;
  /** Descuento del renglón en pesos (migración 168). Ausente en pedidos anteriores = 0. */
  descuento?: number;
  /** Parte de `descuento` que vino del descuento de TODO el ticket (migración 188). */
  descuento_ticket?: number;
}

/** Una fila de `pedidos_catalogo` con sus renglones (141-146). */
export interface Pedido {
  id: string;
  folio: number;
  codigo_seguimiento: string | null;
  cliente_id: string | null;
  cliente_nombre: string;
  cliente_telefono: string | null;
  entrega: EntregaPedido;
  direccion: string | null;
  nota: string | null;
  estado: EstadoBase;
  estado_id: string | null;
  estado_nombre: string | null;
  estado_color: string | null;
  pagado: boolean;
  pagado_en: string | null;
  metodo_pago: "EFECTIVO" | "TARJETA" | "TRANSFERENCIA" | "CREDITO" | null;
  total: number;
  /** Descuento de TODO el ticket tal como se capturó (migración 188). NULL = sin descuento de ticket. */
  descuento_ticket_tipo?: "porcentaje" | "monto" | null;
  descuento_ticket_valor?: number | null;
  /** Costo de envío que vio el cliente (144). NO está en la venta: se cobra aparte. */
  costo_envio: number | null;
  mensaje_cliente: string | null;
  nota_interna: string | null;
  origen: "catalogo" | "pos";
  venta_id: string | null;
  /** Contexto de la tarjeta de lealtad del pedido (Armada, migración 168). Ausente = sin tarjeta. */
  /** Pago diferido (migración 181): plazo elegido al cobrar. Ausente o null = no fue diferido. */
  diferido_id?: string | null;
  diferido_nombre?: string | null;
  /** Método que el cliente prefirió al pedir desde el catálogo (182). */
  pago_preferido?: string | null;
  pago_plazo_id?: string | null;
  pago_plazo_nombre?: string | null;
  pago_plazo_dias?: number | null;
  /** Adelanto por transferencia de «Pago a plazo» a domicilio (184). */
  pago_adelanto?: number | null;
  diferido_dias?: number | null;
  diferido_vence_en?: string | null;
  tarjeta_lealtad_id?: string | null;
  lealtad_canjear?: boolean;
  lealtad_canjear_puntos?: number;
  lealtad_prestada?: boolean;
  lealtad_usar_cupon?: boolean;
  creado_en: string;
  pedido_items: ItemPedido[];
}

/** Contexto de la tarjeta de Armada tal como lo recibe `crear_pedido_interno` / `editar_pedido` (migración 168). */
export interface LealtadPedidoRpc {
  tarjeta_id: string;
  canjear: boolean;
  canjear_puntos: number;
  prestada: boolean;
  usar_cupon: boolean;
}
