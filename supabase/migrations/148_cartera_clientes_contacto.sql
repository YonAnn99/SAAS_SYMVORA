-- 148: la cartera interna deja de ocultar los negocios sin dueño (SUPER_ADMIN).
--
-- Antes, `duenos` tomaba solo a los SUPER_ADMIN y la unión los exigía con JOIN: un negocio
-- cuyo único miembro era un CAJERO (p. ej. un cliente que pagó y luego perdió su rol de
-- dueño) desaparecía de la cartera aunque estuviera pagando.
--
-- Ahora el contacto de cada negocio sale así: SUPER_ADMIN, si no ORG_ADMIN, y si no el
-- miembro más antiguo. La columna nueva `rol_contacto` va AL FINAL (CREATE OR REPLACE solo
-- admite columnas añadidas al final). Las demás columnas, su orden y sus valores no cambian.
--
-- Vista interna: no la usa ninguna pantalla de la app ni expone datos a `anon`/`authenticated`.

CREATE OR REPLACE VIEW interno.cartera_clientes AS
WITH contacto AS (
  SELECT DISTINCT ON (m.tenant_id)
    m.tenant_id,
    m.user_id,
    m.role
  FROM public.tenant_memberships m
  ORDER BY
    m.tenant_id,
    CASE m.role
      WHEN 'SUPER_ADMIN'::app_role THEN 0
      WHEN 'ORG_ADMIN'::app_role THEN 1
      ELSE 2
    END,
    m.creado_en,
    m.user_id
)
SELECT
  'Cliente'::text AS tipo,
  NULLIF(TRIM(BOTH FROM COALESCE(u.raw_user_meta_data ->> 'nombre_completo', u.raw_user_meta_data ->> 'nombre', u.raw_user_meta_data ->> 'full_name', '')), '')::text AS nombre_completo,
  c.telefono AS celular,
  u.email::text AS correo,
  t.nombre_comercial AS negocio,
  COALESCE(ts.configuracion_json ->> 'giro_detalle', t.giro_comercial) AS giro,
  CASE
    WHEN s.id IS NULL THEN 'Sin suscripción'::text
    WHEN s.status = 'trial'::subscription_status AND s.trial_end < now() THEN 'Prueba vencida'::text
    WHEN s.status = 'trial'::subscription_status THEN 'Prueba'::text
    WHEN s.status = 'active'::subscription_status THEN 'Activa'::text
    WHEN s.status = 'past_due'::subscription_status THEN 'Pago pendiente'::text
    WHEN s.status = 'canceled'::subscription_status THEN 'Cancelada'::text
    WHEN s.status = 'expired'::subscription_status THEN 'Vencida'::text
    ELSE s.status::text
  END AS estatus,
  t.creado_en AS fecha_registro,
  CASE
    WHEN s.status = 'trial'::subscription_status THEN s.trial_end
    ELSE s.current_period_end
  END AS vence_el,
  c.avisos_whatsapp,
  (SELECT count(*) FROM public.productos p WHERE p.tenant_id = t.id AND p.archivado_en IS NULL) AS productos,
  (SELECT count(*) FROM public.variantes_producto v WHERE v.tenant_id = t.id AND v.archivado_en IS NULL) AS variantes,
  (SELECT min(p.creado_en) FROM public.productos p WHERE p.tenant_id = t.id) AS primer_producto,
  (SELECT count(*) FROM public.ventas vt WHERE vt.tenant_id = t.id) AS ventas,
  (SELECT max(vt.fecha_venta) FROM public.ventas vt WHERE vt.tenant_id = t.id) AS ultima_venta,
  CASE ct.role
    WHEN 'SUPER_ADMIN'::app_role THEN 'Dueño'::text
    WHEN 'ORG_ADMIN'::app_role THEN 'Administrador'::text
    ELSE 'Sin dueño (' || ct.role::text || ')'
  END AS rol_contacto
FROM public.tenants t
  JOIN contacto ct ON ct.tenant_id = t.id
  JOIN auth.users u ON u.id = ct.user_id
  LEFT JOIN public.subscriptions s ON s.tenant_id = t.id
  LEFT JOIN public.tenant_settings ts ON ts.tenant_id = t.id
  LEFT JOIN public.contacto_usuarios c ON c.user_id = ct.user_id
WHERE t.demo_expira_en IS NULL
UNION ALL
SELECT
  'Registro incompleto'::text,
  r.nombre,
  r.telefono,
  r.email,
  r.negocio,
  NULL::text,
  CASE WHEN r.estado = 'contactado'::text THEN 'Sin terminar (contactado)'::text ELSE 'Sin terminar'::text END,
  r.creado_en,
  NULL::timestamptz,
  NULL::boolean,
  NULL::bigint,
  NULL::bigint,
  NULL::timestamptz,
  NULL::bigint,
  NULL::timestamptz,
  NULL::text
FROM public.registros_pendientes r
WHERE r.estado <> 'completado'::text
UNION ALL
SELECT
  'Cuenta cerrada'::text,
  k.nombre,
  k.celular,
  NULL::text,
  k.negocio,
  k.giro,
  'Cuenta cerrada'::text,
  k.conservado_en,
  NULL::timestamptz,
  NULL::boolean,
  NULL::bigint,
  NULL::bigint,
  NULL::timestamptz,
  NULL::bigint,
  NULL::timestamptz,
  NULL::text
FROM interno.contactos_conservados k
ORDER BY 8 DESC;
