-- ============================================================================
-- 176: logo del negocio en el enlace del catálogo (solo cuentas Premium)
-- ============================================================================
-- Al compartir /catalogo/<slug>, la hoja de compartir mostraba la «S» de Symvora.
-- Con esta función, el catálogo de un negocio Premium (y los heredados y Armada,
-- que cuentan como Premium para las funciones) puede servir su logo como ícono.
--
-- Aditiva: solo agrega una función y una llave nueva en el encabezado público.
-- Las pestañas viejas ignoran la llave `logo_en_enlace`.
-- ============================================================================

-- 1. ¿Puede el negocio usar su logo en el enlace? Nivel NULL (heredado) o premium.
CREATE OR REPLACE FUNCTION public._plan_logo_en_enlace(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (public.plan_funciones(p_tenant_id) ->> 'nivel') IS NULL
      OR (public.plan_funciones(p_tenant_id) ->> 'nivel') = 'premium';
$$;

REVOKE ALL ON FUNCTION public._plan_logo_en_enlace(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._plan_logo_en_enlace(uuid) TO service_role;

-- 2. Encabezado público: mismo cuerpo que la migración 144 + la llave nueva.
CREATE OR REPLACE FUNCTION public._catalogo_encabezado(p_tenant uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH prods AS (
    SELECT cp.*
    FROM public.tenants tn
    LEFT JOIN public.catalogos_en_linea c ON c.tenant_id = tn.id
    CROSS JOIN LATERAL public._catalogo_productos(tn.id) cp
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
      SELECT jsonb_agg(jsonb_build_object('nombre', x.categoria, 'total', x.n) ORDER BY x.categoria)
      FROM (SELECT categoria, count(*) AS n FROM prods WHERE categoria IS NOT NULL GROUP BY categoria) x
    ), '[]'::jsonb),
    'destacados', COALESCE(public._catalogo_pagina(tn.id, NULL, NULL, 0, 12, true)->'productos', '[]'::jsonb)
  )
  FROM public.tenants tn
  LEFT JOIN public.catalogos_en_linea c ON c.tenant_id = tn.id
  WHERE tn.id = p_tenant;
$function$;
