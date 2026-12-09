-- 161 · Cobro dividido: motor y puertas de cobro con `p_pagos` (jsonb, opcional)
-- Sin `p_pagos` todo se comporta como siempre (pestanas abiertas, terminal, pedidos).
-- Cada tramo: {metodo_pago, tarjeta_tipo?, monto, recibido?, referencia?}.
-- Se parte de la definicion VIVA de cada funcion (pg_get_functiondef) y se parchea con
-- reemplazos que deben calzar exactamente una vez (si no, la migracion falla y no cambia nada).
-- DROP + CREATE de cada firma: un parametro nuevo crearia overloads que PostgREST no sabe elegir.

CREATE OR REPLACE FUNCTION pg_temp.rep(s text, o text, n text) RETURNS text
LANGUAGE plpgsql AS $f$
BEGIN
  IF (length(s) - length(replace(s, o, ''))) / greatest(length(o), 1) <> 1 THEN
    RAISE EXCEPTION 'El parche no calza exactamente una vez: %', left(o, 80);
  END IF;
  RETURN replace(s, o, n);
END $f$;

DO $mig$
DECLARE
  d text;
  par text[];
  i int;
  patches jsonb;
BEGIN
  -- ===== motor =====
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_crear_venta_desde_items';
  FOR par IN SELECT ARRAY[a, b] FROM (VALUES
    ($q$p_tope_descuento_pct numeric DEFAULT NULL::numeric)$q$, $q$p_tope_descuento_pct numeric DEFAULT NULL::numeric, p_pagos jsonb DEFAULT NULL::jsonb)$q$),
    ($q$  v_toma DECIMAL(10,3);
BEGIN$q$, $q$  v_toma DECIMAL(10,3);
  -- 161: cobro dividido
  v_metodo public.metodo_pago := p_metodo_pago;
  v_pago JSONB;
  v_n_pagos INT := 0;
  v_suma_pagos DECIMAL(12,2) := 0;
  v_efectivo_neto DECIMAL(12,2) := 0;
  v_efectivo_recibido DECIMAL(12,2) := 0;
  v_credito DECIMAL(12,2) := 0;
  v_mayor DECIMAL(12,2) := -1;
  v_pm TEXT;
  v_pt TEXT;
  v_pmonto DECIMAL(12,2);
  v_prec DECIMAL(12,2);
  v_monto_rec DECIMAL(10,2);
BEGIN$q$),
    ($q$  IF p_monto_recibido IS NOT NULL THEN
    IF p_monto_recibido < v_total THEN
      RAISE EXCEPTION 'El monto recibido ($%) es menor al total de la venta ($%)', p_monto_recibido, v_total;
    END IF;
    v_cambio := ROUND((p_monto_recibido - v_total)::NUMERIC, 2);
  ELSE
    v_cambio := NULL;
  END IF;
$q$, $q$  IF p_pagos IS NOT NULL AND jsonb_typeof(p_pagos) = 'array'
     AND jsonb_array_length(p_pagos) > 0 AND v_total > 0 THEN
    -- 161: pagos por metodo. Cada tramo cubre `monto` del total; en efectivo
    -- `recibido` es lo que entrego el cliente (el cambio sale solo de ahi).
    IF jsonb_array_length(p_pagos) > 6 THEN
      RAISE EXCEPTION 'Un cobro admite hasta 6 formas de pago';
    END IF;
    FOR v_pago IN SELECT e FROM jsonb_array_elements(p_pagos) AS e LOOP
      v_pm := v_pago ->> 'metodo_pago';
      v_pt := NULLIF(v_pago ->> 'tarjeta_tipo', '');
      v_pmonto := ROUND(COALESCE((v_pago ->> 'monto')::NUMERIC, 0), 2);
      IF v_pm IS NULL OR v_pm NOT IN ('EFECTIVO', 'TARJETA', 'TRANSFERENCIA', 'CREDITO') THEN
        RAISE EXCEPTION 'Forma de pago no valida en el cobro dividido: %', COALESCE(v_pm, 'vacia');
      END IF;
      IF v_pmonto <= 0 THEN
        RAISE EXCEPTION 'Cada forma de pago debe tener un monto mayor a cero';
      END IF;
      IF v_pm = 'TARJETA' AND (v_pt IS NULL OR v_pt NOT IN ('DEBITO', 'CREDITO')) THEN
        RAISE EXCEPTION 'Elige si la tarjeta es de debito o de credito';
      END IF;
      IF v_pm = 'CREDITO' THEN
        IF p_cliente_id IS NULL THEN
          RAISE EXCEPTION 'Selecciona un cliente para la venta a credito';
        END IF;
        v_credito := v_credito + v_pmonto;
      END IF;
      IF v_pm = 'EFECTIVO' THEN
        v_prec := ROUND(COALESCE((v_pago ->> 'recibido')::NUMERIC, v_pmonto), 2);
        IF v_prec < v_pmonto THEN
          RAISE EXCEPTION 'El efectivo recibido ($%) es menor a lo que cubre ($%)', v_prec, v_pmonto;
        END IF;
        v_efectivo_neto := v_efectivo_neto + v_pmonto;
        v_efectivo_recibido := v_efectivo_recibido + v_prec;
      END IF;
      v_suma_pagos := v_suma_pagos + v_pmonto;
      v_n_pagos := v_n_pagos + 1;
      IF v_pmonto > v_mayor THEN
        v_mayor := v_pmonto;
        v_metodo := v_pm::public.metodo_pago;
      END IF;
    END LOOP;
    IF v_suma_pagos <> v_total THEN
      RAISE EXCEPTION 'Los pagos ($%) no coinciden con el total de la venta ($%)', v_suma_pagos, v_total;
    END IF;
    IF v_efectivo_neto > 0 THEN
      v_monto_rec := v_efectivo_recibido;
      v_cambio := ROUND(v_efectivo_recibido - v_efectivo_neto, 2);
    ELSE
      v_monto_rec := NULL;
      v_cambio := NULL;
    END IF;
  ELSE
    v_n_pagos := 0;
    v_monto_rec := p_monto_recibido;
    IF p_monto_recibido IS NOT NULL THEN
      IF p_monto_recibido < v_total THEN
        RAISE EXCEPTION 'El monto recibido ($%) es menor al total de la venta ($%)', p_monto_recibido, v_total;
      END IF;
      v_cambio := ROUND((p_monto_recibido - v_total)::NUMERIC, 2);
    ELSE
      v_cambio := NULL;
    END IF;
    IF p_metodo_pago = 'CREDITO' THEN
      v_credito := v_total;
    END IF;
  END IF;
$q$),
    ($q$idempotency_key, origen, requiere_revision, total_cobrado, lista_precio_id, sucursal_id
  ) VALUES ($q$, $q$idempotency_key, origen, requiere_revision, total_cobrado, lista_precio_id, sucursal_id, pago_mixto
  ) VALUES ($q$),
    ($q$    p_metodo_pago, 'COMPLETADA', p_notas,
    p_monto_recibido, v_cambio, v_fecha_venta,$q$, $q$    v_metodo, 'COMPLETADA', p_notas,
    v_monto_rec, v_cambio, v_fecha_venta,$q$),
    ($q$p_idempotency_key, p_origen, v_requiere_revision, p_total_cobrado, v_lista_id, v_sucursal_id
  )
  RETURNING id INTO v_venta_id;$q$, $q$p_idempotency_key, p_origen, v_requiere_revision, p_total_cobrado, v_lista_id, v_sucursal_id, (v_n_pagos > 1)
  )
  RETURNING id INTO v_venta_id;

  -- 161: los tramos del pago (un renglon por forma de pago).
  IF v_n_pagos > 0 THEN
    FOR v_pago IN SELECT e FROM jsonb_array_elements(p_pagos) AS e LOOP
      INSERT INTO public.venta_pagos (
        tenant_id, venta_id, metodo_pago, tarjeta_tipo, monto, monto_recibido, cambio, referencia
      ) VALUES (
        p_tenant_id, v_venta_id, (v_pago ->> 'metodo_pago')::public.metodo_pago,
        CASE WHEN v_pago ->> 'metodo_pago' = 'TARJETA' THEN NULLIF(v_pago ->> 'tarjeta_tipo', '') END,
        ROUND((v_pago ->> 'monto')::NUMERIC, 2),
        CASE WHEN v_pago ->> 'metodo_pago' = 'EFECTIVO'
          THEN ROUND(COALESCE((v_pago ->> 'recibido')::NUMERIC, (v_pago ->> 'monto')::NUMERIC), 2) END,
        CASE WHEN v_pago ->> 'metodo_pago' = 'EFECTIVO'
          THEN ROUND(COALESCE((v_pago ->> 'recibido')::NUMERIC, (v_pago ->> 'monto')::NUMERIC)
                     - (v_pago ->> 'monto')::NUMERIC, 2) END,
        LEFT(NULLIF(BTRIM(v_pago ->> 'referencia'), ''), 40)
      );
    END LOOP;
  ELSIF v_total > 0 THEN
    INSERT INTO public.venta_pagos (tenant_id, venta_id, metodo_pago, monto, monto_recibido, cambio)
    VALUES (
      p_tenant_id, v_venta_id, p_metodo_pago, v_total,
      CASE WHEN p_metodo_pago = 'EFECTIVO' THEN v_monto_rec END,
      CASE WHEN p_metodo_pago = 'EFECTIVO' THEN v_cambio END
    );
  END IF;
$q$),
    ($q$  IF p_metodo_pago = 'CREDITO' THEN
    UPDATE public.clientes
    SET saldo_pendiente = saldo_pendiente + v_total$q$, $q$  IF v_credito > 0 THEN
    UPDATE public.clientes
    SET saldo_pendiente = saldo_pendiente + v_credito$q$),
    ($q$  IF v_caja_id IS NOT NULL THEN
    INSERT INTO public.movimientos_caja (caja_id, tipo, monto, descripcion, fecha)
    VALUES (
      v_caja_id, 'VENTA', v_total,
      'Venta #' || LEFT(v_venta_id::text, 8) || ' - ' || p_metodo_pago::text$q$, $q$  -- 161: con pagos por metodo solo el EFECTIVO NETO entra al cajon.
  IF v_caja_id IS NOT NULL AND (v_n_pagos = 0 OR v_efectivo_neto > 0) THEN
    INSERT INTO public.movimientos_caja (caja_id, tipo, monto, descripcion, fecha)
    VALUES (
      v_caja_id, 'VENTA', CASE WHEN v_n_pagos = 0 THEN v_total ELSE v_efectivo_neto END,
      'Venta #' || LEFT(v_venta_id::text, 8) || ' - '
        || CASE WHEN v_n_pagos > 1 THEN 'MIXTO' ELSE v_metodo::text END$q$)
  ) AS t(a, b) LOOP
    d := pg_temp.rep(d, par[1], par[2]);
  END LOOP;
  DROP FUNCTION public._crear_venta_desde_items(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, boolean, text, uuid, numeric);
  EXECUTE d;
  REVOKE ALL ON FUNCTION public._crear_venta_desde_items(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, boolean, text, uuid, numeric, jsonb) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public._crear_venta_desde_items(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, boolean, text, uuid, numeric, jsonb) TO service_role;

  -- ===== complete_sale =====
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'complete_sale';
  d := pg_temp.rep(d, 'p_lista_precio_id uuid DEFAULT NULL::uuid)', 'p_lista_precio_id uuid DEFAULT NULL::uuid, p_pagos jsonb DEFAULT NULL::jsonb)');
  d := pg_temp.rep(d, $q$CASE WHEN public.authorize('sales.discount_unlimited') THEN NULL ELSE 10 END
  );$q$, $q$CASE WHEN public.authorize('sales.discount_unlimited') THEN NULL ELSE 10 END,
    p_pagos
  );$q$);
  DROP FUNCTION public.complete_sale(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid);
  EXECUTE d;
  REVOKE ALL ON FUNCTION public.complete_sale(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid, jsonb) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.complete_sale(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid, jsonb) TO authenticated, service_role;

  -- ===== complete_sale_lealtad =====
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'complete_sale_lealtad';
  d := pg_temp.rep(d, 'p_canjear boolean DEFAULT false)', 'p_canjear boolean DEFAULT false, p_pagos jsonb DEFAULT NULL::jsonb)');
  d := pg_temp.rep(d, 'p_lista_precio_id, NULL);', 'p_lista_precio_id, NULL, p_pagos);');
  DROP FUNCTION public.complete_sale_lealtad(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid, uuid, boolean);
  EXECUTE d;
  REVOKE ALL ON FUNCTION public.complete_sale_lealtad(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid, uuid, boolean, jsonb) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.complete_sale_lealtad(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid, uuid, boolean, jsonb) TO authenticated, service_role;

  -- ===== complete_sale_dinamicas =====
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'complete_sale_dinamicas';
  d := pg_temp.rep(d, 'p_usar_cupon boolean DEFAULT false)', 'p_usar_cupon boolean DEFAULT false, p_pagos jsonb DEFAULT NULL::jsonb)');
  d := pg_temp.rep(d, $q$(p_origen = 'offline'), p_origen, p_lista_precio_id, NULL
  );$q$, $q$(p_origen = 'offline'), p_origen, p_lista_precio_id, NULL, p_pagos
  );$q$);
  DROP FUNCTION public.complete_sale_dinamicas(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid, uuid, boolean, integer, boolean, boolean);
  EXECUTE d;
  REVOKE ALL ON FUNCTION public.complete_sale_dinamicas(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid, uuid, boolean, integer, boolean, boolean, jsonb) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.complete_sale_dinamicas(uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, timestamptz, uuid, numeric, text, uuid, uuid, boolean, integer, boolean, boolean, jsonb) TO authenticated, service_role;

  -- ===== corregir_venta =====
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'corregir_venta';
  d := pg_temp.rep(d, 'p_lista_precio_id uuid DEFAULT NULL::uuid)', 'p_lista_precio_id uuid DEFAULT NULL::uuid, p_pagos jsonb DEFAULT NULL::jsonb)');
  d := pg_temp.rep(d, $q$CASE WHEN public.authorize('sales.discount_unlimited') THEN NULL ELSE 10 END
  );$q$, $q$CASE WHEN public.authorize('sales.discount_unlimited') THEN NULL ELSE 10 END,
    p_pagos
  );$q$);
  DROP FUNCTION public.corregir_venta(uuid, text, uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, uuid, numeric, uuid);
  EXECUTE d;
  REVOKE ALL ON FUNCTION public.corregir_venta(uuid, text, uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, uuid, numeric, uuid, jsonb) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.corregir_venta(uuid, text, uuid, uuid, uuid, public.metodo_pago, jsonb, boolean, text, numeric, uuid, uuid, numeric, uuid, jsonb) TO authenticated, service_role;
END $mig$;
