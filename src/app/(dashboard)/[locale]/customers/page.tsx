"use client";

import { useMoneda } from "@/hooks/use-moneda";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Contact, CreditCard, PauseCircle, Pencil, Receipt, Search, Stamp } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentTenant } from "@/hooks/use-current-tenant";
import { EstadoCuentaDialog } from "@/features/customers/components/estado-cuenta-dialog";
import { usePermissions } from "@/hooks/use-permissions";
import { usePlan } from "@/hooks/use-plan";
import {
  useCustomers,
  CreditPaymentDialog,
  CustomerSwipeList,
  EditCustomerDialog,
  deleteCustomer,
} from "@/features/customers";
import { BotonEliminar } from "@/components/ui/boton-eliminar";
import { logActivity } from "@/lib/supabase/activity-logger";
import type { Cliente } from "@/lib/types/database";
import { EncabezadoModulo } from "@/components/dashboard/encabezado-modulo";
import { BotonActualizar } from "@/components/ui/boton-actualizar";
import { useLealtad } from "@/features/lealtad/use-lealtad";
import { PestanaLealtad, paraVentana } from "@/features/customers/components/lealtad/pestana-lealtad";
import {
  VentanaTarjeta,
  type TarjetaParaVentana,
} from "@/features/customers/components/lealtad/ventana-tarjeta";

const PESTANAS = ["clientes", "lealtad"];

export default function CustomersPage() {
  const { formatear } = useMoneda();
  const t = useTranslations();
  const { tenantId } = useCurrentTenant();
  const { can } = usePermissions();
  const [search, setSearch] = useState("");
  const {
    customers,
    loading,
    refresh,
    paymentDialogFor,
    setPaymentDialogFor,
    savingPayment,
    handleRegisterPayment,
  } = useCustomers(tenantId);

  // Tarjetas de lealtad (migracion 115): viven en este modulo. La pestaña la
  // ve quien puede configurarla, y el resto del equipo cuando ya esta activa.
  const lealtad = useLealtad(tenantId);
  // Basico no incluye las tarjetas (migracion 140): sin pestaña, sin «Crear tarjeta» y sin sellos en la
  // lista. Los datos no se tocan: si el negocio sube de nivel, todo vuelve como estaba.
  const { permite } = usePlan();
  const planConLealtad = permite("lealtad");
  const puedeConfigurar = can("loyalty.manage");
  const programaActivo = planConLealtad && Boolean(lealtad.programa?.activo);
  const verPestanaLealtad = planConLealtad && (puedeConfigurar || programaActivo);
  const [ventana, setVentana] = useState<TarjetaParaVentana | null>(null);
  const [emitiendo, setEmitiendo] = useState<string | null>(null);
  // Editar: misma regla que la base (RLS de `clientes`: `inventory.manage`).
  const puedeEditarClientes = can("inventory.manage");
  const [editando, setEditando] = useState<Cliente | null>(null);
  // Estado de cuenta (migracion 129): ventas a credito y abonos del cliente.
  const [cuentaDe, setCuentaDe] = useState<Cliente | null>(null);

  // Eliminar: misma regla que editar. Con saldo pendiente se bloquea en la
  // fila; con ventas, la base lo impide y `deleteCustomer` lo explica.
  // `false` si no se pudo: en celular la pastilla reaparece.
  const eliminarCliente = async (cliente: Cliente): Promise<boolean> => {
    const teniaTarjeta = Boolean(tarjetaDe(cliente.id));
    try {
      await deleteCustomer(cliente.id);
      void logActivity({
        action: "DELETE",
        entity: "cliente",
        entityId: cliente.id,
        entityName: cliente.nombre,
      });
      toast.success(t("customers.msg.deleted", { nombre: cliente.nombre }));
      void refresh();
      // Su tarjeta de lealtad se borro en cascada.
      if (teniaTarjeta) void lealtad.refrescar();
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("customers.msg.deleteError"));
      return false;
    }
  };

  // La pestaña sale de `?tab=` (mismo patron que Configuracion).
  const searchParams = useSearchParams();
  const [pestana, setPestana] = useState(() => {
    const pedida = searchParams.get("tab");
    return pedida && PESTANAS.includes(pedida) ? pedida : "clientes";
  });
  const cambiarPestana = (valor: unknown) => {
    const siguiente = typeof valor === "string" ? valor : "clientes";
    setPestana(siguiente);
    const url = new URL(window.location.href);
    if (siguiente === "clientes") url.searchParams.delete("tab");
    else url.searchParams.set("tab", siguiente);
    window.history.replaceState(null, "", url);
  };

  const filtered = customers.filter((c) =>
    c.nombre.toLowerCase().includes(search.toLowerCase())
  );

  const tarjetaDe = (clienteId: string) => lealtad.tarjetas.find((x) => x.cliente_id === clienteId);

  // Desde la fila: abre la tarjeta del cliente, o se la crea si no tiene.
  const abrirTarjeta = async (clienteId: string) => {
    const existente = tarjetaDe(clienteId);
    if (existente) {
      setVentana(paraVentana(existente));
      return;
    }
    setEmitiendo(clienteId);
    const estado = await lealtad.emitir(clienteId);
    setEmitiendo(null);
    if (!estado) return;
    const cliente = customers.find((c) => c.id === clienteId);
    toast.success(t("customers.msg.cardCreated"));
    setVentana({
      id: estado.tarjeta_id,
      codigo: estado.codigo,
      sellos: estado.sellos,
      clienteNombre: cliente?.nombre ?? "Cliente",
      clienteEmail: cliente?.email ?? null,
    });
  };

  const pestanaVisible = verPestanaLealtad ? pestana : "clientes";

  return (
    <div className="space-y-6 md:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in-up stagger-1">
        <div>
          <EncabezadoModulo
            titulo={t("customers.title")}
            descripcion={t("customers.subtitle")}
          />
        </div>
        {/* Clientes y tarjetas de lealtad a la vez: las dos pestañas se cruzan. */}
        <BotonActualizar
          className="self-start sm:self-auto"
          onActualizar={() => Promise.all([refresh(), lealtad.refrescar()])}
        />
      </div>

      <Tabs value={pestanaVisible} onValueChange={cambiarPestana} className="w-full animate-fade-in-up stagger-2">
        {verPestanaLealtad && (
          <TabsList>
            <TabsTrigger value="clientes" className="gap-1.5 text-xs">
              <Contact className="h-3.5 w-3.5" />
              {t("finances.customers")}
            </TabsTrigger>
            <TabsTrigger value="lealtad" className="gap-1.5 text-xs">
              <Stamp className="h-3.5 w-3.5" />
              {t("customers.loyaltyTab")}
            </TabsTrigger>
          </TabsList>
        )}

        <TabsContent value="clientes" className="space-y-6">
          <div className="relative max-w-sm">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={t("customers.searchPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 h-8 text-sm"
            />
          </div>

          {/* Programa pausado: explica por que no aparece "Crear tarjeta". */}
          {lealtad.programa && !programaActivo && verPestanaLealtad && (
            <button
              type="button"
              onClick={() => cambiarPestana("lealtad")}
              className="flex w-full items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-left text-xs text-amber-800 dark:text-amber-300"
            >
              <PauseCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1">
                {t("customers.programPaused")}
              </span>
              <span className="shrink-0 font-medium underline underline-offset-2">{t("customers.seeLoyalty")}</span>
            </button>
          )}

          <Card className="@container">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium">
                  {t("finances.customers")}
                </CardTitle>
                <span className="text-xs text-muted-foreground font-mono">
                  {customers.length} clientes
                </span>
              </div>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="flex h-[300px] items-center justify-center text-sm text-muted-foreground">
                  {t("common.loading")}
                </div>
              ) : filtered.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 py-16">
                  <p className="text-sm text-muted-foreground">
                    {t("customers.noCustomers")}
                  </p>
                </div>
              ) : (
                <>
                {/* Celular: una pastilla por cliente; tocar edita. */}
                <div className="md:hidden">
                  <CustomerSwipeList
                    clientes={filtered}
                    puedeEditar={puedeEditarClientes}
                    sellosDe={(id) => (programaActivo ? (tarjetaDe(id)?.sellos ?? null) : null)}
                    metaSellos={programaActivo && lealtad.programa ? lealtad.programa.sellos_meta : null}
                    onEditar={setEditando}
                    onAbonar={setPaymentDialogFor}
                    onEstadoCuenta={setCuentaDe}
                    onEliminar={eliminarCliente}
                    onVerTarjeta={(c) => {
                      if (emitiendo !== c.id) void abrirTarjeta(c.id);
                    }}
                  />
                </div>
                <div className="hidden overflow-x-auto md:block">
                  <Table className="@max-3xl:[&_td]:px-1.5 @max-3xl:[&_th]:px-1.5">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs uppercase tracking-wider">
                          {t("customers.name")}
                        </TableHead>
                        <TableHead className="text-right text-xs uppercase tracking-wider">
                          {t("finances.balance")}
                        </TableHead>
                        <TableHead className="text-right text-xs uppercase tracking-wider @max-3xl:whitespace-normal">
                          {t("finances.creditLimit")}
                        </TableHead>
                        <TableHead className="text-right text-xs uppercase tracking-wider">
                          {t("common.actions")}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filtered.map((c) => {
                        const tarjeta = programaActivo ? tarjetaDe(c.id) : undefined;
                        return (
                          <TableRow key={c.id}>
                            <TableCell className="font-medium text-sm">
                              {c.nombre}
                              {(c as { es_entreno?: boolean | null }).es_entreno && (
                                <span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold">{t("customers.form.trainingBadge")}</span>
                              )}
                              {tarjeta && lealtad.programa && (
                                <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                                  {tarjeta.sellos}/{lealtad.programa.sellos_meta}
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              {c.saldo_pendiente > 0 ? (
                                <Badge
                                  variant="destructive"
                                  className="text-[10px] px-1.5 py-0 font-mono"
                                >
                                  {formatear(c.saldo_pendiente)}
                                </Badge>
                              ) : (
                                <span className="text-sm font-mono text-muted-foreground">
                                  $0.00
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="text-right text-sm font-mono">
                              {formatear(c.limite_credito)}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-1">
                                {puedeEditarClientes && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => setEditando(c)}
                                    aria-label={t("customers.editNamed", { nombre: c.nombre })}
                                    title={t("customers.edit")}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                                {puedeEditarClientes && (
                                  <BotonEliminar
                                    nombre={c.nombre}
                                    disabled={c.saldo_pendiente > 0}
                                    detalle={
                                      c.saldo_pendiente > 0
                                        ? t("customers.deleteHasBalance")
                                        : tarjetaDe(c.id)
                                          ? t("customers.deleteWithCard")
                                          : t("customers.deleteNoUndo")
                                    }
                                    onEliminar={async () => void (await eliminarCliente(c))}
                                  />
                                )}
                                {programaActivo && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 gap-1 text-xs"
                                    disabled={emitiendo === c.id}
                                    onClick={() => void abrirTarjeta(c.id)}
                                    title={tarjeta ? t("customers.viewCard") : t("customers.createCardTitle")}
                                    aria-label={tarjeta ? t("customers.viewCard") : t("customers.createCardTitle")}
                                  >
                                    <CreditCard className="h-3.5 w-3.5" />
                                    <span className="hidden @3xl:inline">{tarjeta ? t("customers.card") : t("customers.createCard")}</span>
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 gap-1 text-xs"
                                  onClick={() => setCuentaDe(c)}
                                  title={t("customers.statementTitle")}
                                  aria-label={t("customers.statementTitle")}
                                >
                                  <Receipt className="h-3.5 w-3.5" />
                                  <span className="hidden @3xl:inline">{t("customers.statement")}</span>
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 text-xs"
                                  disabled={c.saldo_pendiente <= 0}
                                  onClick={() => setPaymentDialogFor(c)}
                                >
                                  {t("finances.addPayment")}
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {verPestanaLealtad && tenantId && (
          <TabsContent value="lealtad">
            <PestanaLealtad
              lealtad={lealtad}
              puedeConfigurar={puedeConfigurar}
              tenantId={tenantId}
              clientes={customers}
              onClienteCreado={() => void refresh()}
            />
          </TabsContent>
        )}
      </Tabs>

      {lealtad.programa && (
        <VentanaTarjeta
          tarjeta={ventana}
          programa={lealtad.programa}
          onOpenChange={(a) => !a && setVentana(null)}
        />
      )}

      <EditCustomerDialog
        cliente={editando}
        onOpenChange={(open) => !open && setEditando(null)}
        onSaved={(actualizado) => {
          void refresh();
          // Su nombre y correo tambien se ven en su tarjeta de lealtad.
          if (tarjetaDe(actualizado.id)) void lealtad.refrescar();
        }}
      />

      <EstadoCuentaDialog
        cliente={cuentaDe}
        onOpenChange={(open) => !open && setCuentaDe(null)}
        onAbonar={(c) => {
          setCuentaDe(null);
          setPaymentDialogFor(c);
        }}
      />

      <CreditPaymentDialog
        cliente={paymentDialogFor}
        onOpenChange={(open) => !open && setPaymentDialogFor(null)}
        onConfirm={handleRegisterPayment}
        saving={savingPayment}
      />
    </div>
  );
}
