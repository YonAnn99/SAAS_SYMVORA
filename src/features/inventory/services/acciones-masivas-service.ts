/**
 * Acciones en bloque sobre el catalogo: quitar el 0 inicial de los codigos de
 * barras y eliminar productos seleccionados (los que tienen historial se
 * archivan dentro de la propia base, migracion 166).
 *
 * Todo lo que escribe pasa por RPC SECURITY DEFINER; aqui solo se lee, se
 * arma el plan y se trocea en lotes para no pasar los topes de la base.
 */
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { leerPorTramos } from "@/lib/leer-por-tramos";
import { galeriaDeProducto } from "@/lib/imagenes-producto";
import {
  planearQuitarCero,
  type ItemCodigo,
  type PlanQuitarCero,
} from "@/lib/codigo-barras";
import { borrarImagenesProducto } from "./product-service";

/** Topes de cada llamada a la base (migracion 166). */
const LOTE_CODIGOS = 500;
const LOTE_ELIMINAR = 200;

export interface ResumenCeros extends PlanQuitarCero {
  /** Cuantos se aplicaron realmente (la base puede omitir algun choque tardio). */
  actualizados: number;
  /** Omitidos por la base al aplicar (otro guardado gano el codigo). */
  omitidosEnBase: number;
}

export interface ResumenEliminar {
  eliminados: number;
  archivados: number;
}

/** Trozos de tamano `n`. */
function trocear<T>(lista: readonly T[], n: number): T[][] {
  const trozos: T[][] = [];
  for (let i = 0; i < lista.length; i += n) trozos.push(lista.slice(i, i + n));
  return trozos;
}

/**
 * Arma el plan de «quitar cero» para la seleccion. Se leen los productos y
 * variantes ACTIVOS del negocio en dos barridos paginados y se filtra en
 * memoria: asi no se manda una lista enorme de ids en la URL (con «marcar
 * todo» pueden ser miles) y los codigos en uso son completos, de modo que un
 * choque con un producto no seleccionado tambien cuenta.
 */
export async function planearCeroSeleccion(
  tenantId: string,
  productoIds: readonly string[]
): Promise<PlanQuitarCero> {
  const supabase = createSupabaseBrowserClient();
  const seleccion = new Set(productoIds);

  const [productos, variantes] = await Promise.all([
    leerPorTramos<{ id: string; nombre: string; codigo_barras: string | null }>((desde, hasta) =>
      supabase
        .from("productos")
        .select("id, nombre, codigo_barras")
        .eq("tenant_id", tenantId)
        .is("archivado_en", null)
        .order("id")
        .range(desde, hasta)
    ),
    leerPorTramos<{ id: string; producto_id: string; sku: string | null; codigo_barras: string | null }>(
      (desde, hasta) =>
        supabase
          .from("variantes_producto")
          .select("id, producto_id, sku, codigo_barras")
          .eq("tenant_id", tenantId)
          .is("archivado_en", null)
          .order("id")
          .range(desde, hasta)
    ),
  ]);

  const items: ItemCodigo[] = [];
  for (const p of productos) {
    if (seleccion.has(p.id)) {
      items.push({ id: p.id, tipo: "producto", nombre: p.nombre, codigo: p.codigo_barras });
    }
  }
  for (const v of variantes) {
    if (seleccion.has(v.producto_id)) {
      items.push({ id: v.id, tipo: "variante", nombre: v.sku ?? "Variante", codigo: v.codigo_barras });
    }
  }

  // Todos los codigos activos del negocio, productos y variantes.
  const activos = [
    ...productos.map((p) => p.codigo_barras),
    ...variantes.map((v) => v.codigo_barras),
  ].filter((c): c is string => Boolean(c));

  return planearQuitarCero(items, activos);
}

/** Aplica los cambios aprobados (`plan.cambiar`) en lotes. */
export async function aplicarQuitarCero(plan: PlanQuitarCero): Promise<ResumenCeros> {
  const supabase = createSupabaseBrowserClient();
  let actualizados = 0;
  let omitidosEnBase = 0;

  for (const trozo of trocear(plan.cambiar, LOTE_CODIGOS)) {
    const cambios = trozo.map((c) => ({
      tipo: c.item.tipo,
      id: c.item.id,
      codigo: c.nuevo,
    }));
    const { data, error } = await supabase.rpc("corregir_codigos_barras", {
      p_cambios: cambios,
    });
    if (error) throw error;
    const r = data as { actualizados: number; omitidos: unknown[] };
    actualizados += r.actualizados;
    omitidosEnBase += r.omitidos.length;
  }

  return { ...plan, actualizados, omitidosEnBase };
}

/**
 * Elimina los productos (los que tienen historial se archivan, lo decide la
 * base). Antes lee sus fotos para borrar del Storage solo las de los que de
 * verdad se eliminaron: un archivado conserva las suyas.
 */
export async function eliminarProductosEnBloque(
  tenantId: string,
  productoIds: readonly string[]
): Promise<ResumenEliminar> {
  const supabase = createSupabaseBrowserClient();
  let eliminados = 0;
  let archivados = 0;

  for (const trozo of trocear([...productoIds], LOTE_ELIMINAR)) {
    // Fotos ANTES del borrado: despues ya no hay de donde sacarlas.
    const { data: fotos, error: errFotos } = await supabase
      .from("productos")
      .select("id, imagen_url, imagenes_extra")
      .eq("tenant_id", tenantId)
      .in("id", trozo);
    if (errFotos) throw errFotos;
    const porId = new Map((fotos ?? []).map((f) => [f.id, f]));

    const { data, error } = await supabase.rpc("eliminar_productos", { p_ids: trozo });
    if (error) throw error;
    const r = data as { eliminados: string[]; archivados: string[] };
    eliminados += r.eliminados.length;
    archivados += r.archivados.length;

    // Solo las fotos de los que se borraron de verdad (best-effort).
    const borradas = r.eliminados
      .map((id) => porId.get(id))
      .filter((f): f is NonNullable<typeof f> => Boolean(f));
    const urls = borradas.flatMap((f) => galeriaDeProducto(f));
    if (urls.length > 0) {
      await borrarImagenesProducto(urls, tenantId);
    }
  }

  return { eliminados, archivados };
}
