"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Check, Loader2, MessageCircle, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SpecularActionButton } from "@/components/ui/specular-action-button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCurrentTenant } from "@/hooks/use-current-tenant";
import { usePermissions } from "@/hooks/use-permissions";
import { Link } from "@/i18n/navigation";
import { TelefonoInput } from "@/components/ui/telefono-input";
import { PAIS_POR_DEFECTO } from "@/lib/telefono";
import { compartirArchivo, descargarBlob, esSistemaMovil, modoCompartir, enlaceChatWhatsApp, generarTicketPng, usarMenuNativo, nombreArchivoTicket, telefonoClienteParaWhatsApp, telefonoParaWhatsApp } from "../ticket-whatsapp";
import { clavePagoI18n } from "../ticket-format";
import { TicketCuerpo } from "./ticket-cuerpo";
import { useTicketConfigEfectiva } from "../use-ticket-config";
import type { SaleReceipt } from "../types/pos.types";
import { useImpresora } from "../impresora/use-impresora";
import { imprimirTicketVenta } from "../impresora/imprimir-ticket";

interface TicketReceiptProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  receipt: SaleReceipt | null;
  /**
   * Venta recien cobrada en el POS: con impresora conectada y "Imprimir al
   * cobrar" activo, el ticket sale solo al abrirse. La reimpresion desde
   * Reportes no lo pasa: ahi nunca imprime sin pedirlo.
   */
  autoImprimir?: boolean;
}

export function TicketReceipt({
  open,
  onOpenChange,
  receipt,
  autoImprimir = false,
}: TicketReceiptProps) {
  const t = useTranslations();
  const { tenantName, tenantLogo, tenantAddress, moneda } = useCurrentTenant();
  const ticketConfig = useTicketConfigEfectiva();
  const impresora = useImpresora();
  const { can } = usePermissions();
  // Directo solo si hay impresora guardada y ESTE navegador tiene su conexion
  // (en iPhone, por ejemplo, no): si no, la ventana de impresion de siempre.
  const directo =
    impresora.config !== null && impresora.soportadas.includes(impresora.config.tipo);
  const [imprimiendo, setImprimiendo] = useState(false);
  const [impreso, setImpreso] = useState<string | null>(null);
  const autoHecho = useRef<string | null>(null);
  // Compartir por WhatsApp: se descarga el ticket como imagen y se abre el chat del cliente.
  const vistaRef = useRef<HTMLDivElement>(null);
  const [generando, setGenerando] = useState(false);
  const [pidiendoNumero, setPidiendoNumero] = useState(false);
  const [paisWa, setPaisWa] = useState(PAIS_POR_DEFECTO);
  const [numeroWa, setNumeroWa] = useState("");
  const [errorNumero, setErrorNumero] = useState(false);

  // Imagen del ticket (celular): se genera de antemano y se guarda LA PROMESA, para que el botón no genere otra
  // y comparta al instante (iOS exige un toque reciente para el menú de compartir).
  const archivoListo = useRef<{ clave: string; promesa: Promise<File> } | null>(null);
  const clavePng = receipt ? receipt.reference ?? String(receipt.total) : null;
  const obtenerArchivo = (): Promise<File> => {
    if (!vistaRef.current || !receipt || !clavePng) return Promise.reject(new Error("sin ticket"));
    if (archivoListo.current?.clave === clavePng) return archivoListo.current.promesa;
    const nombre = nombreArchivoTicket(receipt.reference);
    const promesa = generarTicketPng(vistaRef.current).then((b) => new File([b], nombre, { type: "image/png" }));
    archivoListo.current = { clave: clavePng, promesa };
    promesa.catch(() => {
      if (archivoListo.current?.promesa === promesa) archivoListo.current = null; // reintentable
    });
    return promesa;
  };
  useEffect(() => {
    if (!open || !clavePng) return;
    const precargar = () => {
      if (esSistemaMovil() && vistaRef.current) obtenerArchivo().catch(() => {});
    };
    const id = window.setTimeout(precargar, 600);
    window.addEventListener("focus", precargar);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("focus", precargar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, clavePng]);

  const compartirWhatsApp = async (telefono: string | null) => {
    if (!vistaRef.current || !receipt) return;
    const movil = esSistemaMovil();
    const modo = modoCompartir(movil, usarMenuNativo());
    if (modo === "menu") {
      setGenerando(true);
      try {
        // Menú de compartir del sistema con el PNG adjunto (se elige WhatsApp y el contacto).
        if (await compartirArchivo(await obtenerArchivo())) {
          toast.success(t("pos.receipt.whatsappShared"));
          setPidiendoNumero(false);
        }
        return;
      } catch {
        // Cae a descargar y ofrecer el chat (nunca se salta a WhatsApp sin tener la imagen).
      } finally {
        setGenerando(false);
      }
    }
    const enlace = enlaceChatWhatsApp(telefono);
    if (movil) {
      // iOS/Android: primero la imagen, después un segundo toque abre el chat.
      setGenerando(true);
      try {
        descargarBlob(await obtenerArchivo(), nombreArchivoTicket(receipt.reference));
        setPidiendoNumero(false);
        toast.success(t("pos.receipt.whatsappSavedFile"), {
          duration: 15000,
          ...(enlace
            ? { action: { label: t("pos.receipt.whatsappOpenChat"), onClick: () => window.open(enlace, "_blank", "noopener,noreferrer") } }
            : {}),
        });
      } catch {
        toast.error(t("pos.receipt.whatsappError"));
      } finally {
        setGenerando(false);
      }
      return;
    }
    if (!enlace) {
      setErrorNumero(false);
      setPidiendoNumero(true);
      return;
    }
    // Escritorio: el chat se abre DENTRO del clic (si no, el navegador bloquea la ventana); la imagen se descarga después.
    window.open(enlace, "_blank", "noopener,noreferrer");
    setGenerando(true);
    try {
      descargarBlob(await obtenerArchivo(), nombreArchivoTicket(receipt.reference));
      toast.success(t("pos.receipt.whatsappDone"));
      setPidiendoNumero(false);
    } catch {
      toast.error(t("pos.receipt.whatsappError"));
    } finally {
      setGenerando(false);
    }
  };

  const alPulsarWhatsApp = () => {
    const conocido = telefonoClienteParaWhatsApp(receipt?.customerPhone);
    // En celular se comparte directo (sin pedir número); en escritorio hace falta el chat del cliente.
    if (conocido || esSistemaMovil()) void compartirWhatsApp(conocido);
    else {
      setErrorNumero(false);
      setPidiendoNumero(true);
    }
  };

  const enviarConNumero = () => {
    const e164 = telefonoParaWhatsApp(paisWa, numeroWa);
    if (!e164) {
      setErrorNumero(true);
      return;
    }
    void compartirWhatsApp(e164);
  };

  // `conGesto`: true solo con el boton Imprimir. La impresion automatica al
  // cobrar no tiene toque, así que nunca abre el selector del navegador.
  const imprimirDirecto = async (conGesto = false) => {
    if (!receipt || !impresora.config) return;
    setImprimiendo(true);
    try {
      await imprimirTicketVenta({
        config: impresora.config,
        receipt,
        negocio: { nombre: tenantName ?? "", direccion: tenantAddress, moneda },
        metodoPagoTexto: t(clavePagoI18n(receipt.paymentMethod)),
        logoUrl: tenantLogo,
        ticketConfig,
        conGesto,
      });
      setImpreso(receipt.reference ?? "impreso");
    } catch {
      // Apagada o fuera de alcance: la ventana normal queda como respaldo.
      toast.error(t("pos.receipt.printError"), {
        action: { label: t("pos.receipt.usePrintWindow"), onClick: () => window.print() },
      });
    } finally {
      setImprimiendo(false);
    }
  };

  const imprimir = () => {
    if (directo) void imprimirDirecto(true);
    else window.print();
  };

  // Impresion automatica al cobrar: una sola vez por venta.
  const claveVenta = receipt ? receipt.reference ?? String(receipt.total) : null;
  useEffect(() => {
    if (!open || !autoImprimir || !directo || !impresora.config?.auto || !claveVenta) return;
    if (autoHecho.current === claveVenta) return;
    autoHecho.current = claveVenta;
    void imprimirDirecto();
    // Solo al abrir el ticket de una venta nueva.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, claveVenta, autoImprimir, directo]);

  // `document` no existe en el servidor: el portal solo puede crearse ya
  // montado en el cliente.
  const [montado, setMontado] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMontado(true);
  }, []);

  if (!receipt) return null;

  // El contenido del ticket se usa DOS veces: como vista previa en el diálogo y en el contenedor de
  // impresión. Es el mismo componente para que lo que se ve y lo que sale no puedan divergir.
  const cuerpoTicket = (
    <TicketCuerpo
      receipt={receipt}
      negocio={{ nombre: tenantName ?? "", logo: tenantLogo, direccion: tenantAddress, moneda }}
      config={ticketConfig}
    />
  );

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Check className="h-4 w-4 text-emerald-500" />
              {t("pos.checkout.saleDone")}
            </DialogTitle>
          </DialogHeader>

          <div ref={vistaRef} className="ticket-preview min-w-0 max-h-[55vh] overflow-y-auto rounded-lg bg-white p-4 text-black [scrollbar-gutter:stable_both-edges]">
            {cuerpoTicket}
          </div>

          <DialogFooter className="min-w-0 gap-2 sm:flex-nowrap">
            <Button
              variant="outline"
              className="h-8 w-full min-w-0 px-2 sm:w-auto sm:flex-1"
              onClick={() => onOpenChange(false)}
            >
              {t("pos.terminal.accept")}
            </Button>
            <SpecularActionButton
              tone="neutral"
              className="h-8 w-full min-w-0 px-2 sm:w-auto sm:flex-1"
              onClick={alPulsarWhatsApp}
              disabled={generando}
              aria-label={t("pos.receipt.whatsapp")}
            >
              {generando ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <MessageCircle className="h-3.5 w-3.5 mr-1.5" />
              )}
              {t("pos.receipt.whatsapp")}
            </SpecularActionButton>
            <SpecularActionButton
              tone="money"
              className="h-8 w-full min-w-0 px-2 sm:w-auto sm:flex-1"
              onClick={imprimir}
              disabled={imprimiendo}
            >
              {imprimiendo ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Printer className="h-3.5 w-3.5 mr-1.5" />
              )}
              {impreso === (receipt.reference ?? "impreso") ? t("pos.receipt.reprint") : t("pos.receipt.print")}
            </SpecularActionButton>
          </DialogFooter>
          {/* Sin impresora pero con un navegador que podria usarla: se dice
              donde conectarla (el boton dejo de estar en la barra del POS). */}
          {!directo && impresora.soportadas.length > 0 && can("org.manage_settings") && (
            <p className="-mt-2 text-center text-[11px] text-muted-foreground">
              {t("pos.receipt.havePrinter")}{" "}
              <Link href="/settings?tab=printer" className="underline hover:text-foreground">
                {t("pos.receipt.connectPrinter")}
              </Link>
            </p>
          )}
          {directo && (
            <p className="-mt-2 text-center text-[11px] text-muted-foreground">
              {imprimiendo
                ? t("pos.receipt.printingOn", { nombre: impresora.config?.nombre ?? t("pos.receipt.thePrinter") })
                : impreso === (receipt.reference ?? "impreso")
                  ? t("pos.receipt.printedOn", { nombre: impresora.config?.nombre ?? t("pos.receipt.thePrinter") })
                  : t("pos.receipt.printsDirect", { nombre: impresora.config?.nombre ?? t("pos.receipt.thePrinter") })}
            </p>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={pidiendoNumero} onOpenChange={setPidiendoNumero}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base">{t("pos.receipt.whatsappAskPhone")}</DialogTitle>
          </DialogHeader>
          <TelefonoInput
            pais={paisWa}
            numero={numeroWa}
            onPaisChange={setPaisWa}
            onNumeroChange={(v) => {
              setNumeroWa(v);
              setErrorNumero(false);
            }}
            invalido={errorNumero}
          />
          {errorNumero && <p className="text-xs text-destructive">{t("pos.receipt.whatsappPhoneInvalid")}</p>}
          <DialogFooter>
            <SpecularActionButton tone="principal" className="h-8 w-full sm:w-auto" onClick={enviarConNumero} disabled={generando}>
              {generando && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              {t("pos.receipt.whatsappSend")}
            </SpecularActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/*
        El ticket que se imprime de verdad, FUERA del diálogo.

        Va por PORTAL a `document.body` y eso no es un detalle: la regla de
        impresión oculta `body > *` y reexpone solo este nodo. Si colgara del
        árbol de React quedaría varios divs adentro, su ancestro se ocultaría y
        el ticket no se imprimiría por mucho `display:block` que llevara encima.
        Como hijo directo de `body`, el selector lo alcanza.

        Tampoco vale imprimir el contenido del diálogo: vive en otro portal con
        `position: fixed` y transforms, y el navegador lo recorta.
      */}
      {open && montado
        ? createPortal(
            <div id="ticket-impresion">{cuerpoTicket}</div>,
            document.body
          )
        : null}
    </>
  );
}
