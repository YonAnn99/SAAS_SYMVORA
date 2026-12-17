-- ---------------------------------------------------------------------------
-- 184. Catálogo en línea: «Pago a plazo» también a domicilio, con un adelanto por transferencia
-- ---------------------------------------------------------------------------
-- Aditiva. El negocio fija el % del adelanto (default 30) en Personalizar.
-- · A domicilio se puede preferir TRANSFERENCIA o DIFERIDO (la 183 solo dejaba transferencia).
-- · DIFERIDO a domicilio exige datos de transferencia (ahí se paga el adelanto) y guarda el monto del adelanto:
--   `pago_adelanto` = % del total de productos (sin envío, que se cobra aparte como hasta hoy).
-- · Recoger con DIFERIDO no cambia: no hay adelanto.
-- `crear_pedido_publico` no se toca. `_catalogo_encabezado` y `pedido_publico` solo agregan claves.

ALTER TABLE public.catalogos_en_linea
  ADD COLUMN IF NOT EXISTS adelanto_porcentaje integer NOT NULL DEFAULT 30;

DO $c$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'catalogos_adelanto_porcentaje_check') THEN
    ALTER TABLE public.catalogos_en_linea
      ADD CONSTRAINT catalogos_adelanto_porcentaje_check CHECK (adelanto_porcentaje BETWEEN 0 AND 100);
  END IF;
END
$c$;

ALTER TABLE public.pedidos_catalogo
  ADD COLUMN IF NOT EXISTS pago_adelanto numeric(12, 2);

CREATE OR REPLACE FUNCTION public.crear_pedido_publico_v2(
  p_slug text, p_nombre text, p_telefono text, p_entrega text, p_direccion text, p_nota text, p_items jsonb,
  p_pago text DEFAULT NULL, p_plazo_id text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_metodos text[];
  v_tenant uuid;
  v_pct integer;
  v_instrucciones text;
  v_plazo jsonb;
  v_res jsonb;
  v_pedido_id uuid;
  v_total numeric;
  v_adelanto numeric;
BEGIN
  IF p_pago IS NULL THEN
    RETURN public.crear_pedido_publico(p_slug, p_nombre, p_telefono, p_entrega, p_direccion, p_nota, p_items);
  END IF;
  IF p_entrega = 'domicilio' AND p_pago NOT IN ('TRANSFERENCIA', 'DIFERIDO') THEN
    RAISE EXCEPTION 'metodo_no_disponible_entrega' USING ERRCODE = 'P0001';
  END IF;
  SELECT c.metodos_pago, c.tenant_id, c.adelanto_porcentaje, c.instrucciones_transferencia
    INTO v_metodos, v_tenant, v_pct, v_instrucciones
  FROM public.catalogos_en_linea c WHERE c.slug = p_slug;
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
  -- A domicilio a plazo, el adelanto se paga por transferencia: el negocio debe tener sus datos.
  IF p_entrega = 'domicilio' AND p_pago = 'DIFERIDO' AND nullif(btrim(coalesce(v_instrucciones, '')), '') IS NULL THEN
    RAISE EXCEPTION 'adelanto_sin_datos' USING ERRCODE = 'P0001';
  END IF;

  v_res := public.crear_pedido_publico(p_slug, p_nombre, p_telefono, p_entrega, p_direccion, p_nota, p_items);

  v_total := nullif(v_res ->> 'total', '')::numeric;
  v_adelanto := CASE
    WHEN p_entrega = 'domicilio' AND p_pago = 'DIFERIDO' AND v_total IS NOT NULL
      THEN round(v_total * coalesce(v_pct, 30) / 100.0, 2)
  END;

  SELECT p.id INTO v_pedido_id FROM public.pedidos_catalogo p WHERE p.codigo_seguimiento = v_res ->> 'codigo_seguimiento';
  IF v_pedido_id IS NOT NULL THEN
    UPDATE public.pedidos_catalogo
    SET pago_preferido = p_pago,
        pago_plazo_id = CASE WHEN p_pago = 'DIFERIDO' THEN p_plazo_id END,
        pago_plazo_nombre = CASE WHEN p_pago = 'DIFERIDO' THEN v_plazo ->> 'nombre' END,
        pago_plazo_dias = CASE WHEN p_pago = 'DIFERIDO' THEN (v_plazo ->> 'dias')::integer END,
        pago_adelanto = v_adelanto
    WHERE id = v_pedido_id;
  END IF;
  RETURN v_res || jsonb_build_object('pago', p_pago, 'adelanto', v_adelanto);
END;
$$;

-- Encabezado público: + porcentaje del adelanto (lo ve el cliente en el formulario).
CREATE OR REPLACE FUNCTION public._catalogo_encabezado(p_tenant uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  WITH prods AS (
    SELECT cp.*, NULLIF(btrim(pr.subcategoria), '') AS subcategoria
    FROM public.tenants tn
    LEFT JOIN public.catalogos_en_linea c ON c.tenant_id = tn.id
    CROSS JOIN LATERAL public._catalogo_productos(tn.id) cp
    JOIN public.productos pr ON pr.id = cp.id
    WHERE tn.id = p_tenant
      AND (COALESCE(c.mostrar_agotados, true) OR cp.disponible)
  )
  SELECT jsonb_build_object(
    'slug', c.slug,
    'activo', COALESCE(c.activo, false),
    'negocio', tn.nombre_comercial,
    'logo_url', tn.logo_url,
    'logo_en_enlace', public._plan_logo_en_enlace(tn.id),
    'color', COALESCE(c.color, tn.color_primario),
    'portada_url', c.portada_url,
    'direccion', NULLIF(btrim(tn.direccion), ''),
    'whatsapp', c.whatsapp,
    'mensaje', NULLIF(btrim(c.mensaje), ''),
    'mostrar_precios', COALESCE(c.mostrar_precios, true),
    'moneda', tn.moneda,
    'recibir_pedidos', COALESCE(c.recibir_pedidos, false) AND public._plan_permite_pedidos(tn.id),
    'costo_envio', c.costo_envio,
    'metodos_pago', COALESCE(to_jsonb(c.metodos_pago), '[]'::jsonb),
    'adelanto_porcentaje', COALESCE(c.adelanto_porcentaje, 30),
    'plazos_diferidos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', e ->> 'id', 'nombre', e ->> 'nombre', 'dias', (e ->> 'dias')::integer))
      FROM public.tenant_settings ts
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(ts.configuracion_json #> '{pos_config,pagos_diferidos}') = 'array'
             THEN ts.configuracion_json #> '{pos_config,pagos_diferidos}'
             ELSE '[]'::jsonb END
      ) AS e
      WHERE ts.tenant_id = tn.id
        AND (e ->> 'id') IS NOT NULL AND (e ->> 'nombre') IS NOT NULL AND (e ->> 'dias') IS NOT NULL
    ), '[]'::jsonb),
    'total', (SELECT count(*) FROM prods),
    'categorias', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'nombre', x.categoria,
        'total', x.n,
        'subcategorias', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('nombre', s.sub, 'total', s.n) ORDER BY s.sub)
          FROM (
            SELECT p2.subcategoria AS sub, count(*) AS n
            FROM prods p2
            WHERE p2.categoria = x.categoria AND p2.subcategoria IS NOT NULL
            GROUP BY p2.subcategoria
          ) s
        ), '[]'::jsonb)
      ) ORDER BY x.categoria)
      FROM (SELECT categoria, count(*) AS n FROM prods WHERE categoria IS NOT NULL GROUP BY categoria) x
    ), '[]'::jsonb),
    'destacados', COALESCE(public._catalogo_pagina(tn.id, NULL, NULL, 0, 12, true)->'productos', '[]'::jsonb)
  )
  FROM public.tenants tn
  LEFT JOIN public.catalogos_en_linea c ON c.tenant_id = tn.id
  WHERE tn.id = p_tenant;
$function$;

-- Seguimiento: + adelanto; las instrucciones bancarias van también a domicilio a plazo (ahí se paga el adelanto).
CREATE OR REPLACE FUNCTION public.pedido_publico(p_codigo text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'folio', p.folio, 'estado', p.estado, 'estado_nombre', coalesce(p.estado_nombre, p.estado), 'estado_color', p.estado_color,
    'entrega', p.entrega, 'pagado', p.pagado, 'creado_en', p.creado_en, 'actualizado_en', p.actualizado_en,
    'negocio', t.nombre_comercial, 'logo_url', t.logo_url, 'direccion_negocio', NULLIF(btrim(t.direccion), ''),
    'moneda', t.moneda, 'color', c.color, 'slug', c.slug, 'whatsapp', c.whatsapp, 'costo_envio', p.costo_envio,
    'plazo_retiro_dias', c.plazo_retiro_dias, 'mensaje_cliente', p.mensaje_cliente,
    'total', CASE WHEN coalesce(c.mostrar_precios, true) THEN p.total END,
    'pago_preferido', p.pago_preferido,
    'pago_plazo_nombre', p.pago_plazo_nombre,
    'pago_plazo_dias', p.pago_plazo_dias,
    'pago_adelanto', CASE WHEN coalesce(c.mostrar_precios, true) THEN p.pago_adelanto END,
    'instrucciones_transferencia', CASE
      WHEN p.pago_preferido = 'TRANSFERENCIA' OR (p.pago_preferido = 'DIFERIDO' AND p.entrega = 'domicilio')
        THEN NULLIF(btrim(c.instrucciones_transferencia), '')
    END,
    'eventos', coalesce((SELECT jsonb_agg(jsonb_build_object('etiqueta', coalesce(e.etiqueta, e.estado), 'color', e.color, 'tipo', e.tipo, 'en', e.creado_en) ORDER BY e.creado_en)
      FROM public.pedido_eventos e WHERE e.pedido_id = p.id AND e.tipo <> 'mensaje'), '[]'::jsonb),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('nombre', i.nombre, 'variante', i.variante, 'unidad', i.unidad, 'cantidad', i.cantidad,
        'precio', CASE WHEN coalesce(c.mostrar_precios, true) THEN i.precio_unitario END, 'imagen', pr.imagen_url) ORDER BY i.nombre)
      FROM public.pedido_items i LEFT JOIN public.productos pr ON pr.id = i.producto_id WHERE i.pedido_id = p.id), '[]'::jsonb)
  )
  FROM public.pedidos_catalogo p
  JOIN public.tenants t ON t.id = p.tenant_id
  LEFT JOIN public.catalogos_en_linea c ON c.tenant_id = p.tenant_id
  WHERE p.codigo_seguimiento = upper(btrim(coalesce(p_codigo, '')))
    AND p_codigo ~* '^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{12}$';
$function$;
