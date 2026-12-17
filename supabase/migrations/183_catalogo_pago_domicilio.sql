-- ---------------------------------------------------------------------------
-- 183. Catálogo en línea: a domicilio solo se ofrece transferencia (la preferencia de pago de la 182)
-- ---------------------------------------------------------------------------
-- Aditiva: `CREATE OR REPLACE` con la MISMA firma de `crear_pedido_publico_v2` (sin overload ni cambio de permisos).
-- Si el pedido es a domicilio, el método preferido solo puede ser TRANSFERENCIA. Recoger no cambia.
-- La pantalla ya lo oculta; esta regla es la que manda.

CREATE OR REPLACE FUNCTION public.crear_pedido_publico_v2(
  p_slug text, p_nombre text, p_telefono text, p_entrega text, p_direccion text, p_nota text, p_items jsonb,
  p_pago text DEFAULT NULL, p_plazo_id text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_metodos text[];
  v_tenant uuid;
  v_plazo jsonb;
  v_res jsonb;
  v_pedido_id uuid;
BEGIN
  IF p_pago IS NULL THEN
    RETURN public.crear_pedido_publico(p_slug, p_nombre, p_telefono, p_entrega, p_direccion, p_nota, p_items);
  END IF;
  IF p_entrega = 'domicilio' AND p_pago <> 'TRANSFERENCIA' THEN
    RAISE EXCEPTION 'metodo_no_disponible_entrega' USING ERRCODE = 'P0001';
  END IF;
  SELECT c.metodos_pago, c.tenant_id INTO v_metodos, v_tenant FROM public.catalogos_en_linea c WHERE c.slug = p_slug;
  IF v_tenant IS NULL OR v_metodos IS NULL OR NOT (p_pago = ANY (v_metodos)) THEN
    RAISE EXCEPTION 'metodo_no_disponible' USING ERRCODE = 'P0001';
  END IF;
  IF p_pago = 'DIFERIDO' THEN
    SELECT e INTO v_plazo
    FROM public.tenant_settings ts
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(ts.configuracion_json #> '{pos_config,pagos_diferidos}') = 'array'
           THEN ts.configuracion_json #> '{pos_config,pagos_diferidos}'
           ELSE '[]'::jsonb END
    ) AS e
    WHERE ts.tenant_id = v_tenant AND e ->> 'id' = p_plazo_id
    LIMIT 1;
    IF v_plazo IS NULL THEN
      RAISE EXCEPTION 'plazo_no_disponible' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  v_res := public.crear_pedido_publico(p_slug, p_nombre, p_telefono, p_entrega, p_direccion, p_nota, p_items);
  SELECT p.id INTO v_pedido_id FROM public.pedidos_catalogo p WHERE p.codigo_seguimiento = v_res ->> 'codigo_seguimiento';
  IF v_pedido_id IS NOT NULL THEN
    UPDATE public.pedidos_catalogo
    SET pago_preferido = p_pago,
        pago_plazo_id = CASE WHEN p_pago = 'DIFERIDO' THEN p_plazo_id END,
        pago_plazo_nombre = CASE WHEN p_pago = 'DIFERIDO' THEN v_plazo ->> 'nombre' END,
        pago_plazo_dias = CASE WHEN p_pago = 'DIFERIDO' THEN (v_plazo ->> 'dias')::integer END
    WHERE id = v_pedido_id;
  END IF;
  RETURN v_res || jsonb_build_object('pago', p_pago);
END;
$$;
