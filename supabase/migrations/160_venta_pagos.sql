-- ---------------------------------------------------------------------------
-- 160 · Cobro dividido: tabla de pagos de cada venta (aditiva)
-- ---------------------------------------------------------------------------
-- Una venta puede pagarse con varios métodos (efectivo + tarjeta + ...). Cada
-- método usado es una fila de `venta_pagos`. `ventas.metodo_pago` se queda
-- como método PRINCIPAL (el de mayor monto) para todo lo que ya lo lee
-- (CFDI, lectores viejos, pestañas abiertas); `ventas.pago_mixto` dice si
-- hubo más de un método.
--
-- Tarjeta débito/crédito: columna `tarjeta_tipo` (no se toca el enum
-- `metodo_pago`: así no se rompen Zod, CFDI ni pestañas con el código viejo).
--
-- Solo SELECT por RLS: se escribe desde `_crear_venta_desde_items`
-- (SECURITY DEFINER), nunca directo (lección de la 138).
-- ---------------------------------------------------------------------------

ALTER TABLE public.ventas
  ADD COLUMN IF NOT EXISTS pago_mixto boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.venta_pagos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  venta_id       uuid NOT NULL REFERENCES public.ventas(id) ON DELETE CASCADE,
  metodo_pago    public.metodo_pago NOT NULL,
  tarjeta_tipo   text CHECK (tarjeta_tipo IN ('DEBITO', 'CREDITO')),
  -- Lo que este método cubre del total (en efectivo: lo recibido menos el cambio).
  monto          numeric(12,2) NOT NULL CHECK (monto > 0),
  -- Solo efectivo: lo que entregó el cliente y el cambio devuelto.
  monto_recibido numeric(12,2),
  cambio         numeric(12,2),
  referencia     text CHECK (referencia IS NULL OR char_length(referencia) <= 40),
  creado_en      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT venta_pagos_tarjeta_tipo_chk
    CHECK (tarjeta_tipo IS NULL OR metodo_pago IN ('TARJETA'))
);

CREATE INDEX IF NOT EXISTS idx_venta_pagos_venta ON public.venta_pagos (venta_id);
CREATE INDEX IF NOT EXISTS idx_venta_pagos_tenant ON public.venta_pagos (tenant_id, creado_en);

ALTER TABLE public.venta_pagos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.venta_pagos FROM anon, authenticated;
GRANT SELECT ON public.venta_pagos TO authenticated;

-- Misma visibilidad que `ventas` (negocio y sucursales del usuario).
DROP POLICY IF EXISTS venta_pagos_select ON public.venta_pagos;
CREATE POLICY venta_pagos_select ON public.venta_pagos
  FOR SELECT TO authenticated
  USING (
    tenant_id IN (SELECT public.user_tenant_ids())
    AND EXISTS (SELECT 1 FROM public.ventas v WHERE v.id = venta_pagos.venta_id)
  );

-- Respaldo: un tramo por cada venta que ya existe (método y total de siempre).
INSERT INTO public.venta_pagos (tenant_id, venta_id, metodo_pago, monto, monto_recibido, cambio, creado_en)
SELECT v.tenant_id, v.id, v.metodo_pago, v.total,
       CASE WHEN v.metodo_pago = 'EFECTIVO' THEN v.monto_recibido END,
       CASE WHEN v.metodo_pago = 'EFECTIVO' THEN v.cambio END,
       v.fecha_venta
FROM public.ventas v
WHERE v.total > 0
  AND NOT EXISTS (SELECT 1 FROM public.venta_pagos p WHERE p.venta_id = v.id);

-- Modo solo lectura por falta de pago (096): se instala DESPUÉS del respaldo.
DROP TRIGGER IF EXISTS trg_solo_lectura ON public.venta_pagos;
CREATE TRIGGER trg_solo_lectura
  BEFORE INSERT OR UPDATE OR DELETE ON public.venta_pagos
  FOR EACH ROW EXECUTE FUNCTION public._bloquear_si_solo_lectura();
