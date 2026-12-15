import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { FilaCategoria } from "../arbol-categorias";

/** Todas las categorías y subcategorías del negocio (migración 178). */
export async function fetchCategorias(tenantId: string): Promise<FilaCategoria[]> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("categorias_producto")
    .select("id, nombre, padre_id")
    .eq("tenant_id", tenantId);
  if (error) throw error;
  return (data ?? []) as FilaCategoria[];
}

/** Crea una categoría raíz (sin `padreId`) o una subcategoría. */
export async function crearCategoria(
  tenantId: string,
  nombre: string,
  padreId: string | null
): Promise<string> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("crear_categoria", {
    p_tenant: tenantId,
    p_nombre: nombre,
    p_padre_id: padreId,
  });
  if (error) throw error;
  return data as string;
}

/** Renombra y cambia el texto en los productos del mismo negocio. Devuelve cuántos productos cambiaron. */
export async function renombrarCategoria(id: string, nombre: string): Promise<number> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("renombrar_categoria", { p_id: id, p_nombre: nombre });
  if (error) throw error;
  return Number(data ?? 0);
}

/** Borra la categoría (o subcategoría). Sus productos NO se borran: quedan sin ella. Devuelve cuántos quedaron sin categoría. */
export async function eliminarCategoria(id: string): Promise<number> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("eliminar_categoria", { p_id: id });
  if (error) throw error;
  return Number(data ?? 0);
}
