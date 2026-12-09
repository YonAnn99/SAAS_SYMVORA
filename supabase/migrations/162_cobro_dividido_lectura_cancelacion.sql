-- 162 · Cobro dividido: lectura (detalle, historial, estado de cuenta) y cancelación
-- Se parchea la definición VIVA de cada función (ver 161); un parche que no calza
-- exactamente una vez hace fallar la migración completa y no cambia nada.
--  · detalle_venta: agrega `pago_mixto` y `pagos` (los tramos).
--  · listar_ventas: agrega `pago_mixto` y `tarjeta_tipo` (DROP + CREATE: es TABLE; misma lista de parámetros).
--  · estado_cuenta_cliente: una venta mixta con tramo de crédito entra, por el monto fiado.
--  · _cancelar_venta: a la caja solo vuelve el EFECTIVO; crédito rebaja solo el tramo fiado.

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
BEGIN
  -- ===== detalle_venta =====
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'detalle_venta';
  d := pg_temp.rep(d, $q$    'cambio', v_venta.cambio,$q$, $q$    'cambio', v_venta.cambio,
    'pago_mixto', v_venta.pago_mixto,
    'pagos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'metodo_pago', vp.metodo_pago,
        'tarjeta_tipo', vp.tarjeta_tipo,
        'monto', vp.monto,
        'monto_recibido', vp.monto_recibido,
        'cambio', vp.cambio,
        'referencia', vp.referencia
      ) ORDER BY vp.creado_en, vp.id)
      FROM public.venta_pagos vp
      WHERE vp.venta_id = v_venta.id
    ), '[]'::jsonb),$q$);
  EXECUTE d;

  -- ===== listar_ventas =====
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'listar_ventas';
  d := pg_temp.rep(d, 'cajero_nombre text, total_filas bigint)', 'cajero_nombre text, total_filas bigint, pago_mixto boolean, tarjeta_tipo text)');
  d := pg_temp.rep(d, $q$         COUNT(*) OVER () AS total_filas
$q$, $q$         COUNT(*) OVER () AS total_filas,
         v.pago_mixto,
         (SELECT vp.tarjeta_tipo FROM public.venta_pagos vp
          WHERE vp.venta_id = v.id AND vp.metodo_pago = 'TARJETA'
          ORDER BY vp.monto DESC LIMIT 1)
$q$);
  DROP FUNCTION public.listar_ventas(uuid, timestamptz, timestamptz, uuid, integer, integer, uuid, uuid);
  EXECUTE d;
  REVOKE ALL ON FUNCTION public.listar_ventas(uuid, timestamptz, timestamptz, uuid, integer, integer, uuid, uuid) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.listar_ventas(uuid, timestamptz, timestamptz, uuid, integer, integer, uuid, uuid) TO authenticated, service_role;

  -- ===== estado_cuenta_cliente =====
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'estado_cuenta_cliente';
  d := pg_temp.rep(d, $q$             'total', v.total,$q$, $q$             'total', COALESCE((SELECT SUM(vp.monto) FROM public.venta_pagos vp
                                WHERE vp.venta_id = v.id AND vp.metodo_pago = 'CREDITO'), v.total),$q$);
  d := pg_temp.rep(d, $q$      AND v.metodo_pago = 'CREDITO'
$q$, $q$      AND (v.metodo_pago = 'CREDITO' OR EXISTS (
            SELECT 1 FROM public.venta_pagos vp
            WHERE vp.venta_id = v.id AND vp.metodo_pago = 'CREDITO'))
$q$);
  EXECUTE d;

  -- ===== _cancelar_venta =====
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_cancelar_venta';
  d := pg_temp.rep(d, $q$  v_terminal boolean;
BEGIN$q$, $q$  v_terminal boolean;
  v_credito numeric := 0;
  v_efectivo numeric := 0;
  v_otros numeric := 0;
  v_n_pagos int := 0;
BEGIN$q$);
  d := pg_temp.rep(d, $q$  IF v_venta.metodo_pago = 'CREDITO' AND v_venta.cliente_id IS NOT NULL THEN
    SELECT saldo_pendiente INTO v_saldo FROM public.clientes WHERE id = v_venta.cliente_id FOR UPDATE;
    v_rebaja := LEAST(v_venta.total, GREATEST(COALESCE(v_saldo, 0), 0));
    v_excedente := v_venta.total - v_rebaja;$q$, $q$  -- 162: cuanto de la venta fue credito, efectivo y otros medios (por tramo).
  SELECT COUNT(*),
         COALESCE(SUM(monto) FILTER (WHERE metodo_pago = 'CREDITO'), 0),
         COALESCE(SUM(monto) FILTER (WHERE metodo_pago = 'EFECTIVO'), 0),
         COALESCE(SUM(monto) FILTER (WHERE metodo_pago NOT IN ('CREDITO', 'EFECTIVO')), 0)
  INTO v_n_pagos, v_credito, v_efectivo, v_otros
  FROM public.venta_pagos WHERE venta_id = p_venta_id;
  IF v_n_pagos = 0 THEN
    v_credito := CASE WHEN v_venta.metodo_pago = 'CREDITO' THEN v_venta.total ELSE 0 END;
    v_efectivo := CASE WHEN v_venta.metodo_pago = 'EFECTIVO' THEN v_venta.total ELSE 0 END;
    v_otros := v_venta.total - v_credito - v_efectivo;
  END IF;

  IF v_credito > 0 AND v_venta.cliente_id IS NOT NULL THEN
    SELECT saldo_pendiente INTO v_saldo FROM public.clientes WHERE id = v_venta.cliente_id FOR UPDATE;
    v_rebaja := LEAST(v_credito, GREATEST(COALESCE(v_saldo, 0), 0));
    v_excedente := v_credito - v_rebaja;$q$);
  d := pg_temp.rep(d, $q$  IF v_venta.metodo_pago <> 'CREDITO' THEN
    SELECT c.id INTO v_caja_venta$q$, $q$  IF v_efectivo + v_otros > 0 THEN
    SELECT c.id INTO v_caja_venta$q$);
  d := pg_temp.rep(d, $q$      IF v_venta.metodo_pago = 'EFECTIVO' THEN
        SELECT c.id INTO v_caja_actor$q$, $q$      IF v_efectivo > 0 THEN
        SELECT c.id INTO v_caja_actor$q$);
  d := pg_temp.rep(d, $q$            v_caja_actor, 'SALIDA', v_venta.total,$q$, $q$            v_caja_actor, 'SALIDA', v_efectivo,$q$);
  d := pg_temp.rep(d, $q$          v_devuelto := v_venta.total;$q$, $q$          v_devuelto := v_efectivo;$q$);
  d := pg_temp.rep(d, $q$          v_sin_caja := true;
        END IF;
      ELSE
        v_fuera_de_caja := true;
      END IF;$q$, $q$          v_sin_caja := true;
        END IF;
      END IF;
      IF v_otros > 0 THEN
        v_fuera_de_caja := true;
      END IF;$q$);
  EXECUTE d;
END $mig$;
