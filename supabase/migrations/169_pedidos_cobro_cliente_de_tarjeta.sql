-- ---------------------------------------------------------------------------
-- 169. Cobro de pedido con tarjeta de lealtad: la venta es del dueño de la tarjeta
-- ---------------------------------------------------------------------------
-- La 168 buscaba primero el cliente por el teléfono del pedido. Si ese teléfono ya era de otro
-- cliente del negocio, `complete_sale_dinamicas` rechazaba la venta («La tarjeta de lealtad es de
-- otro cliente»). Ahora, con tarjeta (no prestada) el cliente sale de la tarjeta; sin tarjeta, el
-- comportamiento es el de siempre (teléfono → cliente, o alta de cliente nuevo).
-- Aditiva: solo cambia el cuerpo (CREATE OR REPLACE), misma firma y permisos.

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

  IF v_pedido.tarjeta_lealtad_id IS NOT NULL THEN
    -- Con tarjeta de Armada la venta es del dueño de la tarjeta (no del teléfono del pedido).
    -- Con tarjeta prestada no lleva cliente: no suma a su gasto, igual que en el POS.
    IF NOT v_pedido.lealtad_prestada THEN
      SELECT tl.cliente_id INTO v_cliente_id FROM public.tarjetas_lealtad tl WHERE tl.id = v_pedido.tarjeta_lealtad_id;
    END IF;
    v_venta := public.complete_sale_dinamicas(
      p_tenant_id => v_pedido.tenant_id,
      p_usuario_id => v_uid,
      p_cliente_id => v_cliente_id,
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
    -- La lealtad solo BAJA el total: se avisa si la venta sale más cara que lo guardado.
    IF NOT p_acepta_diferencia AND (v_venta ->> 'total')::numeric > v_pedido.total + 0.01 THEN
      RAISE EXCEPTION 'diferencia_de_precio:%:%', v_pedido.total, (v_venta ->> 'total')::numeric
        USING ERRCODE = 'P0001';
    END IF;
  ELSE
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
