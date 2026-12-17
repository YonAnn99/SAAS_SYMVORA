-- ---------------------------------------------------------------------------
-- 182. Catálogo en línea: el cliente elige cómo prefiere pagar (preferencia, no cobro)
-- ---------------------------------------------------------------------------
-- Aditiva. Nada cambia para un catálogo hasta que su dueño elige métodos (`metodos_pago` NULL = no se pregunta).
--
-- · `catalogos_en_linea.metodos_pago` (lo que ofrece el negocio) e `instrucciones_transferencia` (datos bancarios).
-- · `pedidos_catalogo.pago_preferido` y el plazo solicitado (`pago_plazo_*`), copiados del plazo del negocio.
-- · `crear_pedido_publico` NO se toca. `crear_pedido_publico_v2` la llama tal cual y, en la misma transacción,
--   valida y guarda la preferencia. Solo `service_role` (la ruta /api/catalogo/[slug]/pedido es la única puerta).
-- · `_catalogo_encabezado` y `pedido_publico` solo AGREGAN claves: las pestañas viejas siguen funcionando.
-- Las instrucciones bancarias NO salen en el encabezado público; solo en el seguimiento de un pedido por
-- transferencia (quien tiene el código secreto del pedido).

ALTER TABLE public.catalogos_en_linea
  ADD COLUMN IF NOT EXISTS metodos_pago text[],
  ADD COLUMN IF NOT EXISTS instrucciones_transferencia text;

DO $c$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'catalogos_metodos_pago_check') THEN
    ALTER TABLE public.catalogos_en_linea
      ADD CONSTRAINT catalogos_metodos_pago_check
      CHECK (metodos_pago IS NULL OR metodos_pago <@ ARRAY['EFECTIVO', 'TRANSFERENCIA', 'TARJETA', 'DIFERIDO']::text[]);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'catalogos_instrucciones_transferencia_check') THEN
    ALTER TABLE public.catalogos_en_linea
      ADD CONSTRAINT catalogos_instrucciones_transferencia_check
      CHECK (instrucciones_transferencia IS NULL OR char_length(instrucciones_transferencia) <= 400);
  END IF;
END
$c$;

ALTER TABLE public.pedidos_catalogo
  ADD COLUMN IF NOT EXISTS pago_preferido text,
  ADD COLUMN IF NOT EXISTS pago_plazo_id text,
  ADD COLUMN IF NOT EXISTS pago_plazo_nombre text,
  ADD COLUMN IF NOT EXISTS pago_plazo_dias integer;

DO $p$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pedidos_pago_preferido_check') THEN
    ALTER TABLE public.pedidos_catalogo
      ADD CONSTRAINT pedidos_pago_preferido_check
      CHECK (pago_preferido IS NULL OR pago_preferido IN ('EFECTIVO', 'TRANSFERENCIA', 'TARJETA', 'DIFERIDO'));
  END IF;
END
$p$;

-- ---------------------------------------------------------------------------
-- Encabezado público: + métodos del catálogo y plazos del negocio (sin instrucciones bancarias)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._catalogo_encabezado(p_tenant uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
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

-- ---------------------------------------------------------------------------
-- Seguimiento público: + preferencia de pago; las instrucciones solo si eligió transferencia
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pedido_publico(p_codigo text)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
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
    'instrucciones_transferencia', CASE WHEN p.pago_preferido = 'TRANSFERENCIA' THEN NULLIF(btrim(c.instrucciones_transferencia), '') END,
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

-- ---------------------------------------------------------------------------
-- Pedido público con preferencia de pago. Llama a `crear_pedido_publico` tal cual; si algo no cuadra
-- (método no ofrecido, plazo inexistente) RAISE deshace también el pedido (misma transacción).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crear_pedido_publico_v2(
  p_slug text,
  p_nombre text,
  p_telefono text,
  p_entrega text,
  p_direccion text,
  p_nota text,
  p_items jsonb,
  p_pago text DEFAULT NULL,
  p_plazo_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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

  SELECT c.metodos_pago, c.tenant_id INTO v_metodos, v_tenant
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

  v_res := public.crear_pedido_publico(p_slug, p_nombre, p_telefono, p_entrega, p_direccion, p_nota, p_items);

  SELECT p.id INTO v_pedido_id FROM public.pedidos_catalogo p
  WHERE p.codigo_seguimiento = v_res ->> 'codigo_seguimiento';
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

REVOKE ALL ON FUNCTION public.crear_pedido_publico_v2(text, text, text, text, text, text, jsonb, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crear_pedido_publico_v2(text, text, text, text, text, text, jsonb, text, text) TO service_role;
