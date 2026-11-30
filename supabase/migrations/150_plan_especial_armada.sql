-- 150: plan especial de un negocio concreto (Armada Nutrition, $800/mes).
--
-- `tenants.plan_especial` es el interruptor: NULL para todos los negocios, 'armada' solo para
-- Armada Nutrition. NO es un nivel nuevo: el negocio sigue como `premium` para las funciones
-- (lo confirma `asignar_nivel` al pagar). Aditivo: una columna nueva con NULL por defecto.
--
-- Un dueño no puede encenderse el plan solo: un disparador rechaza el cambio salvo que lo haga
-- `service_role` (el panel interno o un script de soporte).

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS plan_especial TEXT
  CHECK (plan_especial IN ('armada'));

CREATE OR REPLACE FUNCTION public._proteger_plan_especial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.plan_especial IS DISTINCT FROM OLD.plan_especial
     AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'El plan especial solo lo asigna el equipo de SYMVORA';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenants_plan_especial ON public.tenants;
CREATE TRIGGER trg_tenants_plan_especial
  BEFORE UPDATE OF plan_especial ON public.tenants
  FOR EACH ROW
  EXECUTE FUNCTION public._proteger_plan_especial();

-- Los disparadores de función no deben ser invocables por API.
REVOKE ALL ON FUNCTION public._proteger_plan_especial() FROM PUBLIC, anon, authenticated;

-- Activación de Armada Nutrition: UNA fila, por id (no por nombre). Se corre con service_role y
-- con `count(*)` previo en el panel. Esta línea se ejecuta a mano, no como parte de la migración
-- aplicada en otros negocios; el `WHERE` acotado es la única fila que cambia.
-- UPDATE public.tenants SET plan_especial = 'armada'
--  WHERE id = 'a1eddeee-6afb-4ad5-a721-91047c754c21' AND nombre_comercial ILIKE 'ARMADA NUTRITION%';
