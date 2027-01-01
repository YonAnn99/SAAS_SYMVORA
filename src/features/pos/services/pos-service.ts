import { insumosParaRpc, type InsumoLinea } from "@/features/inventory/insumos";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { leerPorTramos } from "@/lib/leer-por-tramos";
import type { Producto } from "@/lib/types/database";
import type { MetodoPago, SaleTotals, VarianteProducto } from "../types/pos.types";
import type { PagoServidor } from "../pagos-divididos";
import {
  conStockDeSucursal,
  conStockDeSucursalVariantes,
  type FilaStockSucursal,
} from "@/features/sucursales/stock";

const IVA_RATE = 0.16;

export interface SaleItem {
  productId: string;
  varianteId?: string | null;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  unidad_medida: string;
  /** Insumos ajustados de un servicio (117). Sin la clave: la receta. */
  insumos?: InsumoLinea[] | null;
}

export interface CompleteSaleParams {
  tenantId: string;
  userId: string;
  clienteId: string | null;
  metodoPago: MetodoPago;
  items: SaleItem[];
  includeIva: boolean;
  notas?: string;
  montoRecibido?: number | null;
  /**
   * Cobro dividido (migración 161): los tramos de pago (efectivo, tarjeta débito o
   * crédito, transferencia, fiado). Con ellos `metodoPago` es el principal (el de
   * mayor monto) y el servidor valida que sumen EXACTAMENTE el total. Sin ellos, el
   * cobro de un solo método de siempre.
   */
  pagos?: PagoServidor[] | null;
  /**
   * Parametros opcionales de la firma del RPC (migración 051). Nacieron para
   * que la cola de ventas offline pudiera subir una venta diferida con su
   * fecha, su caja y su clave de deduplicacion. La cola se retiró con el modo
   * sin conexión (2026-09-20), pero se mantienen aquí porque la FIRMA del RPC
   * no cambia y `idempotencyKey` sigue siendo la vía para que un reintento no
   * duplique un cobro.
   */
  idempotencyKey?: string | null;
  /** Fecha real de la venta. Se omite y el servidor pone la de ahora. */
  fechaVenta?: string | null;
  /** Caja abierta cuando se vendió. */
  cajaId?: string | null;
  /** Total del ticket entregado al cliente, para detectar cambios de precio. */
  totalCobrado?: number | null;
  /**
   * Lista de precios con la que se cobra. Se manda el ID, jamas el precio:
   * el servidor lo relee de `precios_lista` (migracion 068).
   */
  listaPrecioId?: string | null;
  /**
   * Tarjeta de lealtad de la venta (migracion 115). Con ella se llama a
   * `complete_sale_lealtad`, que suma el sello (o canjea el premio) en la misma
   * transaccion. Sin ella, `complete_sale` de siempre.
   */
  tarjetaLealtadId?: string | null;
  /** Canjear el premio en esta venta. Lo calcula y lo valida el servidor. */
  canjearPremio?: boolean;
  /** Plan especial (migracion 153): nivel, cashback y canje de puntos con `complete_sale_dinamicas`. */
  dinamicas?: boolean;
  canjearPuntos?: number;
  /** Plan Armada, parte B: tarjeta prestada (amigo) y cupon de regreso. */
  prestada?: boolean;
  usarCupon?: boolean;
}

export function calculateSaleTotals(items: SaleItem[], includeIva = true): SaleTotals {
  const subtotal = items.reduce(
    (sum, item) => sum + item.precioUnitario * item.cantidad,
    0
  );
  const descuento = items.reduce((sum, item) => sum + item.descuento, 0);
  const subtotalConDescuento = subtotal - descuento;
  const impuesto = includeIva ? subtotalConDescuento * IVA_RATE : 0;
  const total = subtotalConDescuento + impuesto;

  return {
    subtotal: Math.round(subtotal * 100) / 100,
    descuento: Math.round(descuento * 100) / 100,
    impuesto: Math.round(impuesto * 100) / 100,
    total: Math.round(total * 100) / 100,
  };
}

export async function completeSale(params: CompleteSaleParams) {
  const supabase = createSupabaseBrowserClient();
  const {
    tenantId,
    userId,
    clienteId,
    metodoPago,
    items,
    includeIva,
    notas,
    montoRecibido,
    pagos,
    idempotencyKey,
    fechaVenta,
    cajaId,
    totalCobrado,
    listaPrecioId,
    tarjetaLealtadId,
    canjearPremio,
    dinamicas,
    canjearPuntos,
    prestada,
    usarCupon,
  } = params;

  // Con tarjeta de lealtad: misma venta + sello o canje. Los argumentos son los
  // de `complete_sale` mas los dos de la tarjeta.
  const conDinamicas = Boolean(tarjetaLealtadId && dinamicas);
  const rpc = conDinamicas
    ? "complete_sale_dinamicas"
    : tarjetaLealtadId
      ? "complete_sale_lealtad"
      : "complete_sale";
  const extra = conDinamicas
    ? {
        p_tarjeta_id: tarjetaLealtadId,
        p_canjear: Boolean(canjearPremio),
        p_canjear_puntos: Math.max(0, Math.floor(canjearPuntos ?? 0)),
        p_prestada: Boolean(prestada),
        p_usar_cupon: Boolean(usarCupon),
      }
    : tarjetaLealtadId
      ? { p_tarjeta_id: tarjetaLealtadId, p_canjear: Boolean(canjearPremio) }
      : {};

  const llamar = () => supabase.rpc(rpc, {
    p_tenant_id: tenantId,
    p_usuario_id: userId,
    p_cliente_id: clienteId,
    p_metodo_pago: metodoPago,
    // Solo se manda producto/cantidad/descuento: el precio lo recalcula el
    // servidor desde `productos.precio_venta`. No mandar precio desde aquí
    // (bug #5: sobreventa y precios inventados).
    p_items: items.map((item) => ({
      productId: item.productId,
      // La variante va dentro del JSON de items, así que la FIRMA del RPC no
      // cambia. El servidor valida que pertenezca al producto y al negocio, y
      // usa SU precio y SU stock.
      varianteId: item.varianteId ?? null,
      cantidad: item.cantidad,
      descuento: item.descuento,
      // Solo si se ajustaron en el POS: sin la clave, el servidor usa la receta.
      ...(item.insumos ? { insumos: insumosParaRpc(item.insumos) } : {}),
    })),
    p_include_iva: includeIva,
    p_notas: notas || null,
    p_monto_recibido: montoRecibido ?? null,
    p_idempotency_key: idempotencyKey ?? null,
    p_fecha_venta: fechaVenta ?? null,
    p_caja_id: cajaId ?? null,
    p_total_cobrado: totalCobrado ?? null,
    // Ya no hay otro origen posible: el modo sin conexión se retiró.
    p_origen: "online",
    p_lista_precio_id: listaPrecioId ?? null,
    ...(pagos && pagos.length > 0 ? { p_pagos: pagos } : {}),
    ...extra,
  });

  // Dos cobros (o un cobro y una compra) que tocan los mismos productos en el
  // mismo instante pueden chocar: Postgres cancela uno con "deadlock" (40P01)
  // o "serialization failure" (40001). En ambos casos la transaccion se
  // REVIERTE ENTERA —no queda venta a medias—, asi que reintentar es seguro
  // aunque no haya clave de idempotencia. La 107 ya evita el choque entre
  // ventas; esto cubre el caso raro que queda.
  let { data: venta, error } = await llamar();
  for (let intento = 1; error && esChoqueDeConcurrencia(error) && intento <= 2; intento++) {
    await new Promise((r) => setTimeout(r, 100 * intento + Math.random() * 150));
    ({ data: venta, error } = await llamar());
  }

  if (error) throw error;
  if (!venta) throw new Error("Error al procesar la venta");

  if (tarjetaLealtadId) sincronizarTarjetaWallet(tenantId, tarjetaLealtadId);

  return venta;
}

/**
 * Corrige una venta ya cobrada (migración 137): cancela la original y cobra la
 * correcta en UNA transacción (`corregir_venta`). Si el cobro nuevo falla, la
 * original sigue intacta. Sin lealtad: la venta corregida no suma sello (y el
 * sello de la original se revierte al cancelarla).
 */
export async function corregirVenta(
  params: Omit<CompleteSaleParams, "tarjetaLealtadId" | "canjearPremio" | "fechaVenta"> & {
    ventaOriginalId: string;
    motivo: string;
  }
) {
  const supabase = createSupabaseBrowserClient();
  const llamar = () =>
    supabase.rpc("corregir_venta", {
      p_venta_id: params.ventaOriginalId,
      p_motivo: params.motivo,
      p_tenant_id: params.tenantId,
      p_usuario_id: params.userId,
      p_cliente_id: params.clienteId,
      p_metodo_pago: params.metodoPago,
      p_items: params.items.map((item) => ({
        productId: item.productId,
        varianteId: item.varianteId ?? null,
        cantidad: item.cantidad,
        descuento: item.descuento,
        ...(item.insumos ? { insumos: insumosParaRpc(item.insumos) } : {}),
      })),
      p_include_iva: params.includeIva,
      p_notas: params.notas || null,
      p_monto_recibido: params.montoRecibido ?? null,
      p_idempotency_key: params.idempotencyKey ?? null,
      p_caja_id: params.cajaId ?? null,
      p_total_cobrado: params.totalCobrado ?? null,
      p_lista_precio_id: params.listaPrecioId ?? null,
      ...(params.pagos && params.pagos.length > 0 ? { p_pagos: params.pagos } : {}),
    });

  // Mismo reintento que `completeSale`: un choque de concurrencia revierte todo.
  let { data: venta, error } = await llamar();
  for (let intento = 1; error && esChoqueDeConcurrencia(error) && intento <= 2; intento++) {
    await new Promise((r) => setTimeout(r, 100 * intento + Math.random() * 150));
    ({ data: venta, error } = await llamar());
  }
  if (error) throw error;
  if (!venta) throw new Error("Error al procesar la venta");
  return venta;
}

/**
 * Cobra un pedido desde el Punto de Venta (migración 185): el carrito del pedido se cobra con el método,
 * el cliente y el plazo que elija el cajero, en UNA transacción (`cobrar_pedido_pos`). Un choque de
 * concurrencia revierte todo, así que el reintento es seguro; la clave evita cobrar dos veces.
 */
export async function cobrarPedidoPos(
  params: Omit<CompleteSaleParams, "tarjetaLealtadId" | "canjearPremio" | "fechaVenta" | "dinamicas" | "canjearPuntos" | "prestada" | "usarCupon"> & {
    pedidoId: string;
    /** Tarjeta del pedido (plan Armada): solo para sincronizar su pase de Google Wallet tras el cobro. */
    tarjetaLealtadId?: string | null;
    /** Plazo del pago diferido (opcional): el id de `pagos_diferidos` del negocio. */
    plazoId?: string | null;
  }
) {
  const supabase = createSupabaseBrowserClient();
  const llamar = () =>
    supabase.rpc("cobrar_pedido_pos", {
      p_pedido_id: params.pedidoId,
      p_tenant_id: params.tenantId,
      p_usuario_id: params.userId,
      p_cliente_id: params.clienteId,
      p_metodo_pago: params.metodoPago,
      p_items: params.items.map((item) => ({
        productId: item.productId,
        varianteId: item.varianteId ?? null,
        cantidad: item.cantidad,
        descuento: item.descuento,
        ...(item.insumos ? { insumos: insumosParaRpc(item.insumos) } : {}),
      })),
      p_include_iva: params.includeIva,
      p_notas: params.notas || null,
      p_monto_recibido: params.montoRecibido ?? null,
      p_idempotency_key: params.idempotencyKey ?? null,
      p_caja_id: params.cajaId ?? null,
      p_total_cobrado: params.totalCobrado ?? null,
      p_lista_precio_id: params.listaPrecioId ?? null,
      p_pagos: params.pagos && params.pagos.length > 0 ? params.pagos : null,
      p_plazo_id: params.plazoId ?? null,
    });

  let { data: venta, error } = await llamar();
  for (let intento = 1; error && esChoqueDeConcurrencia(error) && intento <= 2; intento++) {
    await new Promise((r) => setTimeout(r, 100 * intento + Math.random() * 150));
    ({ data: venta, error } = await llamar());
  }
  if (error) throw error;
  if (!venta) throw new Error("Error al procesar la venta");
  if (params.tarjetaLealtadId) sincronizarTarjetaWallet(params.tenantId, params.tarjetaLealtadId);
  return venta;
}

/**
 * Tras una venta con tarjeta de lealtad, actualiza su pase de Google Wallet
 * (sellos y aviso al telefono). Sin `await` y sin errores hacia arriba: la venta
 * y el ticket nunca esperan a Google. `keepalive` deja terminar la peticion
 * aunque se cambie de pantalla. El servidor relee los sellos de la base.
 */
function sincronizarTarjetaWallet(tenantId: string, tarjetaId: string) {
  if (typeof fetch === "undefined") return;
  fetch("/api/lealtad/sync-wallet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tenantId, tarjetaId }),
    keepalive: true,
  }).catch(() => {
    // Sin conexion o error: el pase se pone al dia en la siguiente venta.
  });
}

/** Errores de concurrencia de Postgres que revierten la transaccion completa. */
export function esChoqueDeConcurrencia(error: unknown): boolean {
  const codigo = (error as { code?: unknown } | null)?.code;
  return codigo === "40P01" || codigo === "40001";
}

/**
 * Catalogo del punto de venta.
 *
 * CON SUCURSAL (`stockLocal`), el filtro de existencias NO puede hacerse en el
 * servidor: `productos.stock_actual` es el TOTAL del negocio, y un producto con
 * 15 en Principal y 0 en Norte apareceria en el mostrador de Norte para fallar
 * al cobrar con "Disponible: 0". Se trae el catalogo entero y se filtra aqui con
 * las existencias del local de la caja (`vendibleEnPos` en `use-pos-catalog`), que es la misma
 * regla que aplica la base al vender.
 *
 * Sin sucursal se conserva la consulta de siempre.
 *
 * Ya NO filtra por existencias: un producto con variantes puede no tener stock
 * propio (solo es el nombre general) y venderse por sus variantes. El filtro de
 * "vendible" se aplica en `use-pos-catalog` con `vendibleEnPos`, cuando ya se
 * tienen las variantes. Con sucursal, cada producto llega con el stock del
 * local y su `se_vende`.
 */
export async function fetchPosProducts(
  tenantId: string,
  stockLocal: FilaStockSucursal[] | null = null
): Promise<Producto[]> {
  const supabase = createSupabaseBrowserClient();

  // Por tramos: PostgREST corta en 1,000 filas sin avisar y el POS vendia con un
  // catalogo incompleto (`lib/leer-por-tramos.ts`).
  const pedirCatalogo = () =>
    leerPorTramos<Producto>((desde, hasta) =>
      supabase
        .from("productos")
        .select("*")
        .eq("tenant_id", tenantId)
        // Un producto archivado (migracion 102) ya no se vende.
        .is("archivado_en", null)
        // Sin filtro de existencias aqui (ver arriba): los servicios entran en 0 y
        // un producto con variantes entra si alguna tiene stock (`vendibleEnPos`).
        .order("nombre")
        .order("id")
        .range(desde, hasta)
    );

  // Una lectura IGUAL que ya va en camino se comparte: el POS arranca dos recargas casi a la vez (al
  // resolver el usuario y la sucursal) y con 20 mil productos cada una son 20 peticiones. Solo mientras
  // esta en vuelo: al llegar se olvida, asi que nunca se sirve un catalogo viejo (mismo criterio que
  // `fetchStockSucursal`). Cada quien recibe copias de las filas.
  let enCamino = catalogoEnCamino.get(tenantId);
  if (!enCamino) {
    enCamino = pedirCatalogo().finally(() => catalogoEnCamino.delete(tenantId));
    catalogoEnCamino.set(tenantId, enCamino);
  }
  const catalogo = (await enCamino).map((p) => ({ ...p }));
  if (stockLocal) return conStockDeSucursal(catalogo, stockLocal);
  return catalogo;
}

const catalogoEnCamino = new Map<string, Promise<Producto[]>>();

/**
 * Variantes del tenant para el POS.
 *
 * NO se filtra por stock > 0 (a diferencia de los productos): el diálogo
 * necesita poder mostrar una talla agotada como tal en vez de ocultarla, que
 * es lo que el cajero espera ver cuando el cliente pregunta por ella.
 */
export async function fetchPosVariants(
  tenantId: string,
  stockLocal: FilaStockSucursal[] | null = null
): Promise<VarianteProducto[]> {
  const supabase = createSupabaseBrowserClient();
  const data = await leerPorTramos((desde, hasta) =>
    supabase
      .from("variantes_producto")
      // `productos!inner` solo para filtrar: las tallas de un producto archivado
      // (migracion 102) tampoco se venden, ni escaneando su codigo. Ni las
      // variantes archivadas (migracion 110).
      .select(
        "id, producto_id, talla, color, precio_venta, stock_actual, codigo_barras, imagen_url, unidad_medida, stock_minimo, productos!inner(archivado_en)"
      )
      .eq("tenant_id", tenantId)
      .is("archivado_en", null)
      .is("productos.archivado_en", null)
      .order("talla")
      .order("id")
      .range(desde, hasta)
  );
  const variantes = data as unknown as VarianteProducto[];
  // Cada talla con lo que hay EN EL LOCAL de la caja, no en todo el negocio.
  return stockLocal ? conStockDeSucursalVariantes(variantes, stockLocal) : variantes;
}
