-- ---------------------------------------------------------------------------
-- 185. Cobrar un pedido desde el Punto de Venta (carrito del pedido + método, cliente y plazo del POS)
-- ---------------------------------------------------------------------------
-- Aditiva. Nueva función; las anteriores (`registrar_pago_pedido_v2`, `corregir_venta`, `complete_sale`) no cambian.
-- Modelada sobre `corregir_venta` (137): una sola transacción. Si algo falla, no queda venta sin pedido
-- enlazado, ni pedido marcado sin venta.
-- · Los renglones (`p_items`) vienen del carrito del POS: la venta la recalcula el servidor (precios, stock).
-- · Idempotente: si el pedido ya tiene venta, devuelve `ya_pagado` y no cobra de nuevo.
-- · Con tarjeta de lealtad NO aplica (ese pedido se cobra con el modal de Pedidos, `registrar_pago_pedido_v2`).

CREATE OR REPLACE FUNCTION public.cobrar_pedido_pos(
  p_pedido_id uuid,
  p_tenant_id uuid,
  p_usuario_id uuid,
  p_cliente_id uuid,
  p_metodo_pago public.metodo_pago,
  p_items jsonb,
  p_include_iva boolean,
  p_notas text,
  p_monto_recibido numeric,
  p_idempotency_key uuid,
  p_caja_id uuid,
  p_total_cobrado numeric,
  p_lista_precio_id uuid,
  p_pagos jsonb,
  p_plazo_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pedido public.pedidos_catalogo%ROWTYPE;
  v_hay_credito boolean := false;
  v_pago jsonb;
  v_plazo jsonb;
  v_plazo_nombre text;
  v_plazo_dias integer;
  v_vence date;
  v_tope numeric;
  v_venta jsonb;
  v_venta_id uuid;
  v_nota text;
BEGIN
  IF v_uid IS NULL OR v_uid <> p_usuario_id THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  -- Mismos permisos y candados que cualquier cobro del pedido.
  PERFORM public._pedido_para_gestionar(p_pedido_id);
  SELECT * INTO v_pedido FROM public.pedidos_catalogo WHERE id = p_pedido_id FOR UPDATE;
  IF v_pedido.tenant_id <> p_tenant_id THEN
    RAISE EXCEPTION 'Pedido no encontrado';
  END IF;
  IF NOT public.authorize('sales.create') THEN
    RAISE EXCEPTION 'No tienes permiso para registrar ventas';
  END IF;
  IF coalesce(public.acceso_tenant(v_pedido.tenant_id), 'solo_lectura') = 'solo_lectura' THEN
    RAISE EXCEPTION 'Tu cuenta esta en solo lectura. Reactiva tu plan para cobrar pedidos.';
  END IF;

  -- Idempotente: un reintento (doble clic, corte de red) devuelve la venta que ya existe.
  IF v_pedido.venta_id IS NOT NULL THEN
    RETURN jsonb_build_object('id', v_pedido.venta_id, 'pedido_id', p_pedido_id, 'ya_pagado', true);
  END IF;
  IF v_pedido.estado IN ('nuevo', 'cancelado') THEN
    RAISE EXCEPTION 'Primero acepta el pedido';
  END IF;
  IF v_pedido.tarjeta_lealtad_id IS NOT NULL THEN
    RAISE EXCEPTION 'Este pedido usa tarjeta de lealtad: cóbralo desde Pedidos';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La venta debe incluir al menos un producto';
  END IF;
  IF p_pagos IS NULL OR jsonb_typeof(p_pagos) <> 'array' OR jsonb_array_length(p_pagos) = 0 THEN
    RAISE EXCEPTION 'Elige cómo va a pagar';
  END IF;

  -- Crédito/fiado dentro del cobro: necesita cliente. El plazo es opcional, pero si viene debe existir.
  FOR v_pago IN SELECT e FROM jsonb_array_elements(p_pagos) AS e LOOP
    IF v_pago ->> 'metodo_pago' = 'CREDITO' THEN
      v_hay_credito := true;
    END IF;
  END LOOP;
  IF v_hay_credito THEN
    IF p_cliente_id IS NULL THEN
      RAISE EXCEPTION 'El fiado necesita un cliente: elige uno antes de cobrar';
    END IF;
    IF p_plazo_id IS NOT NULL AND btrim(p_plazo_id) <> '' THEN
      SELECT e INTO v_plazo
      FROM public.tenant_settings ts
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(ts.configuracion_json #> '{pos_config,pagos_diferidos}') = 'array'
             THEN ts.configuracion_json #> '{pos_config,pagos_diferidos}'
             ELSE '[]'::jsonb END
      ) AS e
      WHERE ts.tenant_id = v_pedido.tenant_id AND e ->> 'id' = p_plazo_id
      LIMIT 1;
      IF v_plazo IS NULL THEN
        RAISE EXCEPTION 'Ese plazo ya no existe en tu configuración de pagos diferidos';
      END IF;
      v_plazo_nombre := v_plazo ->> 'nombre';
      v_plazo_dias := (v_plazo ->> 'dias')::integer;
      v_vence := public._hoy_mx() + v_plazo_dias;
    END IF;
  END IF;

  v_tope := CASE WHEN public.authorize('sales.discount_unlimited') THEN NULL ELSE 10 END;
  -- Misma firma de llamada que `corregir_venta`: la venta sale por el motor de siempre (stock, lotes, caja).
  v_venta := public._crear_venta_desde_items(
    p_tenant_id, v_uid, p_cliente_id, p_metodo_pago, p_items,
    p_include_iva, p_notas, p_monto_recibido,
    p_idempotency_key, NULL, p_caja_id, p_total_cobrado,
    false, 'online', p_lista_precio_id,
    v_tope,
    p_pagos
  );
  v_venta_id := (v_venta ->> 'id')::uuid;

  UPDATE public.pedidos_catalogo
  SET pagado = true,
      pagado_en = now(),
      metodo_pago = p_metodo_pago,
      venta_id = v_venta_id,
      sucursal_id = coalesce(sucursal_id, (v_venta ->> 'sucursal_id')::uuid),
      cliente_id = coalesce(cliente_id, p_cliente_id),
      diferido_id = CASE WHEN v_plazo_nombre IS NOT NULL THEN p_plazo_id END,
      diferido_nombre = v_plazo_nombre,
      diferido_dias = v_plazo_dias,
      diferido_vence_en = v_vence,
      actualizado_en = now(),
      actualizado_por = v_uid
  WHERE id = p_pedido_id;

  v_nota := 'Cobrado en el punto de venta'
    || CASE WHEN v_plazo_nombre IS NOT NULL THEN ' · Diferido: ' || v_plazo_nombre || ' · vence ' || to_char(v_vence, 'DD/MM/YYYY') ELSE '' END;
  PERFORM public._pedido_evento(p_pedido_id, v_pedido.tenant_id, v_pedido.estado, 'Pagado', '#16A34A', 'pago', v_nota);

  RETURN v_venta || jsonb_build_object('pedido_id', p_pedido_id);
END;
$$;

REVOKE ALL ON FUNCTION public.cobrar_pedido_pos(uuid, uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, uuid, numeric, uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cobrar_pedido_pos(uuid, uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, uuid, numeric, uuid, jsonb, text) TO authenticated, service_role;
