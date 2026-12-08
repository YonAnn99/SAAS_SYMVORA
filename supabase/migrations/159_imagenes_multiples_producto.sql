-- 159_imagenes_multiples_producto.sql
-- Hasta 4 fotos por producto en los niveles Pro y Premium (y heredado); Básico se queda con 1.
--
-- Modelo: `productos.imagen_url` sigue siendo la foto PRINCIPAL (el POS, los pedidos, las tablas y
-- las pestañas abiertas la siguen leyendo sin cambios) y `imagenes_extra` guarda hasta 3 más.
--
-- ADITIVA: columna con default '{}' (no toca a ningún producto existente), un CHECK, un trigger que
-- solo mira escrituras (bajar de nivel NUNCA borra fotos: quedan visibles y solo se pueden quitar),
-- `plan_funciones` con una clave nueva (`imagenes_max`; quien no la conoce la ignora) y
-- `_catalogo_pagina` con la clave nueva `imagenes` (las pestañas viejas la ignoran).

-- ---------------------------------------------------------------------------
-- 1. Columna + tope
-- ---------------------------------------------------------------------------
ALTER TABLE public.productos
  ADD COLUMN IF NOT EXISTS imagenes_extra text[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'productos_imagenes_extra_max') THEN
    ALTER TABLE public.productos
      ADD CONSTRAINT productos_imagenes_extra_max CHECK (cardinality(imagenes_extra) <= 3);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Qué incluye cada nivel: `imagenes_max` (misma función de la 140 + una clave)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.plan_funciones(p_tenant_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE (SELECT s.nivel FROM public.subscriptions s WHERE s.tenant_id = p_tenant_id)
    WHEN 'basico' THEN jsonb_build_object(
      'nivel', 'basico', 'sucursales_max', 1,
      'lealtad', false, 'catalogo', false, 'pedidos', false, 'imagenes_max', 1)
    WHEN 'pro' THEN jsonb_build_object(
      'nivel', 'pro', 'sucursales_max', 3,
      'lealtad', true, 'catalogo', true, 'pedidos', true, 'imagenes_max', 4)
    WHEN 'premium' THEN jsonb_build_object(
      'nivel', 'premium', 'sucursales_max', NULL,
      'lealtad', true, 'catalogo', true, 'pedidos', true, 'imagenes_max', 4)
    ELSE jsonb_build_object(
      'nivel', NULL, 'sucursales_max', NULL,
      'lealtad', true, 'catalogo', true, 'pedidos', true, 'imagenes_max', 4)
  END
$$;
REVOKE ALL ON FUNCTION public.plan_funciones(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Regla: solo Pro/Premium/heredado guardan fotos adicionales
-- ---------------------------------------------------------------------------
-- Solo estorba al AGREGAR: una edición que deja las extras igual, o que solo quita, pasa siempre
-- (un negocio que bajó de nivel conserva sus fotos y puede quitarlas). Las URL nuevas deben ser del
-- bucket de producto y de la carpeta del propio negocio.
CREATE OR REPLACE FUNCTION public._plan_limite_imagenes_producto()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_url text;
BEGIN
  IF cardinality(NEW.imagenes_extra) = 0 THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.imagenes_extra <@ OLD.imagenes_extra THEN
    RETURN NEW;
  END IF;

  IF COALESCE((public.plan_funciones(NEW.tenant_id) ->> 'imagenes_max')::integer, 4) <= 1 THEN
    RAISE EXCEPTION 'plan_sin_imagenes_multiples' USING ERRCODE = 'P0001';
  END IF;

  FOREACH v_url IN ARRAY NEW.imagenes_extra LOOP
    IF TG_OP = 'UPDATE' AND v_url = ANY (OLD.imagenes_extra) THEN
      CONTINUE;
    END IF;
    IF position('/product-images/' || NEW.tenant_id::text || '/' IN v_url) = 0 THEN
      RAISE EXCEPTION 'imagen_invalida' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public._plan_limite_imagenes_producto() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_plan_imagenes_producto ON public.productos;
CREATE TRIGGER trg_plan_imagenes_producto
  BEFORE INSERT OR UPDATE OF imagenes_extra ON public.productos
  FOR EACH ROW EXECUTE FUNCTION public._plan_limite_imagenes_producto();

-- ---------------------------------------------------------------------------
-- 4. Catálogo: cada producto trae su galería (`imagenes`, principal primero)
-- ---------------------------------------------------------------------------
-- Misma función de la 125 + una clave. Los «destacados» del encabezado salen de aquí, así que la
-- traen también. Se reaplica el REVOKE (es interna, sin EXECUTE para nadie).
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
      AND (p_categoria IS NULL OR btrim(p_categoria) = '' OR cp.categoria = btrim(p_categoria))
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
