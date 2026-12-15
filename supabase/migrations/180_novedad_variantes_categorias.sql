-- =============================================
-- 180: aviso de novedad en la campana (variantes y subcategorías)
-- =============================================
-- Anuncia la fase de variantes en el alta de producto y las categorías/subcategorías
-- (migraciones 178-179). Aditiva: solo inserta filas de lectura.
--
-- 1. Un aviso por negocio real (sin demos), para todo el equipo (`permiso` NULL),
--    que lleva a Productos. Idempotente por `datos->>'novedad'`.
-- 2. No se agrega al trigger `_novedades_negocio_nuevo()`: los negocios que se
--    registren después no lo reciben. Si se quiere, va en una migración aparte.

INSERT INTO public.notificaciones (tenant_id, tipo, titulo, mensaje, enlace, permiso, datos)
SELECT
  t.id,
  'novedad',
  'Nuevo: variantes y subcategorías',
  'Crea productos con variantes desde un solo formulario y organiza tu catálogo con categorías y subcategorías. Búscalo en Productos.',
  '/products',
  NULL,
  jsonb_build_object('novedad', 'variantes-categorias')
FROM public.tenants t
WHERE t.demo_expira_en IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.notificaciones n
    WHERE n.tenant_id = t.id
      AND n.tipo = 'novedad'
      AND n.datos->>'novedad' = 'variantes-categorias'
  );
