-- 173: el catálogo de productos (existencias, valor de venta, márgenes) deja de
-- ser de todo el equipo. Pasa a ser un módulo concedible por usuario con
-- `inventory.view` (ver `lib/modules.ts`). El cajero deja de traerlo de fábrica.
--
-- Nada depende de este permiso en la base: ninguna política RLS ni función lo
-- consulta (comprobado), así que el POS y la lectura de productos por tabla no
-- cambian. Lo que sí cambia es la pantalla /products para el cajero.
--
-- Reversible: `INSERT INTO public.role_permissions (role, permission)
-- VALUES ('CAJERO', 'inventory.view');`
--
-- Verificado antes de aplicar: 1 fila (CAJERO, inventory.view) y 0 excepciones
-- por usuario con ese permiso.

DELETE FROM public.role_permissions
 WHERE role = 'CAJERO'
   AND permission = 'inventory.view';
