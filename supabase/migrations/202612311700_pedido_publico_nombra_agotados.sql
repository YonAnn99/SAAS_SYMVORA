-- Catálogo en línea: cuando un producto del carrito ya no está disponible (agotado, oculto o archivado) el error
-- NOMBRA los productos, para que el cliente sepa cuáles quitar. Aditivo: `CREATE OR REPLACE` de `crear_pedido_publico`
-- (misma firma, mismos permisos); el texto empieza igual que antes, así que las pestañas viejas siguen reconociéndolo.
DO $m$
DECLARE
  v_firma regprocedure := 'public.crear_pedido_publico(text,text,text,text,text,text,jsonb)'::regprocedure;
  v_def text := pg_get_functiondef(v_firma);
  v_marca text := E'    RAISE EXCEPTION ''Hay productos de tu pedido que ya no estan disponibles'';';
  v_nuevo text := E'    RAISE EXCEPTION ''Hay productos de tu pedido que ya no estan disponibles: %'',\n'
    || E'      coalesce((SELECT string_agg(x.n, '' | '') FROM (\n'
    || E'        SELECT DISTINCT left(p.nombre, 60) AS n FROM pg_temp._pedido_lineas l\n'
    || E'        JOIN public.productos p ON p.id = l.producto_id AND p.tenant_id = v_cat.tenant_id\n'
    || E'        WHERE l.precio IS NULL ORDER BY 1 LIMIT 5) x), ''-'');';
  v_n int := (length(v_def) - length(replace(v_def, v_marca, ''))) / length(v_marca);
BEGIN
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'crear_pedido_publico: la marca aparece % veces (se esperaba 1)', v_n;
  END IF;
  EXECUTE replace(v_def, v_marca, v_nuevo);
END;
$m$;
