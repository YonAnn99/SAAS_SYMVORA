-- ---------------------------------------------------------------------------
-- 181. Pedidos: cobro dividido y «Pagos diferidos» (plazos que configura el negocio)
-- ---------------------------------------------------------------------------
-- Aditiva. No cambia `registrar_pago_pedido` (169) ni su envoltorio (174): las pestañas
-- viejas siguen cobrando como antes. Lo nuevo es una función aparte.
--
-- · Columnas nuevas en `pedidos_catalogo` (todas NULL en pedidos viejos): el plazo
--   diferido que eligió el negocio (id, nombre, días y fecha de vencimiento).
-- · `registrar_pago_pedido_v2`: cobra con formas de pago MÚLTIPLES (`p_pagos`, el mismo
--   formato que el POS: EFECTIVO / TARJETA / TRANSFERENCIA / CREDITO). Un tramo CREDITO
--   es un pago diferido: exige cliente, un plazo que EXISTA en la configuración del
--   negocio (`configuracion_json.pos_config.pagos_diferidos`) y deja saldo por cobrar
--   en el cliente (lo hace el motor, igual que en el POS).
-- · Pedidos con tarjeta de lealtad (Armada) NO entran aquí: siguen por la 169.

ALTER TABLE public.pedidos_catalogo
  ADD COLUMN IF NOT EXISTS diferido_id text,
  ADD COLUMN IF NOT EXISTS diferido_nombre text,
  ADD COLUMN IF NOT EXISTS diferido_dias integer,
  ADD COLUMN IF NOT EXISTS diferido_vence_en date;

CREATE OR REPLACE FUNCTION public.registrar_pago_pedido_v2(
  p_id uuid,
  p_pagos jsonb,
  p_acepta_diferencia boolean DEFAULT false,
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
  v_items jsonb;
  v_cliente_id uuid;
  v_digitos text;
  v_pago jsonb;
  v_pm text;
  v_monto numeric;
  v_mayor numeric := -1;
  v_metodo public.metodo_pago;
  v_hay_credito boolean := false;
  v_plazo jsonb;
  v_plazo_nombre text;
  v_plazo_dias integer;
  v_vence date;
  v_venta jsonb;
  v_venta_id uuid;
  v_tope numeric;
  v_nota_evento text;
BEGIN
  v_pedido := public._pedido_para_gestionar(p_id);
  IF NOT public.authorize('sales.create') THEN
    RAISE EXCEPTION 'No tienes permiso para registrar ventas';
  END IF;
  IF coalesce(public.acceso_tenant(v_pedido.tenant_id), 'solo_lectura') = 'solo_lectura' THEN
    RAISE EXCEPTION 'Tu cuenta esta en solo lectura. Reactiva tu plan para cobrar pedidos.';
  END IF;

  -- Idempotente: un reintento devuelve la venta que ya existe.
  IF v_pedido.venta_id IS NOT NULL THEN
    RETURN jsonb_build_object('id', p_id, 'venta_id', v_pedido.venta_id, 'ya_pagado', true);
  END IF;
  IF v_pedido.estado IN ('nuevo', 'cancelado') THEN
    RAISE EXCEPTION 'Primero acepta el pedido';
  END IF;
  IF v_pedido.tarjeta_lealtad_id IS NOT NULL THEN
    RAISE EXCEPTION 'Este pedido usa tarjeta de lealtad: cóbralo con un solo método';
  END IF;
  IF p_pagos IS NULL OR jsonb_typeof(p_pagos) <> 'array' OR jsonb_array_length(p_pagos) = 0 THEN
    RAISE EXCEPTION 'Elige cómo va a pagar';
  END IF;

  -- Forma de pago dominante (la que guarda el pedido) y si hay un tramo diferido.
  FOR v_pago IN SELECT e FROM jsonb_array_elements(p_pagos) AS e LOOP
    v_pm := v_pago ->> 'metodo_pago';
    v_monto := coalesce((v_pago ->> 'monto')::numeric, 0);
    IF v_pm = 'CREDITO' THEN
      v_hay_credito := true;
    END IF;
    IF v_monto > v_mayor AND v_pm IN ('EFECTIVO', 'TARJETA', 'TRANSFERENCIA', 'CREDITO') THEN
      v_mayor := v_monto;
      v_metodo := v_pm::public.metodo_pago;
    END IF;
  END LOOP;
  IF v_metodo IS NULL THEN
    RAISE EXCEPTION 'Elige cómo va a pagar';
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
    'productId', producto_id, 'varianteId', variante_id, 'cantidad', cantidad, 'descuento', descuento))
  INTO v_items FROM public.pedido_items WHERE pedido_id = p_id;
  IF v_items IS NULL OR EXISTS (SELECT 1 FROM public.pedido_items WHERE pedido_id = p_id AND producto_id IS NULL) THEN
    RAISE EXCEPTION 'Un producto del pedido ya no existe en tu catalogo';
  END IF;

  -- Cliente: el del pedido, o el del teléfono (o uno nuevo), igual que la 169.
  v_cliente_id := v_pedido.cliente_id;
  IF v_cliente_id IS NULL AND v_pedido.cliente_telefono IS NOT NULL THEN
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

  -- Pago diferido: plazo válido de la configuración del negocio, y cliente obligatorio.
  IF v_hay_credito THEN
    IF v_cliente_id IS NULL THEN
      RAISE EXCEPTION 'El pago diferido necesita un cliente: el pedido no tiene teléfono';
    END IF;
    IF p_plazo_id IS NULL OR btrim(p_plazo_id) = '' THEN
      RAISE EXCEPTION 'Elige el plazo del pago diferido';
    END IF;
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

  v_tope := CASE WHEN public.authorize('sales.discount_unlimited') THEN NULL ELSE 10 END;
  v_venta := public._crear_venta_desde_items(
    p_tenant_id => v_pedido.tenant_id,
    p_usuario_id => v_uid,
    p_cliente_id => v_cliente_id,
    p_metodo_pago => v_metodo,
    p_items => v_items,
    p_include_iva => false,
    p_notas => 'Pedido #' || v_pedido.folio || CASE WHEN v_pedido.origen = 'pos' THEN ' del punto de venta' ELSE ' del catalogo en linea' END,
    p_idempotency_key => v_pedido.id,
    p_tope_descuento_pct => v_tope,
    p_pagos => p_pagos
  );
  v_venta_id := (v_venta ->> 'id')::uuid;

  IF NOT p_acepta_diferencia AND abs((v_venta ->> 'total')::numeric - v_pedido.total) > 0.01 THEN
    RAISE EXCEPTION 'diferencia_de_precio:%:%', v_pedido.total, (v_venta ->> 'total')::numeric
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.pedidos_catalogo
  SET pagado = true, pagado_en = now(), metodo_pago = v_metodo, venta_id = v_venta_id,
      sucursal_id = coalesce(sucursal_id, (v_venta ->> 'sucursal_id')::uuid),
      cliente_id = coalesce(cliente_id, v_cliente_id),
      diferido_id = CASE WHEN v_hay_credito THEN p_plazo_id END,
      diferido_nombre = CASE WHEN v_hay_credito THEN v_plazo_nombre END,
      diferido_dias = CASE WHEN v_hay_credito THEN v_plazo_dias END,
      diferido_vence_en = CASE WHEN v_hay_credito THEN v_vence END,
      actualizado_en = now(), actualizado_por = v_uid
  WHERE id = p_id;

  v_nota_evento := CASE
    WHEN v_hay_credito THEN 'Diferido: ' || v_plazo_nombre || ' · vence ' || to_char(v_vence, 'DD/MM/YYYY')
    ELSE CASE v_metodo WHEN 'EFECTIVO' THEN 'Efectivo' WHEN 'TARJETA' THEN 'Tarjeta' ELSE 'Transferencia' END
  END;
  PERFORM public._pedido_evento(p_id, v_pedido.tenant_id, v_pedido.estado, 'Pagado', '#16A34A', 'pago', v_nota_evento);

  RETURN jsonb_build_object(
    'id', p_id,
    'venta_id', v_venta_id,
    'total', (v_venta ->> 'total')::numeric,
    'vence_en', CASE WHEN v_hay_credito THEN v_vence END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_pago_pedido_v2(uuid, jsonb, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_pago_pedido_v2(uuid, jsonb, boolean, text) TO authenticated, service_role;
