-- 153: dinámicas de lealtad (niveles por gasto histórico, cashback en puntos, regla VIP) para el
-- negocio con `tenants.plan_especial = 'armada'` (migración 150). Fase 1 del plan de Armada.
--
-- Aditiva. NO toca `complete_sale_lealtad` ni `complete_sale`: el POS usa la función nueva
-- `complete_sale_dinamicas` solo cuando el negocio tiene el plan especial. Los demás negocios
-- siguen con las mismas funciones de hoy.
--
-- Orden de descuentos (igual en TS, `features/lealtad/dinamicas.ts`):
--   manual -> premio de sellos -> nivel (% de lo que queda) -> canje de puntos.
-- Gasto histórico = suma de ventas COMPLETADAS del cliente (derivado; cancelar una venta lo ajusta).
-- Un punto = un peso de descuento.

-- ---------------------------------------------------------------------------
-- 1. Configuración por negocio y niveles
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.config_dinamicas_lealtad (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  niveles_activos boolean NOT NULL DEFAULT false,
  cashback_activo boolean NOT NULL DEFAULT false,
  cashback_pct numeric(5,2) NOT NULL DEFAULT 5 CHECK (cashback_pct BETWEEN 0 AND 50),
  puntos_por_peso integer NOT NULL DEFAULT 1 CHECK (puntos_por_peso BETWEEN 1 AND 100),
  puntos_bienvenida integer NOT NULL DEFAULT 50 CHECK (puntos_bienvenida BETWEEN 0 AND 10000),
  nombre_puntos text NOT NULL DEFAULT 'Puntos Armada' CHECK (char_length(nombre_puntos) BETWEEN 1 AND 40),
  mostrar_gasto_en_pase boolean NOT NULL DEFAULT true,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.niveles_lealtad (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (char_length(nombre) BETWEEN 1 AND 40),
  descuento_pct numeric(5,2) NOT NULL CHECK (descuento_pct BETWEEN 0 AND 50),
  gasto_minimo numeric(12,2) NOT NULL CHECK (gasto_minimo >= 0),
  UNIQUE (tenant_id, gasto_minimo)
);

ALTER TABLE public.config_dinamicas_lealtad ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.niveles_lealtad ENABLE ROW LEVEL SECURITY;

-- Lectura para los miembros del negocio. Escritura: solo por RPC (sin políticas de escritura).
DROP POLICY IF EXISTS config_dinamicas_select ON public.config_dinamicas_lealtad;
CREATE POLICY config_dinamicas_select ON public.config_dinamicas_lealtad
  FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT public.user_tenant_ids()));

DROP POLICY IF EXISTS niveles_lealtad_select ON public.niveles_lealtad;
CREATE POLICY niveles_lealtad_select ON public.niveles_lealtad
  FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT public.user_tenant_ids()));

REVOKE ALL ON public.config_dinamicas_lealtad FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.niveles_lealtad FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.config_dinamicas_lealtad TO authenticated;
GRANT SELECT ON public.niveles_lealtad TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Columnas nuevas de la tarjeta y tipos de movimiento
-- ---------------------------------------------------------------------------

ALTER TABLE public.tarjetas_lealtad
  ADD COLUMN IF NOT EXISTS puntos integer NOT NULL DEFAULT 0 CHECK (puntos >= 0),
  ADD COLUMN IF NOT EXISTS regla_vip text
    CHECK (regla_vip IS NULL OR char_length(regla_vip) BETWEEN 1 AND 80),
  ADD COLUMN IF NOT EXISTS permite_niveles boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS permite_cashback boolean NOT NULL DEFAULT true;

ALTER TABLE public.movimientos_lealtad DROP CONSTRAINT IF EXISTS movimientos_lealtad_tipo_check;
ALTER TABLE public.movimientos_lealtad ADD CONSTRAINT movimientos_lealtad_tipo_check
  CHECK (tipo = ANY (ARRAY['sello','canje','ajuste','cashback','bienvenida','canje_puntos','ajuste_puntos']));

-- ---------------------------------------------------------------------------
-- 3. Auxiliares (solo los llaman funciones SECURITY DEFINER)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._dinamicas_activas(p_tenant uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenants t
    JOIN public.config_dinamicas_lealtad c ON c.tenant_id = t.id
    WHERE t.id = p_tenant AND t.plan_especial = 'armada'
  );
$$;

CREATE OR REPLACE FUNCTION public._gasto_historico_lealtad(p_tenant uuid, p_cliente uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(SUM(v.total), 0)
  FROM public.ventas v
  WHERE v.tenant_id = p_tenant
    AND v.cliente_id = p_cliente
    AND v.estado = 'COMPLETADA';
$$;

CREATE OR REPLACE FUNCTION public._nivel_lealtad_de(p_tenant uuid, p_gasto numeric)
RETURNS public.niveles_lealtad
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT n.*
  FROM public.niveles_lealtad n
  WHERE n.tenant_id = p_tenant
    AND n.gasto_minimo <= COALESCE(p_gasto, 0)
  ORDER BY n.gasto_minimo DESC
  LIMIT 1;
$$;

-- Reparte un monto de descuento entre los renglones, en orden, sin pasar de lo que cuesta cada uno.
CREATE OR REPLACE FUNCTION public._repartir_descuento_lealtad(
  p_tenant uuid, p_items jsonb, p_monto numeric, p_lista uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_items jsonb := p_items;
  v_restante numeric := COALESCE(p_monto, 0);
  v_item jsonb;
  v_precio numeric;
  v_linea numeric;
  v_desc numeric;
  v_aplicar numeric;
BEGIN
  FOR i IN 0 .. jsonb_array_length(v_items) - 1 LOOP
    EXIT WHEN v_restante <= 0;
    v_item := v_items -> i;
    v_precio := public._precio_unitario_lealtad(
      p_tenant, (v_item ->> 'productId')::uuid, NULLIF(v_item ->> 'varianteId', '')::uuid, p_lista
    );
    v_linea := ROUND(v_precio * COALESCE((v_item ->> 'cantidad')::numeric, 0), 2);
    v_desc := LEAST(GREATEST(ROUND(COALESCE((v_item ->> 'descuento')::numeric, 0), 2), 0), v_linea);
    v_aplicar := LEAST(v_restante, v_linea - v_desc);
    IF v_aplicar > 0 THEN
      v_items := jsonb_set(v_items, ARRAY[i::text, 'descuento'], to_jsonb(v_desc + v_aplicar));
      v_restante := v_restante - v_aplicar;
    END IF;
  END LOOP;
  RETURN v_items;
END;
$$;

-- Estado de las dinámicas de una tarjeta. Lo usan el POS, el panel y la función de cobro.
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
    -- El descuento de nivel se aplica solo sin regla VIP: con VIP lo aplica el cajero a mano.
    'descuento_de_nivel_aplicable', COALESCE(c.niveles_activos, false) AND t.permite_niveles AND t.regla_vip IS NULL
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Bienvenida: al crear una tarjeta de un negocio con cashback
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._trg_bienvenida_lealtad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c public.config_dinamicas_lealtad%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.config_dinamicas_lealtad WHERE tenant_id = NEW.tenant_id;
  IF c.tenant_id IS NULL OR NOT c.cashback_activo OR c.puntos_bienvenida <= 0 THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, nota)
  VALUES (NEW.tenant_id, NEW.id, 'bienvenida', c.puntos_bienvenida, 'Bienvenida');
  UPDATE public.tarjetas_lealtad SET puntos = puntos + c.puntos_bienvenida WHERE id = NEW.id;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Un fallo de bienvenida nunca debe impedir crear la tarjeta.
  RAISE WARNING 'bienvenida de lealtad fallo: %', SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bienvenida_lealtad ON public.tarjetas_lealtad;
CREATE TRIGGER trg_bienvenida_lealtad
  AFTER INSERT ON public.tarjetas_lealtad
  FOR EACH ROW
  EXECUTE FUNCTION public._trg_bienvenida_lealtad();

-- ---------------------------------------------------------------------------
-- 5. Reversa de puntos al cancelar una venta (no se reescribe `_cancelar_venta`)
-- ---------------------------------------------------------------------------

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
      WHERE m.venta_id = NEW.id AND m.tipo IN ('cashback', 'canje_puntos')
      GROUP BY m.tarjeta_id
    LOOP
      IF r.neto IS NULL OR r.neto = 0 THEN
        CONTINUE;
      END IF;
      SELECT puntos INTO v_actual FROM public.tarjetas_lealtad WHERE id = r.tarjeta_id FOR UPDATE;
      -- Se revierte el neto (cashback suma, canje resta), sin dejar saldo negativo.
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
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'reversa de puntos de lealtad fallo: %', SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_revertir_puntos_venta ON public.ventas;
CREATE TRIGGER trg_revertir_puntos_venta
  AFTER UPDATE OF estado ON public.ventas
  FOR EACH ROW
  EXECUTE FUNCTION public._trg_revertir_puntos_venta();

-- ---------------------------------------------------------------------------
-- 6. Cobro con dinámicas: copia de complete_sale_lealtad (115) + nivel + cashback + canje de puntos
-- ---------------------------------------------------------------------------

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
  p_canjear_puntos integer DEFAULT 0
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
  v_restante numeric;
  v_aplicar numeric;
  v_encontrado boolean := false;
  v_sello boolean := false;
  v_canjeado boolean := false;
  v_gasto_antes numeric;
  v_nivel_pct numeric := 0;
  v_nivel_monto numeric := 0;
  v_canje_monto integer := 0;
  v_ganados integer := 0;
  v_total numeric;
BEGIN
  -- Comprobaciones iguales a complete_sale_lealtad.
  IF v_caller IS NULL OR v_caller <> p_usuario_id THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La venta debe incluir al menos un producto';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships
    WHERE user_id = v_caller AND tenant_id = p_tenant_id
  ) THEN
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

  -- Reintento del mismo cobro: la venta ya existe; la tarjeta no se vuelve a tocar.
  IF p_idempotency_key IS NOT NULL THEN
    SELECT to_jsonb(v.*) INTO v_venta
    FROM public.ventas v
    WHERE v.idempotency_key = p_idempotency_key AND v.tenant_id = p_tenant_id;
    IF v_venta IS NOT NULL THEN
      RETURN v_venta || jsonb_build_object(
        'lealtad',
        COALESCE(public._estado_tarjeta_lealtad(p_tarjeta_id), '{}'::jsonb)
          || jsonb_build_object('reintento', true)
      );
    END IF;
  END IF;

  -- La tarjeta se bloquea antes que los productos (mismo orden que complete_sale_lealtad).
  SELECT * INTO v_tarjeta
  FROM public.tarjetas_lealtad
  WHERE id = p_tarjeta_id AND tenant_id = p_tenant_id
  FOR UPDATE;
  IF v_tarjeta.id IS NULL THEN
    RAISE EXCEPTION 'Tarjeta de lealtad invalida para este negocio';
  END IF;
  IF p_cliente_id IS NOT NULL AND p_cliente_id <> v_tarjeta.cliente_id THEN
    RAISE EXCEPTION 'La tarjeta de lealtad es de otro cliente';
  END IF;

  SELECT * INTO v_programa FROM public.programas_lealtad WHERE id = v_tarjeta.programa_id;
  v_vigente := v_programa.activo AND v_tarjeta.activa;
  SELECT * INTO v_config FROM public.config_dinamicas_lealtad WHERE tenant_id = p_tenant_id;

  -- El nivel se decide con el gasto ANTES de esta venta.
  v_gasto_antes := public._gasto_historico_lealtad(p_tenant_id, v_tarjeta.cliente_id);

  IF p_canjear THEN
    IF NOT v_vigente THEN
      RAISE EXCEPTION 'El programa de lealtad no esta activo';
    END IF;
    IF v_tarjeta.sellos < v_programa.sellos_meta THEN
      RAISE EXCEPTION 'La tarjeta aun no completa sus sellos (% de %)',
        v_tarjeta.sellos, v_programa.sellos_meta;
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

  -- Subtotal y descuento manual con precios del servidor; tope del cajero sobre el descuento manual.
  FOR i IN 0 .. jsonb_array_length(p_items) - 1 LOOP
    v_item := p_items -> i;
    v_precio := public._precio_unitario_lealtad(
      p_tenant_id,
      (v_item ->> 'productId')::uuid,
      NULLIF(v_item ->> 'varianteId', '')::uuid,
      p_lista_precio_id
    );
    v_linea := ROUND(v_precio * COALESCE((v_item ->> 'cantidad')::numeric, 0), 2);
    v_subtotal := v_subtotal + v_linea;
    v_manual := v_manual + LEAST(GREATEST(ROUND(COALESCE((v_item ->> 'descuento')::numeric, 0), 2), 0), v_linea);
  END LOOP;

  IF NOT public.authorize('sales.discount_unlimited')
     AND v_manual > ROUND(v_subtotal * 10 / 100, 2) THEN
    RAISE EXCEPTION 'El descuento supera el máximo permitido (10 %% del ticket)';
  END IF;

  -- 1) Premio de sellos (idéntico a complete_sale_lealtad).
  IF p_canjear THEN
    IF v_programa.premio_tipo = 'producto' THEN
      FOR i IN 0 .. jsonb_array_length(v_items) - 1 LOOP
        v_item := v_items -> i;
        IF (v_item ->> 'productId')::uuid = v_programa.premio_producto_id
           AND (v_programa.premio_variante_id IS NULL
                OR NULLIF(v_item ->> 'varianteId', '')::uuid = v_programa.premio_variante_id) THEN
          v_precio := public._precio_unitario_lealtad(
            p_tenant_id, (v_item ->> 'productId')::uuid,
            NULLIF(v_item ->> 'varianteId', '')::uuid, p_lista_precio_id
          );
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
      v_premio := CASE
        WHEN v_programa.premio_tipo = 'monto' THEN v_programa.premio_valor
        ELSE ROUND((v_subtotal - v_manual) * v_programa.premio_valor / 100, 2)
      END;
      v_premio := LEAST(v_premio, v_subtotal - v_manual);
      v_items := public._repartir_descuento_lealtad(p_tenant_id, v_items, v_premio, p_lista_precio_id);
    END IF;
  END IF;

  -- 2) Nivel por gasto histórico, sobre lo que queda. Con regla VIP no aplica (lo aplica el cajero).
  IF v_config.niveles_activos AND v_tarjeta.permite_niveles AND v_tarjeta.regla_vip IS NULL THEN
    v_nivel := public._nivel_lealtad_de(p_tenant_id, v_gasto_antes);
    IF v_nivel.id IS NOT NULL THEN
      v_nivel_pct := v_nivel.descuento_pct;
      v_nivel_monto := ROUND((v_subtotal - v_manual - v_premio) * v_nivel_pct / 100, 2);
      IF v_nivel_monto > 0 THEN
        v_items := public._repartir_descuento_lealtad(p_tenant_id, v_items, v_nivel_monto, p_lista_precio_id);
      END IF;
    END IF;
  END IF;

  -- 3) Canje de puntos, hasta lo que falta por pagar (entero, 1 punto = 1 peso).
  IF p_canjear_puntos > 0 THEN
    v_canje_monto := LEAST(p_canjear_puntos, FLOOR(v_subtotal - v_manual - v_premio - v_nivel_monto))::integer;
    IF v_canje_monto > 0 THEN
      v_items := public._repartir_descuento_lealtad(p_tenant_id, v_items, v_canje_monto, p_lista_precio_id);
    ELSE
      v_canje_monto := 0;
    END IF;
  END IF;

  -- La venta, con el motor de siempre. Tope NULL: ya se validó arriba.
  v_venta := public._crear_venta_desde_items(
    p_tenant_id, v_caller, v_tarjeta.cliente_id, p_metodo_pago, v_items,
    p_include_iva, p_notas, p_monto_recibido,
    p_idempotency_key, p_fecha_venta, p_caja_id, p_total_cobrado,
    (p_origen = 'offline'), p_origen, p_lista_precio_id, NULL
  );
  v_venta_id := (v_venta ->> 'id')::uuid;
  v_total := (v_venta ->> 'total')::numeric;

  -- Canje de puntos (idempotente por venta).
  IF v_canje_monto > 0 THEN
    INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, venta_id, usuario_id, nota)
    VALUES (p_tenant_id, v_tarjeta.id, 'canje_puntos', -v_canje_monto, v_venta_id, v_caller,
            'Canje de ' || v_config.nombre_puntos)
    ON CONFLICT (venta_id, tipo) WHERE venta_id IS NOT NULL DO NOTHING;
    IF FOUND THEN
      UPDATE public.tarjetas_lealtad SET puntos = puntos - v_canje_monto WHERE id = v_tarjeta.id;
    END IF;
  END IF;

  -- Cashback sobre el total ya rebajado (1 punto = 1 peso, por cada cashback_pct %).
  IF v_config.cashback_activo AND v_tarjeta.permite_cashback THEN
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

  -- 4) Sellos y premio de sellos (idénticos a complete_sale_lealtad).
  IF p_canjear THEN
    INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, venta_id, usuario_id, nota)
    VALUES (p_tenant_id, v_tarjeta.id, 'canje', -v_programa.sellos_meta, v_venta_id, v_caller,
            'Premio: ' || v_programa.premio_descripcion)
    ON CONFLICT (venta_id, tipo) WHERE venta_id IS NOT NULL DO NOTHING;
    IF FOUND THEN
      UPDATE public.tarjetas_lealtad
      SET sellos = sellos - v_programa.sellos_meta,
          premios_canjeados = premios_canjeados + 1,
          ultima_visita = now()
      WHERE id = v_tarjeta.id;
      v_canjeado := true;
    END IF;
  ELSIF v_vigente AND v_total >= v_programa.compra_minima THEN
    INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, venta_id, usuario_id)
    VALUES (p_tenant_id, v_tarjeta.id, 'sello', 1, v_venta_id, v_caller)
    ON CONFLICT (venta_id, tipo) WHERE venta_id IS NOT NULL DO NOTHING;
    IF FOUND THEN
      UPDATE public.tarjetas_lealtad SET sellos = sellos + 1, ultima_visita = now() WHERE id = v_tarjeta.id;
      v_sello := true;
    END IF;
  ELSE
    UPDATE public.tarjetas_lealtad SET ultima_visita = now() WHERE id = v_tarjeta.id;
  END IF;

  RETURN v_venta || jsonb_build_object(
    'lealtad',
    public._estado_tarjeta_lealtad(v_tarjeta.id)
      || public._estado_dinamicas_lealtad(v_tarjeta.id)
      || jsonb_build_object(
        'sello_sumado', v_sello,
        'premio_canjeado', v_canjeado,
        'premio_monto', v_premio,
        'nivel_pct', v_nivel_pct,
        'nivel_monto', v_nivel_monto,
        'puntos_canjeados', v_canje_monto,
        'puntos_ganados', v_ganados
      )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_sale_dinamicas(
  uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid,
  timestamptz, uuid, numeric, text, uuid, uuid, boolean, integer
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_sale_dinamicas(
  uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid,
  timestamptz, uuid, numeric, text, uuid, uuid, boolean, integer
) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. RPC para el panel: estado, ajuste de puntos, regla VIP y permisos, configuración
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.estado_dinamicas_tarjeta(p_tarjeta_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tenant uuid;
BEGIN
  SELECT tenant_id INTO v_tenant FROM public.tarjetas_lealtad WHERE id = p_tarjeta_id;
  IF v_tenant IS NULL OR NOT (v_tenant IN (SELECT public.user_tenant_ids())) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  RETURN public._estado_dinamicas_lealtad(p_tarjeta_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.ajustar_puntos_lealtad(p_tarjeta_id uuid, p_cantidad integer, p_nota text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  t public.tarjetas_lealtad%ROWTYPE;
  v_nota text := btrim(COALESCE(p_nota, ''));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF NOT public.authorize('loyalty.manage') THEN
    RAISE EXCEPTION 'No tienes permiso para ajustar puntos';
  END IF;
  IF p_cantidad IS NULL OR p_cantidad = 0 THEN
    RAISE EXCEPTION 'La cantidad no puede ser cero';
  END IF;
  IF char_length(v_nota) < 3 OR char_length(v_nota) > 200 THEN
    RAISE EXCEPTION 'El motivo debe tener entre 3 y 200 caracteres';
  END IF;
  SELECT * INTO t FROM public.tarjetas_lealtad WHERE id = p_tarjeta_id FOR UPDATE;
  IF t.id IS NULL OR NOT (t.tenant_id IN (SELECT public.user_tenant_ids())) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF t.puntos + p_cantidad < 0 THEN
    RAISE EXCEPTION 'No puede quedar un saldo negativo (saldo actual: %)', t.puntos;
  END IF;
  INSERT INTO public.movimientos_lealtad (tenant_id, tarjeta_id, tipo, cantidad, usuario_id, nota)
  VALUES (t.tenant_id, t.id, 'ajuste_puntos', p_cantidad, auth.uid(), v_nota);
  UPDATE public.tarjetas_lealtad SET puntos = puntos + p_cantidad WHERE id = t.id;
  RETURN public._estado_dinamicas_lealtad(t.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.configurar_tarjeta_dinamicas(
  p_tarjeta_id uuid, p_regla_vip text, p_permite_niveles boolean, p_permite_cashback boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  t public.tarjetas_lealtad%ROWTYPE;
  v_regla text := NULLIF(btrim(COALESCE(p_regla_vip, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF NOT public.authorize('loyalty.manage') THEN
    RAISE EXCEPTION 'No tienes permiso para configurar tarjetas';
  END IF;
  IF p_permite_niveles IS NULL OR p_permite_cashback IS NULL THEN
    RAISE EXCEPTION 'Faltan los permisos de la tarjeta';
  END IF;
  IF v_regla IS NOT NULL AND char_length(v_regla) > 80 THEN
    RAISE EXCEPTION 'La regla VIP no puede pasar de 80 caracteres';
  END IF;
  SELECT * INTO t FROM public.tarjetas_lealtad WHERE id = p_tarjeta_id FOR UPDATE;
  IF t.id IS NULL OR NOT (t.tenant_id IN (SELECT public.user_tenant_ids())) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  UPDATE public.tarjetas_lealtad
     SET regla_vip = v_regla,
         permite_niveles = p_permite_niveles,
         permite_cashback = p_permite_cashback
   WHERE id = t.id;
  RETURN public._estado_dinamicas_lealtad(t.id);
END;
$$;

-- Guarda la configuración y reemplaza los niveles de un negocio con plan especial.
CREATE OR REPLACE FUNCTION public.guardar_config_dinamicas(p_tenant_id uuid, p_config jsonb, p_niveles jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_n integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF NOT public.authorize('loyalty.manage') THEN
    RAISE EXCEPTION 'No tienes permiso para configurar la lealtad';
  END IF;
  IF NOT (p_tenant_id IN (SELECT public.user_tenant_ids())) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = p_tenant_id AND plan_especial = 'armada') THEN
    RAISE EXCEPTION 'Este negocio no tiene las dinámicas de lealtad';
  END IF;
  IF p_niveles IS NULL OR jsonb_typeof(p_niveles) <> 'array' THEN
    RAISE EXCEPTION 'Faltan los niveles';
  END IF;
  v_n := jsonb_array_length(p_niveles);
  IF v_n < 1 OR v_n > 10 THEN
    RAISE EXCEPTION 'Debe haber entre 1 y 10 niveles';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_niveles) e WHERE (e ->> 'gasto_minimo')::numeric = 0
  ) THEN
    RAISE EXCEPTION 'Uno de los niveles debe empezar en $0';
  END IF;
  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN
    RAISE EXCEPTION 'Falta la configuración';
  END IF;

  INSERT INTO public.config_dinamicas_lealtad (
    tenant_id, niveles_activos, cashback_activo, cashback_pct, puntos_por_peso,
    puntos_bienvenida, nombre_puntos, mostrar_gasto_en_pase, actualizado_en
  ) VALUES (
    p_tenant_id,
    (p_config ->> 'niveles_activos')::boolean,
    (p_config ->> 'cashback_activo')::boolean,
    (p_config ->> 'cashback_pct')::numeric,
    (p_config ->> 'puntos_por_peso')::integer,
    (p_config ->> 'puntos_bienvenida')::integer,
    btrim(p_config ->> 'nombre_puntos'),
    (p_config ->> 'mostrar_gasto_en_pase')::boolean,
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
    actualizado_en = now();

  DELETE FROM public.niveles_lealtad WHERE tenant_id = p_tenant_id;
  INSERT INTO public.niveles_lealtad (tenant_id, nombre, descuento_pct, gasto_minimo)
  SELECT p_tenant_id, btrim(e ->> 'nombre'), (e ->> 'descuento_pct')::numeric, (e ->> 'gasto_minimo')::numeric
  FROM jsonb_array_elements(p_niveles) e;

  RETURN jsonb_build_object('ok', true, 'niveles', v_n);
END;
$$;

REVOKE ALL ON FUNCTION public.estado_dinamicas_tarjeta(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.estado_dinamicas_tarjeta(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.ajustar_puntos_lealtad(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ajustar_puntos_lealtad(uuid, integer, text) TO authenticated;
REVOKE ALL ON FUNCTION public.configurar_tarjeta_dinamicas(uuid, text, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.configurar_tarjeta_dinamicas(uuid, text, boolean, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.guardar_config_dinamicas(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guardar_config_dinamicas(uuid, jsonb, jsonb) TO authenticated;

-- Auxiliares: solo las llaman funciones SECURITY DEFINER (corren como dueño).
REVOKE ALL ON FUNCTION public._dinamicas_activas(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._gasto_historico_lealtad(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._nivel_lealtad_de(uuid, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._repartir_descuento_lealtad(uuid, jsonb, numeric, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._estado_dinamicas_lealtad(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._trg_bienvenida_lealtad() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._trg_revertir_puntos_venta() FROM PUBLIC, anon, authenticated;
