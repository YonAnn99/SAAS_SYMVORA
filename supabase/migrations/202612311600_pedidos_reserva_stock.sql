-- Pedidos del catálogo: al CONFIRMAR (aceptar_pedido) el stock baja de verdad (reserva); el pago es aparte.
--
-- Diseño (aditivo, sin tocar `_crear_venta_desde_items`):
--   * `pedido_reservas` / `pedido_reserva_lotes` guardan qué se bajó y de qué lotes salió.
--   * `_reservar_stock_pedido` baja stock (mismas reglas que la venta: candados por id, lotes FEFO, sin caducados).
--   * `_liberar_reserva_pedido` lo regresa a los MISMOS lotes. Se llama justo ANTES de crear la venta (pago), al
--     cancelar un pedido sin venta y al editar productos, todo en la misma transacción: el motor descuenta una sola vez.
--   * Los pedidos confirmados ANTES de esta migración no tienen reserva: liberar es un no-op y su pago funciona igual.
-- Las funciones existentes se reemplazan con la misma firma (compatibles con pestañas abiertas).

-- 1. Tablas (sin llaves foráneas a productos/lotes/sucursales: no estorban al borrar un negocio) ---------------------
CREATE TABLE IF NOT EXISTS public.pedido_reservas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id   uuid NOT NULL REFERENCES public.pedidos_catalogo(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL,
  sucursal_id uuid NOT NULL,
  producto_id uuid NOT NULL,
  variante_id uuid,
  cantidad    numeric(10,3) NOT NULL CHECK (cantidad > 0),
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pedido_reservas_pedido ON public.pedido_reservas (pedido_id);
CREATE INDEX IF NOT EXISTS idx_pedido_reservas_tenant ON public.pedido_reservas (tenant_id);

CREATE TABLE IF NOT EXISTS public.pedido_reserva_lotes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reserva_id uuid NOT NULL REFERENCES public.pedido_reservas(id) ON DELETE CASCADE,
  lote_id    uuid NOT NULL,
  cantidad   numeric(10,3) NOT NULL CHECK (cantidad > 0)
);
CREATE INDEX IF NOT EXISTS idx_pedido_reserva_lotes_reserva ON public.pedido_reserva_lotes (reserva_id);

-- Solo lectura por RLS; toda escritura va por funciones SECURITY DEFINER (regla de la 138).
ALTER TABLE public.pedido_reservas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_reserva_lotes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pedido_reservas_select ON public.pedido_reservas;
CREATE POLICY pedido_reservas_select ON public.pedido_reservas FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT public.user_tenant_ids()) AND (SELECT public.authorize('orders.manage')));
DROP POLICY IF EXISTS pedido_reserva_lotes_select ON public.pedido_reserva_lotes;
CREATE POLICY pedido_reserva_lotes_select ON public.pedido_reserva_lotes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.pedido_reservas r WHERE r.id = reserva_id
                 AND r.tenant_id IN (SELECT public.user_tenant_ids()) AND (SELECT public.authorize('orders.manage'))));
REVOKE ALL ON public.pedido_reservas, public.pedido_reserva_lotes FROM PUBLIC, anon;
GRANT SELECT ON public.pedido_reservas, public.pedido_reserva_lotes TO authenticated;

-- 2. Tipos nuevos en el kárdex de lotes (se ensancha el CHECK) ---------------------------------------------------
ALTER TABLE public.movimientos_lote DROP CONSTRAINT IF EXISTS movimientos_lote_tipo_check;
ALTER TABLE public.movimientos_lote ADD CONSTRAINT movimientos_lote_tipo_check CHECK (tipo = ANY (ARRAY[
  'ENTRADA', 'ASIGNACION', 'COMPRA', 'CANCELACION_COMPRA', 'VENTA', 'INSUMO', 'TRASPASO_SALIDA', 'TRASPASO_ENTRADA',
  'AJUSTE', 'CUADRE', 'DEVOLUCION_VENTA', 'RESERVA_PEDIDO', 'LIBERA_RESERVA']::text[]));

-- 3. Reservar ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._reservar_stock_pedido(p_pedido uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_p public.pedidos_catalogo%ROWTYPE;
  v_suc uuid;
  v_l RECORD;
  v_c RECORD;
  v_res uuid;
  v_stock numeric;
  v_vencida numeric;
  v_nombre text;
BEGIN
  SELECT * INTO v_p FROM public.pedidos_catalogo WHERE id = p_pedido;
  IF NOT FOUND THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.pedido_reservas WHERE pedido_id = p_pedido) THEN RETURN; END IF;

  -- Misma regla que la venta: la caja abierta de quien confirma; si no, la sucursal por defecto.
  SELECT c.sucursal_id INTO v_suc FROM public.cajas c
  WHERE c.tenant_id = v_p.tenant_id AND c.usuario_id = auth.uid() AND c.estado = 'ABIERTA'
  ORDER BY c.fecha_apertura DESC LIMIT 1;
  IF v_suc IS NULL THEN
    v_suc := public._sucursal_para_usuario(v_p.tenant_id, NULL);
  END IF;

  -- Candados ordenados por id (regla de la migración 107): sin deadlocks entre cajas.
  PERFORM 1 FROM public.productos
  WHERE id IN (SELECT producto_id FROM public.pedido_items WHERE pedido_id = p_pedido) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.variantes_producto
  WHERE id IN (SELECT variante_id FROM public.pedido_items WHERE pedido_id = p_pedido AND variante_id IS NOT NULL)
  ORDER BY id FOR UPDATE;

  FOR v_l IN
    SELECT i.producto_id, i.variante_id, sum(i.cantidad) AS cant
    FROM public.pedido_items i
    JOIN public.productos pr ON pr.id = i.producto_id
    WHERE i.pedido_id = p_pedido AND NOT coalesce(pr.es_servicio, false)
    GROUP BY i.producto_id, i.variante_id
    ORDER BY i.producto_id, i.variante_id NULLS FIRST
  LOOP
    v_stock := public.stock_disponible(v_suc, v_l.producto_id, v_l.variante_id, 0);
    v_vencida := public._cantidad_vencida(v_suc, v_l.producto_id, v_l.variante_id);
    IF v_stock - v_vencida < v_l.cant THEN
      SELECT nombre INTO v_nombre FROM public.productos WHERE id = v_l.producto_id;
      RAISE EXCEPTION 'Stock insuficiente para "%". Disponible: %', v_nombre, GREATEST(v_stock - v_vencida, 0);
    END IF;

    INSERT INTO public.pedido_reservas (pedido_id, tenant_id, sucursal_id, producto_id, variante_id, cantidad)
    VALUES (p_pedido, v_p.tenant_id, v_suc, v_l.producto_id, v_l.variante_id, v_l.cant)
    RETURNING id INTO v_res;

    -- Lotes FEFO ANTES de mover el stock (así el cuadre de lotes no se dispara), igual que la venta.
    FOR v_c IN
      SELECT o_lote_id, o_cantidad
      FROM public._consumir_lotes(v_suc, v_l.producto_id, v_l.variante_id, v_l.cant, 'RESERVA_PEDIDO')
    LOOP
      INSERT INTO public.pedido_reserva_lotes (reserva_id, lote_id, cantidad) VALUES (v_res, v_c.o_lote_id, v_c.o_cantidad);
    END LOOP;
    PERFORM public.mover_stock(v_suc, v_l.producto_id, v_l.variante_id, -v_l.cant);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public._reservar_stock_pedido(uuid) FROM PUBLIC, anon, authenticated;

-- 4. Liberar ----------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._liberar_reserva_pedido(p_pedido uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_r RECORD;
  v_l RECORD;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.pedido_reservas WHERE pedido_id = p_pedido) THEN RETURN; END IF;

  PERFORM 1 FROM public.productos
  WHERE id IN (SELECT producto_id FROM public.pedido_reservas WHERE pedido_id = p_pedido) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.variantes_producto
  WHERE id IN (SELECT variante_id FROM public.pedido_reservas WHERE pedido_id = p_pedido AND variante_id IS NOT NULL)
  ORDER BY id FOR UPDATE;

  FOR v_r IN
    SELECT * FROM public.pedido_reservas WHERE pedido_id = p_pedido ORDER BY producto_id, variante_id NULLS FIRST
  LOOP
    -- Primero el stock y después los lotes (como la cancelación de ventas, 137): nunca hay más lotes que stock.
    PERFORM public.mover_stock(v_r.sucursal_id, v_r.producto_id, v_r.variante_id, v_r.cantidad);
    FOR v_l IN SELECT lote_id, cantidad FROM public.pedido_reserva_lotes WHERE reserva_id = v_r.id LOOP
      PERFORM public._sumar_existencia_lote(v_l.lote_id, v_r.sucursal_id, v_l.cantidad, 'LIBERA_RESERVA', NULL, NULL, NULL, NULL);
    END LOOP;
  END LOOP;
  DELETE FROM public.pedido_reservas WHERE pedido_id = p_pedido;
END;
$$;
REVOKE ALL ON FUNCTION public._liberar_reserva_pedido(uuid) FROM PUBLIC, anon, authenticated;

-- 5. Enganchar en las funciones existentes (mismas firmas; se parchea su definición vigente) ----------------------
CREATE OR REPLACE FUNCTION pg_temp._parchar(p_firma regprocedure, p_marca text, p_nuevo text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_def text := pg_get_functiondef(p_firma);
  v_n int := (length(v_def) - length(replace(v_def, p_marca, ''))) / length(p_marca);
BEGIN
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'Parche de % : la marca aparece % veces (se esperaba 1)', p_firma, v_n;
  END IF;
  IF position(btrim(p_nuevo, E' \n') in v_def) > 0 THEN
    RETURN; -- este parche ya está aplicado
  END IF;
  EXECUTE replace(v_def, p_marca, p_nuevo || p_marca);
END;
$$;

-- Aceptar = reservar (después del ensayo de existencias).
SELECT pg_temp._parchar('public.aceptar_pedido(uuid)'::regprocedure,
  E'  SELECT * INTO v_estado FROM public.pedido_estados\n  WHERE tenant_id = v_pedido.tenant_id AND base = ''confirmado''',
  E'  PERFORM public._reservar_stock_pedido(p_id);\n');

-- Pagar = liberar justo antes de que el motor cree la venta y descuente.
SELECT pg_temp._parchar('public.registrar_pago_pedido(uuid,metodo_pago,boolean)'::regprocedure,
  E'  SELECT jsonb_agg(jsonb_build_object(\n',
  E'  PERFORM public._liberar_reserva_pedido(p_id);\n');
SELECT pg_temp._parchar('public.registrar_pago_pedido_v2(uuid,jsonb,boolean,text)'::regprocedure,
  E'  SELECT jsonb_agg(jsonb_build_object(\n',
  E'  PERFORM public._liberar_reserva_pedido(p_id);\n');
SELECT pg_temp._parchar('public.cobrar_pedido_pos(uuid,uuid,uuid,uuid,metodo_pago,jsonb,boolean,text,numeric,uuid,uuid,numeric,uuid,jsonb,text)'::regprocedure,
  E'  v_tope := CASE WHEN public.authorize(''sales.discount_unlimited'') THEN NULL ELSE 10 END;\n',
  E'  PERFORM public._liberar_reserva_pedido(p_pedido_id);\n');

-- Cancelar sin venta = regresar el stock reservado.
SELECT pg_temp._parchar('public.cancelar_pedido(uuid,text)'::regprocedure,
  E'  IF v_pedido.venta_id IS NOT NULL THEN\n    PERFORM public._puede_cancelar_venta',
  E'  PERFORM public._liberar_reserva_pedido(p_id);\n');

-- Editar productos: liberar, reemplazar renglones y volver a reservar si ya estaba confirmado.
SELECT pg_temp._parchar('public.editar_pedido(uuid,jsonb,jsonb,text,numeric)'::regprocedure,
  E'  DELETE FROM public.pedido_items WHERE pedido_id = p_id;\n',
  E'  PERFORM public._liberar_reserva_pedido(p_id);\n');
SELECT pg_temp._parchar('public.editar_pedido(uuid,jsonb,jsonb,text,numeric)'::regprocedure,
  E'  PERFORM public._pedido_evento(p_id, v_pedido.tenant_id, v_pedido.estado, ''Pedido editado''',
  E'  IF v_pedido.estado <> ''nuevo'' THEN PERFORM public._reservar_stock_pedido(p_id); END IF;\n');
