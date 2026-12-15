-- ---------------------------------------------------------------------------
-- 179. Catálogo en línea: SUBCATEGORÍAS (fase 2 de subcategorías, sugerencia de
--      «Refacciones y autopartes carrillo»: categoría NISSAN → subcategoría VERSA).
-- ---------------------------------------------------------------------------
-- Aditiva. No cambia ninguna firma ni columna (PostgREST no se confunde con overloads):
--   · `_catalogo_pagina` y `_catalogo_encabezado` conservan sus parámetros y su tipo de retorno.
--   · `_catalogo_productos` NO cambia (la usan los pedidos); la subcategoría se lee de
--     `productos` por id, igual que la galería de la 159.
--   · `p_categoria` sigue siendo texto. Acepta, dentro del arreglo JSON, cadenas (categoría
--     completa, como antes) y objetos {"c":"NISSAN","s":"VERSA"} (una subcategoría).
--     Ejemplo: '["BEBIDAS",{"c":"NISSAN PRUEBA","s":"VERSA"}]'. Vacío o NULL = todas.
--   · Las pestañas viejas siguen mandando nombres de categoría y reciben lo de siempre, más
--     campos nuevos que ignoran (`subcategoria`, `subcategorias`).
-- Se reemplazan `_catalogo_pagina` y `_catalogo_encabezado` (CREATE OR REPLACE conserva los
-- privilegios; se reaplican los REVOKE por seguridad). `_catalogo_categorias` queda sin uso.

-- Parsea el filtro a pares (c, s). s NULL = categoría completa. Sin filas = sin filtro.
CREATE OR REPLACE FUNCTION public._catalogo_filtro(p_categoria text)
RETURNS TABLE(c text, s text)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  t text := btrim(coalesce(p_categoria, ''));
  arr jsonb;
  elem jsonb;
  v_c text;
  v_s text;
BEGIN
  IF t = '' THEN
    RETURN;
  END IF;
  IF left(t, 1) <> '[' THEN
    c := t; s := NULL; RETURN NEXT; RETURN;
  END IF;
  BEGIN
    arr := t::jsonb;
  EXCEPTION WHEN others THEN
    -- No es JSON válido: se trata como el nombre literal de una categoría (como antes).
    c := t; s := NULL; RETURN NEXT; RETURN;
  END;
  IF jsonb_typeof(arr) <> 'array' THEN
    c := t; s := NULL; RETURN NEXT; RETURN;
  END IF;
  FOR elem IN SELECT x FROM jsonb_array_elements(arr) AS x LOOP
    IF jsonb_typeof(elem) = 'string' THEN
      v_c := btrim(elem #>> '{}');
      v_s := NULL;
    ELSIF jsonb_typeof(elem) = 'object' THEN
      v_c := btrim(coalesce(elem->>'c', ''));
      v_s := NULLIF(btrim(coalesce(elem->>'s', '')), '');
    ELSE
      CONTINUE;
    END IF;
    IF coalesce(v_c, '') <> '' THEN
      c := v_c; s := v_s; RETURN NEXT;
    END IF;
  END LOOP;
  RETURN;
END;
$$;
REVOKE ALL ON FUNCTION public._catalogo_filtro(text) FROM PUBLIC, anon, authenticated;

-- Misma firma y retorno que la 167. Cambia: filtro por (categoría, subcategoría), búsqueda
-- incluye la subcategoría y cada producto trae `subcategoria` (NULL si no tiene).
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
    SELECT cp.*, NULLIF(btrim(pr.subcategoria), '') AS subcategoria
    FROM conf
    CROSS JOIN LATERAL public._catalogo_productos(p_tenant) cp
    JOIN public.productos pr ON pr.id = cp.id
    WHERE (conf.mostrar_agotados OR cp.disponible)
      AND (NOT p_solo_destacados OR cp.destacado)
      AND (
        NOT EXISTS (SELECT 1 FROM public._catalogo_filtro(p_categoria))
        OR EXISTS (
          SELECT 1 FROM public._catalogo_filtro(p_categoria) f
          WHERE cp.categoria = f.c
            AND (f.s IS NULL OR f.s = NULLIF(btrim(pr.subcategoria), ''))
        )
      )
      AND (
        p_busqueda IS NULL OR btrim(p_busqueda) = ''
        OR public._catalogo_normalizar(concat_ws(' ', cp.nombre, cp.descripcion, cp.categoria, NULLIF(btrim(pr.subcategoria), '')))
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
        'subcategoria', pg.subcategoria,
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

-- Misma firma y retorno que la 124-125. Cambia: cada categoría trae `subcategorias`
-- ([{nombre,total}], solo las que tienen productos visibles).
CREATE OR REPLACE FUNCTION public._catalogo_encabezado(p_tenant uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;
REVOKE ALL ON FUNCTION public._catalogo_encabezado(uuid) FROM PUBLIC, anon, authenticated;
