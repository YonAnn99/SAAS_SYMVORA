"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, MessageCircle, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { usePermissions } from "@/hooks/use-permissions";
import { useMoneda } from "@/hooks/use-moneda";
import { useCurrentTenant } from "@/hooks/use-current-tenant";
import { useRouter } from "@/i18n/navigation";
import { localeIntl } from "@/lib/idioma";
import { formatearCantidad } from "@/lib/unidades";
import { urlCatalogo } from "@/features/catalogo/slug";
import { costoEnvioDeBase } from "@/features/catalogo/envio";
import { PagosDivididosPanel, SelectorTipoTarjeta } from "@/features/pos/components/pagos-divididos-panel";
import {
  pagosParaServidor,
  resumenPagos,
  type PagoLinea,
  type PagoServidor,
  type TipoTarjeta,
} from "@/features/pos/pagos-divididos";
import { useModulos } from "@/hooks/use-modulos";
import { fechaVencimiento } from "../pagos-diferidos";
import { guardarEdicion } from "../edicion-pos";
import { guardarCobro } from "../cobro-pos";
import {
  aceptarPedido,
  cancelarPedido,
  guardarMensajePedido,
  moverPedidoEstado,
  registrarPagoPedido,
  registrarPagoPedidoDividido,
} from "../pedidos-service";
import { enlaceWhatsAppCliente, mensajeAlCliente } from "../mensaje-estado";
import {
  codigoDeErrorPedido,
  diferenciaDePrecio,
  estadosDisponibles,
  puedeAceptar,
  puedeCambiarEstado,
  puedeCancelar,
  puedeEditar,
  puedePagar,
} from "../transiciones";
import type { EstadoPropio, Pedido } from "../types";
import { AdministrarEstados } from "./administrar-estados";

type Metodo = "EFECTIVO" | "TARJETA" | "TRANSFERENCIA" | "DIFERIDO";
type Vista = "detalle" | "pago" | "cancelar" | "admin";

/**
 * Detalle de un pedido del catálogo (migración 146). Cada acción va por su función de la base: aceptar (valida
 * existencias), cambiar estado propio, marcar pagado (aquí se registra la venta), editar productos, mensajes y cancelar.
 * Permiso `orders.manage`; cobrar exige también `sales.create`.
 */
export function DetallePedido({
  pedido,
  slug,
  negocio,
  tenantId,
  estados,
  onCerrar,
  onCambio,
  onEstados,
}: {
  pedido: Pedido;
  slug: string | null;
  negocio: string;
  tenantId: string;
  estados: EstadoPropio[];
  onCerrar: () => void;
  onCambio: () => Promise<void> | void;
  onEstados: () => Promise<void> | void;
}) {
  const t = useTranslations("orders");
  const locale = useLocale();
  const { can } = usePermissions();
  const { formatear } = useMoneda();
  const { userId } = useCurrentTenant();
  const router = useRouter();
  const [vista, setVista] = useState<Vista>("detalle");
  // Tras cambiar el estado: el enlace de WhatsApp ya escrito para ese estado (null = no hay nada que avisar).
  const [avisoEstado, setAvisoEstado] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const [metodo, setMetodo] = useState<Metodo>("EFECTIVO");
  // Débito o crédito: obligatorio con «Tarjeta» (igual que en el POS).
  const [tarjetaTipo, setTarjetaTipo] = useState<TipoTarjeta | null>(null);
  // Pago dividido (varias formas) y pago diferido (plazo que configuró el negocio).
  const { pagosDiferidos } = useModulos();
  const [dividido, setDividido] = useState(false);
  const [lineas, setLineas] = useState<PagoLinea[]>([]);
  const [plazoId, setPlazoId] = useState<string | null>(null);
  const [diferencia, setDiferencia] = useState<{ pedido: number; venta: number } | null>(null);
  const [motivo, setMotivo] = useState("");
  const [mensajeCliente, setMensajeCliente] = useState(pedido.mensaje_cliente ?? "");
  const [notaInterna, setNotaInterna] = useState(pedido.nota_interna ?? "");
  const puedeVender = can("sales.create");
  // Armada: un pedido con tarjeta de lealtad se cobra con un solo método (migración 169); el pago dividido y el diferido no aplican.
  const conLealtad = Boolean(pedido.tarjeta_lealtad_id);
  const hoyYmd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const fmtFecha = (ymd: string) =>
    new Date(`${ymd}T12:00:00`).toLocaleDateString(localeIntl(locale), { dateStyle: "medium" });
  const resumen = resumenPagos(pedido.total, lineas, { hayCliente: Boolean(pedido.cliente_telefono) });
  const usaDiferido = dividido ? lineas.some((l) => l.metodo === "CREDITO") : metodo === "DIFERIDO";
  // Al abrir el cobro se preselecciona lo que pidió el cliente (182), si el negocio aún lo ofrece.
  const abrirCobro = (ped: Pedido) => {
    setPlazoId(null);
    const pref = ped.pago_preferido;
    const plazoVigente = ped.pago_plazo_id && pagosDiferidos.some((p) => p.id === ped.pago_plazo_id) ? ped.pago_plazo_id : null;
    if (pref === "DIFERIDO" && plazoVigente && !ped.tarjeta_lealtad_id) {
      setMetodo("DIFERIDO");
      setPlazoId(plazoVigente);
    } else if (pref === "EFECTIVO" || pref === "TRANSFERENCIA" || pref === "TARJETA") {
      setMetodo(pref);
    }
    setVista("pago");
  };
  // Bloquea «Marcar pagado» hasta que el cobro cuadre y, si hay diferido, tenga plazo y teléfono.
  const bloqueoPago =
    (metodo === "TARJETA" && tarjetaTipo === null) ||
    (dividido && (resumen.error !== null || !resumen.cubierto)) ||
    (usaDiferido && (!plazoId || !pedido.cliente_telefono));
  const disponibles = useMemo(() => estadosDisponibles(pedido, estados), [pedido, estados]);
  const urlSeguimiento = slug && pedido.codigo_seguimiento
    ? `${urlCatalogo(slug, locale)}/pedido/${pedido.codigo_seguimiento}`
    : null;
  const envio = pedido.entrega === "domicilio" ? costoEnvioDeBase(pedido.costo_envio) : null;
  // Descuento de TODO el ticket (migración 188): se muestra una vez, no repartido entre los productos.
  const descuentoTicketTotal = pedido.pedido_items.reduce((suma, i) => suma + (i.descuento_ticket ?? 0), 0);
  const nombreEstado = pedido.estado_nombre ?? t(`status.${pedido.estado}`);
  const enlaceAviso = pedido.cliente_telefono
    ? enlaceWhatsAppCliente(
        pedido.cliente_telefono,
        mensajeAlCliente(pedido.estado, {
          negocio,
          folio: pedido.folio,
          nombre: pedido.cliente_nombre,
          entrega: pedido.entrega,
          estadoNombre: nombreEstado,
          urlSeguimiento,
          envio: envio !== null ? formatear(envio) : null,
          mensajeCliente: pedido.mensaje_cliente,
        })
      )
    : null;

  // «Editar productos» se hace en el ticket del POS (igual que corregir una venta): aquí solo se
  // deja la edición pendiente y se abre el POS, que carga los renglones y guarda con editar_pedido.
  const irAEditarEnPos = () => {
    if (!userId) return;
    guardarEdicion({ pedidoId: pedido.id, folio: pedido.folio, userId });
    onCerrar();
    router.push("/pos");
  };

  const avisoError = (error: unknown) => {
    const texto = (error as { message?: string } | null)?.message ?? String(error ?? "");
    toast.error(t(`errors.${codigoDeErrorPedido(texto)}`));
  };

  const ejecutar = async (accion: () => Promise<unknown>, exito: string) => {
    setTrabajando(true);
    try {
      await accion();
      toast.success(exito);
      await onCambio();
      return true;
    } catch (error) {
      avisoError(error);
      return false;
    } finally {
      setTrabajando(false);
    }
  };

  const pagar = async (aceptaDiferencia: boolean) => {
    setTrabajando(true);
    try {
      if (dividido || metodo === "DIFERIDO") {
        const pagos: PagoServidor[] = dividido
          ? pagosParaServidor(pedido.total, lineas)
          : [{ metodo_pago: "CREDITO", monto: pedido.total }];
        await registrarPagoPedidoDividido(pedido.id, pagos, aceptaDiferencia, usaDiferido ? plazoId : null);
      } else {
        await registrarPagoPedido(pedido.id, metodo, aceptaDiferencia, metodo === "TARJETA" ? tarjetaTipo : null);
      }
      toast.success(t("v2.toast.paid"));
      setDiferencia(null);
      setVista("detalle");
      await onCambio();
    } catch (error) {
      const dif = diferenciaDePrecio((error as { message?: string } | null)?.message);
      if (dif) setDiferencia(dif);
      else avisoError(error);
    } finally {
      setTrabajando(false);
    }
  };

  const guardarNotas = async () => {
    await ejecutar(() => guardarMensajePedido(pedido.id, mensajeCliente.trim(), notaInterna.trim()), t("v2.toast.notes"));
  };

  const fecha = new Date(pedido.creado_en).toLocaleString(localeIntl(locale), { dateStyle: "medium", timeStyle: "short" });
  const colorEstado = pedido.estado_color ?? "#64748B";

  return (
    <>
      <Dialog open onOpenChange={(abierto) => !abierto && !trabajando && onCerrar()}>
        <DialogContent className={cn("max-h-[90dvh] min-w-0 overflow-x-hidden overflow-y-auto", dividido ? "w-[min(40rem,calc(100vw-2rem))] max-w-2xl sm:max-w-2xl" : "w-[min(32rem,calc(100vw-2rem))] max-w-lg sm:max-w-lg")}>
          <DialogHeader>
            <DialogTitle>{t("detail.title", { folio: pedido.folio })}</DialogTitle>
            <DialogDescription className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium text-white" style={{ backgroundColor: colorEstado }}>
                {nombreEstado}
              </span>
              <span className="text-xs">{fecha}</span>
              <span className="text-xs">· {pedido.pagado ? t("v2.paid") : t("v2.unpaid")}</span>
              {(() => {
                // Método del pedido: el que pagó, o el que eligió el cliente mientras no pague.
                const codigo = pedido.pagado ? pedido.metodo_pago : pedido.pago_preferido;
                if (!codigo) return null;
                const metodo =
                  codigo === "CREDITO" || codigo === "DIFERIDO"
                    ? t("v2.methodCredit")
                    : t(`confirm.methods.${codigo}`);
                return (
                  <span className="text-xs">
                    · {pedido.pagado ? t("v2.paidWith", { metodo }) : t("v2.pickedPayment", { metodo })}
                  </span>
                );
              })()}
              {pedido.pagado && pedido.diferido_nombre && pedido.diferido_vence_en && (
                <span className="text-xs">
                  · {t("v2.deferredPaid", {
                    nombre: pedido.diferido_nombre,
                    fecha: new Date(`${pedido.diferido_vence_en}T12:00:00`).toLocaleDateString(localeIntl(locale), { dateStyle: "medium" }),
                  })}
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          {vista === "detalle" && (
            <div className="space-y-4 text-sm">
              <section className="space-y-1">
                <p className="font-medium">{pedido.cliente_nombre}</p>
                {pedido.cliente_telefono && <p className="text-muted-foreground">{pedido.cliente_telefono}</p>}
                <p className="text-muted-foreground">
                  {t(`delivery.${pedido.entrega}`)}
                  {pedido.entrega === "domicilio" && pedido.direccion ? `: ${pedido.direccion}` : ""}
                </p>
                {pedido.nota && <p className="rounded-md bg-muted px-2.5 py-1.5">{pedido.nota}</p>}
                <p className="text-xs text-muted-foreground">
                  {pedido.origen === "pos" ? t("v2.fromPos") : t("v2.originCatalog")}
                </p>
              </section>

              <section>
                <ul className="divide-y divide-border rounded-md border border-border">
                  {pedido.pedido_items.map((i) => (
                    <li key={i.id} className="flex justify-between gap-3 px-3 py-2">
                      <span>
                        {formatearCantidad(i.cantidad, i.unidad ?? "PIEZA")} {i.nombre}
                        {i.variante ? ` (${i.variante})` : ""}
                      </span>
                      <span className="shrink-0 text-right">
                        {formatear(i.precio_unitario * i.cantidad)}
                        {/* Solo el descuento PROPIO del producto; el del ticket va abajo, una sola vez. */}
                        {(i.descuento ?? 0) - (i.descuento_ticket ?? 0) > 0 && (
                          <span className="block text-xs text-muted-foreground">
                            −{formatear((i.descuento ?? 0) - (i.descuento_ticket ?? 0))}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
                {descuentoTicketTotal > 0 && (
                  <p className="mt-2 flex justify-between text-sm text-muted-foreground">
                    <span>
                      {pedido.descuento_ticket_tipo === "porcentaje" && pedido.descuento_ticket_valor
                        ? t("v2.discountTicketPct", { valor: Number(pedido.descuento_ticket_valor) })
                        : t("v2.discountTicket")}
                    </span>
                    <span>−{formatear(descuentoTicketTotal)}</span>
                  </p>
                )}
                {pedido.tarjeta_lealtad_id && !pedido.pagado && (
                  <p className="mt-2 text-xs text-muted-foreground">{t("detail.loyaltyPending")}</p>
                )}
                <p className="mt-2 flex justify-between text-base font-semibold">
                  <span>{t("detail.total")}</span>
                  <span>{formatear(pedido.total)}</span>
                </p>
                {envio !== null && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {envio === 0 ? t("detail.shippingFree") : t("detail.shipping", { monto: formatear(envio) })}
                  </p>
                )}
                {pedido.venta_id && <p className="mt-1 text-xs text-muted-foreground">{t("detail.hasSale")}</p>}
              </section>

              {puedeCambiarEstado(pedido) && (
                <section className="space-y-2">
                  <p className="text-xs font-medium">{t("v2.stateTitle")}</p>
                  {disponibles.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t("v2.noStates")}</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {disponibles.map((e) => {
                        const actual = e.id === pedido.estado_id;
                        return (
                          <button
                            key={e.id}
                            type="button"
                            disabled={trabajando || actual}
                            onClick={async () => {
                              const ok = await ejecutar(() => moverPedidoEstado(pedido.id, e.id), t("v2.toast.state"));
                              if (ok) {
                                setAvisoEstado(
                                  pedido.cliente_telefono
                                    ? enlaceWhatsAppCliente(
                                        pedido.cliente_telefono,
                                        mensajeAlCliente(e.base, {
                                          negocio,
                                          folio: pedido.folio,
                                          nombre: pedido.cliente_nombre,
                                          entrega: pedido.entrega,
                                          estadoNombre: e.nombre,
                                          urlSeguimiento,
                                          envio: envio !== null ? formatear(envio) : null,
                                          mensajeCliente: pedido.mensaje_cliente,
                                        })
                                      )
                                    : null
                                );
                              }
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium disabled:opacity-100 ${actual ? "border-transparent text-white" : "border-border hover:bg-muted"}`}
                            style={actual ? { backgroundColor: e.color } : undefined}
                          >
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: e.color }} aria-hidden="true" />
                            {e.nombre}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <Button variant="link" className="h-auto px-0 text-xs" onClick={() => setVista("admin")}>
                    {t("v2.manageStates")}
                  </Button>
                  {avisoEstado && (
                    <div className="space-y-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs" role="status">
                      <p className="font-medium">{t("v2.notifyAsk")}</p>
                      <div className="flex gap-2">
                        <a
                          href={avisoEstado}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setAvisoEstado(null)}
                          className={buttonVariants({ size: "sm", className: "gap-1.5" })}
                        >
                          <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("v2.notifySend")}
                        </a>
                        <Button size="sm" variant="outline" onClick={() => setAvisoEstado(null)}>
                          {t("v2.notifySkip")}
                        </Button>
                      </div>
                    </div>
                  )}
                </section>
              )}

              <section className="space-y-2 rounded-md border border-border p-3">
                <label className="block text-xs font-medium">
                  {t("v2.customerMessage")}
                  <Textarea value={mensajeCliente} maxLength={300} rows={2} onChange={(e) => setMensajeCliente(e.target.value)} className="mt-1" />
                </label>
                <label className="block text-xs font-medium">
                  {t("v2.internalNote")}
                  <Textarea value={notaInterna} maxLength={300} rows={2} onChange={(e) => setNotaInterna(e.target.value)} className="mt-1" />
                </label>
                <Button variant="outline" size="sm" disabled={trabajando} onClick={() => void guardarNotas()}>
                  {t("v2.saveNotes")}
                </Button>
              </section>
            </div>
          )}

          {vista === "pago" && (
            <fieldset className="space-y-2 text-sm">
              <legend className="mb-1 font-medium">{t("confirm.method")}</legend>
              {pedido.pago_preferido && (
                <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
                  {t("v2.clientPrefers", {
                    metodo: pedido.pago_preferido === "DIFERIDO" ? t("v2.payDeferred") : t(`confirm.methods.${pedido.pago_preferido}`),
                    plazo:
                      (pedido.pago_plazo_nombre ? ` · ${pedido.pago_plazo_nombre}` : "") +
                      (pedido.pago_adelanto != null ? ` · ${t("v2.downPayment")} ${formatear(pedido.pago_adelanto)}` : ""),
                  })}
                </p>
              )}
              {!dividido && (
                <>
                  {(["EFECTIVO", "TARJETA", "TRANSFERENCIA", ...(pagosDiferidos.length > 0 && !conLealtad ? ["DIFERIDO" as const] : [])] as Metodo[]).map((m) => (
                    <label key={m} className="flex cursor-pointer items-center gap-2">
                      <input type="radio" name="metodo" checked={metodo === m} onChange={() => setMetodo(m)} />
                      {m === "DIFERIDO" ? t("v2.payDeferred") : t(`confirm.methods.${m}`)}
                    </label>
                  ))}
                  {metodo === "TARJETA" && <SelectorTipoTarjeta tipo={tarjetaTipo} onTipo={setTarjetaTipo} />}
                  {metodo === "DIFERIDO" && (
                    <div className="space-y-1">
                      <label className="block text-xs font-medium">
                        {t("v2.deferredTerm")}
                        <select
                          className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                          value={plazoId ?? ""}
                          onChange={(e) => setPlazoId(e.target.value || null)}
                        >
                          <option value="">{t("v2.deferredPick")}</option>
                          {pagosDiferidos.map((p) => (
                            <option key={p.id} value={p.id}>
                              {`${p.nombre} · ${t("v2.dueOn", { fecha: fmtFecha(fechaVencimiento(hoyYmd, p.dias)) })}`}
                            </option>
                          ))}
                        </select>
                      </label>
                      {!pedido.cliente_telefono && <p className="text-xs text-amber-700 dark:text-amber-400">{t("v2.deferredNeedsPhone")}</p>}
                    </div>
                  )}
                </>
              )}
              {dividido && (
                <>
                  <PagosDivididosPanel
                    lineas={lineas}
                    onLineas={setLineas}
                    resumen={resumen}
                    permiteCredito={pagosDiferidos.length > 0}
                    total={pedido.total}
                  />
                  {lineas.some((l) => l.metodo === "CREDITO") && (
                    <label className="block text-xs font-medium">
                      {t("v2.deferredTerm")}
                      <select
                        className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                        value={plazoId ?? ""}
                        onChange={(e) => setPlazoId(e.target.value || null)}
                      >
                        <option value="">{t("v2.deferredPick")}</option>
                        {pagosDiferidos.map((p) => (
                          <option key={p.id} value={p.id}>
                            {`${p.nombre} · ${t("v2.dueOn", { fecha: fmtFecha(fechaVencimiento(hoyYmd, p.dias)) })}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
              {!conLealtad && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={trabajando}
                  onClick={() => { setDividido((v) => !v); setLineas([]); setPlazoId(null); }}
                >
                  {dividido ? t("v2.splitOff") : t("v2.splitOn")}
                </Button>
              )}
              {conLealtad && <p className="text-xs text-muted-foreground">{t("v2.loyaltySingleMethod")}</p>}
              <p className="text-xs text-muted-foreground">{t("confirm.cashNote")}</p>
              {pedido.entrega === "domicilio" && <p className="text-xs text-muted-foreground">{t("confirm.deliveryNote")}</p>}
              {diferencia && (
                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm" role="alert">
                  <p className="font-medium">{t("confirm.diffTitle")}</p>
                  <p className="mt-1">{t("confirm.diffBody", { pedido: formatear(diferencia.pedido), venta: formatear(diferencia.venta) })}</p>
                </div>
              )}
            </fieldset>
          )}

          {vista === "cancelar" && (
            <div className="space-y-3">
              <DialogDescription>{pedido.venta_id ? t("cancel.withSale") : t("cancel.noSale")}</DialogDescription>
              <Textarea value={motivo} maxLength={300} rows={3} onChange={(e) => setMotivo(e.target.value)} placeholder={t("cancel.reason")} aria-label={t("cancel.reason")} />
            </div>
          )}

          {vista === "admin" && (
            <AdministrarEstados
              tenantId={tenantId}
              estados={estados}
              onCambio={onEstados}
              onVolver={() => setVista("detalle")}
            />
          )}

          <DialogFooter className="flex-col gap-2 sm:flex-col sm:items-stretch">
            {vista === "detalle" && (
              <>
                {enlaceAviso && (
                  <a href={enlaceAviso} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", className: "gap-2" })}>
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />
                    {t("actions.notify")}
                  </a>
                )}
                {urlSeguimiento && (
                  <Button variant="outline" onClick={() => void navigator.clipboard?.writeText(urlSeguimiento).then(() => toast.success(t("v2.toast.copied")))}>
                    {t("v2.copyLink")}
                  </Button>
                )}
                {puedeAceptar(pedido) && (
                  <Button disabled={trabajando || !can("orders.manage")} onClick={() => void ejecutar(() => aceptarPedido(pedido.id), t("v2.toast.accepted"))}>
                    {trabajando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    {t("v2.accept")}
                  </Button>
                )}
                {puedePagar(pedido) && (
                  <Button
                    disabled={trabajando || !puedeVender || !userId}
                    onClick={() => {
                      // Sin lealtad: el cobro se hace en el POS (carrito del pedido, método, cliente y plazo).
                      // Con tarjeta de Armada se conserva el cobro de un solo método de aquí.
                      if (!pedido.tarjeta_lealtad_id && userId) {
                        guardarCobro({ pedidoId: pedido.id, folio: pedido.folio, userId });
                        router.push("/pos");
                        return;
                      }
                      setDiferencia(null); setDividido(false); setLineas([]); abrirCobro(pedido);
                    }}
                  >
                    {t("v2.markPaid")}
                  </Button>
                )}
                {puedeEditar(pedido) && (
                  <Button variant="outline" disabled={trabajando || !userId} onClick={irAEditarEnPos}>
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("v2.edit")}
                  </Button>
                )}
                {puedeCancelar(pedido) && (
                  <Button variant="outline" className="text-destructive" disabled={trabajando} onClick={() => setVista("cancelar")}>
                    {t("actions.cancel")}
                  </Button>
                )}
              </>
            )}

            {vista === "pago" && (
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" disabled={trabajando} onClick={() => { setDiferencia(null); setVista("detalle"); }}>
                  {t("actions.back")}
                </Button>
                <Button
                  className="flex-1"
                  disabled={trabajando || bloqueoPago}
                  onClick={() => void pagar(Boolean(diferencia))}
                >
                  {trabajando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {diferencia ? t("confirm.acceptDiff") : t("v2.markPaid")}
                </Button>
              </div>
            )}

            {vista === "cancelar" && (
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" disabled={trabajando} onClick={() => setVista("detalle")}>
                  {t("actions.back")}
                </Button>
                <Button
                  variant="destructive"
                  className="flex-1"
                  disabled={trabajando || !motivo.trim()}
                  onClick={async () => {
                    if (await ejecutar(() => cancelarPedido(pedido.id, motivo.trim()), t("toast.cancelled"))) {
                      setMotivo("");
                      setVista("detalle");
                    }
                  }}
                >
                  {trabajando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {t("actions.cancel")}
                </Button>
              </div>
            )}

            {vista === "admin" && (
              <Button variant="outline" disabled={trabajando} onClick={() => setVista("detalle")}>
                {t("actions.back")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
