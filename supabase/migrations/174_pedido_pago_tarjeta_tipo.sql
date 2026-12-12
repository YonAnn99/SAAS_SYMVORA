-- 174: al cobrar un pedido con «Tarjeta» se guarda si fue DÉBITO o CRÉDITO.
--
-- No se reemplaza `registrar_pago_pedido` (cobra en negocios reales): se agrega
-- un envoltorio que la llama tal cual y, después, marca el tipo en el tramo de
-- la venta que acaba de crear. Las pestañas viejas siguen llamando a la función
-- de siempre y quedan como hoy (sin tipo).
--
-- Quien llama no decide la venta: `registrar_pago_pedido` valida el pedido, el
-- tenant y los precios; el envoltorio solo toca el tramo de esa venta, y solo
-- cuando el pedido se acaba de pagar (no en un reintento).

CREATE OR REPLACE FUNCTION public.registrar_pago_pedido_tarjeta(
  p_id uuid,
  p_metodo_pago public.metodo_pago,
  p_acepta_diferencia boolean,
  p_tarjeta_tipo text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ya_pagado boolean;
  v_res jsonb;
  v_venta_id uuid;
BEGIN
  IF p_metodo_pago <> 'TARJETA' THEN
    RAISE EXCEPTION 'tipo_solo_con_tarjeta' USING ERRCODE = 'P0001';
  END IF;
  IF p_tarjeta_tipo IS NULL OR p_tarjeta_tipo NOT IN ('DEBITO', 'CREDITO') THEN
    RAISE EXCEPTION 'tarjeta_tipo_invalido' USING ERRCODE = 'P0001';
  END IF;

  SELECT pc.pagado INTO v_ya_pagado FROM public.pedidos_catalogo pc WHERE pc.id = p_id;

  v_res := public.registrar_pago_pedido(p_id, p_metodo_pago, p_acepta_diferencia);

  IF NOT coalesce(v_ya_pagado, false) THEN
    v_venta_id := (v_res ->> 'venta_id')::uuid;
    UPDATE public.venta_pagos
       SET tarjeta_tipo = p_tarjeta_tipo
     WHERE venta_id = v_venta_id
       AND metodo_pago = 'TARJETA'
       AND tarjeta_tipo IS NULL;
  END IF;

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_pago_pedido_tarjeta(uuid, public.metodo_pago, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_pago_pedido_tarjeta(uuid, public.metodo_pago, boolean, text) TO authenticated, service_role;
