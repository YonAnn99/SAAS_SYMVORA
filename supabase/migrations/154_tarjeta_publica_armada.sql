-- 154: la tarjeta publica muestra el tema y las dinamicas del plan especial (migracion 153).
--
-- Aditiva: solo agrega las claves `tema` y `dinamicas` (NULL para todos los demas negocios).
-- No expone el gasto exacto: solo el nombre del nivel, su % y los puntos.
-- Se mantiene SECURITY DEFINER, search_path vacio y la ejecucion para anon (CREATE OR REPLACE conserva los GRANT).

CREATE OR REPLACE FUNCTION public.tarjeta_publica(p_codigo text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT jsonb_build_object('codigo', t.codigo, 'negocio', tn.nombre_comercial, 'logo_url', tn.logo_url, 'paleta', p.paleta,
    'color_acento', COALESCE(p.color_acento, tn.color_primario), 'programa', p.nombre, 'sellos_meta', p.sellos_meta,
    'premio_descripcion', p.premio_descripcion, 'sellos', t.sellos, 'premios_canjeados', t.premios_canjeados,
    'cliente', split_part(btrim(c.nombre), ' ', 1), 'activa', p.activo AND t.activa,
    'icono_sello', p.icono_sello, 'color_fondo', p.color_fondo,
    'tema', CASE WHEN tn.plan_especial = 'armada' THEN 'armada' ELSE NULL END,
    'dinamicas', CASE WHEN tn.plan_especial = 'armada' THEN jsonb_build_object(
        'nombre_puntos', COALESCE(cd.nombre_puntos, 'Puntos'),
        'puntos', t.puntos,
        'cashback_activo', COALESCE(cd.cashback_activo, false),
        'nivel', CASE WHEN n.id IS NULL OR NOT COALESCE(cd.niveles_activos, false) THEN NULL
                 ELSE jsonb_build_object('nombre', n.nombre, 'descuento_pct', n.descuento_pct) END,
        'regla_vip', t.regla_vip
      ) ELSE NULL END)
  FROM public.tarjetas_lealtad t
  JOIN public.programas_lealtad p ON p.id = t.programa_id
  JOIN public.tenants tn ON tn.id = t.tenant_id
  JOIN public.clientes c ON c.id = t.cliente_id
  LEFT JOIN public.config_dinamicas_lealtad cd ON cd.tenant_id = tn.id
  LEFT JOIN LATERAL (
    SELECT x.id, x.nombre, x.descuento_pct
    FROM public.niveles_lealtad x
    WHERE x.tenant_id = tn.id AND x.gasto_minimo <= public._gasto_historico_lealtad(tn.id, t.cliente_id)
    ORDER BY x.gasto_minimo DESC
    LIMIT 1
  ) n ON true
  WHERE t.codigo = upper(btrim(p_codigo));
$function$;
