-- 157: etiqueta «Entreno» de clientes (plan especial Armada). Solo identifica al cliente de consulta:
-- NO cambia cobro, sellos, cashback ni gasto histórico, y no sale en la tarjeta pública ni en Google Wallet.
--
-- Aditiva: columna con default constante (no reescribe la tabla). Un disparador fuerza `false` en
-- negocios que no tienen `tenants.plan_especial = 'armada'`; si algo falla, también deja `false`.

ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS es_entreno boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public._clientes_entreno_solo_armada()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.es_entreno THEN
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM public.tenants t
        WHERE t.id = NEW.tenant_id AND t.plan_especial = 'armada'
      ) THEN
        NEW.es_entreno := false;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NEW.es_entreno := false;
    END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_clientes_entreno_solo_armada ON public.clientes;
CREATE TRIGGER trg_clientes_entreno_solo_armada
  BEFORE INSERT OR UPDATE OF es_entreno ON public.clientes
  FOR EACH ROW EXECUTE FUNCTION public._clientes_entreno_solo_armada();
