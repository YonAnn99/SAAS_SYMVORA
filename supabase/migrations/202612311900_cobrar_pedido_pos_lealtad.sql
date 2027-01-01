-- «Marcar pagado» de un pedido se cobra en el POS también cuando trae tarjeta de lealtad (plan Armada).
-- Antes `cobrar_pedido_pos` rechazaba esos pedidos («cóbralo desde Pedidos») y la pantalla de Pedidos los cobraba con
-- un solo método por `registrar_pago_pedido`. Ahora, si el pedido trae tarjeta, la venta va por `complete_sale_dinamicas`
-- con el contexto GUARDADO en el pedido (tarjeta, canje de sellos, puntos, prestada, cupón), igual que
-- `registrar_pago_pedido`, pero con lo que elige el cajero en el POS (método, pagos divididos, caja, lista, total).
-- Aditivo: `CREATE OR REPLACE` con LA MISMA firma (sin overload) y mismos permisos. Sin tarjeta, nada cambia.
CREATE OR REPLACE FUNCTION public.cobrar_pedido_pos(p_pedido_id uuid, p_tenant_id uuid, p_usuario_id uuid, p_cliente_id uuid, p_metodo_pago metodo_pago, p_items jsonb, p_include_iva boolean, p_notas text, p_monto_recibido numeric, p_idempotency_key uuid, p_caja_id uuid, p_total_cobrado numeric, p_lista_precio_id uuid, p_pagos jsonb, p_plazo_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_cliente_tarjeta uuid;
BEGIN
  IF v_uid IS NULL OR v_uid <> p_usuario_id THEN RAISE EXCEPTION 'No autorizado'; END IF;
  PERFORM public._pedido_para_gestionar(p_pedido_id);
  SELECT * INTO v_pedido FROM public.pedidos_catalogo WHERE id = p_pedido_id FOR UPDATE;
  IF v_pedido.tenant_id <> p_tenant_id THEN RAISE EXCEPTION 'Pedido no encontrado'; END IF;
  IF NOT public.authorize('sales.create') THEN RAISE EXCEPTION 'No tienes permiso para registrar ventas'; END IF;
  IF coalesce(public.acceso_tenant(v_pedido.tenant_id), 'solo_lectura') = 'solo_lectura' THEN
    RAISE EXCEPTION 'Tu cuenta esta en solo lectura. Reactiva tu plan para cobrar pedidos.';
  END IF;
  IF v_pedido.venta_id IS NOT NULL THEN
    RETURN jsonb_build_object('id', v_pedido.venta_id, 'pedido_id', p_pedido_id, 'ya_pagado', true);
  END IF;
  IF v_pedido.estado IN ('nuevo', 'cancelado') THEN RAISE EXCEPTION 'Primero acepta el pedido'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La venta debe incluir al menos un producto';
  END IF;
  IF p_pagos IS NOT NULL AND jsonb_typeof(p_pagos) = 'array' AND jsonb_array_length(p_pagos) > 0 THEN
    FOR v_pago IN SELECT e FROM jsonb_array_elements(p_pagos) AS e LOOP
      IF v_pago ->> 'metodo_pago' = 'CREDITO' THEN v_hay_credito := true; END IF;
    END LOOP;
  ELSE
    IF p_metodo_pago IS NULL THEN RAISE EXCEPTION 'Elige cómo va a pagar'; END IF;
    v_hay_credito := p_metodo_pago = 'CREDITO';
  END IF;
  IF v_hay_credito THEN
    IF p_cliente_id IS NULL AND v_pedido.tarjeta_lealtad_id IS NULL THEN
      RAISE EXCEPTION 'El fiado necesita un cliente: elige uno antes de cobrar';
    END IF;
    IF p_plazo_id IS NOT NULL AND btrim(p_plazo_id) <> '' THEN
      SELECT e INTO v_plazo
      FROM public.tenant_settings ts
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(ts.configuracion_json #> '{pos_config,pagos_diferidos}') = 'array'
             THEN ts.configuracion_json #> '{pos_config,pagos_diferidos}' ELSE '[]'::jsonb END
      ) AS e
      WHERE ts.tenant_id = v_pedido.tenant_id AND e ->> 'id' = p_plazo_id
      LIMIT 1;
      IF v_plazo IS NULL THEN RAISE EXCEPTION 'Ese plazo ya no existe en tu configuración de pagos diferidos'; END IF;
      v_plazo_nombre := v_plazo ->> 'nombre';
      v_plazo_dias := (v_plazo ->> 'dias')::integer;
      v_vence := public._hoy_mx() + v_plazo_dias;
    END IF;
  END IF;
  PERFORM public._liberar_reserva_pedido(p_pedido_id);

  IF v_pedido.tarjeta_lealtad_id IS NOT NULL THEN
    -- Con tarjeta la venta es del dueño de la tarjeta (con tarjeta prestada, sin cliente: no suma a su gasto),
    -- igual que `registrar_pago_pedido`. El contexto (canje, puntos, cupón) es el que se guardó en el pedido.
    IF NOT v_pedido.lealtad_prestada THEN
      SELECT tl.cliente_id INTO v_cliente_tarjeta FROM public.tarjetas_lealtad tl WHERE tl.id = v_pedido.tarjeta_lealtad_id;
    END IF;
    v_venta := public.complete_sale_dinamicas(
      p_tenant_id => p_tenant_id,
      p_usuario_id => v_uid,
      p_cliente_id => v_cliente_tarjeta,
      p_metodo_pago => p_metodo_pago,
      p_items => p_items,
      p_include_iva => p_include_iva,
      p_notas => p_notas,
      p_monto_recibido => p_monto_recibido,
      p_idempotency_key => p_idempotency_key,
      p_caja_id => p_caja_id,
      p_total_cobrado => p_total_cobrado,
      p_origen => 'online',
      p_lista_precio_id => p_lista_precio_id,
      p_tarjeta_id => v_pedido.tarjeta_lealtad_id,
      p_canjear => v_pedido.lealtad_canjear,
      p_canjear_puntos => v_pedido.lealtad_canjear_puntos,
      p_prestada => v_pedido.lealtad_prestada,
      p_usar_cupon => v_pedido.lealtad_usar_cupon,
      p_pagos => CASE WHEN jsonb_typeof(p_pagos) = 'array' AND jsonb_array_length(p_pagos) > 0 THEN p_pagos ELSE NULL END
    );
  ELSE
    v_tope := CASE WHEN public.authorize('sales.discount_unlimited') THEN NULL ELSE 10 END;
    v_venta := public._crear_venta_desde_items(
      p_tenant_id, v_uid, p_cliente_id, p_metodo_pago, p_items,
      p_include_iva, p_notas, p_monto_recibido,
      p_idempotency_key, NULL, p_caja_id, p_total_cobrado,
      false, 'online', p_lista_precio_id, v_tope,
      CASE WHEN jsonb_typeof(p_pagos) = 'array' AND jsonb_array_length(p_pagos) > 0 THEN p_pagos ELSE NULL END
    );
  END IF;
  v_venta_id := (v_venta ->> 'id')::uuid;
  UPDATE public.pedidos_catalogo
  SET pagado = true, pagado_en = now(), metodo_pago = p_metodo_pago, venta_id = v_venta_id,
      sucursal_id = coalesce(sucursal_id, (v_venta ->> 'sucursal_id')::uuid),
      cliente_id = coalesce(cliente_id, p_cliente_id, v_cliente_tarjeta),
      diferido_id = CASE WHEN v_plazo_nombre IS NOT NULL THEN p_plazo_id END,
      diferido_nombre = v_plazo_nombre, diferido_dias = v_plazo_dias, diferido_vence_en = v_vence,
      actualizado_en = now(), actualizado_por = v_uid
  WHERE id = p_pedido_id;
  v_nota := 'Cobrado en el punto de venta'
    || CASE WHEN v_plazo_nombre IS NOT NULL THEN ' · Diferido: ' || v_plazo_nombre || ' · vence ' || to_char(v_vence, 'DD/MM/YYYY') ELSE '' END;
  PERFORM public._pedido_evento(p_pedido_id, v_pedido.tenant_id, v_pedido.estado, 'Pagado', '#16A34A', 'pago', v_nota);
  RETURN v_venta || jsonb_build_object('pedido_id', p_pedido_id);
END;
$function$;
