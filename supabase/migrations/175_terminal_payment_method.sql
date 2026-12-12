-- 175 (fase A de la terminal): guarda el método de pago que Mercado Pago informa
-- al confirmar una orden de terminal. Solo CAPTURA el dato para verlo en un cobro
-- real; ningún reporte ni corte lo usa todavía (eso es la fase B, migración 176).
--
-- Aditiva: columna nueva con NULL por defecto. La función la escribe solo
-- service_role (webhook y conciliación), una vez por orden.

ALTER TABLE public.pagos_terminal
  ADD COLUMN IF NOT EXISTS mp_payment_method jsonb;

CREATE OR REPLACE FUNCTION public.registrar_metodo_terminal(
  p_mp_order_id text,
  p_payment_method jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_payment_method IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.pagos_terminal
     SET mp_payment_method = p_payment_method
   WHERE mp_order_id = p_mp_order_id
     AND mp_payment_method IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_metodo_terminal(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_metodo_terminal(text, jsonb) TO service_role;
