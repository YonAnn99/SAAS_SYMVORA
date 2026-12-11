-- =============================================================================
-- 166: acciones en bloque sobre el catalogo de productos.
--   1. corregir_codigos_barras: cambia el codigo de barras de productos y
--      variantes en una sola llamada (p. ej. quitar un 0 de mas al inicio).
--      Un cambio que chocaria con un codigo activo se OMITE y se devuelve,
--      sin abortar el resto.
--   2. eliminar_productos: borra productos seleccionados. Los que tienen
--      historial (ventas, compras, movimientos: FK) se ARCHIVAN, igual que el
--      flujo individual, para no perder reportes.
-- Solo funciones nuevas (aditivo). Sin tocar tablas ni columnas.
-- Aplicar solo tras OK explicito del dueño: opera sobre datos reales.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Codigos de barras en bloque
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.corregir_codigos_barras(p_cambios jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_item     jsonb;
  v_tipo     text;
  v_id       uuid;
  v_nuevo    text;
  v_tenant   uuid;
  v_en_uso   boolean;
  v_ok       integer := 0;
  v_omitidos jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF p_cambios IS NULL OR jsonb_typeof(p_cambios) <> 'array' THEN
    RAISE EXCEPTION 'Lista de cambios invalida';
  END IF;
  IF jsonb_array_length(p_cambios) > 500 THEN
    RAISE EXCEPTION 'Maximo 500 cambios por llamada';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_cambios)
  LOOP
    v_tipo  := v_item->>'tipo';
    v_id    := NULLIF(v_item->>'id', '')::uuid;
    v_nuevo := NULLIF(btrim(COALESCE(v_item->>'codigo', '')), '');

    IF v_tipo = 'producto' THEN
      SELECT p.tenant_id INTO v_tenant FROM public.productos p WHERE p.id = v_id;
    ELSIF v_tipo = 'variante' THEN
      SELECT v.tenant_id INTO v_tenant FROM public.variantes_producto v WHERE v.id = v_id;
    ELSE
      RAISE EXCEPTION 'Tipo de cambio invalido: %', COALESCE(v_tipo, '(nulo)');
    END IF;

    IF v_tenant IS NULL THEN
      v_omitidos := v_omitidos || jsonb_build_array(jsonb_build_object('id', v_id, 'motivo', 'no_existe'));
      CONTINUE;
    END IF;

    IF NOT public._puede(v_tenant, 'inventory.manage') THEN
      RAISE EXCEPTION 'No tienes permiso para editar el inventario';
    END IF;

    -- Las variantes no tienen indice unico: el choque se revisa aqui en
    -- ambas tablas (solo activos, como el indice de productos).
    v_en_uso := FALSE;
    IF v_nuevo IS NOT NULL THEN
      v_en_uso := EXISTS (
        SELECT 1 FROM public.productos p
        WHERE p.tenant_id = v_tenant AND p.codigo_barras = v_nuevo
          AND p.archivado_en IS NULL
          AND NOT (v_tipo = 'producto' AND p.id = v_id)
      ) OR EXISTS (
        SELECT 1 FROM public.variantes_producto v
        WHERE v.tenant_id = v_tenant AND v.codigo_barras = v_nuevo
          AND v.archivado_en IS NULL
          AND NOT (v_tipo = 'variante' AND v.id = v_id)
      );
    END IF;

    IF v_en_uso THEN
      v_omitidos := v_omitidos || jsonb_build_array(jsonb_build_object('id', v_id, 'motivo', 'en_uso'));
      CONTINUE;
    END IF;

    -- Carrera: si otra llamada gana el codigo entre la revision y el UPDATE,
    -- el indice unico de productos lo rechaza; se omite igual.
    BEGIN
      IF v_tipo = 'producto' THEN
        UPDATE public.productos
           SET codigo_barras = v_nuevo, actualizado_en = now()
         WHERE id = v_id;
      ELSE
        UPDATE public.variantes_producto
           SET codigo_barras = v_nuevo
         WHERE id = v_id;
      END IF;
      v_ok := v_ok + 1;
    EXCEPTION WHEN unique_violation THEN
      v_omitidos := v_omitidos || jsonb_build_array(jsonb_build_object('id', v_id, 'motivo', 'en_uso'));
    END;
  END LOOP;

  RETURN jsonb_build_object('actualizados', v_ok, 'omitidos', v_omitidos);
END;
$fn$;

REVOKE ALL ON FUNCTION public.corregir_codigos_barras(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.corregir_codigos_barras(jsonb) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. Eliminar productos seleccionados (archiva los que tienen historial)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.eliminar_productos(p_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_tenant      uuid;
  v_negocios    integer;
  v_id          uuid;
  v_eliminados  jsonb := '[]'::jsonb;
  v_archivados  jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF p_ids IS NULL OR cardinality(p_ids) = 0 THEN
    RAISE EXCEPTION 'No hay productos seleccionados';
  END IF;
  IF cardinality(p_ids) > 500 THEN
    RAISE EXCEPTION 'Maximo 500 productos por llamada';
  END IF;

  -- Todos del mismo negocio: nunca se mezclan negocios en una llamada.
  -- uuid no tiene min(): el primer negocio distinto sirve, y si hay mas de uno se rechaza.
  SELECT count(DISTINCT p.tenant_id), (array_agg(DISTINCT p.tenant_id))[1]
    INTO v_negocios, v_tenant
    FROM public.productos p
   WHERE p.id = ANY (p_ids);
  IF v_negocios IS NULL OR v_negocios = 0 THEN
    RAISE EXCEPTION 'Ninguno de los productos existe';
  END IF;
  IF v_negocios > 1 THEN
    RAISE EXCEPTION 'Los productos deben ser de un mismo negocio';
  END IF;

  IF NOT public._puede(v_tenant, 'inventory.manage') THEN
    RAISE EXCEPTION 'No tienes permiso para eliminar productos';
  END IF;

  FOREACH v_id IN ARRAY p_ids
  LOOP
    BEGIN
      DELETE FROM public.productos
       WHERE id = v_id AND tenant_id = v_tenant;
      IF FOUND THEN
        v_eliminados := v_eliminados || to_jsonb(v_id::text);
      END IF;
    EXCEPTION WHEN foreign_key_violation THEN
      -- Ventas, compras, ajustes u otros movimientos la referencian: se
      -- archiva (sale del catalogo y libera su codigo, no pierde reportes).
      UPDATE public.productos
         SET archivado_en = now(), actualizado_en = now()
       WHERE id = v_id AND tenant_id = v_tenant AND archivado_en IS NULL;
      IF FOUND THEN
        v_archivados := v_archivados || to_jsonb(v_id::text);
      END IF;
    END;
  END LOOP;

  RETURN jsonb_build_object('eliminados', v_eliminados, 'archivados', v_archivados);
END;
$fn$;

REVOKE ALL ON FUNCTION public.eliminar_productos(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eliminar_productos(uuid[]) TO authenticated;
