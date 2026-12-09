-- 163 · Cobro dividido: totales por método para el corte de caja (aditiva)
--  · `cajas.totales_metodo` (jsonb, nullable): el desglose queda guardado al cerrar.
--  · `totales_ventas_por_metodo`: lo cobrado por método desde la apertura de una caja, leído de
--    `venta_pagos` (SECURITY INVOKER: respeta la RLS; el cron lo llama con service_role).
--    El efectivo cuenta lo que CUBRIÓ (recibido menos cambio): es lo que de verdad queda en el cajón.
--  · Respaldo de las ventas hechas entre la 160 y la 161 (sin tramo): idempotente.

ALTER TABLE public.cajas
  ADD COLUMN IF NOT EXISTS totales_metodo jsonb;

INSERT INTO public.venta_pagos (tenant_id, venta_id, metodo_pago, monto, monto_recibido, cambio, creado_en)
SELECT v.tenant_id, v.id, v.metodo_pago, v.total,
       CASE WHEN v.metodo_pago = 'EFECTIVO' THEN v.monto_recibido END,
       CASE WHEN v.metodo_pago = 'EFECTIVO' THEN v.cambio END,
       v.fecha_venta
FROM public.ventas v
WHERE v.total > 0
  AND NOT EXISTS (SELECT 1 FROM public.venta_pagos p WHERE p.venta_id = v.id);

CREATE OR REPLACE FUNCTION public.totales_ventas_por_metodo(
  p_tenant_id uuid,
  p_usuario_id uuid,
  p_desde timestamptz,
  p_sucursal_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'efectivo', COALESCE(SUM(vp.monto) FILTER (WHERE vp.metodo_pago = 'EFECTIVO'), 0),
    'tarjeta_debito', COALESCE(SUM(vp.monto) FILTER (WHERE vp.metodo_pago = 'TARJETA' AND vp.tarjeta_tipo = 'DEBITO'), 0),
    'tarjeta_credito', COALESCE(SUM(vp.monto) FILTER (WHERE vp.metodo_pago = 'TARJETA' AND vp.tarjeta_tipo = 'CREDITO'), 0),
    -- Tarjeta sin tipo (ventas de antes) y terminal Mercado Pago.
    'tarjeta', COALESCE(SUM(vp.monto) FILTER (
      WHERE vp.metodo_pago = 'TARJETA_TERMINAL' OR (vp.metodo_pago = 'TARJETA' AND vp.tarjeta_tipo IS NULL)), 0),
    'transferencia', COALESCE(SUM(vp.monto) FILTER (WHERE vp.metodo_pago = 'TRANSFERENCIA'), 0),
    'credito', COALESCE(SUM(vp.monto) FILTER (WHERE vp.metodo_pago = 'CREDITO'), 0)
  )
  FROM public.venta_pagos vp
  JOIN public.ventas v ON v.id = vp.venta_id
  WHERE v.tenant_id = p_tenant_id
    AND v.usuario_id = p_usuario_id
    AND v.estado = 'COMPLETADA'
    AND v.fecha_venta >= p_desde
    AND (p_sucursal_id IS NULL OR v.sucursal_id = p_sucursal_id);
$$;

REVOKE ALL ON FUNCTION public.totales_ventas_por_metodo(uuid, uuid, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.totales_ventas_por_metodo(uuid, uuid, timestamptz, uuid) TO authenticated, service_role;
