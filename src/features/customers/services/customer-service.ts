import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { leerPorTramos } from "@/lib/leer-por-tramos";
import { normalizarEstadoCuenta, type EstadoCuenta } from "../estado-cuenta";
import type { Cliente, PagoCredito } from "@/lib/types/database";
import type { CreditMetodoPago, NewCustomerForm } from "../types/customer.types";

export async function fetchCustomers(tenantId: string): Promise<Cliente[]> {
  const supabase = createSupabaseBrowserClient();
  // Por tramos: PostgREST corta en 1,000 filas sin avisar (`lib/leer-por-tramos.ts`).
  return leerPorTramos<Cliente>((desde, hasta) =>
    supabase
      .from("clientes")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("nombre")
      .order("id")
      .range(desde, hasta)
  );
}

export async function createCustomer(
  tenantId: string,
  form: NewCustomerForm
): Promise<Cliente> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("clientes")
    .insert({
      tenant_id: tenantId,
      nombre: form.nombre.trim(),
      telefono: form.telefono || null,
      email: form.email.trim() || null,
      rfc: form.rfc.trim() || null,
      razon_social: form.razon_social.trim() || null,
      regimen_fiscal_receptor: form.regimen_fiscal_receptor || null,
      uso_cfdi: form.uso_cfdi || null,
      codigo_postal: form.codigo_postal || null,
      es_entreno: form.es_entreno,
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export interface CustomerUpdate {
  /** Mes de cumpleanos 1-12 (plan especial de Armada; migracion 155). */
  mes_cumple?: number | null;
  /** Etiqueta «Entreno» (solo Armada; migración 157). */
  es_entreno?: boolean;
  nombre: string;
  telefono: string | null;
  email: string | null;
  direccion: string | null;
  limite_credito: number;
}

/**
 * Corrige los datos de un cliente. La RLS lo acota al negocio y exige
 * `inventory.manage`, la misma regla que darlo de alta o borrarlo.
 */
export async function updateCustomer(clienteId: string, cambios: CustomerUpdate): Promise<Cliente> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("clientes")
    .update(cambios)
    .eq("id", clienteId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Elimina un cliente. La RLS exige `inventory.manage`.
 *
 * Un cliente con ventas (o cobros con terminal) no se puede borrar: esas
 * tablas lo referencian sin cascada y Postgres responde 23503. Se traduce a un
 * mensaje legible. Sus abonos y su tarjeta de lealtad se borran en cascada,
 * pero solo existen abonos si hubo ventas a credito, que ya lo impiden.
 */
export async function deleteCustomer(clienteId: string): Promise<void> {
  const supabase = createSupabaseBrowserClient();
  const { error } = await supabase.from("clientes").delete().eq("id", clienteId);
  if (error) {
    if (error.code === "23503") {
      throw new Error("Tiene ventas registradas: no se puede eliminar");
    }
    throw error;
  }
}

export async function getCurrentUserId(): Promise<string | null> {
  const supabase = createSupabaseBrowserClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

export interface RegisterCreditPaymentParams {
  tenantId: string;
  usuarioId: string;
  clienteId: string;
  monto: number;
  metodoPago: CreditMetodoPago;
  notas?: string;
}

export async function registerCreditPayment(
  params: RegisterCreditPaymentParams
): Promise<PagoCredito> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("registrar_pago_credito", {
    p_tenant_id: params.tenantId,
    p_usuario_id: params.usuarioId,
    p_cliente_id: params.clienteId,
    p_monto: params.monto,
    p_metodo_pago: params.metodoPago,
    p_notas: params.notas || null,
  });

  if (error) throw error;
  return data as unknown as PagoCredito;
}

/**
 * Estado de cuenta (migracion 129): saldo, ventas a credito y abonos del
 * cliente. La visibilidad la decide el RPC, igual que el Historial.
 */
export async function fetchEstadoCuenta(clienteId: string): Promise<EstadoCuenta> {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("estado_cuenta_cliente", { p_cliente_id: clienteId });
  if (error) throw error;
  return normalizarEstadoCuenta(data);
}
