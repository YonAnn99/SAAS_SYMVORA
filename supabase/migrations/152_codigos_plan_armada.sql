-- 152: pago en efectivo del plan especial de Armada Nutrition, por códigos mensuales.
--
-- Armada paga en efectivo fuera del sistema. El equipo genera un código por mes pagado (tabla
-- `codigos_plan_armada`, solo por SQL con service_role) y se le manda por WhatsApp o correo. Ella lo
-- ingresa en /billing y `canjear_codigo_plan_armada` suma los meses a su suscripción.
--
-- Aditiva: tabla nueva con RLS sin políticas (nadie la lee ni escribe por la API) y una función nueva.
-- No toca `acceso_tenant`, `asignar_nivel` ni el cobro de Conekta.

CREATE TABLE IF NOT EXISTS public.codigos_plan_armada (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE CHECK (codigo ~ '^[A-Z0-9]{8,32}$'),
  meses integer NOT NULL DEFAULT 1 CHECK (meses BETWEEN 1 AND 12),
  precio_mxn integer CHECK (precio_mxn IS NULL OR precio_mxn >= 0),
  vence_en timestamptz NOT NULL,
  usado_en timestamptz,
  usado_por_tenant uuid REFERENCES public.tenants(id),
  creado_en timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.codigos_plan_armada ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.codigos_plan_armada FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.canjear_codigo_plan_armada(p_tenant_id uuid, p_codigo text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_codigo text := upper(btrim(coalesce(p_codigo, '')));
  v_especial text;
  v_cod public.codigos_plan_armada%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_base timestamptz;
  v_fin timestamptz;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant requerido';
  END IF;

  SELECT t.plan_especial INTO v_especial FROM public.tenants t WHERE t.id = p_tenant_id FOR UPDATE;
  IF v_especial IS DISTINCT FROM 'armada' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'plan_no_disponible');
  END IF;

  SELECT * INTO v_cod FROM public.codigos_plan_armada WHERE codigo = v_codigo FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'codigo_invalido');
  END IF;
  IF v_cod.usado_en IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'codigo_usado');
  END IF;
  IF v_cod.vence_en < now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'codigo_vencido');
  END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'sin_suscripcion');
  END IF;

  -- Los meses empiezan al terminar lo que ya tiene (su prueba, o el mes activo); si ya venció, desde hoy.
  v_base := greatest(coalesce(v_sub.current_period_end, v_sub.trial_end, now()), now());
  v_fin := v_base + make_interval(months => v_cod.meses);

  UPDATE public.subscriptions
     SET status = 'active',
         billing_period = 'monthly',
         nivel = 'premium',
         nivel_pendiente = NULL,
         current_period_start = v_base,
         current_period_end = v_fin,
         next_payment_due = v_fin,
         last_payment_at = now(),
         updated_at = now()
   WHERE id = v_sub.id;

  UPDATE public.tenants SET subscription_status = 'active' WHERE id = p_tenant_id;

  UPDATE public.codigos_plan_armada
     SET usado_en = now(), usado_por_tenant = p_tenant_id
   WHERE id = v_cod.id;

  RETURN jsonb_build_object('ok', true, 'meses', v_cod.meses, 'activo_hasta', v_fin);
END;
$$;

REVOKE ALL ON FUNCTION public.canjear_codigo_plan_armada(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.canjear_codigo_plan_armada(uuid, text) TO service_role;
