-- 151: `info_plan` informa el plan especial del negocio (`tenants.plan_especial`, migracion 150).
--
-- Aditivo: solo agrega la clave `plan_especial` (NULL para casi todos los negocios). Las pestañas
-- viejas la ignoran. Misma firma, mismos permisos (la funcion ya era SECURITY DEFINER con search_path vacio).

CREATE OR REPLACE FUNCTION public.info_plan(p_tenant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_usadas integer;
  v_especial text;
BEGIN
  IF p_tenant_id IS NULL OR NOT (p_tenant_id IN (SELECT public.user_tenant_ids())) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  SELECT count(*) INTO v_usadas FROM public.sucursales s WHERE s.tenant_id = p_tenant_id AND s.activa;
  SELECT t.plan_especial INTO v_especial FROM public.tenants t WHERE t.id = p_tenant_id;
  RETURN public.plan_funciones(p_tenant_id)
    || jsonb_build_object('sucursales_usadas', v_usadas, 'plan_especial', v_especial);
END;
$function$;
