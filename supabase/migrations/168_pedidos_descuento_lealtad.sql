-- ---------------------------------------------------------------------------
-- 168. Pedidos del POS: el descuento se guarda y se aplica al cobrar
-- ---------------------------------------------------------------------------
-- Antes, «Guardar pedido» y «Guardar cambios del pedido» perdían el descuento del carrito, y al
-- cobrar el pedido se cobraba el precio completo (sin lealtad de Armada).
-- Aditiva: columnas nuevas con default (los pedidos existentes quedan con 0 y sin tarjeta, o sea
-- que se cobran igual que antes). Las funciones que cambian de firma reciben un parámetro final
-- opcional (`p_lealtad`), así que una pestaña vieja que llame con la firma anterior sigue
-- funcionando. Lealtad: solo plan Armada; el cobro con tarjeta usa `complete_sale_dinamicas`, que
-- recalcula nivel, puntos y cupón en el servidor (no se congela ningún monto).

-- 1. Columnas ------------------------------------------------------------------
ALTER TABLE public.pedido_items ADD COLUMN IF NOT EXISTS descuento numeric(12,2) NOT NULL DEFAULT 0;
DO $$
BEGIN
  ALTER TABLE public.pedido_items ADD CONSTRAINT pedido_items_descuento_check CHECK (descuento >= 0);
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

ALTER TABLE public.pedidos_catalogo ADD COLUMN IF NOT EXISTS tarjeta_lealtad_id uuid
  REFERENCES public.tarjetas_lealtad(id) ON DELETE SET NULL;
ALTER TABLE public.pedidos_catalogo ADD COLUMN IF NOT EXISTS lealtad_canjear boolean NOT NULL DEFAULT false;
ALTER TABLE public.pedidos_catalogo ADD COLUMN IF NOT EXISTS lealtad_canjear_puntos integer NOT NULL DEFAULT 0;
ALTER TABLE public.pedidos_catalogo ADD COLUMN IF NOT EXISTS lealtad_prestada boolean NOT NULL DEFAULT false;
ALTER TABLE public.pedidos_catalogo ADD COLUMN IF NOT EXISTS lealtad_usar_cupon boolean NOT NULL DEFAULT false;

-- 2. Normalizar y validar el contexto de lealtad de un pedido -------------------
-- NULL = sin tarjeta. Solo plan Armada, y la tarjeta debe ser de ESTE negocio.
CREATE OR REPLACE FUNCTION public._pedido_lealtad_normalizar(p_tenant uuid, p_lealtad jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tarjeta uuid;
BEGIN
  IF p_lealtad IS NULL OR jsonb_typeof(p_lealtad) <> 'object' OR (p_lealtad ->> 'tarjeta_id') IS NULL THEN
    RETURN NULL;
  END IF;
  IF coalesce((SELECT t.plan_especial FROM public.tenants t WHERE t.id = p_tenant), '') <> 'armada' THEN
    RAISE EXCEPTION 'La tarjeta de lealtad con descuentos solo aplica en el plan Armada';
  END IF;
  v_tarjeta := (p_lealtad ->> 'tarjeta_id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.tarjetas_lealtad tl WHERE tl.id = v_tarjeta AND tl.tenant_id = p_tenant) THEN
    RAISE EXCEPTION 'La tarjeta de lealtad no es de este negocio';
  END IF;
  RETURN jsonb_build_object(
    'tarjeta_id', v_tarjeta,
    'canjear', coalesce((p_lealtad ->> 'canjear')::boolean, false),
    'canjear_puntos', greatest(0, coalesce((p_lealtad ->> 'canjear_puntos')::integer, 0)),
    'prestada', coalesce((p_lealtad ->> 'prestada')::boolean, false),
    'usar_cupon', coalesce((p_lealtad ->> 'usar_cupon')::boolean, false)
  );
END;
$$;
REVOKE ALL ON FUNCTION public._pedido_lealtad_normalizar(uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- 3. Crear pedido desde el POS (con descuento y lealtad) ------------------------
DROP FUNCTION IF EXISTS public.crear_pedido_interno(uuid, text, text, text, text, text, text, jsonb);
CREATE OR REPLACE FUNCTION public.crear_pedido_interno(
  p_tenant uuid,
  p_cliente_nombre text,
  p_telefono text,
  p_entrega text,
  p_direccion text,
  p_mensaje_cliente text,
  p_nota_interna text,
  p_items jsonb,
  p_lealtad jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_nombre text := btrim(coalesce(p_cliente_nombre, ''));
  v_telefono text := NULLIF(btrim(coalesce(p_telefono, '')), '');
  v_direccion text := NULLIF(btrim(coalesce(p_direccion, '')), '');
  v_estado public.pedido_estados%ROWTYPE;
  v_total numeric(12,2);
  v_subtotal numeric(12,2);
  v_descuento numeric(12,2);
  v_folio integer;
  v_pedido_id uuid;
  v_codigo text;
  v_lealtad jsonb;
BEGIN
  PERFORM public._pedido_gestion_tenant(p_tenant);
  IF length(v_nombre) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Escribe el nombre del cliente';
  END IF;
  IF p_entrega NOT IN ('recoger', 'domicilio') THEN
    RAISE EXCEPTION 'Elige si recoge o se le lleva';
  END IF;
  IF p_entrega = 'domicilio' AND (v_direccion IS NULL OR length(v_direccion) < 5) THEN
    RAISE EXCEPTION 'Escribe la dirección de entrega';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'El pedido debe tener de 1 a 50 productos';
  END IF;
  v_lealtad := public._pedido_lealtad_normalizar(p_tenant, p_lealtad);

  DROP TABLE IF EXISTS pg_temp._interno_lineas;
  CREATE TEMP TABLE _interno_lineas (
    producto_id uuid NOT NULL, variante_id uuid, cantidad numeric(10,3) NOT NULL,
    descuento numeric(12,2) NOT NULL DEFAULT 0,
    nombre text, variante text, unidad text, precio numeric(12,2)
  ) ON COMMIT DROP;
  INSERT INTO pg_temp._interno_lineas (producto_id, variante_id, cantidad, descuento)
  SELECT (e->>'producto_id')::uuid, NULLIF(e->>'variante_id', '')::uuid,
         round(sum((e->>'cantidad')::numeric), 3),
         round(sum(coalesce(NULLIF(e->>'descuento', '')::numeric, 0)), 2)
  FROM jsonb_array_elements(p_items) e GROUP BY 1, 2;
  IF EXISTS (SELECT 1 FROM pg_temp._interno_lineas WHERE cantidad <= 0 OR cantidad > 9999 OR descuento < 0) THEN
    RAISE EXCEPTION 'Revisa las cantidades';
  END IF;
  UPDATE pg_temp._interno_lineas l
  SET nombre = r.nombre, variante = r.etiqueta, unidad = r.unidad, precio = r.precio
  FROM (
    SELECT l2.producto_id, l2.variante_id, cp.nombre, vv.v ->> 'etiqueta' AS etiqueta,
           coalesce(vv.v ->> 'unidad_medida', cp.unidad_medida) AS unidad,
           CASE WHEN l2.variante_id IS NOT NULL THEN (vv.v ->> 'precio')::numeric
                ELSE coalesce(cp.precio_especial, cp.precio_min) END AS precio
    FROM pg_temp._interno_lineas l2
    JOIN public._catalogo_productos(p_tenant) cp ON cp.id = l2.producto_id
    LEFT JOIN LATERAL (
      SELECT x AS v FROM jsonb_array_elements(cp.variantes) x
      WHERE l2.variante_id IS NOT NULL AND (x ->> 'id')::uuid = l2.variante_id LIMIT 1
    ) vv ON true
    WHERE ((jsonb_array_length(cp.variantes) > 0 AND l2.variante_id IS NOT NULL AND vv.v IS NOT NULL)
           OR (jsonb_array_length(cp.variantes) = 0 AND l2.variante_id IS NULL))
  ) r
  WHERE l.producto_id = r.producto_id AND l.variante_id IS NOT DISTINCT FROM r.variante_id;
  IF EXISTS (SELECT 1 FROM pg_temp._interno_lineas WHERE precio IS NULL) THEN
    RAISE EXCEPTION 'Hay productos que ya no están disponibles';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_temp._interno_lineas WHERE descuento > round(precio * cantidad, 2)) THEN
    RAISE EXCEPTION 'El descuento no puede ser mayor que el precio del renglón';
  END IF;
  SELECT round(sum(precio * cantidad), 2), round(sum(descuento), 2)
  INTO v_subtotal, v_descuento FROM pg_temp._interno_lineas;
  -- Mismo tope que el cobro del POS: 10 % del ticket, salvo quien tiene `sales.discount_unlimited`.
  IF v_descuento > round(v_subtotal * 10 / 100, 2) AND NOT public.authorize('sales.discount_unlimited') THEN
    RAISE EXCEPTION 'El descuento supera el máximo permitido (10 por ciento del ticket)';
  END IF;
  v_total := v_subtotal - v_descuento;

  SELECT * INTO v_estado FROM public.pedido_estados
  WHERE tenant_id = p_tenant AND base = 'confirmado' AND es_sistema AND activo ORDER BY orden LIMIT 1;

  SELECT coalesce(max(folio), 0) + 1 INTO v_folio FROM public.pedidos_catalogo WHERE tenant_id = p_tenant;
  FOR i IN 1..5 LOOP
    EXIT WHEN v_pedido_id IS NOT NULL;
    BEGIN
      INSERT INTO public.pedidos_catalogo (
        tenant_id, folio, codigo_seguimiento, cliente_nombre, cliente_telefono, entrega, direccion, nota,
        total, estado, estado_id, estado_nombre, estado_color, origen, mensaje_cliente, nota_interna, actualizado_por,
        tarjeta_lealtad_id, lealtad_canjear, lealtad_canjear_puntos, lealtad_prestada, lealtad_usar_cupon
      ) VALUES (
        p_tenant, v_folio, public._codigo_tarjeta_lealtad(), v_nombre, v_telefono, p_entrega, v_direccion,
        NULLIF(btrim(coalesce(p_mensaje_cliente, '')), ''), v_total, 'confirmado', v_estado.id,
        coalesce(v_estado.nombre, 'Confirmado'), coalesce(v_estado.color, '#0D9488'), 'pos',
        NULLIF(btrim(coalesce(p_mensaje_cliente, '')), ''), NULLIF(btrim(coalesce(p_nota_interna, '')), ''), auth.uid(),
        (v_lealtad ->> 'tarjeta_id')::uuid,
        coalesce((v_lealtad ->> 'canjear')::boolean, false),
        coalesce((v_lealtad ->> 'canjear_puntos')::integer, 0),
        coalesce((v_lealtad ->> 'prestada')::boolean, false),
        coalesce((v_lealtad ->> 'usar_cupon')::boolean, false)
      ) RETURNING id, codigo_seguimiento INTO v_pedido_id, v_codigo;
    EXCEPTION WHEN unique_violation THEN
      v_pedido_id := NULL;
    END;
  END LOOP;
  IF v_pedido_id IS NULL THEN
    RAISE EXCEPTION 'No se pudo guardar el pedido, intenta de nuevo';
  END IF;

  INSERT INTO public.pedido_items (pedido_id, tenant_id, producto_id, variante_id, nombre, variante, unidad, cantidad, precio_unitario, descuento)
  SELECT v_pedido_id, p_tenant, producto_id, variante_id, nombre, variante, unidad, cantidad, precio, descuento FROM pg_temp._interno_lineas;
  PERFORM public._pedido_evento(v_pedido_id, p_tenant, 'confirmado', coalesce(v_estado.nombre, 'Confirmado'),
    coalesce(v_estado.color, '#0D9488'), 'estado', 'Creado en el punto de venta');
  RETURN jsonb_build_object('id', v_pedido_id, 'folio', v_folio, 'codigo_seguimiento', v_codigo, 'total', v_total);
END;
$$;
REVOKE ALL ON FUNCTION public.crear_pedido_interno(uuid, text, text, text, text, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crear_pedido_interno(uuid, text, text, text, text, text, text, jsonb, jsonb) TO authenticated, service_role;

-- 4. Editar productos de un pedido (con descuento y lealtad) --------------------
DROP FUNCTION IF EXISTS public.editar_pedido(uuid, jsonb);
CREATE OR REPLACE FUNCTION public.editar_pedido(p_id uuid, p_items jsonb, p_lealtad jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pedido public.pedidos_catalogo%ROWTYPE;
  v_total numeric(12,2);
  v_subtotal numeric(12,2);
  v_descuento numeric(12,2);
  v_n integer;
  v_lealtad jsonb;
BEGIN
  v_pedido := public._pedido_para_gestionar(p_id);
  IF v_pedido.pagado OR v_pedido.venta_id IS NOT NULL THEN
    RAISE EXCEPTION 'Este pedido ya está pagado: no se puede editar';
  END IF;
  IF v_pedido.estado IN ('entregado', 'cancelado') THEN
    RAISE EXCEPTION 'Este pedido ya no se puede editar';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'El pedido debe tener de 1 a 50 productos';
  END IF;
  v_lealtad := public._pedido_lealtad_normalizar(v_pedido.tenant_id, p_lealtad);

  DROP TABLE IF EXISTS pg_temp._edicion_lineas;
  CREATE TEMP TABLE _edicion_lineas (
    producto_id uuid NOT NULL, variante_id uuid, cantidad numeric(10,3) NOT NULL,
    descuento numeric(12,2) NOT NULL DEFAULT 0,
    nombre text, variante text, unidad text, precio numeric(12,2)
  ) ON COMMIT DROP;
  INSERT INTO pg_temp._edicion_lineas (producto_id, variante_id, cantidad, descuento)
  SELECT (e->>'producto_id')::uuid, NULLIF(e->>'variante_id', '')::uuid,
         round(sum((e->>'cantidad')::numeric), 3),
         round(sum(coalesce(NULLIF(e->>'descuento', '')::numeric, 0)), 2)
  FROM jsonb_array_elements(p_items) e GROUP BY 1, 2;
  IF EXISTS (SELECT 1 FROM pg_temp._edicion_lineas WHERE cantidad <= 0 OR cantidad > 9999 OR descuento < 0) THEN
    RAISE EXCEPTION 'Revisa las cantidades';
  END IF;

  -- Precios y nombres de la base, con el mismo catálogo que vio el cliente.
  UPDATE pg_temp._edicion_lineas l
  SET nombre = r.nombre, variante = r.etiqueta, unidad = r.unidad, precio = r.precio
  FROM (
    SELECT l2.producto_id, l2.variante_id, cp.nombre, vv.v ->> 'etiqueta' AS etiqueta,
           coalesce(vv.v ->> 'unidad_medida', cp.unidad_medida) AS unidad,
           CASE WHEN l2.variante_id IS NOT NULL THEN (vv.v ->> 'precio')::numeric
                ELSE coalesce(cp.precio_especial, cp.precio_min) END AS precio
    FROM pg_temp._edicion_lineas l2
    JOIN public._catalogo_productos(v_pedido.tenant_id) cp ON cp.id = l2.producto_id
    LEFT JOIN LATERAL (
      SELECT x AS v FROM jsonb_array_elements(cp.variantes) x
      WHERE l2.variante_id IS NOT NULL AND (x ->> 'id')::uuid = l2.variante_id LIMIT 1
    ) vv ON true
    WHERE ((jsonb_array_length(cp.variantes) > 0 AND l2.variante_id IS NOT NULL AND vv.v IS NOT NULL)
           OR (jsonb_array_length(cp.variantes) = 0 AND l2.variante_id IS NULL))
  ) r
  WHERE l.producto_id = r.producto_id AND l.variante_id IS NOT DISTINCT FROM r.variante_id;

  SELECT count(*) INTO v_n FROM pg_temp._edicion_lineas WHERE precio IS NOT NULL;
  IF v_n <> (SELECT count(*) FROM pg_temp._edicion_lineas) THEN
    RAISE EXCEPTION 'Hay productos que ya no están disponibles';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_temp._edicion_lineas WHERE descuento > round(precio * cantidad, 2)) THEN
    RAISE EXCEPTION 'El descuento no puede ser mayor que el precio del renglón';
  END IF;
  SELECT round(sum(precio * cantidad), 2), round(sum(descuento), 2)
  INTO v_subtotal, v_descuento FROM pg_temp._edicion_lineas;
  IF v_descuento > round(v_subtotal * 10 / 100, 2) AND NOT public.authorize('sales.discount_unlimited') THEN
    RAISE EXCEPTION 'El descuento supera el máximo permitido (10 por ciento del ticket)';
  END IF;
  v_total := v_subtotal - v_descuento;

  DELETE FROM public.pedido_items WHERE pedido_id = p_id;
  INSERT INTO public.pedido_items (pedido_id, tenant_id, producto_id, variante_id, nombre, variante, unidad, cantidad, precio_unitario, descuento)
  SELECT p_id, v_pedido.tenant_id, producto_id, variante_id, nombre, variante, unidad, cantidad, precio, descuento FROM pg_temp._edicion_lineas;
  UPDATE public.pedidos_catalogo
  SET total = v_total, actualizado_en = now(), actualizado_por = auth.uid(),
      tarjeta_lealtad_id = (v_lealtad ->> 'tarjeta_id')::uuid,
      lealtad_canjear = coalesce((v_lealtad ->> 'canjear')::boolean, false),
      lealtad_canjear_puntos = coalesce((v_lealtad ->> 'canjear_puntos')::integer, 0),
      lealtad_prestada = coalesce((v_lealtad ->> 'prestada')::boolean, false),
      lealtad_usar_cupon = coalesce((v_lealtad ->> 'usar_cupon')::boolean, false)
  WHERE id = p_id;
  PERFORM public._pedido_evento(p_id, v_pedido.tenant_id, v_pedido.estado, 'Pedido editado', '#64748B', 'edicion',
    'Total: ' || v_total::text);
  RETURN jsonb_build_object('id', p_id, 'total', v_total);
END;
$$;
REVOKE ALL ON FUNCTION public.editar_pedido(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.editar_pedido(uuid, jsonb, jsonb) TO authenticated, service_role;

-- 5. Cobrar el pedido: con descuento de renglón; con tarjeta Armada, `complete_sale_dinamicas` ----
CREATE OR REPLACE FUNCTION public.registrar_pago_pedido(
  p_id uuid,
  p_metodo_pago public.metodo_pago,
  p_acepta_diferencia boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pedido public.pedidos_catalogo%ROWTYPE;
  v_items jsonb;
  v_cliente_id uuid;
  v_digitos text;
  v_venta jsonb;
  v_venta_id uuid;
  v_tope numeric;
BEGIN
  v_pedido := public._pedido_para_gestionar(p_id);
  IF NOT public.authorize('sales.create') THEN
    RAISE EXCEPTION 'No tienes permiso para registrar ventas';
  END IF;
  IF coalesce(public.acceso_tenant(v_pedido.tenant_id), 'solo_lectura') = 'solo_lectura' THEN
    RAISE EXCEPTION 'Tu cuenta esta en solo lectura. Reactiva tu plan para cobrar pedidos.';
  END IF;

  -- Doble clic o reintento: el pedido ya tiene venta, no se crea otra.
  IF v_pedido.venta_id IS NOT NULL THEN
    RETURN jsonb_build_object('id', p_id, 'venta_id', v_pedido.venta_id, 'ya_pagado', true);
  END IF;
  IF v_pedido.estado IN ('nuevo', 'cancelado') THEN
    RAISE EXCEPTION 'Primero acepta el pedido';
  END IF;
  IF p_metodo_pago NOT IN ('EFECTIVO', 'TARJETA', 'TRANSFERENCIA') THEN
    RAISE EXCEPTION 'Elige efectivo, tarjeta o transferencia';
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
    'productId', producto_id, 'varianteId', variante_id, 'cantidad', cantidad, 'descuento', descuento))
  INTO v_items FROM public.pedido_items WHERE pedido_id = p_id;
  IF v_items IS NULL OR EXISTS (SELECT 1 FROM public.pedido_items WHERE pedido_id = p_id AND producto_id IS NULL) THEN
    RAISE EXCEPTION 'Un producto del pedido ya no existe en tu catalogo';
  END IF;

  IF v_pedido.cliente_telefono IS NOT NULL THEN
    v_digitos := right(regexp_replace(v_pedido.cliente_telefono, '\D', '', 'g'), 10);
    SELECT c.id INTO v_cliente_id FROM public.clientes c
    WHERE c.tenant_id = v_pedido.tenant_id
      AND right(regexp_replace(coalesce(c.telefono, ''), '\D', '', 'g'), 10) = v_digitos
    ORDER BY c.creado_en LIMIT 1;
    IF v_cliente_id IS NULL THEN
      INSERT INTO public.clientes (tenant_id, nombre, telefono, direccion)
      VALUES (v_pedido.tenant_id, v_pedido.cliente_nombre, v_pedido.cliente_telefono, v_pedido.direccion)
      RETURNING id INTO v_cliente_id;
    END IF;
  END IF;

  IF v_pedido.tarjeta_lealtad_id IS NOT NULL THEN
    -- Armada con tarjeta: el mismo cobro de siempre (nivel, puntos, cupón, sello), recalculado aquí.
    -- Con tarjeta prestada la venta no lleva cliente (no suma a su gasto), igual que en el POS.
    IF NOT v_pedido.lealtad_prestada AND v_cliente_id IS NULL THEN
      SELECT tl.cliente_id INTO v_cliente_id FROM public.tarjetas_lealtad tl WHERE tl.id = v_pedido.tarjeta_lealtad_id;
    END IF;
    v_venta := public.complete_sale_dinamicas(
      p_tenant_id => v_pedido.tenant_id,
      p_usuario_id => v_uid,
      p_cliente_id => CASE WHEN v_pedido.lealtad_prestada THEN NULL ELSE v_cliente_id END,
      p_metodo_pago => p_metodo_pago,
      p_items => v_items,
      p_include_iva => false,
      p_notas => 'Pedido #' || v_pedido.folio || CASE WHEN v_pedido.origen = 'pos' THEN ' del punto de venta' ELSE ' del catalogo en linea' END,
      p_idempotency_key => v_pedido.id,
      p_origen => 'online',
      p_tarjeta_id => v_pedido.tarjeta_lealtad_id,
      p_canjear => v_pedido.lealtad_canjear,
      p_canjear_puntos => v_pedido.lealtad_canjear_puntos,
      p_prestada => v_pedido.lealtad_prestada,
      p_usar_cupon => v_pedido.lealtad_usar_cupon
    );
    v_venta_id := (v_venta ->> 'id')::uuid;
    -- La lealtad solo BAJA el total: se avisa si la venta sale más cara que lo que se guardó.
    IF NOT p_acepta_diferencia AND (v_venta ->> 'total')::numeric > v_pedido.total + 0.01 THEN
      RAISE EXCEPTION 'diferencia_de_precio:%:%', v_pedido.total, (v_venta ->> 'total')::numeric
        USING ERRCODE = 'P0001';
    END IF;
  ELSE
    v_tope := CASE WHEN public.authorize('sales.discount_unlimited') THEN NULL ELSE 10 END;
    v_venta := public._crear_venta_desde_items(
      p_tenant_id => v_pedido.tenant_id,
      p_usuario_id => v_uid,
      p_cliente_id => v_cliente_id,
      p_metodo_pago => p_metodo_pago,
      p_items => v_items,
      p_include_iva => false,
      p_notas => 'Pedido #' || v_pedido.folio || CASE WHEN v_pedido.origen = 'pos' THEN ' del punto de venta' ELSE ' del catalogo en linea' END,
      p_idempotency_key => v_pedido.id,
      p_tope_descuento_pct => v_tope
    );
    v_venta_id := (v_venta ->> 'id')::uuid;
    IF NOT p_acepta_diferencia AND abs((v_venta ->> 'total')::numeric - v_pedido.total) > 0.01 THEN
      RAISE EXCEPTION 'diferencia_de_precio:%:%', v_pedido.total, (v_venta ->> 'total')::numeric
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.pedidos_catalogo
  SET pagado = true, pagado_en = now(), metodo_pago = p_metodo_pago, venta_id = v_venta_id,
      sucursal_id = coalesce(sucursal_id, (v_venta ->> 'sucursal_id')::uuid),
      cliente_id = coalesce(cliente_id, v_cliente_id), actualizado_en = now(), actualizado_por = v_uid
  WHERE id = p_id;
  PERFORM public._pedido_evento(p_id, v_pedido.tenant_id, v_pedido.estado, 'Pagado', '#16A34A', 'pago',
    CASE p_metodo_pago WHEN 'EFECTIVO' THEN 'Efectivo' WHEN 'TARJETA' THEN 'Tarjeta' ELSE 'Transferencia' END);

  RETURN jsonb_build_object('id', p_id, 'venta_id', v_venta_id, 'total', (v_venta ->> 'total')::numeric);
END;
$$;
REVOKE ALL ON FUNCTION public.registrar_pago_pedido(uuid, public.metodo_pago, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_pago_pedido(uuid, public.metodo_pago, boolean) TO authenticated, service_role;
