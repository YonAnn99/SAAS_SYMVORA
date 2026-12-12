-- 171: el rol CAJERO recibe `sales.discount_unlimited` (descuentos sin el tope del 10 %).
--
-- Pedido del dueño de un negocio: sus cajeros no podían dar descuentos mayores al 10 %.
-- Aditiva: solo inserta una fila en `role_permissions` (mismo patrón que la 094, que se lo
-- dio a SUPER_ADMIN y ORG_ADMIN). No toca funciones ni tablas.
--
-- Para quitárselo a un cajero concreto, el dueño usa la excepción por usuario en
-- Usuarios → Permisos (`user_permission_overrides`).

INSERT INTO public.role_permissions (role, permission)
SELECT 'CAJERO'::public.app_role, 'sales.discount_unlimited'
WHERE NOT EXISTS (
  SELECT 1 FROM public.role_permissions rp
  WHERE rp.role = 'CAJERO'::public.app_role AND rp.permission = 'sales.discount_unlimited'
);
