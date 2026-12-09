-- 164 · Cobro dividido: tolerancia de centavos entre el total del navegador y el del servidor
-- Antes de esta versión de la 161, el cobro con tarjeta o transferencia NO comparaba ningún
-- monto: el POS ahora manda siempre los tramos, y una diferencia de 1-2 centavos por
-- redondeo (IVA, descuentos) no debe tumbar una venta. Si los tramos difieren del total
-- del servidor hasta 10 centavos, la diferencia se absorbe en el tramo de mayor monto
-- (y `p_total_cobrado` ya marca la venta para revisión, como siempre). Más de eso: error.
-- Mismo método que la 161: parche sobre la definición VIVA, firma sin cambios.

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
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_crear_venta_desde_items';
  d := pg_temp.rep(d, $q$  v_monto_rec DECIMAL(10,2);
BEGIN$q$, $q$  v_monto_rec DECIMAL(10,2);
  v_idx INT;
BEGIN$q$);
  d := pg_temp.rep(d, $q$    IF jsonb_array_length(p_pagos) > 6 THEN$q$, $q$    -- 164: tolerancia de centavos (el tramo mayor absorbe la diferencia).
    SELECT SUM(ROUND(COALESCE((e.value ->> 'monto')::NUMERIC, 0), 2)) INTO v_suma_pagos
    FROM jsonb_array_elements(p_pagos) AS e;
    IF v_suma_pagos <> v_total AND ABS(v_suma_pagos - v_total) <= 0.10 THEN
      SELECT (e.ordinality - 1)::INT INTO v_idx
      FROM jsonb_array_elements(p_pagos) WITH ORDINALITY AS e
      ORDER BY ROUND(COALESCE((e.value ->> 'monto')::NUMERIC, 0), 2) DESC, e.ordinality
      LIMIT 1;
      v_pmonto := ROUND(COALESCE((p_pagos -> v_idx ->> 'monto')::NUMERIC, 0) + (v_total - v_suma_pagos), 2);
      IF v_pmonto > 0 THEN
        p_pagos := jsonb_set(p_pagos, ARRAY[v_idx::TEXT, 'monto'], to_jsonb(v_pmonto));
        IF p_pagos -> v_idx ->> 'metodo_pago' = 'EFECTIVO'
           AND COALESCE((p_pagos -> v_idx ->> 'recibido')::NUMERIC, v_pmonto) < v_pmonto THEN
          p_pagos := jsonb_set(p_pagos, ARRAY[v_idx::TEXT, 'recibido'], to_jsonb(v_pmonto));
        END IF;
      END IF;
    END IF;
    v_suma_pagos := 0;
    IF jsonb_array_length(p_pagos) > 6 THEN$q$);
  EXECUTE d;
END $mig$;
