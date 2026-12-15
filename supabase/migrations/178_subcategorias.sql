-- =============================================================================
-- 178: Subcategorías de producto y árbol de categorías administrable
-- =============================================================================
-- Hasta aquí `productos.categoria` era solo texto: no había tabla de categorías
-- ni subcategorías. Esta migración es ADITIVA:
--   1. `productos.subcategoria` (texto, NULL por defecto). `categoria` sigue igual:
--      el resto de la app la lee como texto.
--   2. `categorias_producto`: el árbol (categoría raíz → subcategorías), solo para
--      administrarlo (nombres, conteos, renombrar, eliminar). Dos niveles máximo.
--   3. Relleno con las categorías que ya usan los productos (no toca `productos`).
--   4. Trigger en `productos`: lo que llegue desde formulario, importación o
--      variantes crea su fila en el árbol si no existe (nunca falla la escritura).
--   5. RPCs para crear, renombrar y eliminar (con authorize('inventory.manage')).
-- Sin DROP de nada existente. Probar con `begin; ... rollback;` antes de aplicar.

-- ---------------------------------------------------------------------------
-- 1. Columna nueva en productos
-- ---------------------------------------------------------------------------
ALTER TABLE public.productos ADD COLUMN IF NOT EXISTS subcategoria TEXT;

CREATE INDEX IF NOT EXISTS idx_productos_tenant_categoria_sub
  ON public.productos (tenant_id, categoria, subcategoria);

-- ---------------------------------------------------------------------------
-- 2. Árbol de categorías
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categorias_producto (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 50),
  padre_id UUID REFERENCES public.categorias_producto(id) ON DELETE CASCADE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sin duplicados por negocio y nivel, sin importar mayúsculas ni espacios.
CREATE UNIQUE INDEX IF NOT EXISTS categorias_producto_unica
  ON public.categorias_producto (tenant_id, COALESCE(padre_id::text, ''), lower(btrim(nombre)));
CREATE INDEX IF NOT EXISTS categorias_producto_padre ON public.categorias_producto (padre_id);

-- Dos niveles: el padre debe ser raíz y del mismo negocio; una raíz con hijos no se vuelve hija.
CREATE OR REPLACE FUNCTION public._categorias_producto_validar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_padre public.categorias_producto%ROWTYPE;
BEGIN
  IF NEW.padre_id IS NOT NULL THEN
    SELECT * INTO v_padre FROM public.categorias_producto WHERE id = NEW.padre_id;
    IF NOT FOUND OR v_padre.tenant_id <> NEW.tenant_id THEN
      RAISE EXCEPTION 'La categoría padre no es de este negocio' USING ERRCODE = '22023';
    END IF;
    IF v_padre.padre_id IS NOT NULL THEN
      RAISE EXCEPTION 'Solo hay dos niveles: categoría y subcategoría' USING ERRCODE = '22023';
    END IF;
    IF NEW.id = NEW.padre_id THEN
      RAISE EXCEPTION 'Una categoría no puede ser su propia subcategoría' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.padre_id IS NOT NULL AND OLD.padre_id IS NULL
     AND EXISTS (SELECT 1 FROM public.categorias_producto WHERE padre_id = NEW.id) THEN
    RAISE EXCEPTION 'Esta categoría tiene subcategorías; no puede volverse subcategoría' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_categorias_producto_validar ON public.categorias_producto;
CREATE TRIGGER trg_categorias_producto_validar
  BEFORE INSERT OR UPDATE OF padre_id ON public.categorias_producto
  FOR EACH ROW EXECUTE FUNCTION public._categorias_producto_validar();

DROP TRIGGER IF EXISTS trg_categorias_producto_solo_lectura ON public.categorias_producto;
CREATE TRIGGER trg_categorias_producto_solo_lectura
  BEFORE INSERT OR UPDATE OR DELETE ON public.categorias_producto
  FOR EACH ROW EXECUTE FUNCTION public._bloquear_si_solo_lectura();

ALTER TABLE public.categorias_producto ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS categorias_producto_select ON public.categorias_producto;
CREATE POLICY categorias_producto_select ON public.categorias_producto
  FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT public.user_tenant_ids()));

DROP POLICY IF EXISTS categorias_producto_insert ON public.categorias_producto;
CREATE POLICY categorias_producto_insert ON public.categorias_producto
  FOR INSERT TO authenticated
  WITH CHECK (tenant_id IN (SELECT public.user_tenant_ids()) AND (SELECT public.authorize('inventory.manage')));

DROP POLICY IF EXISTS categorias_producto_update ON public.categorias_producto;
CREATE POLICY categorias_producto_update ON public.categorias_producto
  FOR UPDATE TO authenticated
  USING (tenant_id IN (SELECT public.user_tenant_ids()) AND (SELECT public.authorize('inventory.manage')))
  WITH CHECK (tenant_id IN (SELECT public.user_tenant_ids()) AND (SELECT public.authorize('inventory.manage')));

DROP POLICY IF EXISTS categorias_producto_delete ON public.categorias_producto;
CREATE POLICY categorias_producto_delete ON public.categorias_producto
  FOR DELETE TO authenticated
  USING (tenant_id IN (SELECT public.user_tenant_ids()) AND (SELECT public.authorize('inventory.manage')));

REVOKE ALL ON public.categorias_producto FROM anon;

-- ---------------------------------------------------------------------------
-- 3. Relleno: categorías y subcategorías que ya usan los productos
-- ---------------------------------------------------------------------------
-- DISTINCT ON por nombre sin mayúsculas: "ROPA" y "Ropa" son UNA categoría (el índice único lo exige).
INSERT INTO public.categorias_producto (tenant_id, nombre)
SELECT DISTINCT ON (p.tenant_id, lower(btrim(p.categoria))) p.tenant_id, btrim(p.categoria)
FROM public.productos p
WHERE p.categoria IS NOT NULL AND btrim(p.categoria) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.categorias_producto c
    WHERE c.tenant_id = p.tenant_id AND c.padre_id IS NULL
      AND lower(btrim(c.nombre)) = lower(btrim(p.categoria))
  );

INSERT INTO public.categorias_producto (tenant_id, nombre, padre_id)
SELECT DISTINCT ON (p.tenant_id, raiz.id, lower(btrim(p.subcategoria))) p.tenant_id, btrim(p.subcategoria), raiz.id
FROM public.productos p
JOIN public.categorias_producto raiz
  ON raiz.tenant_id = p.tenant_id AND raiz.padre_id IS NULL
 AND lower(btrim(raiz.nombre)) = lower(btrim(p.categoria))
WHERE p.subcategoria IS NOT NULL AND btrim(p.subcategoria) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.categorias_producto s
    WHERE s.tenant_id = p.tenant_id AND s.padre_id = raiz.id
      AND lower(btrim(s.nombre)) = lower(btrim(p.subcategoria))
  );

-- ---------------------------------------------------------------------------
-- 4. Trigger en productos: el árbol se alimenta solo (y nunca tumba la escritura)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._productos_alimentar_categorias()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raiz UUID;
BEGIN
  IF NEW.categoria IS NULL OR btrim(NEW.categoria) = '' THEN
    RETURN NEW;
  END IF;
  BEGIN
    SELECT id INTO v_raiz FROM public.categorias_producto
    WHERE tenant_id = NEW.tenant_id AND padre_id IS NULL
      AND lower(btrim(nombre)) = lower(btrim(NEW.categoria));
    IF v_raiz IS NULL THEN
      INSERT INTO public.categorias_producto (tenant_id, nombre)
      VALUES (NEW.tenant_id, btrim(NEW.categoria))
      RETURNING id INTO v_raiz;
    END IF;
    IF NEW.subcategoria IS NOT NULL AND btrim(NEW.subcategoria) <> '' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.categorias_producto
        WHERE tenant_id = NEW.tenant_id AND padre_id = v_raiz
          AND lower(btrim(nombre)) = lower(btrim(NEW.subcategoria))
      ) THEN
        INSERT INTO public.categorias_producto (tenant_id, nombre, padre_id)
        VALUES (NEW.tenant_id, btrim(NEW.subcategoria), v_raiz);
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Un aviso de árbol nunca debe impedir guardar un producto.
    NULL;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_productos_alimentar_categorias ON public.productos;
CREATE TRIGGER trg_productos_alimentar_categorias
  AFTER INSERT OR UPDATE OF categoria, subcategoria ON public.productos
  FOR EACH ROW EXECUTE FUNCTION public._productos_alimentar_categorias();

-- ---------------------------------------------------------------------------
-- 5. RPCs de administración (solo authenticated, con permiso y negocio propio)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crear_categoria(
  p_tenant UUID,
  p_nombre TEXT,
  p_padre_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF NOT (p_tenant IN (SELECT public.user_tenant_ids())) OR NOT public.authorize('inventory.manage') THEN
    RAISE EXCEPTION 'Sin permiso para administrar categorías' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.categorias_producto (tenant_id, nombre, padre_id)
  VALUES (p_tenant, btrim(p_nombre), p_padre_id)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.renombrar_categoria(p_id UUID, p_nombre TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cat public.categorias_producto%ROWTYPE;
  v_padre_nombre TEXT;
  v_cambiados INTEGER := 0;
BEGIN
  SELECT * INTO v_cat FROM public.categorias_producto WHERE id = p_id;
  IF NOT FOUND OR NOT (v_cat.tenant_id IN (SELECT public.user_tenant_ids()))
     OR NOT public.authorize('inventory.manage') THEN
    RAISE EXCEPTION 'Sin permiso para administrar categorías' USING ERRCODE = '42501';
  END IF;

  IF v_cat.padre_id IS NULL THEN
    UPDATE public.categorias_producto SET nombre = btrim(p_nombre) WHERE id = p_id;
    UPDATE public.productos SET categoria = btrim(p_nombre)
    WHERE tenant_id = v_cat.tenant_id AND categoria = v_cat.nombre;
    GET DIAGNOSTICS v_cambiados = ROW_COUNT;
  ELSE
    SELECT nombre INTO v_padre_nombre FROM public.categorias_producto WHERE id = v_cat.padre_id;
    UPDATE public.categorias_producto SET nombre = btrim(p_nombre) WHERE id = p_id;
    UPDATE public.productos SET subcategoria = btrim(p_nombre)
    WHERE tenant_id = v_cat.tenant_id AND categoria = v_padre_nombre AND subcategoria = v_cat.nombre;
    GET DIAGNOSTICS v_cambiados = ROW_COUNT;
  END IF;
  RETURN v_cambiados;
END;
$$;

CREATE OR REPLACE FUNCTION public.eliminar_categoria(p_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cat public.categorias_producto%ROWTYPE;
  v_padre_nombre TEXT;
  v_quitados INTEGER := 0;
BEGIN
  SELECT * INTO v_cat FROM public.categorias_producto WHERE id = p_id;
  IF NOT FOUND OR NOT (v_cat.tenant_id IN (SELECT public.user_tenant_ids()))
     OR NOT public.authorize('inventory.manage') THEN
    RAISE EXCEPTION 'Sin permiso para administrar categorías' USING ERRCODE = '42501';
  END IF;

  -- Los productos NO se borran: pierden la categoría (y la subcategoría si era de ella).
  IF v_cat.padre_id IS NULL THEN
    UPDATE public.productos SET categoria = NULL, subcategoria = NULL
    WHERE tenant_id = v_cat.tenant_id AND categoria = v_cat.nombre;
    GET DIAGNOSTICS v_quitados = ROW_COUNT;
    DELETE FROM public.categorias_producto WHERE padre_id = p_id;
  ELSE
    SELECT nombre INTO v_padre_nombre FROM public.categorias_producto WHERE id = v_cat.padre_id;
    UPDATE public.productos SET subcategoria = NULL
    WHERE tenant_id = v_cat.tenant_id AND categoria = v_padre_nombre AND subcategoria = v_cat.nombre;
    GET DIAGNOSTICS v_quitados = ROW_COUNT;
  END IF;
  DELETE FROM public.categorias_producto WHERE id = p_id;
  RETURN v_quitados;
END;
$$;

REVOKE ALL ON FUNCTION public._categorias_producto_validar() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._productos_alimentar_categorias() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crear_categoria(UUID, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.renombrar_categoria(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.eliminar_categoria(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crear_categoria(UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.renombrar_categoria(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.eliminar_categoria(UUID) TO authenticated;
