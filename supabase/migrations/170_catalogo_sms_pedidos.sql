-- 170: aviso por SMS (Relayion) de cada pedido nuevo del catálogo en línea, opcional por negocio.
-- Aditiva: columna con default. Nace apagada, así que ningún negocio recibe SMS hasta que su dueño lo active en
-- Catálogo en línea → Personalizar. Las políticas de `catalogos_en_linea` (catalog.manage) ya cubren la columna.
ALTER TABLE public.catalogos_en_linea
  ADD COLUMN IF NOT EXISTS sms_pedidos boolean NOT NULL DEFAULT false;
