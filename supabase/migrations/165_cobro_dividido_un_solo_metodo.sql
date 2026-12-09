-- 165 · Cobro dividido: con UN solo método, el monto es el total del servidor
-- Antes del cobro dividido, un cobro con tarjeta o transferencia no comparaba ningún monto:
-- si el precio cambió mientras el cajero cobraba, la venta se registraba con el total del
-- servidor y `p_total_cobrado` la marcaba para revisión. Eso se conserva: con un solo tramo
-- el servidor toma SU total (el efectivo sigue exigiendo recibido >= total). La comparación
-- estricta (con tolerancia de 10 centavos, migración 164) queda solo para varios métodos.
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
  d := pg_temp.rep(d, $q$    IF v_suma_pagos <> v_total AND ABS(v_suma_pagos - v_total) <= 0.10 THEN$q$, $q$    IF jsonb_array_length(p_pagos) = 1 THEN
      -- 165: un solo metodo = el total del servidor (como antes del cobro dividido).
      p_pagos := jsonb_set(p_pagos, ARRAY['0', 'monto'], to_jsonb(v_total));
      v_suma_pagos := v_total;
    END IF;
    IF v_suma_pagos <> v_total AND ABS(v_suma_pagos - v_total) <= 0.10 THEN$q$);
  EXECUTE d;
END $mig$;
