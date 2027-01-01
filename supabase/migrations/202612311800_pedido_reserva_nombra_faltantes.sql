-- Confirmar un pedido: si falta stock, el error NOMBRA todos los productos que no alcanzan (antes salía el texto del
-- primer producto que fallaba en el ensayo de la venta).
-- Aditivo: función nueva `_faltantes_stock_pedido` (solo para otras funciones, sin acceso de la app) y un parche
-- idempotente a `aceptar_pedido` que la consulta ANTES del ensayo. No toca ventas ni la reserva.
-- Formato: Stock insuficiente: Nombre (quedan 0) | Otro · Rojo (quedan 2)   (máx. 5; empieza igual que antes)

CREATE OR REPLACE FUNCTION public._faltantes_stock_pedido(p_pedido uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_p public.pedidos_catalogo%ROWTYPE;
  v_suc uuid;
  v_falt text;
BEGIN
  SELECT * INTO v_p FROM public.pedidos_catalogo WHERE id = p_pedido;
  IF NOT FOUND THEN RETURN NULL; END IF;

  -- Misma sucursal que usa la reserva: la caja abierta de quien confirma; si no, la por defecto.
  SELECT c.sucursal_id INTO v_suc FROM public.cajas c
  WHERE c.tenant_id = v_p.tenant_id AND c.usuario_id = auth.uid() AND c.estado = 'ABIERTA'
  ORDER BY c.fecha_apertura DESC LIMIT 1;
  IF v_suc IS NULL THEN
    v_suc := public._sucursal_para_usuario(v_p.tenant_id, NULL);
  END IF;

  SELECT string_agg(f.txt, ' | ' ORDER BY f.ord) INTO v_falt FROM (
    SELECT left(pr.nombre, 60)
           || coalesce(' · ' || NULLIF(concat_ws(' · ', NULLIF(btrim(va.talla), ''), NULLIF(btrim(va.color), '')), ''), '')
           || ' (quedan ' || GREATEST(public.stock_disponible(v_suc, g.producto_id, g.variante_id, 0)
                                      - public._cantidad_vencida(v_suc, g.producto_id, g.variante_id), 0)::text || ')' AS txt,
           row_number() OVER (ORDER BY g.producto_id, g.variante_id NULLS FIRST) AS ord
    FROM (
      SELECT i.producto_id, i.variante_id, sum(i.cantidad) AS cant
      FROM public.pedido_items i
      JOIN public.productos p2 ON p2.id = i.producto_id
      WHERE i.pedido_id = p_pedido AND NOT coalesce(p2.es_servicio, false)
      GROUP BY i.producto_id, i.variante_id
    ) g
    JOIN public.productos pr ON pr.id = g.producto_id
    LEFT JOIN public.variantes_producto va ON va.id = g.variante_id
    WHERE public.stock_disponible(v_suc, g.producto_id, g.variante_id, 0)
          - public._cantidad_vencida(v_suc, g.producto_id, g.variante_id) < g.cant
    ORDER BY g.producto_id, g.variante_id NULLS FIRST LIMIT 5
  ) f;
  RETURN v_falt;
END;
$$;
REVOKE ALL ON FUNCTION public._faltantes_stock_pedido(uuid) FROM PUBLIC, anon, authenticated;

-- aceptar_pedido: antes del ensayo de la venta, nombrar TODOS los faltantes.
DO $m$
DECLARE
  v_firma regprocedure := 'public.aceptar_pedido(uuid)'::regprocedure;
  v_def text := pg_get_functiondef(v_firma);
  v_marca text := E'  SELECT jsonb_agg(jsonb_build_object(''productId'', producto_id';
  v_nuevo text :=
       E'  IF public._faltantes_stock_pedido(p_id) IS NOT NULL THEN\n'
    || E'    RAISE EXCEPTION ''Stock insuficiente: %'', public._faltantes_stock_pedido(p_id);\n'
    || E'  END IF;\n';
  v_n int := (length(v_def) - length(replace(v_def, v_marca, ''))) / length(v_marca);
BEGIN
  IF position('_faltantes_stock_pedido' in v_def) > 0 THEN RETURN; END IF; -- ya aplicado
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'aceptar_pedido: la marca aparece % veces (se esperaba 1)', v_n;
  END IF;
  EXECUTE replace(v_def, v_marca, v_nuevo || v_marca);
END;
$m$;
