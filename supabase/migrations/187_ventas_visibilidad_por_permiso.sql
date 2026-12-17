-- ---------------------------------------------------------------------------
-- 187. Ventas: el negocio completo solo lo ve quien tiene `sales.view_all` o `sales.view_reports`.
-- ---------------------------------------------------------------------------
-- Antes, cualquier miembro del negocio leía TODAS las ventas (RLS por negocio y sucursal), aunque el
-- switch «Reportes y dashboard» estuviera apagado. Ahora el cajero lee solo sus propias ventas, dentro
-- de sus sucursales. `detalle_ventas_select` consulta `ventas` dentro de su RLS, así que hereda la misma
-- regla (no se toca).
-- Quién sigue viendo todo: ORG_ADMIN y SUPER_ADMIN (`sales.view_all`/`sales.view_reports` de fábrica),
-- o quien tenga esos permisos por excepción. El corte de caja (`totales_ventas_por_metodo`, invoker) y el
-- historial (`listar_ventas`, definer) siguen funcionando para el cajero con sus propias ventas.
-- Aditiva en el sentido de que no quita nada a quien ya tenía el permiso.

DROP POLICY IF EXISTS ventas_select ON public.ventas;
CREATE POLICY ventas_select ON public.ventas
  FOR SELECT TO authenticated
  USING (
    tenant_id IN (SELECT public.user_tenant_ids())
    AND (sucursal_id IS NULL OR sucursal_id IN (SELECT public.mis_sucursales()))
    AND (
      public.authorize('sales.view_all')
      OR public.authorize('sales.view_reports')
      OR usuario_id = (SELECT auth.uid())
    )
  );
