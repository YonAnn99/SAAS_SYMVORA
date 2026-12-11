-- ---------------------------------------------------------------------------
-- 167. Catálogo en línea: filtrar por VARIAS categorías a la vez
-- ---------------------------------------------------------------------------
-- El cliente del catálogo puede elegir más de una categoría. `p_categoria` sigue siendo
-- `text` (misma firma: no hay overload, PostgREST no se confunde): acepta el nombre de UNA
-- categoría (como antes, las pestañas viejas siguen funcionando) o un arreglo JSON, p. ej.
-- '["BEBIDAS","ACCESORIOS"]'. Vacío o NULL = todas.
-- Aditiva: solo se reemplaza el cuerpo de `_catalogo_pagina` (el WHERE del filtro) y se
-- agrega un helper interno. No cambia columnas ni resultados para una sola categoría.

CREATE OR REPLACE FUNCTION public._catalogo_categorias(p_categoria text)
RETURNS text[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  t text := btrim(coalesce(p_categoria, ''));
  lista text[];
BEGIN
  IF t = '' THEN
    RETURN NULL;
  END IF;
  IF left(t, 1) = '[' THEN
    BEGIN
      lista := ARRAY(
        SELECT btrim(x) FROM jsonb_array_elements_text(t::jsonb) AS x WHERE btrim(x) <> ''
      );
    EXCEPTION WHEN others THEN
      -- No es un arreglo JSON válido: se trata como el nombre literal de una categoría.
      lista := ARRAY[t];
    END;
    IF lista IS NULL OR cardinality(lista) = 0 THEN
      RETURN NULL;
    END IF;
    RETURN lista;
  END IF;
  RETURN ARRAY[t];
END;
$$;
REVOKE ALL ON FUNCTION public._catalogo_categorias(text) FROM PUBLIC, anon, authenticated;

-- Misma función de la 159; solo cambia el filtro de categoría (varias, con `_catalogo_categorias`).
CREATE OR REPLACE FUNCTION public._catalogo_pagina(
  p_tenant uuid,
  p_busqueda text,
  p_categoria text,
  p_offset integer,
  p_limite integer,
  p_solo_destacados boolean DEFAULT false
)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH conf AS (
    SELECT COALESCE(c.mostrar_precios, true) AS mostrar_precios,
           COALESCE(c.mostrar_agotados, true) AS mostrar_agotados
    FROM public.tenants tn
    LEFT JOIN public.catalogos_en_linea c ON c.tenant_id = tn.id
    WHERE tn.id = p_tenant
  ),
  filtrados AS (
    SELECT cp.*
    FROM conf
    CROSS JOIN LATERAL public._catalogo_productos(p_tenant) cp
    WHERE (conf.mostrar_agotados OR cp.disponible)
      AND (NOT p_solo_destacados OR cp.destacado)
      AND (
        public._catalogo_categorias(p_categoria) IS NULL
        OR cp.categoria = ANY (public._catalogo_categorias(p_categoria))
      )
      AND (
        p_busqueda IS NULL OR btrim(p_busqueda) = ''
        OR public._catalogo_normalizar(concat_ws(' ', cp.nombre, cp.descripcion, cp.categoria))
           LIKE '%' || public._catalogo_normalizar(left(btrim(p_busqueda), 80)) || '%'
      )
  ),
  pagina AS (
    SELECT f.*
    FROM filtrados f
    ORDER BY f.destacado DESC, f.disponible DESC, lower(f.nombre), f.id
    OFFSET greatest(coalesce(p_offset, 0), 0)
    LIMIT least(greatest(coalesce(p_limite, 48), 1), 60)
  )
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM conf) THEN NULL ELSE jsonb_build_object(
    'total', (SELECT count(*) FROM filtrados),
    'productos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', pg.id,
        'nombre', pg.nombre,
        'descripcion', pg.descripcion,
        'categoria', pg.categoria,
        'imagen_url', pg.imagen_url,
        -- Galería (159): principal primero, luego las adicionales. Se lee de `productos` y no de
        -- `_catalogo_productos` para no cambiar la forma de esa función (la usan los pedidos).
        'imagenes', (
          SELECT COALESCE(jsonb_agg(u.url ORDER BY u.ord), '[]'::jsonb)
          FROM public.productos pr,
               LATERAL unnest(ARRAY[pr.imagen_url] || pr.imagenes_extra) WITH ORDINALITY AS u(url, ord)
          WHERE pr.id = pg.id AND u.url IS NOT NULL AND btrim(u.url) <> ''
        ),
        'unidad_medida', pg.unidad_medida,
        'contenido_cantidad', pg.contenido_cantidad,
        'contenido_unidad', pg.contenido_unidad,
        'es_servicio', pg.es_servicio,
        'precio_min', CASE WHEN conf.mostrar_precios THEN pg.precio_min END,
        'precio_max', CASE WHEN conf.mostrar_precios THEN pg.precio_max END,
        'precio_especial', CASE WHEN conf.mostrar_precios THEN pg.precio_especial END,
        'disponible', pg.disponible,
        'destacado', pg.destacado,
        'variantes', CASE WHEN conf.mostrar_precios THEN pg.variantes
          ELSE (SELECT COALESCE(jsonb_agg(v - 'precio'), '[]'::jsonb) FROM jsonb_array_elements(pg.variantes) v) END
      ) ORDER BY pg.destacado DESC, pg.disponible DESC, lower(pg.nombre), pg.id)
      FROM pagina pg, conf
    ), '[]'::jsonb)
  ) END;
$$;
REVOKE ALL ON FUNCTION public._catalogo_pagina(uuid, text, text, integer, integer, boolean) FROM PUBLIC, anon, authenticated;
