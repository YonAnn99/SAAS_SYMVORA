"use client";

import { useTranslations } from "next-intl";
import { usePlan } from "@/hooks/use-plan";
import { useRef, useState } from "react";
import Image from "next/image";
import { toast } from "sonner";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { TelefonoInput } from "@/components/ui/telefono-input";
import { aE164, desdeE164 } from "@/lib/telefono";
import { urlWhatsApp } from "@/lib/whatsapp";
import { mensajeErrorCatalogo, subirPortadaCatalogo } from "../catalogo-service";
import { limpiarSlugTecleado, slugValido, SLUG_MIN } from "../slug";
import { costoEnvioDeBase, leerCostoEnvio } from "../envio";
import type { CatalogoConfig } from "../types";
import { useModulos } from "@/hooks/use-modulos";
import {
  CLAVE_METODO_PANEL,
  ADELANTO_PORCENTAJE_DEFAULT,
  INSTRUCCIONES_MAX,
  METODOS_PAGO_CATALOGO,
  metodosValidos,
  validarPagosCatalogo,
  type MetodoPagoCatalogo,
} from "../metodos-pago";

const MENSAJE_MAX = 200;
const AZUL_SYMVORA = "#1E3A8A";
/** Colores sugeridos: todos con buen contraste con texto blanco. */
const MUESTRAS = ["#1E3A8A", "#0F766E", "#15803D", "#B91C1C", "#C2410C", "#7C3AED", "#BE185D", "#0F172A"];
const PATRON_COLOR = /^#[0-9a-f]{6}$/i;

/** ¿El texto blanco se lee sobre este color? (misma cuenta que la página). */
function contrastaConBlanco(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b <= 0.45;
}

/**
 * Pestaña «Personalizar»: color, portada, enlace, WhatsApp, mensaje y qué se
 * muestra. Se guarda con un botón (no al teclear).
 */
export function PersonalizarCatalogo({
  tenantId,
  guardado,
  borrador,
  guardar,
}: {
  tenantId: string;
  guardado: CatalogoConfig | null;
  borrador: CatalogoConfig;
  guardar: (config: CatalogoConfig) => Promise<CatalogoConfig>;
}) {
  const t = useTranslations("onlineCatalog.customize");
  const te = useTranslations("onlineCatalog.errors");
  const telefono = desdeE164(borrador.whatsapp);
  const [color, setColor] = useState(borrador.color ?? "");
  const [portada, setPortada] = useState<string | null>(borrador.portada_url);
  const [subiendo, setSubiendo] = useState(false);
  const [slug, setSlug] = useState(borrador.slug);
  const [pais, setPais] = useState(telefono.pais);
  const [numero, setNumero] = useState(telefono.numero);
  const [mensaje, setMensaje] = useState(borrador.mensaje ?? "");
  const [mostrarPrecios, setMostrarPrecios] = useState(borrador.mostrar_precios);
  const [mostrarAgotados, setMostrarAgotados] = useState(borrador.mostrar_agotados);
  const [recibirPedidos, setRecibirPedidos] = useState(borrador.recibir_pedidos);
  const { pagosDiferidos } = useModulos();
  const hayPlazos = pagosDiferidos.length > 0;
  const [metodosPago, setMetodosPago] = useState<MetodoPagoCatalogo[]>(metodosValidos(borrador.metodos_pago));
  const [instruccionesTransferencia, setInstruccionesTransferencia] = useState(borrador.instrucciones_transferencia ?? "");
  const [adelantoPct, setAdelantoPct] = useState(String(borrador.adelanto_porcentaje ?? ADELANTO_PORCENTAJE_DEFAULT));
  const adelantoListo = Number(adelantoPct);
  const errorAdelanto = adelantoPct.trim() === "" || !Number.isInteger(adelantoListo) || adelantoListo < 0 || adelantoListo > 100;
  const [plazoRetiro, setPlazoRetiro] = useState(borrador.plazo_retiro_dias ? String(borrador.plazo_retiro_dias) : "");
  const [costoEnvio, setCostoEnvio] = useState(() => {
    const c = costoEnvioDeBase(borrador.costo_envio);
    return c === null ? "" : String(c);
  });
  // Recibir pedidos viene en Pro y Premium (migracion 141): sin el plan el interruptor no se puede encender.
  const { permite } = usePlan();
  const planConPedidos = permite("pedidos");
  const [guardando, setGuardando] = useState(false);
  const archivo = useRef<HTMLInputElement>(null);

  const slugListo = slug.replace(/-+$/, "");
  const whatsapp = numero.trim() ? aE164(pais, numero) : null;
  const colorListo = color.trim() ? color.trim() : null;
  const errorSlug = slugValido(slugListo) ? null : t("slugInvalid", { min: SLUG_MIN });
  const errorWhatsapp = numero.trim() && !whatsapp ? t("phoneInvalid") : null;
  const envioListo = leerCostoEnvio(costoEnvio);
  const plazoListo = plazoRetiro.trim() === "" ? null : Number(plazoRetiro);
  const errorPlazo = plazoListo !== null && (!Number.isInteger(plazoListo) || plazoListo < 1 || plazoListo > 30) ? t("pickupDaysInvalid") : null;
  const errorEnvio = envioListo === undefined ? t("shippingInvalid") : null;
  const errorColor = colorListo && !PATRON_COLOR.test(colorListo) ? t("colorInvalid") : null;
  const colorVista = colorListo && !errorColor ? colorListo : AZUL_SYMVORA;

  const cambios =
    !guardado ||
    guardado.slug !== slugListo ||
    (guardado.whatsapp ?? null) !== whatsapp ||
    guardado.mostrar_precios !== mostrarPrecios ||
    guardado.mostrar_agotados !== mostrarAgotados ||
    Boolean(guardado.recibir_pedidos) !== recibirPedidos ||
    costoEnvioDeBase(guardado.costo_envio) !== (envioListo ?? null) ||
    (guardado.plazo_retiro_dias ?? null) !== plazoListo ||
    metodosValidos(guardado.metodos_pago).join(",") !== metodosPago.join(",") ||
    (guardado.instrucciones_transferencia ?? "") !== instruccionesTransferencia.trim() ||
    (guardado.adelanto_porcentaje ?? ADELANTO_PORCENTAJE_DEFAULT) !== adelantoListo ||
    (guardado.mensaje ?? "") !== mensaje.trim() ||
    (guardado.color ?? null) !== colorListo ||
    (guardado.portada_url ?? null) !== portada;

  const elegirPortada = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error(t("pickImage"));
    setSubiendo(true);
    try {
      setPortada(await subirPortadaCatalogo(file, tenantId));
    } catch {
      toast.error(t("uploadError"));
    } finally {
      setSubiendo(false);
      if (archivo.current) archivo.current.value = "";
    }
  };

  const guardarCambios = async () => {
    if (errorSlug) return toast.error(errorSlug);
    if (errorWhatsapp) return toast.error(errorWhatsapp);
    if (errorColor) return toast.error(errorColor);
    if (errorEnvio) return toast.error(errorEnvio);
    if (errorPlazo) return toast.error(errorPlazo);
    const pagos = validarPagosCatalogo(metodosPago, instruccionesTransferencia, hayPlazos);
    if (!pagos.ok) {
      const texto =
        pagos.codigo === "transferencia-sin-instrucciones"
          ? t("errTransferInfo")
          : pagos.codigo === "diferido-sin-datos"
            ? t("errDeferredInfo")
            : t("errDeferredNone");
      return toast.error(texto);
    }
    if (errorAdelanto) return toast.error(t("errAdelanto"));
    const activo = guardado?.activo ?? false;
    if (activo && !whatsapp) return toast.error(t("whatsappNeeded"));
    setGuardando(true);
    try {
      await guardar({
        ...borrador,
        activo,
        slug: slugListo,
        whatsapp,
        mostrar_precios: mostrarPrecios,
        mostrar_agotados: mostrarAgotados,
        recibir_pedidos: recibirPedidos && planConPedidos,
        costo_envio: envioListo ?? null,
        plazo_retiro_dias: plazoListo,
        metodos_pago: metodosPago.length > 0 ? metodosPago : null,
        instrucciones_transferencia: instruccionesTransferencia.trim() || null,
        adelanto_porcentaje: adelantoListo,
        mensaje: mensaje.trim() ? mensaje.trim().slice(0, MENSAJE_MAX) : null,
        color: colorListo,
        portada_url: portada,
      });
      setSlug(slugListo);
      toast.success(t("saved"));
    } catch (error) {
      toast.error(mensajeErrorCatalogo(error, te));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium">{t("imageColor")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Vista de cómo queda el encabezado */}
          <div
            className="relative flex h-32 items-end overflow-hidden rounded-xl p-4 text-white"
            style={{ backgroundColor: colorVista }}
          >
            {portada && (
              <>
                <Image src={portada} alt="" fill unoptimized sizes="600px" className="object-cover" />
                <div
                  className="absolute inset-0"
                  style={{ background: `linear-gradient(to top, ${colorVista}f2 0%, ${colorVista}99 45%, ${colorVista}33 100%)` }}
                />
              </>
            )}
            <p className="relative text-lg font-bold">{t("headerPreview")}</p>
          </div>

          <div className="space-y-2">
            <Label className="text-xs">{t("cover")}</Label>
            <div className="flex flex-wrap gap-2">
              <input
                ref={archivo}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void elegirPortada(e.target.files?.[0])}
              />
              <Button size="sm" variant="outline" disabled={subiendo} onClick={() => archivo.current?.click()}>
                {subiendo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                {portada ? t("changeCover") : t("uploadCover")}
              </Button>
              {portada && (
                <Button size="sm" variant="outline" onClick={() => setPortada(null)}>
                  <Trash2 className="h-3.5 w-3.5" /> {t("remove")}
                </Button>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Una foto de tu local o tus productos. Se recorta a lo ancho (3:1). Sin portada se usa el color.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="catalogo-color" className="text-xs">
              {t("color")}
            </Label>
            <div className="flex flex-wrap items-center gap-2">
              {MUESTRAS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setColor(m)}
                  aria-label={t("colorNamed", { color: m })}
                  aria-pressed={colorVista.toLowerCase() === m.toLowerCase()}
                  className="h-8 w-8 rounded-full border-2 border-transparent ring-offset-2 aria-pressed:ring-2 aria-pressed:ring-foreground"
                  style={{ backgroundColor: m }}
                />
              ))}
              <input
                id="catalogo-color"
                type="color"
                value={colorVista}
                onChange={(e) => setColor(e.target.value.toUpperCase())}
                className="h-8 w-10 cursor-pointer rounded border border-input bg-transparent"
                aria-label={t("otherColor")}
              />
              {colorListo && (
                <button type="button" onClick={() => setColor("")} className="text-xs text-muted-foreground underline">
                  {t("useBusinessColor")}
                </button>
              )}
            </div>
            {errorColor ? (
              <p className="text-[11px] text-destructive">{errorColor}</p>
            ) : (
              !contrastaConBlanco(colorVista) && (
                <p className="text-[11px] text-amber-600">
                  {t("lightColor")}
                </p>
              )
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium">{t("linkContact")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="catalogo-slug" className="text-xs">
              {t("link")}
            </Label>
            <div className="flex min-w-0 items-center overflow-hidden rounded-lg border border-input focus-within:ring-2 focus-within:ring-ring/40">
              <span className="shrink-0 bg-muted px-2.5 py-2 text-xs text-muted-foreground max-sm:hidden">
                symvora.com.mx/catalogo/
              </span>
              <input
                id="catalogo-slug"
                value={slug}
                onChange={(e) => setSlug(limpiarSlugTecleado(e.target.value))}
                className="h-9 min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
            {errorSlug ? (
              <p className="text-[11px] text-destructive">{errorSlug}</p>
            ) : (
              <p className="text-[11px] text-muted-foreground">{t("linkChangeHint")}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="catalogo-whatsapp" className="text-xs">
              {t("whatsapp")}
            </Label>
            <TelefonoInput
              id="catalogo-whatsapp"
              pais={pais}
              numero={numero}
              onPaisChange={setPais}
              onNumeroChange={setNumero}
              invalido={Boolean(errorWhatsapp)}
              placeholder="55 1234 5678"
            />
            {errorWhatsapp ? (
              <p className="text-[11px] text-destructive">{errorWhatsapp}</p>
            ) : (
              whatsapp && (
                <a
                  href={urlWhatsApp(whatsapp.replace(/\D/g, ""), "Prueba del catálogo en línea")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-primary underline-offset-2 hover:underline"
                >
                  {t("testChat")}
                </a>
              )
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="catalogo-mensaje" className="text-xs">
              {t("welcome")}
            </Label>
            <Textarea
              id="catalogo-mensaje"
              value={mensaje}
              maxLength={MENSAJE_MAX}
              rows={2}
              onChange={(e) => setMensaje(e.target.value)}
              placeholder={t("welcomePlaceholder")}
            />
            <p className="text-right text-[11px] text-muted-foreground">
              {mensaje.length}/{MENSAJE_MAX}
            </p>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <Label className="text-xs">{t("showPrices")}</Label>
              <p className="text-[11px] text-muted-foreground">{t("showPricesHint")}</p>
            </div>
            <Switch checked={mostrarPrecios} onCheckedChange={setMostrarPrecios} aria-label={t("showPrices")} />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <Label className="text-xs">{t("showSoldOut")}</Label>
              <p className="text-[11px] text-muted-foreground">{t("showSoldOutHint")}</p>
            </div>
            <Switch checked={mostrarAgotados} onCheckedChange={setMostrarAgotados} aria-label={t("showSoldOut")} />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <Label className="text-xs">{t("receiveOrders")}</Label>
              <p className="text-[11px] text-muted-foreground">
                {planConPedidos ? t("receiveOrdersHint") : t("receiveOrdersPlan")}
              </p>
            </div>
            <Switch
              checked={recibirPedidos && planConPedidos}
              onCheckedChange={setRecibirPedidos}
              disabled={!planConPedidos}
              aria-label={t("receiveOrders")}
            />
          </div>

          {recibirPedidos && planConPedidos && (
            <div className="space-y-1.5">
              <Label htmlFor="plazo-retiro" className="text-xs">
                {t("pickupDays")}
              </Label>
              <Input
                id="plazo-retiro"
                inputMode="numeric"
                value={plazoRetiro}
                onChange={(e) => setPlazoRetiro(e.target.value.replace(/\D/g, "").slice(0, 2))}
                placeholder={t("pickupDaysPlaceholder")}
                aria-invalid={Boolean(errorPlazo)}
                className="max-w-40"
              />
              <p className={`text-[11px] ${errorPlazo ? "text-destructive" : "text-muted-foreground"}`}>
                {errorPlazo ?? t("pickupDaysHint")}
              </p>
            </div>
          )}

          {recibirPedidos && planConPedidos && (
            <div className="space-y-1.5">
              <Label htmlFor="costo-envio" className="text-xs">
                {t("shippingCost")}
              </Label>
              <Input
                id="costo-envio"
                inputMode="decimal"
                value={costoEnvio}
                onChange={(e) => setCostoEnvio(e.target.value.slice(0, 9))}
                placeholder={t("shippingPlaceholder")}
                aria-invalid={Boolean(errorEnvio)}
                className="max-w-40"
              />
              <p className={`text-[11px] ${errorEnvio ? "text-destructive" : "text-muted-foreground"}`}>
                {errorEnvio ?? t("shippingHint")}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium">{t("payTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-[11px] text-muted-foreground">{t("payHint")}</p>
          {METODOS_PAGO_CATALOGO.map((metodo) => {
            const deshabilitado = metodo === "DIFERIDO" && !hayPlazos;
            return (
              <div key={metodo} className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <Label className="text-xs">{t(CLAVE_METODO_PANEL[metodo])}</Label>
                  {deshabilitado && <p className="text-[11px] text-muted-foreground">{t("payDeferredNone")}</p>}
                </div>
                <Switch
                  checked={metodosPago.includes(metodo)}
                  disabled={deshabilitado}
                  aria-label={t(CLAVE_METODO_PANEL[metodo])}
                  onCheckedChange={(on) =>
                    setMetodosPago((actual) =>
                      on ? METODOS_PAGO_CATALOGO.filter((m) => m === metodo || actual.includes(m)) : actual.filter((m) => m !== metodo)
                    )
                  }
                />
              </div>
            );
          })}
          {metodosPago.includes("DIFERIDO") && (
            <div className="space-y-1.5">
              <Label htmlFor="catalogo-adelanto" className="text-xs">
                {t("adelantoLabel")}
              </Label>
              <Input
                id="catalogo-adelanto"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={adelantoPct}
                onChange={(e) => setAdelantoPct(e.target.value)}
                className="max-w-32"
              />
              <p className="text-[11px] text-muted-foreground">{errorAdelanto ? t("errAdelanto") : t("adelantoHint")}</p>
            </div>
          )}
          {(metodosPago.includes("TRANSFERENCIA") || metodosPago.includes("DIFERIDO")) && (
            <div className="space-y-1.5">
              <Label htmlFor="catalogo-transferencia" className="text-xs">
                {t("transferInfo")}
              </Label>
              <Textarea
                id="catalogo-transferencia"
                value={instruccionesTransferencia}
                maxLength={INSTRUCCIONES_MAX}
                rows={3}
                onChange={(e) => setInstruccionesTransferencia(e.target.value)}
                placeholder="BBVA · Titular Nombre Apellido · CLABE 012345678901234567"
              />
              <p className="text-[11px] text-muted-foreground">{t("transferInfoHint")}</p>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button onClick={() => void guardarCambios()} disabled={guardando || subiendo || !cambios}>
          {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
          {t("save")}
        </Button>
      </div>
    </div>
  );
}
