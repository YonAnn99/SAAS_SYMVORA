-- 155: cumpleaños y promo relampago del plan especial (Armada). Fase 2, parte A (no toca el cobro).
--
-- Aditiva. El regalo de cumpleanos es un movimiento sin descuento; la promo relampago solo se muestra
-- (el cajero la aplica a mano, como en el sistema de Armada).
-- `guardar_config_dinamicas` conserva las claves nuevas si el cliente viejo no las manda.

ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS mes_cumple smallint
  CHECK (mes_cumple BETWEEN 1 AND 12);

ALTER TABLE public.tarjetas_lealtad ADD COLUMN IF NOT EXISTS cumple_canjeado_anio smallint;

ALTER TABLE public.config_dinamicas_lealtad
  ADD COLUMN IF NOT EXISTS promo_activa boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS promo_texto text CHECK (promo_texto IS NULL OR char_length(promo_texto) <= 80),
  ADD COLUMN IF NOT EXISTS promo_inicio date,
  ADD COLUMN IF NOT EXISTS promo_fin date,
  ADD COLUMN IF NOT EXISTS cumple_activo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cumple_texto text CHECK (cumple_texto IS NULL OR char_length(cumple_texto) <= 80);

ALTER TABLE public.movimientos_lealtad DROP CONSTRAINT IF EXISTS movimientos_lealtad_tipo_check;
ALTER TABLE public.movimientos_lealtad ADD CONSTRAINT movimientos_lealtad_tipo_check
  CHECK (tipo = ANY (ARRAY['sello','canje','ajuste','cashback','bienvenida','canje_puntos','ajuste_puntos','cumple']));

-- Promo vigente hoy (CDMX), o NULL.
CREATE OR REPLACE FUNCTION public._promo_vigente_lealtad(p_tenant uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.promo_texto
  FROM public.config_dinamicas_lealtad c
  WHERE c.tenant_id = p_tenant
    AND c.promo_activa
    AND c.promo_texto IS NOT NULL
    AND (c.promo_inicio IS NULL OR c.promo_inicio <= (now() AT TIME ZONE 'America/Mexico_City')::date)
    AND (c.promo_fin IS NULL OR c.promo_fin >= (now() AT TIME ZONE 'America/Mexico_City')::date);
$$;

-- El regalo de cumpleanos de esta tarjeta se puede entregar hoy.
CREATE OR REPLACE FUNCTION public._cumple_disponible_lealtad(p_tarjeta uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tarjetas_lealtad t
    JOIN public.clientes cl ON cl.id = t.cliente_id
    JOIN public.config_dinamicas_lealtad c ON c.tenant_id = t.tenant_id
    WHERE t.id = p_tarjeta
      AND c.cumple_activo
      AND cl.mes_cumple = extract(month FROM (now() AT TIME ZONE 'America/Mexico_City'))::int
      AND (t.cumple_canjeado_anio IS NULL
           OR t.cumple_canjeado_anio <> extract(year FROM (now() AT TIME ZONE 'America/Mexico_City'))::int)
  );
$$;

CREATE OR REPLACE FUNCTION public._estado_dinamicas_lealtad(p_tarjeta_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  t public.tarjetas_lealtad%ROWTYPE;
  c public.config_dinamicas_lealtad%ROWTYPE;
  n public.niveles_lealtad%ROWTYPE;
  s public.niveles_lealtad%ROWTYPE;
  v_gasto numeric;
BEGIN
  SELECT * INTO t FROM public.tarjetas_lealtad WHERE id = p_tarjeta_id;
  IF t.id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO c FROM public.config_dinamicas_lealtad WHERE tenant_id = t.tenant_id;
  v_gasto := public._gasto_historico_lealtad(t.tenant_id, t.cliente_id);
  n := public._nivel_lealtad_de(t.tenant_id, v_gasto);
  SELECT * INTO s FROM public.niveles_lealtad
   WHERE tenant_id = t.tenant_id AND gasto_minimo > v_gasto
   ORDER BY gasto_minimo LIMIT 1;

  RETURN jsonb_build_object(
    'dinamicas', c.tenant_id IS NOT NULL,
    'nivel', CASE WHEN n.id IS NULL THEN NULL
             ELSE jsonb_build_object('nombre', n.nombre, 'descuento_pct', n.descuento_pct, 'gasto_minimo', n.gasto_minimo) END,
    'siguiente_nivel', CASE WHEN s.id IS NULL THEN NULL
             ELSE jsonb_build_object('nombre', s.nombre, 'gasto_minimo', s.gasto_minimo) END,
    'gasto_historico', v_gasto,
    'puntos', t.puntos,
    'nombre_puntos', COALESCE(c.nombre_puntos, 'Puntos'),
    'cashback_activo', COALESCE(c.cashback_activo, false),
    'cashback_pct', COALESCE(c.cashback_pct, 0),
    'puntos_por_peso', COALESCE(c.puntos_por_peso, 1),
    'niveles_activos', COALESCE(c.niveles_activos, false),
    'mostrar_gasto_en_pase', COALESCE(c.mostrar_gasto_en_pase, false),
    'regla_vip', t.regla_vip,
    'permite_niveles', t.permite_niveles,
    'permite_cashback', t.permite_cashback,
    'descuento_de_nivel_aplicable', COALESCE(c.niveles_activos, false) AND t.permite_niveles AND t.regla_vip IS NULL,
    'promo_texto', public._promo_vigente_lealtad(t.tenant_id),
    'cumple_texto', CASE WHEN c.cumple_activo THEN c.cumple_texto ELSE NULL END,
    'cumple_disponible', public._cumple_disponible_lealtad(t.id)
  );
END;
$$;

-- Guarda la configuracion. Las claves nuevas (promo, cumpleanos) son opcionales: si no vienen, se conservan.
CREATE OR REPLACE FUNCTION public.guardar_config_dinamicas(p_tenant_id uuid, p_config jsonb, p_niveles jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autorizado'; END IF;
  IF NOT public.authorize('loyalty.manage') THEN RAISE EXCEPTION 'No tienes permiso para configurar la lealtad'; END IF;
  IF NOT (p_tenant_id IN (SELECT public.user_tenant_ids())) THEN RAISE EXCEPTION 'No autorizado'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = p_tenant_id AND plan_especial = 'armada') THEN RAISE EXCEPTION 'Este negocio no tiene las dinámicas de lealtad'; END IF;
  IF p_niveles IS NULL OR jsonb_typeof(p_niveles) <> 'array' THEN RAISE EXCEPTION 'Faltan los niveles'; END IF;
  v_n := jsonb_array_length(p_niveles);
  IF v_n < 1 OR v_n > 10 THEN RAISE EXCEPTION 'Debe haber entre 1 y 10 niveles'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_niveles) e WHERE (e ->> 'gasto_minimo')::numeric = 0) THEN RAISE EXCEPTION 'Uno de los niveles debe empezar en $0'; END IF;
  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN RAISE EXCEPTION 'Falta la configuración'; END IF;

  INSERT INTO public.config_dinamicas_lealtad (
    tenant_id, niveles_activos, cashback_activo, cashback_pct, puntos_por_peso, puntos_bienvenida, nombre_puntos, mostrar_gasto_en_pase,
    promo_activa, promo_texto, promo_inicio, promo_fin, cumple_activo, cumple_texto, actualizado_en
  ) VALUES (
    p_tenant_id,
    (p_config ->> 'niveles_activos')::boolean,
    (p_config ->> 'cashback_activo')::boolean,
    (p_config ->> 'cashback_pct')::numeric,
    (p_config ->> 'puntos_por_peso')::integer,
    (p_config ->> 'puntos_bienvenida')::integer,
    btrim(p_config ->> 'nombre_puntos'),
    (p_config ->> 'mostrar_gasto_en_pase')::boolean,
    COALESCE((p_config ->> 'promo_activa')::boolean, false),
    NULLIF(btrim(p_config ->> 'promo_texto'), ''),
    NULLIF(p_config ->> 'promo_inicio', '')::date,
    NULLIF(p_config ->> 'promo_fin', '')::date,
    COALESCE((p_config ->> 'cumple_activo')::boolean, false),
    NULLIF(btrim(p_config ->> 'cumple_texto'), ''),
    now()
  )
  ON CONFLICT (tenant_id) DO UPDATE SET
    niveles_activos = EXCLUDED.niveles_activos,
    cashback_activo = EXCLUDED.cashback_activo,
    cashback_pct = EXCLUDED.cashback_pct,
    puntos_por_peso = EXCLUDED.puntos_por_peso,
    puntos_bienvenida = EXCLUDED.puntos_bienvenida,
    nombre_puntos = EXCLUDED.nombre_puntos,
    mostrar_gasto_en_pase = EXCLUDED.mostrar_gasto_en_pase,
    promo_activa = CASE WHEN p_config ? 'promo_activa' THEN EXCLUDED.promo_activa ELSE public.config_dinamicas_lealtad.promo_activa END,
    promo_texto = CASE WHEN p_config ? 'promo_texto' THEN EXCLUDED.promo_texto ELSE public.config_dinamicas_lealtad.promo_texto END,
    promo_inicio = CASE WHEN p_config ? 'promo_inicio' THEN EXCLUDED.promo_inicio ELSE public.config_dinamicas_lealtad.promo_inicio END,
    promo_fin = CASE WHEN p_config ? 'promo_fin' THEN EXCLUDED.promo_fin ELSE public.config_dinamicas_lealtad.promo_fin END,
    cumple_activo = CASE WHEN p_config ? 'cumple_activo' THEN EXCLUDED.cumple_activo ELSE public.config_dinamicas_lealtad.cumple_activo END,
    cumple_texto = CASE WHEN p_config ? 'cumple_texto' THEN EXCLUDED.cumple_texto ELSE public.config_dinamicas_lealtad.cumple_texto END,
    actualizado_en = now();

  DELETE FROM public.niveles_lealtad WHERE tenant_id = p_tenant_id;
  INSERT INTO public.niveles_lealtad (tenant_id, nombre, descuento_pct, gasto_minimo)
  SELECT p_tenant_id, btrim(e ->> 'nombre'), (e ->> 'descuento_pct')::numeric, (e ->> 'gasto_minimo')::numeric
  FROM jsonb_array_elements(p_niveles) e;

  RETURN jsonb_build_object('ok', true, 'niveles', v_n);
END;
$$;

-- Entrega el regalo de cumpleanos una vez al año, en el mes de cumpleanos de la clienta (hora de Mexico).
CREATE OR REPLACE FUNCTION public.entregar_cumple_lealtad(p_tarjeta_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  t public.tarjetas_lealtad%ROWTYPE;
  v_anio smallint := extract(year FROM (now() AT TIME ZONE 'America/Mexico_City'))::smallint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autorizado'; END IF;
  IF NOT public.authorize('sales.create') THEN RAISE EXCEPTION 'No tienes permiso para entregar regalos'; END IF;
  SELECT * INTO t FROM public.tarjetas_lealtad WHERE id = p_tarjeta_id FOR UPDATE;
  IF t.id IS NULL OR NOT (t.tenant_id IN (SELECT public.user_tenant_ids())) THEN RAISE EXCEPTION 'No autorizado'; END IF;
  IF NOT public._cumple_disponible_lealtad(t.id) THEN
    RAISE EXCEPTION 'El regalo de cumpleaños no está disponible para esta tarjeta';
  END IF;
  INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, usuario_id, nota)
  VALUES (t.tenant_id, t.id, 'cumple', 1, auth.uid(), 'Regalo de cumpleaños');
  UPDATE public.tarjetas_lealtad SET cumple_canjeado_anio = v_anio WHERE id = t.id;
  RETURN public._estado_dinamicas_lealtad(t.id);
END;
$$;

-- La tarjeta publica suma la promo vigente y si hay regalo de cumpleanos (nunca el gasto exacto).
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
        'regla_vip', t.regla_vip,
        'promo_texto', public._promo_vigente_lealtad(tn.id),
        'cumple_disponible', public._cumple_disponible_lealtad(t.id)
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

REVOKE ALL ON FUNCTION public.entregar_cumple_lealtad(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.entregar_cumple_lealtad(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public._promo_vigente_lealtad(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._cumple_disponible_lealtad(uuid) FROM PUBLIC, anon, authenticated;
