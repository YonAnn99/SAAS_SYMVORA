-- 156: tarjeta compartida y cupon de reactivacion del plan especial (Armada). Fase 2, parte B.
--
-- Esta parte SI toca el cobro del plan Armada: `complete_sale_dinamicas` gana dos parametros
-- (`p_prestada`, `p_usar_cupon`). Se borra la firma de 17 parametros y se crea la de 19; solo la llama
-- el POS de Armada. `complete_sale_lealtad` y `complete_sale` no se tocan.
--
-- Reglas (de Armada, `motor.ts` / `registrar_compra`):
--  - Cupon: descuenta `reactivacion_pct` de lo que queda tras el premio de sellos, EN LUGAR del nivel.
--    Sin regla VIP. Se consume al usarlo y vuelve si la venta se cancela.
--  - Tarjeta prestada: el amigo compra con la tarjeta del titular. Recibe el descuento de nivel del titular;
--    la venta no lleva cliente (no suma al gasto del titular), no suma sello ni cashback, no canjea nada,
--    y el titular recibe `compartida_bono_pts` puntos.

ALTER TABLE public.config_dinamicas_lealtad
  ADD COLUMN IF NOT EXISTS compartida_activa boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS compartida_bono_pts integer NOT NULL DEFAULT 50 CHECK (compartida_bono_pts BETWEEN 0 AND 10000),
  ADD COLUMN IF NOT EXISTS reactivacion_dias integer NOT NULL DEFAULT 45 CHECK (reactivacion_dias BETWEEN 7 AND 365),
  ADD COLUMN IF NOT EXISTS reactivacion_pct numeric(5,2) NOT NULL DEFAULT 25 CHECK (reactivacion_pct BETWEEN 0 AND 50),
  ADD COLUMN IF NOT EXISTS reactivacion_texto text CHECK (reactivacion_texto IS NULL OR char_length(reactivacion_texto) <= 80);

ALTER TABLE public.tarjetas_lealtad
  ADD COLUMN IF NOT EXISTS cupon_reactivacion boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cupon_emitido_en timestamptz,
  ADD COLUMN IF NOT EXISTS permite_compartida boolean NOT NULL DEFAULT true;

ALTER TABLE public.movimientos_lealtad DROP CONSTRAINT IF EXISTS movimientos_lealtad_tipo_check;
ALTER TABLE public.movimientos_lealtad ADD CONSTRAINT movimientos_lealtad_tipo_check
  CHECK (tipo = ANY (ARRAY['sello','canje','ajuste','cashback','bienvenida','canje_puntos','ajuste_puntos','cumple','bono_compartida','cupon']));

-- Estado de las dinamicas: suma lo de la parte B.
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
  SELECT * INTO s FROM public.niveles_lealtad WHERE tenant_id = t.tenant_id AND gasto_minimo > v_gasto ORDER BY gasto_minimo LIMIT 1;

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
    'cumple_disponible', public._cumple_disponible_lealtad(t.id),
    'compartida_activa', COALESCE(c.compartida_activa, false),
    'permite_compartida', t.permite_compartida,
    'compartida_bono_pts', COALESCE(c.compartida_bono_pts, 0),
    'cupon_disponible', t.cupon_reactivacion AND t.regla_vip IS NULL,
    'reactivacion_pct', COALESCE(c.reactivacion_pct, 0),
    'reactivacion_dias', COALESCE(c.reactivacion_dias, 45),
    'reactivacion_texto', c.reactivacion_texto,
    'inactiva', t.ultima_visita IS NOT NULL AND t.ultima_visita < now() - make_interval(days => COALESCE(c.reactivacion_dias, 45))
  );
END;
$$;

-- Emite (o retira) el cupon de regreso. Solo a tarjetas inactivas.
CREATE OR REPLACE FUNCTION public.emitir_cupon_lealtad(p_tarjeta_id uuid, p_activo boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  t public.tarjetas_lealtad%ROWTYPE;
  c public.config_dinamicas_lealtad%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autorizado'; END IF;
  IF NOT public.authorize('loyalty.manage') THEN RAISE EXCEPTION 'No tienes permiso para emitir cupones'; END IF;
  IF p_activo IS NULL THEN RAISE EXCEPTION 'Falta indicar si se emite o se retira'; END IF;
  SELECT * INTO t FROM public.tarjetas_lealtad WHERE id = p_tarjeta_id FOR UPDATE;
  IF t.id IS NULL OR NOT (t.tenant_id IN (SELECT public.user_tenant_ids())) THEN RAISE EXCEPTION 'No autorizado'; END IF;
  SELECT * INTO c FROM public.config_dinamicas_lealtad WHERE tenant_id = t.tenant_id;
  IF c.tenant_id IS NULL THEN RAISE EXCEPTION 'Este negocio no tiene las dinámicas de lealtad'; END IF;
  IF p_activo THEN
    IF t.ultima_visita IS NULL OR t.ultima_visita >= now() - make_interval(days => c.reactivacion_dias) THEN
      RAISE EXCEPTION 'Solo se emite a tarjetas sin venir hace % días', c.reactivacion_dias;
    END IF;
    UPDATE public.tarjetas_lealtad SET cupon_reactivacion = true, cupon_emitido_en = now() WHERE id = t.id;
  ELSE
    UPDATE public.tarjetas_lealtad SET cupon_reactivacion = false WHERE id = t.id;
  END IF;
  RETURN public._estado_dinamicas_lealtad(t.id);
END;
$$;

-- Configuracion de la parte B (claves opcionales: si no vienen, se conservan).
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

  INSERT INTO public.config_dinamicas_lealtad (tenant_id, niveles_activos, cashback_activo, cashback_pct, puntos_por_peso, puntos_bienvenida, nombre_puntos, mostrar_gasto_en_pase,
    promo_activa, promo_texto, promo_inicio, promo_fin, cumple_activo, cumple_texto,
    compartida_activa, compartida_bono_pts, reactivacion_dias, reactivacion_pct, reactivacion_texto, actualizado_en)
  VALUES (p_tenant_id, (p_config ->> 'niveles_activos')::boolean, (p_config ->> 'cashback_activo')::boolean, (p_config ->> 'cashback_pct')::numeric,
    (p_config ->> 'puntos_por_peso')::integer, (p_config ->> 'puntos_bienvenida')::integer, btrim(p_config ->> 'nombre_puntos'), (p_config ->> 'mostrar_gasto_en_pase')::boolean,
    COALESCE((p_config ->> 'promo_activa')::boolean, false), NULLIF(btrim(p_config ->> 'promo_texto'), ''), NULLIF(p_config ->> 'promo_inicio', '')::date,
    NULLIF(p_config ->> 'promo_fin', '')::date, COALESCE((p_config ->> 'cumple_activo')::boolean, false), NULLIF(btrim(p_config ->> 'cumple_texto'), ''),
    COALESCE((p_config ->> 'compartida_activa')::boolean, false), COALESCE((p_config ->> 'compartida_bono_pts')::integer, 50),
    COALESCE((p_config ->> 'reactivacion_dias')::integer, 45), COALESCE((p_config ->> 'reactivacion_pct')::numeric, 25),
    NULLIF(btrim(p_config ->> 'reactivacion_texto'), ''), now())
  ON CONFLICT (tenant_id) DO UPDATE SET niveles_activos = EXCLUDED.niveles_activos, cashback_activo = EXCLUDED.cashback_activo, cashback_pct = EXCLUDED.cashback_pct,
    puntos_por_peso = EXCLUDED.puntos_por_peso, puntos_bienvenida = EXCLUDED.puntos_bienvenida, nombre_puntos = EXCLUDED.nombre_puntos, mostrar_gasto_en_pase = EXCLUDED.mostrar_gasto_en_pase,
    promo_activa = CASE WHEN p_config ? 'promo_activa' THEN EXCLUDED.promo_activa ELSE public.config_dinamicas_lealtad.promo_activa END,
    promo_texto = CASE WHEN p_config ? 'promo_texto' THEN EXCLUDED.promo_texto ELSE public.config_dinamicas_lealtad.promo_texto END,
    promo_inicio = CASE WHEN p_config ? 'promo_inicio' THEN EXCLUDED.promo_inicio ELSE public.config_dinamicas_lealtad.promo_inicio END,
    promo_fin = CASE WHEN p_config ? 'promo_fin' THEN EXCLUDED.promo_fin ELSE public.config_dinamicas_lealtad.promo_fin END,
    cumple_activo = CASE WHEN p_config ? 'cumple_activo' THEN EXCLUDED.cumple_activo ELSE public.config_dinamicas_lealtad.cumple_activo END,
    cumple_texto = CASE WHEN p_config ? 'cumple_texto' THEN EXCLUDED.cumple_texto ELSE public.config_dinamicas_lealtad.cumple_texto END,
    compartida_activa = CASE WHEN p_config ? 'compartida_activa' THEN EXCLUDED.compartida_activa ELSE public.config_dinamicas_lealtad.compartida_activa END,
    compartida_bono_pts = CASE WHEN p_config ? 'compartida_bono_pts' THEN EXCLUDED.compartida_bono_pts ELSE public.config_dinamicas_lealtad.compartida_bono_pts END,
    reactivacion_dias = CASE WHEN p_config ? 'reactivacion_dias' THEN EXCLUDED.reactivacion_dias ELSE public.config_dinamicas_lealtad.reactivacion_dias END,
    reactivacion_pct = CASE WHEN p_config ? 'reactivacion_pct' THEN EXCLUDED.reactivacion_pct ELSE public.config_dinamicas_lealtad.reactivacion_pct END,
    reactivacion_texto = CASE WHEN p_config ? 'reactivacion_texto' THEN EXCLUDED.reactivacion_texto ELSE public.config_dinamicas_lealtad.reactivacion_texto END,
    actualizado_en = now();

  DELETE FROM public.niveles_lealtad WHERE tenant_id = p_tenant_id;
  INSERT INTO public.niveles_lealtad (tenant_id, nombre, descuento_pct, gasto_minimo)
  SELECT p_tenant_id, btrim(e ->> 'nombre'), (e ->> 'descuento_pct')::numeric, (e ->> 'gasto_minimo')::numeric FROM jsonb_array_elements(p_niveles) e;
  RETURN jsonb_build_object('ok', true, 'niveles', v_n);
END;
$$;

-- Reversa de puntos al cancelar: tambien el bono de la compartida, y el cupon vuelve a estar disponible.
CREATE OR REPLACE FUNCTION public._trg_revertir_puntos_venta()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  r record;
  v_actual integer;
  v_cambio integer;
BEGIN
  IF NEW.estado = 'CANCELADA' AND OLD.estado IS DISTINCT FROM 'CANCELADA' THEN
    FOR r IN
      SELECT m.tarjeta_id, SUM(m.cantidad) AS neto
      FROM public.movimientos_lealtad m
      WHERE m.venta_id = NEW.id AND m.tipo IN ('cashback', 'canje_puntos', 'bono_compartida')
      GROUP BY m.tarjeta_id
    LOOP
      IF r.neto IS NULL OR r.neto = 0 THEN
        CONTINUE;
      END IF;
      SELECT puntos INTO v_actual FROM public.tarjetas_lealtad WHERE id = r.tarjeta_id FOR UPDATE;
      v_cambio := GREATEST(v_actual - r.neto, 0) - v_actual;
      IF v_cambio <> 0 THEN
        INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, venta_id, nota)
        VALUES (NEW.tenant_id, r.tarjeta_id, 'ajuste_puntos', v_cambio, NEW.id, 'Venta cancelada: puntos revertidos')
        ON CONFLICT (venta_id, tipo) WHERE venta_id IS NOT NULL DO NOTHING;
        IF FOUND THEN
          UPDATE public.tarjetas_lealtad SET puntos = v_actual + v_cambio WHERE id = r.tarjeta_id;
        END IF;
      END IF;
    END LOOP;

    -- Si la venta uso el cupon de regreso, vuelve a estar disponible.
    UPDATE public.tarjetas_lealtad t
       SET cupon_reactivacion = true
     WHERE t.id IN (SELECT m.tarjeta_id FROM public.movimientos_lealtad m WHERE m.venta_id = NEW.id AND m.tipo = 'cupon');
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'reversa de puntos de lealtad fallo: %', SQLERRM;
  RETURN NEW;
END;
$$;

-- Cobro con dinamicas (plan Armada): nivel, cupon, canje de puntos, tarjeta compartida, cashback.
DROP FUNCTION IF EXISTS public.complete_sale_dinamicas(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid, uuid, boolean, integer);

CREATE OR REPLACE FUNCTION public.complete_sale_dinamicas(
  p_tenant_id uuid,
  p_usuario_id uuid,
  p_cliente_id uuid DEFAULT NULL,
  p_metodo_pago public.metodo_pago DEFAULT 'EFECTIVO',
  p_items jsonb DEFAULT NULL,
  p_include_iva boolean DEFAULT true,
  p_notas text DEFAULT NULL,
  p_monto_recibido numeric DEFAULT NULL,
  p_idempotency_key uuid DEFAULT NULL,
  p_fecha_venta timestamptz DEFAULT NULL,
  p_caja_id uuid DEFAULT NULL,
  p_total_cobrado numeric DEFAULT NULL,
  p_origen text DEFAULT 'online',
  p_lista_precio_id uuid DEFAULT NULL,
  p_tarjeta_id uuid DEFAULT NULL,
  p_canjear boolean DEFAULT false,
  p_canjear_puntos integer DEFAULT 0,
  p_prestada boolean DEFAULT false,
  p_usar_cupon boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_tarjeta public.tarjetas_lealtad%ROWTYPE;
  v_programa public.programas_lealtad%ROWTYPE;
  v_config public.config_dinamicas_lealtad%ROWTYPE;
  v_nivel public.niveles_lealtad%ROWTYPE;
  v_vigente boolean;
  v_items jsonb := p_items;
  v_item jsonb;
  v_venta jsonb;
  v_venta_id uuid;
  v_precio numeric;
  v_linea numeric;
  v_desc numeric;
  v_subtotal numeric := 0;
  v_manual numeric := 0;
  v_premio numeric := 0;
  v_aplicar numeric;
  v_encontrado boolean := false;
  v_sello boolean := false;
  v_canjeado boolean := false;
  v_gasto_antes numeric;
  v_nivel_pct numeric := 0;
  v_nivel_monto numeric := 0;
  v_cupon_monto numeric := 0;
  v_canje_monto integer := 0;
  v_ganados integer := 0;
  v_bono integer := 0;
  v_total numeric;
  v_prestada boolean := COALESCE(p_prestada, false);
BEGIN
  IF v_caller IS NULL OR v_caller <> p_usuario_id THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La venta debe incluir al menos un producto';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tenant_memberships WHERE user_id = v_caller AND tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'No perteneces a este negocio';
  END IF;
  IF NOT public.authorize('sales.create') THEN
    RAISE EXCEPTION 'No tienes permiso para registrar ventas';
  END IF;
  IF p_tarjeta_id IS NULL THEN
    RAISE EXCEPTION 'Falta la tarjeta de lealtad';
  END IF;
  IF NOT public._dinamicas_activas(p_tenant_id) THEN
    RAISE EXCEPTION 'Este negocio no tiene las dinámicas de lealtad activas';
  END IF;
  IF p_canjear_puntos IS NULL OR p_canjear_puntos < 0 THEN
    RAISE EXCEPTION 'Los puntos a canjear no pueden ser negativos';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT to_jsonb(v.*) INTO v_venta FROM public.ventas v WHERE v.idempotency_key = p_idempotency_key AND v.tenant_id = p_tenant_id;
    IF v_venta IS NOT NULL THEN
      RETURN v_venta || jsonb_build_object('lealtad', COALESCE(public._estado_tarjeta_lealtad(p_tarjeta_id), '{}'::jsonb) || jsonb_build_object('reintento', true));
    END IF;
  END IF;

  SELECT * INTO v_tarjeta FROM public.tarjetas_lealtad WHERE id = p_tarjeta_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF v_tarjeta.id IS NULL THEN
    RAISE EXCEPTION 'Tarjeta de lealtad invalida para este negocio';
  END IF;
  IF p_cliente_id IS NOT NULL AND p_cliente_id <> v_tarjeta.cliente_id THEN
    RAISE EXCEPTION 'La tarjeta de lealtad es de otro cliente';
  END IF;

  SELECT * INTO v_programa FROM public.programas_lealtad WHERE id = v_tarjeta.programa_id;
  v_vigente := v_programa.activo AND v_tarjeta.activa;
  SELECT * INTO v_config FROM public.config_dinamicas_lealtad WHERE tenant_id = p_tenant_id;
  v_gasto_antes := public._gasto_historico_lealtad(p_tenant_id, v_tarjeta.cliente_id);

  -- Tarjeta compartida: el titular decide si la presta; no se puede canjear nada con ella.
  IF v_prestada THEN
    IF NOT (v_config.compartida_activa AND v_tarjeta.permite_compartida) THEN
      RAISE EXCEPTION 'La tarjeta compartida no está activa para esta tarjeta';
    END IF;
    IF p_canjear OR COALESCE(p_canjear_puntos, 0) > 0 OR COALESCE(p_usar_cupon, false) THEN
      RAISE EXCEPTION 'Con la tarjeta compartida no se puede canjear nada';
    END IF;
  END IF;

  -- Cupon de regreso: un solo uso, sin VIP y sin tarjeta prestada.
  IF COALESCE(p_usar_cupon, false) THEN
    IF NOT v_tarjeta.cupon_reactivacion THEN
      RAISE EXCEPTION 'La tarjeta no tiene cupón de regreso disponible';
    END IF;
    IF v_tarjeta.regla_vip IS NOT NULL THEN
      RAISE EXCEPTION 'Con regla VIP no aplica el cupón de regreso';
    END IF;
  END IF;

  IF p_canjear THEN
    IF NOT v_vigente THEN
      RAISE EXCEPTION 'El programa de lealtad no esta activo';
    END IF;
    IF v_tarjeta.sellos < v_programa.sellos_meta THEN
      RAISE EXCEPTION 'La tarjeta aun no completa sus sellos (% de %)', v_tarjeta.sellos, v_programa.sellos_meta;
    END IF;
  END IF;

  IF p_canjear_puntos > 0 THEN
    IF NOT v_config.cashback_activo OR NOT v_tarjeta.permite_cashback THEN
      RAISE EXCEPTION 'Los puntos no están activos para esta tarjeta';
    END IF;
    IF p_canjear_puntos > v_tarjeta.puntos THEN
      RAISE EXCEPTION 'La tarjeta tiene % puntos', v_tarjeta.puntos;
    END IF;
  END IF;

  FOR i IN 0 .. jsonb_array_length(p_items) - 1 LOOP
    v_item := p_items -> i;
    v_precio := public._precio_unitario_lealtad(p_tenant_id, (v_item ->> 'productId')::uuid, NULLIF(v_item ->> 'varianteId', '')::uuid, p_lista_precio_id);
    v_linea := ROUND(v_precio * COALESCE((v_item ->> 'cantidad')::numeric, 0), 2);
    v_subtotal := v_subtotal + v_linea;
    v_manual := v_manual + LEAST(GREATEST(ROUND(COALESCE((v_item ->> 'descuento')::numeric, 0), 2), 0), v_linea);
  END LOOP;

  IF NOT public.authorize('sales.discount_unlimited') AND v_manual > ROUND(v_subtotal * 10 / 100, 2) THEN
    RAISE EXCEPTION 'El descuento supera el máximo permitido (10 %% del ticket)';
  END IF;

  -- 1) Premio de sellos.
  IF p_canjear THEN
    IF v_programa.premio_tipo = 'producto' THEN
      FOR i IN 0 .. jsonb_array_length(v_items) - 1 LOOP
        v_item := v_items -> i;
        IF (v_item ->> 'productId')::uuid = v_programa.premio_producto_id
           AND (v_programa.premio_variante_id IS NULL OR NULLIF(v_item ->> 'varianteId', '')::uuid = v_programa.premio_variante_id) THEN
          v_precio := public._precio_unitario_lealtad(p_tenant_id, (v_item ->> 'productId')::uuid, NULLIF(v_item ->> 'varianteId', '')::uuid, p_lista_precio_id);
          v_linea := ROUND(v_precio * (v_item ->> 'cantidad')::numeric, 2);
          v_desc := LEAST(GREATEST(ROUND(COALESCE((v_item ->> 'descuento')::numeric, 0), 2), 0), v_linea);
          v_aplicar := LEAST(v_precio, v_linea - v_desc);
          v_items := jsonb_set(v_items, ARRAY[i::text, 'descuento'], to_jsonb(v_desc + v_aplicar));
          v_premio := v_aplicar;
          v_encontrado := true;
          EXIT;
        END IF;
      END LOOP;
      IF NOT v_encontrado THEN
        RAISE EXCEPTION 'Agrega al carrito el producto del premio';
      END IF;
    ELSE
      v_premio := CASE WHEN v_programa.premio_tipo = 'monto' THEN v_programa.premio_valor
                       ELSE ROUND((v_subtotal - v_manual) * v_programa.premio_valor / 100, 2) END;
      v_premio := LEAST(v_premio, v_subtotal - v_manual);
      v_items := public._repartir_descuento_lealtad(p_tenant_id, v_items, v_premio, p_lista_precio_id);
    END IF;
  END IF;

  -- 2) Cupon de regreso, EN LUGAR del nivel.
  IF COALESCE(p_usar_cupon, false) THEN
    v_cupon_monto := ROUND((v_subtotal - v_manual - v_premio) * v_config.reactivacion_pct / 100, 2);
    IF v_cupon_monto > 0 THEN
      v_items := public._repartir_descuento_lealtad(p_tenant_id, v_items, v_cupon_monto, p_lista_precio_id);
    END IF;
  -- 3) Nivel por gasto historico (el del titular si la tarjeta es prestada).
  ELSIF v_config.niveles_activos AND v_tarjeta.permite_niveles AND v_tarjeta.regla_vip IS NULL THEN
    v_nivel := public._nivel_lealtad_de(p_tenant_id, v_gasto_antes);
    IF v_nivel.id IS NOT NULL THEN
      v_nivel_pct := v_nivel.descuento_pct;
      v_nivel_monto := ROUND((v_subtotal - v_manual - v_premio) * v_nivel_pct / 100, 2);
      IF v_nivel_monto > 0 THEN
        v_items := public._repartir_descuento_lealtad(p_tenant_id, v_items, v_nivel_monto, p_lista_precio_id);
      END IF;
    END IF;
  END IF;

  -- 4) Canje de puntos, hasta lo que falta por pagar.
  IF p_canjear_puntos > 0 THEN
    v_canje_monto := LEAST(p_canjear_puntos, FLOOR(v_subtotal - v_manual - v_premio - v_nivel_monto - v_cupon_monto))::integer;
    IF v_canje_monto > 0 THEN
      v_items := public._repartir_descuento_lealtad(p_tenant_id, v_items, v_canje_monto, p_lista_precio_id);
    ELSE
      v_canje_monto := 0;
    END IF;
  END IF;

  v_venta := public._crear_venta_desde_items(
    p_tenant_id, v_caller,
    CASE WHEN v_prestada THEN NULL ELSE v_tarjeta.cliente_id END,
    p_metodo_pago, v_items, p_include_iva, p_notas, p_monto_recibido,
    p_idempotency_key, p_fecha_venta, p_caja_id, p_total_cobrado,
    (p_origen = 'offline'), p_origen, p_lista_precio_id, NULL
  );
  v_venta_id := (v_venta ->> 'id')::uuid;
  v_total := (v_venta ->> 'total')::numeric;

  IF v_canje_monto > 0 THEN
    INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, venta_id, usuario_id, nota)
    VALUES (p_tenant_id, v_tarjeta.id, 'canje_puntos', -v_canje_monto, v_venta_id, v_caller, 'Canje de ' || v_config.nombre_puntos)
    ON CONFLICT (venta_id, tipo) WHERE venta_id IS NOT NULL DO NOTHING;
    IF FOUND THEN
      UPDATE public.tarjetas_lealtad SET puntos = puntos - v_canje_monto WHERE id = v_tarjeta.id;
    END IF;
  END IF;

  -- Cupon usado: se consume en esta venta.
  IF COALESCE(p_usar_cupon, false) AND v_cupon_monto > 0 THEN
    INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, venta_id, usuario_id, nota)
    VALUES (p_tenant_id, v_tarjeta.id, 'cupon', 1, v_venta_id, v_caller, 'Cupón de regreso ' || v_config.reactivacion_pct || ' %')
    ON CONFLICT (venta_id, tipo) WHERE venta_id IS NOT NULL DO NOTHING;
    IF FOUND THEN
      UPDATE public.tarjetas_lealtad SET cupon_reactivacion = false WHERE id = v_tarjeta.id;
    END IF;
  END IF;

  -- Tarjeta compartida: el titular recibe el bono; la venta no suma a su gasto, sellos ni cashback.
  IF v_prestada AND v_config.compartida_bono_pts > 0 THEN
    INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, venta_id, usuario_id, nota)
    VALUES (p_tenant_id, v_tarjeta.id, 'bono_compartida', v_config.compartida_bono_pts, v_venta_id, v_caller, 'Bono por tarjeta compartida')
    ON CONFLICT (venta_id, tipo) WHERE venta_id IS NOT NULL DO NOTHING;
    IF FOUND THEN
      UPDATE public.tarjetas_lealtad SET puntos = puntos + v_config.compartida_bono_pts WHERE id = v_tarjeta.id;
      v_bono := v_config.compartida_bono_pts;
    END IF;
  END IF;

  IF v_config.cashback_activo AND v_tarjeta.permite_cashback AND NOT v_prestada THEN
    v_ganados := FLOOR(v_total * v_config.cashback_pct / 100)::integer * v_config.puntos_por_peso;
  END IF;
  IF v_ganados > 0 THEN
    INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, venta_id, usuario_id, nota)
    VALUES (p_tenant_id, v_tarjeta.id, 'cashback', v_ganados, v_venta_id, v_caller, 'Cashback de la compra')
    ON CONFLICT (venta_id, tipo) WHERE venta_id IS NOT NULL DO NOTHING;
    IF FOUND THEN
      UPDATE public.tarjetas_lealtad SET puntos = puntos + v_ganados WHERE id = v_tarjeta.id;
    ELSE
      v_ganados := 0;
    END IF;
  END IF;

  -- 5) Sellos (no aplican a la tarjeta prestada ni al canje de la venta).
  IF p_canjear THEN
    INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, venta_id, usuario_id, nota)
    VALUES (p_tenant_id, v_tarjeta.id, 'canje', -v_programa.sellos_meta, v_venta_id, v_caller, 'Premio: ' || v_programa.premio_descripcion)
    ON CONFLICT (venta_id, tipo) WHERE venta_id IS NOT NULL DO NOTHING;
    IF FOUND THEN
      UPDATE public.tarjetas_lealtad
      SET sellos = sellos - v_programa.sellos_meta, premios_canjeados = premios_canjeados + 1, ultima_visita = now()
      WHERE id = v_tarjeta.id;
      v_canjeado := true;
    END IF;
  ELSIF NOT v_prestada AND v_vigente AND v_total >= v_programa.compra_minima THEN
    INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, venta_id, usuario_id)
    VALUES (p_tenant_id, v_tarjeta.id, 'sello', 1, v_venta_id, v_caller)
    ON CONFLICT (venta_id, tipo) WHERE venta_id IS NOT NULL DO NOTHING;
    IF FOUND THEN
      UPDATE public.tarjetas_lealtad SET sellos = sellos + 1, ultima_visita = now() WHERE id = v_tarjeta.id;
      v_sello := true;
    END IF;
  ELSIF NOT v_prestada THEN
    UPDATE public.tarjetas_lealtad SET ultima_visita = now() WHERE id = v_tarjeta.id;
  END IF;

  RETURN v_venta || jsonb_build_object('lealtad',
    public._estado_tarjeta_lealtad(v_tarjeta.id)
      || public._estado_dinamicas_lealtad(v_tarjeta.id)
      || jsonb_build_object(
        'sello_sumado', v_sello,
        'premio_canjeado', v_canjeado,
        'premio_monto', v_premio,
        'nivel_pct', v_nivel_pct,
        'nivel_monto', v_nivel_monto,
        'cupon_monto', v_cupon_monto,
        'puntos_canjeados', v_canje_monto,
        'puntos_ganados', v_ganados,
        'bono_compartida', v_bono,
        'prestada', v_prestada
      ));
END;
$$;

REVOKE ALL ON FUNCTION public.complete_sale_dinamicas(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid, uuid, boolean, integer, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_sale_dinamicas(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid, uuid, boolean, integer, boolean, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.emitir_cupon_lealtad(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.emitir_cupon_lealtad(uuid, boolean) TO authenticated;
