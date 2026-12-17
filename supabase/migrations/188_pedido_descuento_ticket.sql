-- ---------------------------------------------------------------------------
-- 188. Pedidos: distinguir el descuento de PRODUCTO del descuento de TODO EL TICKET.
-- ---------------------------------------------------------------------------
-- Antes el descuento del ticket se repartía entre los renglones y se guardaba como si fuera
-- de cada producto (pedido #24: dos productos con −$53 por un 10 % global). Ahora:
--   * pedido_items.descuento          = descuento TOTAL del renglón (lo que usan el cobro y el tope). Sin cambio.
--   * pedido_items.descuento_ticket   = la parte de ese descuento que vino del ticket.
--   * pedidos_catalogo.descuento_ticket_tipo / _valor = el descuento del ticket tal como se capturó
--     (para etiquetarlo y volver a cargarlo al POS).
-- Compatible: los pedidos viejos quedan con descuento_ticket = 0 y el ticket NULL (se ven como antes).
-- Una pestaña vieja que no manda las claves nuevas sigue funcionando: todo cae como descuento propio.
-- No toca cobro, ventas ni `_crear_venta_desde_items`.

ALTER TABLE public.pedido_items
  ADD COLUMN IF NOT EXISTS descuento_ticket numeric(12,2) NOT NULL DEFAULT 0;

ALTER TABLE public.pedido_items DROP CONSTRAINT IF EXISTS pedido_items_descuento_ticket_rango;
ALTER TABLE public.pedido_items ADD CONSTRAINT pedido_items_descuento_ticket_rango
  CHECK (descuento_ticket >= 0 AND descuento_ticket <= descuento);

ALTER TABLE public.pedidos_catalogo
  ADD COLUMN IF NOT EXISTS descuento_ticket_tipo text,
  ADD COLUMN IF NOT EXISTS descuento_ticket_valor numeric(12,2);

ALTER TABLE public.pedidos_catalogo DROP CONSTRAINT IF EXISTS pedidos_catalogo_descuento_ticket_tipo_check;
ALTER TABLE public.pedidos_catalogo ADD CONSTRAINT pedidos_catalogo_descuento_ticket_tipo_check
  CHECK (descuento_ticket_tipo IS NULL OR descuento_ticket_tipo IN ('porcentaje', 'monto'));

-- Las dos RPC cambian de firma (dos parámetros nuevos con DEFAULT NULL): DROP de la firma vieja,
-- CREATE de la nueva y reaplicar los GRANT. Así no queda un overload que PostgREST no sepa elegir.
DROP FUNCTION IF EXISTS public.crear_pedido_interno(uuid, text, text, text, text, text, text, jsonb, jsonb);
DROP FUNCTION IF EXISTS public.editar_pedido(uuid, jsonb, jsonb);

CREATE FUNCTION public.crear_pedido_interno(
  p_tenant uuid, p_cliente_nombre text, p_telefono text, p_entrega text, p_direccion text,
  p_mensaje_cliente text, p_nota_interna text, p_items jsonb, p_lealtad jsonb DEFAULT NULL::jsonb,
  p_descuento_ticket_tipo text DEFAULT NULL, p_descuento_ticket_valor numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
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
  IF p_descuento_ticket_tipo IS NOT NULL AND p_descuento_ticket_tipo NOT IN ('porcentaje', 'monto') THEN
    RAISE EXCEPTION 'Tipo de descuento del ticket no válido';
  END IF;
  v_lealtad := public._pedido_lealtad_normalizar(p_tenant, p_lealtad);

  DROP TABLE IF EXISTS pg_temp._interno_lineas;
  CREATE TEMP TABLE _interno_lineas (
    producto_id uuid NOT NULL, variante_id uuid, cantidad numeric(10,3) NOT NULL,
    descuento numeric(12,2) NOT NULL DEFAULT 0,
    descuento_ticket numeric(12,2) NOT NULL DEFAULT 0,
    nombre text, variante text, unidad text, precio numeric(12,2)
  ) ON COMMIT DROP;
  INSERT INTO pg_temp._interno_lineas (producto_id, variante_id, cantidad, descuento, descuento_ticket)
  SELECT (e->>'producto_id')::uuid, NULLIF(e->>'variante_id', '')::uuid,
         round(sum((e->>'cantidad')::numeric), 3),
         round(sum(coalesce(NULLIF(e->>'descuento', '')::numeric, 0)), 2),
         round(sum(coalesce(NULLIF(e->>'descuento_ticket', '')::numeric, 0)), 2)
  FROM jsonb_array_elements(p_items) e GROUP BY 1, 2;
  IF EXISTS (SELECT 1 FROM pg_temp._interno_lineas WHERE cantidad <= 0 OR cantidad > 9999 OR descuento < 0) THEN
    RAISE EXCEPTION 'Revisa las cantidades';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_temp._interno_lineas WHERE descuento_ticket < 0 OR descuento_ticket > descuento) THEN
    RAISE EXCEPTION 'El descuento del ticket no cuadra con los renglones';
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
        tarjeta_lealtad_id, lealtad_canjear, lealtad_canjear_puntos, lealtad_prestada, lealtad_usar_cupon,
        descuento_ticket_tipo, descuento_ticket_valor
      ) VALUES (
        p_tenant, v_folio, public._codigo_tarjeta_lealtad(), v_nombre, v_telefono, p_entrega, v_direccion,
        NULLIF(btrim(coalesce(p_mensaje_cliente, '')), ''), v_total, 'confirmado', v_estado.id,
        coalesce(v_estado.nombre, 'Confirmado'), coalesce(v_estado.color, '#0D9488'), 'pos',
        NULLIF(btrim(coalesce(p_mensaje_cliente, '')), ''), NULLIF(btrim(coalesce(p_nota_interna, '')), ''), auth.uid(),
        (v_lealtad ->> 'tarjeta_id')::uuid,
        coalesce((v_lealtad ->> 'canjear')::boolean, false),
        coalesce((v_lealtad ->> 'canjear_puntos')::integer, 0),
        coalesce((v_lealtad ->> 'prestada')::boolean, false),
        coalesce((v_lealtad ->> 'usar_cupon')::boolean, false),
        p_descuento_ticket_tipo, p_descuento_ticket_valor
      ) RETURNING id, codigo_seguimiento INTO v_pedido_id, v_codigo;
    EXCEPTION WHEN unique_violation THEN
      v_pedido_id := NULL;
    END;
  END LOOP;
  IF v_pedido_id IS NULL THEN
    RAISE EXCEPTION 'No se pudo guardar el pedido, intenta de nuevo';
  END IF;

  INSERT INTO public.pedido_items (pedido_id, tenant_id, producto_id, variante_id, nombre, variante, unidad, cantidad, precio_unitario, descuento, descuento_ticket)
  SELECT v_pedido_id, p_tenant, producto_id, variante_id, nombre, variante, unidad, cantidad, precio, descuento, descuento_ticket FROM pg_temp._interno_lineas;
  PERFORM public._pedido_evento(v_pedido_id, p_tenant, 'confirmado', coalesce(v_estado.nombre, 'Confirmado'),
    coalesce(v_estado.color, '#0D9488'), 'estado', 'Creado en el punto de venta');
  RETURN jsonb_build_object('id', v_pedido_id, 'folio', v_folio, 'codigo_seguimiento', v_codigo, 'total', v_total);
END;
$function$;

CREATE FUNCTION public.editar_pedido(
  p_id uuid, p_items jsonb, p_lealtad jsonb DEFAULT NULL::jsonb,
  p_descuento_ticket_tipo text DEFAULT NULL, p_descuento_ticket_valor numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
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
  IF p_descuento_ticket_tipo IS NOT NULL AND p_descuento_ticket_tipo NOT IN ('porcentaje', 'monto') THEN
    RAISE EXCEPTION 'Tipo de descuento del ticket no válido';
  END IF;
  v_lealtad := public._pedido_lealtad_normalizar(v_pedido.tenant_id, p_lealtad);

  DROP TABLE IF EXISTS pg_temp._edicion_lineas;
  CREATE TEMP TABLE _edicion_lineas (
    producto_id uuid NOT NULL, variante_id uuid, cantidad numeric(10,3) NOT NULL,
    descuento numeric(12,2) NOT NULL DEFAULT 0,
    descuento_ticket numeric(12,2) NOT NULL DEFAULT 0,
    nombre text, variante text, unidad text, precio numeric(12,2)
  ) ON COMMIT DROP;
  INSERT INTO pg_temp._edicion_lineas (producto_id, variante_id, cantidad, descuento, descuento_ticket)
  SELECT (e->>'producto_id')::uuid, NULLIF(e->>'variante_id', '')::uuid,
         round(sum((e->>'cantidad')::numeric), 3),
         round(sum(coalesce(NULLIF(e->>'descuento', '')::numeric, 0)), 2),
         round(sum(coalesce(NULLIF(e->>'descuento_ticket', '')::numeric, 0)), 2)
  FROM jsonb_array_elements(p_items) e GROUP BY 1, 2;
  IF EXISTS (SELECT 1 FROM pg_temp._edicion_lineas WHERE cantidad <= 0 OR cantidad > 9999 OR descuento < 0) THEN
    RAISE EXCEPTION 'Revisa las cantidades';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_temp._edicion_lineas WHERE descuento_ticket < 0 OR descuento_ticket > descuento) THEN
    RAISE EXCEPTION 'El descuento del ticket no cuadra con los renglones';
  END IF;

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
  INSERT INTO public.pedido_items (pedido_id, tenant_id, producto_id, variante_id, nombre, variante, unidad, cantidad, precio_unitario, descuento, descuento_ticket)
  SELECT p_id, v_pedido.tenant_id, producto_id, variante_id, nombre, variante, unidad, cantidad, precio, descuento, descuento_ticket FROM pg_temp._edicion_lineas;
  UPDATE public.pedidos_catalogo
  SET total = v_total, actualizado_en = now(), actualizado_por = auth.uid(),
      tarjeta_lealtad_id = (v_lealtad ->> 'tarjeta_id')::uuid,
      lealtad_canjear = coalesce((v_lealtad ->> 'canjear')::boolean, false),
      lealtad_canjear_puntos = coalesce((v_lealtad ->> 'canjear_puntos')::integer, 0),
      lealtad_prestada = coalesce((v_lealtad ->> 'prestada')::boolean, false),
      lealtad_usar_cupon = coalesce((v_lealtad ->> 'usar_cupon')::boolean, false),
      descuento_ticket_tipo = p_descuento_ticket_tipo,
      descuento_ticket_valor = p_descuento_ticket_valor
  WHERE id = p_id;
  PERFORM public._pedido_evento(p_id, v_pedido.tenant_id, v_pedido.estado, 'Pedido editado', '#64748B', 'edicion',
    'Total: ' || v_total::text);
  RETURN jsonb_build_object('id', p_id, 'total', v_total);
END;
$function$;

REVOKE ALL ON FUNCTION public.crear_pedido_interno(uuid, text, text, text, text, text, text, jsonb, jsonb, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crear_pedido_interno(uuid, text, text, text, text, text, text, jsonb, jsonb, text, numeric) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.editar_pedido(uuid, jsonb, jsonb, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.editar_pedido(uuid, jsonb, jsonb, text, numeric) TO authenticated, service_role;
