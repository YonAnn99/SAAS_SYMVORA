-- 172: el cajero puede cancelar/corregir SOLO sus propias ventas (con `sales.void`).
--
-- Contexto: el dueño quiere dar a los cajeros la pestaña Historial de Reportes y poder
-- revertir una venta equivocada. Sin `sales.view_all` la regla de «solo mis ventas» debe
-- cumplirla también el servidor, no solo la pantalla.
--
-- NO se toca `_puede_cancelar_venta`: también la usan los pedidos del catálogo (141, 146),
-- donde un cajero con `orders.manage` cancela pedidos de otros. La regla va en las dos
-- entradas públicas que deshacen ventas: `cancelar_venta` y `corregir_venta`.

-- 1. Regla: sin `sales.view_all`, solo la venta propia.
CREATE OR REPLACE FUNCTION public._exige_venta_propia(p_venta public.ventas)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.authorize('sales.view_all') AND p_venta.usuario_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Solo puedes cancelar o corregir tus propias ventas';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public._exige_venta_propia(public.ventas) FROM PUBLIC, anon, authenticated;

-- 2. cancelar_venta: misma firma y grants (CREATE OR REPLACE los conserva).
CREATE OR REPLACE FUNCTION public.cancelar_venta(p_venta_id uuid, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_venta public.ventas%ROWTYPE;
BEGIN
  v_venta := public._puede_cancelar_venta(p_venta_id);
  PERFORM public._exige_venta_propia(v_venta);
  RETURN public._cancelar_venta(p_venta_id, p_motivo, auth.uid());
END;
$function$;

-- 3. corregir_venta es larga: se parte de la definición VIGENTE y solo se inserta la
--    comprobación tras la línea que carga la venta (mismo patrón que la 161). Idempotente.
DO $m$
DECLARE
  d text;
  linea text := '  v_original := public._puede_cancelar_venta(p_venta_id);';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO STRICT d
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'corregir_venta';

  IF position('_exige_venta_propia' in d) > 0 THEN
    RETURN;
  END IF;
  IF position(linea in d) = 0 THEN
    RAISE EXCEPTION 'corregir_venta cambió: no encuentro la línea de _puede_cancelar_venta';
  END IF;

  d := replace(d, linea, linea || E'\n  PERFORM public._exige_venta_propia(v_original);');
  EXECUTE d;
END
$m$;

-- 4. Permiso: el cajero puede cancelar/corregir (solo las suyas, ver arriba).
INSERT INTO public.role_permissions (role, permission)
SELECT 'CAJERO'::public.app_role, 'sales.void'
WHERE NOT EXISTS (
  SELECT 1 FROM public.role_permissions rp
  WHERE rp.role = 'CAJERO'::public.app_role AND rp.permission = 'sales.void'
);
