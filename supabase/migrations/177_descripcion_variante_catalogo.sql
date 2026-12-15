-- 177: la descripción de cada variante sale en el catálogo en línea.
-- Aditiva: misma firma y mismo tipo de retorno que la 125; solo suma la clave
-- 'descripcion' dentro de cada variante del jsonb. Pestañas viejas la ignoran.
-- Las variantes ya tienen la columna `descripcion` desde la 103.

CREATE OR REPLACE FUNCTION public._catalogo_productos(p_tenant uuid)
RETURNS TABLE (
  id uuid, nombre text, descripcion text, categoria text, imagen_url text, unidad_medida text,
  contenido_cantidad numeric, contenido_unidad text, es_servicio boolean,
  precio_min numeric, precio_max numeric, precio_especial numeric,
  disponible boolean, destacado boolean, variantes jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH vars AS (
    SELECT
      v.producto_id,
      jsonb_agg(
        jsonb_build_object(
          'id', v.id,
          'etiqueta', COALESCE(
            NULLIF((SELECT string_agg(btrim(a->>'valor'), ' · ')
                    FROM jsonb_array_elements(
                      CASE WHEN jsonb_typeof(v.atributos) = 'array' THEN v.atributos ELSE '[]'::jsonb END
                    ) a
                    WHERE btrim(coalesce(a->>'valor', '')) <> ''), ''),
            NULLIF(concat_ws(' · ', NULLIF(btrim(v.talla), ''), NULLIF(btrim(v.color), '')), ''),
            'Variante'
          ),
          'descripcion', NULLIF(btrim(v.descripcion), ''),
          'precio', COALESCE(NULLIF(v.precio_venta, 0), p.precio_venta),
          'imagen_url', v.imagen_url,
          'unidad_medida', COALESCE(v.unidad_medida, p.unidad_medida)::text,
          'disponible', p.es_servicio OR v.stock_actual > 0
        )
        ORDER BY (p.es_servicio OR v.stock_actual > 0) DESC, v.creado_en
      ) AS lista,
      min(COALESCE(NULLIF(v.precio_venta, 0), p.precio_venta)) AS pmin,
      max(COALESCE(NULLIF(v.precio_venta, 0), p.precio_venta)) AS pmax,
      bool_or(p.es_servicio OR v.stock_actual > 0) AS alguna
    FROM public.variantes_producto v
    JOIN public.productos p ON p.id = v.producto_id
    WHERE v.tenant_id = p_tenant
      AND v.archivado_en IS NULL
      AND p.archivado_en IS NULL
    GROUP BY v.producto_id
  )
  SELECT
    p.id, p.nombre, NULLIF(btrim(p.descripcion), ''), NULLIF(btrim(p.categoria), ''), p.imagen_url,
    p.unidad_medida::text, p.contenido_cantidad, p.contenido_unidad::text, p.es_servicio,
    COALESCE(vars.pmin, p.precio_venta), COALESCE(vars.pmax, p.precio_venta),
    -- Precio especial solo en productos sin variantes.
    CASE WHEN vars.producto_id IS NULL THEN cp.precio_especial END,
    CASE WHEN vars.producto_id IS NOT NULL THEN vars.alguna
         ELSE p.es_servicio OR p.stock_actual > 0 END,
    COALESCE(cp.destacado, false),
    COALESCE(vars.lista, '[]'::jsonb)
  FROM public.productos p
  LEFT JOIN vars ON vars.producto_id = p.id
  LEFT JOIN public.catalogo_productos cp ON cp.producto_id = p.id
  WHERE p.tenant_id = p_tenant
    AND p.archivado_en IS NULL
    AND NOT COALESCE(cp.oculto, false)
    -- Un producto con variantes sin ninguna activa se vendería como general a
    -- $0: no se publica (misma regla que el POS).
    AND (NOT p.permite_variantes OR vars.producto_id IS NOT NULL OR p.precio_venta > 0);
$$;
REVOKE ALL ON FUNCTION public._catalogo_productos(uuid) FROM PUBLIC, anon, authenticated;
