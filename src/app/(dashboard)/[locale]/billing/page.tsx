"use client";

import { localeIntl } from "@/lib/idioma";

import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { SpecularActionButton } from "@/components/ui/specular-action-button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useCurrentTenant } from "@/hooks/use-current-tenant";
import { useIsDemo } from "@/hooks/use-is-demo";
import { DemoRestrictedNotice } from "@/components/demo/demo-restricted-notice";
import { generateReferralCode, getReferralSignupUrl } from "@/lib/referrals";
import { toast } from "sonner";
import { Clock, CheckCircle, Calendar, History, Gift, Copy, Check, MessageCircle, Users, Info, Link2, Tag } from "lucide-react";
import {
  PRECIO_PROMO_MXN,
  ofertaRegresoVigente,
  precioListaMXN,
  promoAplica,
  preciosPromoEnCurso,
} from "@/features/payments/promocion";
import { PROMO_LANZAMIENTO, PROMO_META_99, esPromoAnualTabletVigente, esPromoMeta99Vigente } from "@/lib/pricing";
import { DescargaDatosCuenta } from "@/features/payments/components/descarga-datos-cuenta";
import { useEsAppAndroid } from "@/features/app-android/use-es-app-android";
import { useAccesoCuenta } from "@/hooks/use-acceso-cuenta";
import { AvisoCelularFaltante } from "@/components/profile/celular-perfil";
import { EncabezadoModulo } from "@/components/dashboard/encabezado-modulo";
import { SelectorNivel } from "@/components/plan/selector-nivel";
import { CambiarPlan } from "@/components/plan/cambiar-plan";
import { AvisoAjustePlan } from "@/components/plan/aviso-ajuste-plan";
import { usePlan } from "@/hooks/use-plan";
import { esNivel, esPlanEspecialArmada, nivelesActivos, nivelInicial, nivelQueCabe, PLAN_ESPECIAL_ARMADA, type Nivel } from "@/lib/niveles";

interface Subscription {
  id: string;
  status: string;
  payment_method: string;
  trial_start: string;
  trial_end: string;
  current_period_end: string | null;
  last_payment_at: string | null;
  next_payment_due: string | null;
  conekta_customer_id: string | null;
  conekta_subscription_id: string | null;
  creditos_mes_gratis: number;
  billing_period: "monthly" | "yearly";
  promo_cobros_restantes: number | null;
  promo_plan: string | null;
  promo_codigo_campana?: string | null;
  /** Migracion 140: nivel elegido que espera su siguiente cobro (bajar de plan, pagos unicos). */
  nivel_pendiente?: string | null;
  /** Migracion 096; ausente si aun no se aplica. */
  oferta_regreso_hasta?: string | null;
}

interface ReferralRecord {
  id: string;
  estado: string;
  registrado_en: string | null;
  convertido_en: string | null;
}

interface PaymentRecord {
  id: string;
  amount: number;
  currency: string;
  payment_method: string;
  status: string;
  reference: string | null;
  conekta_order_id: string | null;
  paid_at: string | null;
  created_at: string;
}

export default function BillingPage() {
  const t = useTranslations();
  const locale = useLocale();
  const { tenantId, loading: tenantLoading } = useCurrentTenant();
  const isDemo = useIsDemo();
  const accesoCuenta = useAccesoCuenta();
  // Dentro de la app de Android no se vende nada (politica de pagos de Google
  // Play, `lib/app-android.ts`): sin precios ni botones de pago.
  const enAppAndroid = useEsAppAndroid();
  const motivo = useSearchParams().get("motivo");
const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [showCancelDialog, setShowCancelDialog] = useState(false);
  const [showCancelReasonDialog, setShowCancelReasonDialog] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelReasonOther, setCancelReasonOther] = useState("");
  const [referralCode, setReferralCode] = useState<string>("");
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [copied, setCopied] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [promoApplying, setPromoApplying] = useState(false);
  const [selectedPeriod, setSelectedPeriod] = useState<"monthly" | "yearly">("monthly");
  // Niveles Basico / Pro / Premium (migracion 140). Solo con el interruptor encendido y para quien aun
  // no paga; quien ya paga conserva su plan y cambia de nivel con soporte (por ahora).
  const [selectedNivel, setSelectedNivel] = useState<Nivel>("pro");
  const { nivel: nivelActual, listo: planListo, sucursalesUsadas, planEspecial } = usePlan();
  // Plan especial de Armada Nutrition (`tenants.plan_especial`): un solo plan mensual, solo con tarjeta.
  const conArmada = esPlanEspecialArmada(planEspecial);
  const conNiveles = nivelesActivos() && !subscription?.last_payment_at && !conArmada;
  // El plan elegido no le cabe (sucursales activas de la prueba de más): se avisa y se bloquea el pago ANTES de pagar.
  const planNoCabe = conNiveles && planListo && !nivelQueCabe(selectedNivel, sucursalesUsadas);
  // Arranca en Pro si le cabe; si no, en el más bajo que le quepa (una sola vez, al saber cuántas sucursales tiene).
  const nivelInicialAplicado = useRef(false);
  useEffect(() => {
    if (!conNiveles || !planListo || nivelInicialAplicado.current) return;
    nivelInicialAplicado.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedNivel(nivelInicial(sucursalesUsadas));
  }, [conNiveles, planListo, sucursalesUsadas]);
  // Quien YA paga (suscripcion activa) con los niveles encendidos cambia de plan desde aqui.
  const puedeCambiarPlan =
    nivelesActivos() && subscription?.status === "active" && Boolean(subscription?.last_payment_at);

  const fetchSubscription = async () => {
    if (!tenantId) {
      setLoading(false);
      return;
    }
    try {
      const supabase = createSupabaseBrowserClient();

      const { data } = await supabase
        .from("subscriptions")
        .select("*")
        .eq("tenant_id", tenantId)
        .single();

      if (data) {
        setSubscription(data);
        setSelectedPeriod(data.billing_period === "yearly" ? "yearly" : "monthly");

        const { data: paymentData } = await supabase
          .from("payment_history")
          .select("*")
          .eq("subscription_id", data.id)
          .order("created_at", { ascending: false });

        if (paymentData) setPayments(paymentData);
      }

      const { data: tenantData } = await supabase
        .from("tenants")
        .select("codigo_referido")
        .eq("id", tenantId)
        .single();

      setReferralCode(
        tenantData?.codigo_referido || generateReferralCode(tenantId)
      );

      const { data: referralData } = await supabase
        .from("referidos")
        .select("id, estado, registrado_en, convertido_en")
        .eq("tenant_referidor_id", tenantId)
        .order("creado_en", { ascending: false });

      if (referralData) setReferrals(referralData);
    } catch (error) {
      console.error("Error fetching subscription:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!tenantLoading && tenantId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      fetchSubscription();
    }
  }, [tenantLoading, tenantId]);

  // Dos preguntas distintas: si al checkout de AHORA le toca promocion (manda
  // la constante, y solo si la cuenta aun no paga), y cuantos cobros
  // promocionales le quedan a esta suscripcion (manda la base, aunque la
  // oferta ya se haya retirado).
  //
  // La oferta de regreso (migracion 096) usa el mismo precio promocional, pero
  // SI aplica a quien ya pago: es justo a quien va dirigida.
  const ofertaRegreso = ofertaRegresoVigente(
    subscription?.oferta_regreso_hasta,
    selectedPeriod
  );
  const promoEnCheckout =
    ofertaRegreso ||
    (promoAplica(selectedPeriod) && !subscription?.last_payment_at);
  const cobrosPromoRestantes = subscription?.promo_cobros_restantes ?? 0;
  const promoTabletVigente =
    esPromoAnualTabletVigente() && !subscription?.last_payment_at;

  const getDaysLeft = () => {
    if (!subscription?.trial_end) return 0;
    const end = new Date(subscription.trial_end);
    const now = new Date();
    const diff = end.getTime() - now.getTime();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "active":
        return "bg-green-500/10 text-green-500 border-green-500/20";
      case "trial":
        return "bg-blue-500/10 text-blue-500 border-blue-500/20";
      case "past_due":
        return "bg-yellow-500/10 text-yellow-500 border-yellow-500/20";
      case "expired":
      case "canceled":
        return "bg-red-500/10 text-red-500 border-red-500/20";
      default:
        return "bg-gray-500/10 text-gray-500 border-gray-500/20";
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "active":
        return t("billing.active");
      case "trial":
        return t("billing.trial");
      case "past_due":
        return t("billing.pastDue");
      case "expired":
        return t("billing.expired");
      case "canceled":
        return t("billing.canceled");
      default:
        return status;
    }
  };

  // Errores del checkout con nivel (migracion 140): un texto claro en vez del codigo crudo.
  const errorDeCheckout = (data: { error?: string; max?: number; usadas?: number }) =>
    data.error === "demasiadas_sucursales"
      ? t("planes.errors.tooManyBranches", { max: data.max ?? 0, usadas: data.usadas ?? 0 })
      : data.error === "cambio_de_nivel_no_disponible"
        ? t("planes.errors.changeNotAvailable")
        : data.error || t("common.error");

  const [codigoArmada, setCodigoArmada] = useState("");
  const [canjeando, setCanjeando] = useState(false);
  const handleCanjearCodigoArmada = async () => {
    if (!tenantId) return;
    setCanjeando(true);
    try {
      const response = await fetch("/api/armada/canjear-codigo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenant_id: tenantId, codigo: codigoArmada }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ok) {
        toast.success(t("planes.especial.canjeado", { fecha: new Date(data.activo_hasta).toLocaleDateString("es-MX") }));
        setCodigoArmada("");
        await fetchSubscription();
      } else {
        toast.error(t(`planes.especial.errores.${data.error ?? "error_servidor"}`));
      }
    } catch {
      toast.error(t("common.error"));
    } finally {
      setCanjeando(false);
    }
  };

  const handleAddCard = async () => {
    if (!tenantId) return;
    setProcessing(true);
    try {
      const response = await fetch("/api/conekta/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenant_id: tenantId,
          type: "card",
          locale,
          period: conArmada ? "monthly" : selectedPeriod,
          ...(conNiveles ? { nivel: selectedNivel } : {}),
          ...(conArmada ? { plan_especial: PLAN_ESPECIAL_ARMADA.clave } : {}),
        }),
      });

      const data = await response.json();
      if (data.checkout_url) {
        window.location.href = data.checkout_url;
      } else {
        toast.error(errorDeCheckout(data));
        setProcessing(false);
      }
    } catch {
      toast.error(t("common.error"));
      setProcessing(false);
    }
  };

  // Pago único ("Otros métodos de pago"): efectivo, SPEI, BBVA o Aplazo en el
  // checkout de Conekta. La tarjeta va aparte porque es la única recurrente.
  const handlePagoUnico = async () => {
    if (!tenantId) return;
    setProcessing(true);
    try {
      const response = await fetch("/api/conekta/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenant_id: tenantId,
          type: "unico",
          locale,
          period: selectedPeriod,
          ...(conNiveles ? { nivel: selectedNivel } : {}),
        }),
      });

      const data = await response.json();
      if (data.checkout_url) {
        window.location.href = data.checkout_url;
      } else {
        toast.error(errorDeCheckout(data));
        setProcessing(false);
      }
    } catch {
      toast.error(t("common.error"));
      setProcessing(false);
    }
  };

  const handleApplyPromo = async () => {
    if (!tenantId || !promoCode.trim()) return;
    setPromoApplying(true);
    try {
      const response = await fetch("/api/promo/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenant_id: tenantId, codigo: promoCode }),
      });
      const data = await response.json();

      if (response.ok && data.ok) {
        if (data.tipo === "pago_unico_campana") {
          toast.success(t("billing.promoMetaApplied", { precio: data.precio_mxn }));
        } else {
          toast.success(t("billing.promoApplied", { days: data.trial_days }));
        }
        setPromoCode("");
        fetchSubscription();
      } else {
        const razon = data.error;
        toast.error(
          razon === "usado"
            ? t("billing.promoUsed")
            : razon === "expirado"
              ? t("billing.promoExpired")
              : razon === "suscripcion_activa"
                ? t("billing.promoActiveSub")
                : t("billing.promoInvalid")
        );
      }
    } catch {
      toast.error(t("common.error"));
    } finally {
      setPromoApplying(false);
    }
  };

  const handlePagoPromo99 = async () => {
    if (!tenantId) return;
    setProcessing(true);
    try {
      const response = await fetch("/api/conekta/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenant_id: tenantId,
          type: "unico",
          codigo_promo: PROMO_META_99.codigo,
          locale,
        }),
      });

      const data = await response.json();
      if (data.checkout_url) {
        window.location.href = data.checkout_url;
      } else {
        toast.error(data.error || t("common.error"));
        setProcessing(false);
      }
    } catch {
      toast.error(t("common.error"));
      setProcessing(false);
    }
  };

  const handleCancelSubscription = async () => {
    if (!tenantId) return;
    setProcessing(true);
    try {
      const response = await fetch("/api/conekta/cancel-subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenant_id: tenantId,
          reason: cancelReason || undefined,
          reason_detail: cancelReason === "otro" ? cancelReasonOther.trim() : undefined,
        }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || t("common.error"));

      toast.success(t("billing.subscriptionCanceled"));
      setShowCancelReasonDialog(false);
      setCancelReason("");
      setCancelReasonOther("");
      fetchSubscription();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : t("common.error"));
    } finally {
      setProcessing(false);
    }
  };

  const getPaymentStatusBadge = (status: string) => {
    switch (status) {
      case "paid":
        return (
          <Badge variant="outline" className="border-green-500/40 text-green-600 text-[10px]">
            {t("billing.page.paid")}
          </Badge>
        );
      case "pending":
        return (
          <Badge variant="outline" className="text-amber-600 border-amber-500/40 text-[10px]">
            {t("billing.page.pending")}
          </Badge>
        );
      case "failed":
        return (
          <Badge variant="outline" className="text-destructive border-destructive/40 text-[10px]">
            {t("billing.page.failed")}
          </Badge>
        );
      case "credited":
        return (
          <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 text-[10px]">
            {t("referrals.credited")}
          </Badge>
        );
      default:
        return (
          <Badge variant="secondary" className="text-[10px]">
            {status}
          </Badge>
        );
    }
  };

  const getPaymentMethodLabel = (method: string) => {
    switch (method) {
      case "card":
        return t("billing.page.methods.card");
      case "cash":
        return t("billing.page.methods.cash");
      case "bank_transfer":
        return t("billing.page.methods.transfer");
      case "pay_by_bank":
        return t("billing.page.methods.bbva");
      case "spei":
        return "SPEI";
      case "apple":
        return "Apple Pay";
      case "google":
        return "Google Pay";
      case "bnpl":
        return t("billing.page.methods.bnpl");
      case "default":
        return t("billing.page.methods.card");
      default:
        return method;
    }
  };

  const referralUrl = getReferralSignupUrl(referralCode);

  const handleCopyReferral = async () => {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("common.error"));
    }
  };

  const handleShareWhatsApp = () => {
    const message = encodeURIComponent(
      `${t("referrals.whatsappMessage")} ${referralUrl}`
    );
    window.open(`https://wa.me/?text=${message}`, "_blank");
  };

  if (!tenantLoading && !tenantId) {
    return (
      <div className="flex h-[400px] items-center justify-center text-sm text-muted-foreground">
        {t("billing.page.notFound")}
      </div>
    );
  }

  if (tenantLoading || loading) {
    return (
      <div className="flex h-[400px] items-center justify-center text-sm text-muted-foreground">
        {t("common.loading")}
      </div>
    );
  }

  if (isDemo) {
    return (
      <div className="space-y-6">
        <DemoRestrictedNotice />
      </div>
    );
  }

  return (
    <div className="space-y-6 md:space-y-8">
      <div className="animate-fade-in-up stagger-1">
        <EncabezadoModulo
          titulo={t("billing.title")}
          descripcion={t("billing.description")}
        />
      </div>

      {/* Llego aqui desde una pantalla de escritura (POS, compras...) con la
          cuenta en solo lectura: el middleware lo redirige con el motivo. */}
      {motivo === "solo_lectura" && accesoCuenta.acceso === "solo_lectura" && (
        <div
          role="status"
          className="animate-fade-in-up rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-900 dark:text-red-200"
        >
          <strong className="font-medium">
            {enAppAndroid
              ? t("billing.page.readOnlyAndroid")
              : t("billing.page.readOnly")}
          </strong>{" "}
          {t("billing.page.dataIntact")}
        </div>
      )}

      {/* Cuentas creadas antes de que el registro pidiera el celular: se le
          pide aqui, donde el dueño llega a pagar (avisos de cobro por WhatsApp). */}
      <AvisoCelularFaltante />

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="animate-fade-in-up stagger-2">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium">
              {t("billing.subscriptionStatus")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                {t("billing.status")}:
              </span>
              <Badge
                variant="outline"
                className={getStatusColor(subscription?.status || "expired")}
              >
                {getStatusLabel(subscription?.status || "expired")}
              </Badge>
            </div>

            {nivelesActivos() && planListo && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">{t("planes.current.label")}:</span>
                  <Badge variant="outline" className="text-sm font-semibold">
                    {nivelActual
                      ? t(`planes.names.${nivelActual}`)
                      : subscription?.status === "trial"
                        ? t("planes.current.trial")
                        : t("planes.current.legacy")}
                  </Badge>
                </div>
                {esNivel(subscription?.nivel_pendiente) && subscription?.nivel_pendiente !== nivelActual && (
                  <p className="text-xs text-muted-foreground">
                    {t("planes.current.pending", { nivel: t(`planes.names.${subscription.nivel_pendiente}`) })}
                  </p>
                )}
              </div>
            )}

            {subscription?.last_payment_at && (
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  {t("billing.plan")}:
                </span>
                <span className="text-sm font-medium">
                  {subscription.billing_period === "yearly"
                    ? t("landing.cta.yearly")
                    : t("landing.cta.monthly")}
                </span>
              </div>
            )}

            {subscription?.status === "trial" && (
              <div className="flex items-center gap-2 text-sm">
                <Clock className="h-4 w-4 text-blue-500" />
                <span>
                  {t("billing.trialEndsIn", { days: getDaysLeft() })}
                </span>
              </div>
            )}

            {cobrosPromoRestantes > 0 && !conNiveles && (
              <div className="flex items-center gap-2 text-sm">
                <Tag className="h-4 w-4 text-red-500" />
                <span>
                  {t("billing.promoRestante", {
                    cobros: cobrosPromoRestantes,
                    promo: `$${preciosPromoEnCurso(subscription?.promo_plan).promo}`,
                    normal: `$${preciosPromoEnCurso(subscription?.promo_plan).normal}`,
                  })}
                </span>
              </div>
            )}

            {subscription?.current_period_end && (
              <div className="flex items-center gap-2 text-sm">
                <Calendar className="h-4 w-4 text-muted-foreground" />
                <span>
                  {/* "Próximo cobro" solo si de verdad se va a cobrar: tarjeta
                      con cobro automatico (suscripcion en Conekta) y activa.
                      Cancelada, o pagada en efectivo (pago unico), es la misma
                      fecha pero hasta donde llega lo pagado: prometer un cobro
                      que no va a pasar confunde justo a quien ya cancelo. */}
                  {subscription.status === "active" && subscription.conekta_subscription_id
                    ? t("billing.nextBilling")
                    : t("billing.validUntil")}
                  :{" "}
                  {new Date(
                    subscription.current_period_end
                  ).toLocaleDateString(localeIntl(locale))}
                </span>
              </div>
            )}

            {subscription?.last_payment_at && (
              <div className="flex items-center gap-2 text-sm">
                <CheckCircle className="h-4 w-4 text-green-500" />
                <span>
                  {t("billing.lastPayment")}:{" "}
                  {new Date(
                    subscription.last_payment_at
                  ).toLocaleDateString(localeIntl(locale))}
                </span>
              </div>
            )}

            {puedeCambiarPlan && tenantId && !enAppAndroid && (
              <>
                <Separator />
                <CambiarPlan
                  tenantId={tenantId}
                  periodo={subscription?.billing_period === "yearly" ? "yearly" : "monthly"}
                  tieneSuscripcionRecurrente={Boolean(subscription?.conekta_subscription_id)}
                  tienePromo={cobrosPromoRestantes > 0}
                  onCambiado={fetchSubscription}
                  disabled={isDemo}
                />
              </>
            )}

            {payments[0]?.status === "pending" && subscription?.status !== "active" && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                <div>
                  <p className="font-medium text-amber-600">
                    {payments[0]?.payment_method === "cash"
                      ? t("billing.paymentPending")
                      : t("billing.paymentPendingCard")}
                  </p>
                  <p className="text-muted-foreground">
                    {payments[0]?.payment_method === "cash"
                      ? t("billing.paymentPendingDescription")
                      : t("billing.paymentPendingCardDescription")}
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {enAppAndroid ? (
          <Card className="animate-fade-in-up stagger-3">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium">{t("billing.paymentMethod")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {t("billing.page.noAndroidPayments")}
              </p>
              {subscription?.status !== "canceled" && (
                <>
                  <Separator />
                  <SpecularActionButton
                    tone="destructive"
                    onClick={() => setShowCancelDialog(true)}
                    disabled={processing}
                    className="w-full h-8"
                  >
                    {t("billing.cancelSubscription")}
                  </SpecularActionButton>
                </>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card className="animate-fade-in-up stagger-3">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium">
                {t("billing.paymentMethod")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {!conNiveles && !conArmada && (
              <>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  {t("billing.plan")}:
                </span>
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  {t("billing.page.planName")} -{" "}
                  {/* El mismo numero que anuncia la landing. Si aqui apareciera
                      $399 despues de haber visto $199 en la portada, el checkout
                      se abandonaria antes de empezar. */}
                  {promoEnCheckout ? (
                    <>
                      <span className="text-muted-foreground line-through">
                        ${precioListaMXN("monthly")}
                      </span>
                      <span className="font-semibold text-red-600 dark:text-red-400">
                        ${PRECIO_PROMO_MXN}
                      </span>
                    </>
                  ) : selectedPeriod === "yearly" ? (
                    promoTabletVigente ? (
                      t("landing.cta.priceYearlyTablet")
                    ) : (
                      t("landing.cta.priceYearly")
                    )
                  ) : (
                    t("landing.cta.priceMonthly")
                  )}
                </span>
              </div>

              {promoEnCheckout && (
                <p className="-mt-2 text-xs text-red-600 dark:text-red-400">
                  {ofertaRegreso
                    ? t("billing.page.comeback", {
                        promo: `$${PRECIO_PROMO_MXN}`,
                        normal: `$${precioListaMXN("monthly")}`,
                        fecha: new Date(subscription!.oferta_regreso_hasta as string).toLocaleDateString(
                          localeIntl(locale),
                          { day: "numeric", month: "long" }
                        ),
                      })
                    : t("landing.cta.promoNota", {
                        meses: PROMO_LANZAMIENTO.cobros,
                        normal: `$${precioListaMXN("monthly")}`,
                      })}
                </p>
              )}

              {selectedPeriod === "yearly" && promoTabletVigente && (
                <div className="-mt-2 space-y-0.5">
                  <p className="text-xs text-blue-600 dark:text-blue-400 font-medium">
                    {t("landing.cta.tabletPromoNota")}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {t("landing.cta.tabletPromoVigencia")}
                  </p>
                </div>
              )}

              </>
              )}

              {!conArmada && (
              <div
                role="radiogroup"
                aria-label={t("billing.page.period")}
                className="inline-flex items-center bg-muted rounded-full p-1 border"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedPeriod === "monthly"}
                  onClick={() => setSelectedPeriod("monthly")}
                  disabled={processing}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    selectedPeriod === "monthly"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("landing.cta.monthly")}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedPeriod === "yearly"}
                  onClick={() => setSelectedPeriod("yearly")}
                  disabled={processing}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    selectedPeriod === "yearly"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("landing.cta.yearly")}
                  {promoTabletVigente ? (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300">
                      {t("landing.cta.tabletPromoBadge")}
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                      {t("landing.cta.saveBadge")}
                    </span>
                  )}
                </button>
              </div>
              )}

              {conArmada && (
                <div className="rounded-lg border border-primary/30 bg-primary/5 p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                      {t("planes.especial.titulo")}
                    </span>
                    <span className="text-sm font-bold">{t("planes.especial.precio")}</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {t("planes.especial.descripcion")}
                  </p>
                </div>
              )}
              {conNiveles && (
                <SelectorNivel
                  nivel={selectedNivel}
                  periodo={selectedPeriod}
                  onChange={setSelectedNivel}
                  disabled={processing}
                  sucursalesActivas={planListo ? sucursalesUsadas : undefined}
                />
              )}
              {conNiveles && planListo && (
                <AvisoAjustePlan nivel={selectedNivel} sucursalesActivas={sucursalesUsadas} onElegir={setSelectedNivel} />
              )}

              <Separator />

              <div className="space-y-3">
                {subscription?.promo_codigo_campana === PROMO_META_99.codigo &&
                  esPromoMeta99Vigente() &&
                  !subscription?.last_payment_at && (
                    <div className="rounded-lg border border-primary/30 bg-primary/5 p-3.5 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <Tag className="h-4 w-4 text-primary" />
                        <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                          {t("billing.promoMetaBadge")}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {t("billing.promoMetaDesc")}
                      </p>
                      <SpecularActionButton
                        tone="money"
                        onClick={handlePagoPromo99}
                        disabled={processing || !tenantId}
                        className="w-full h-9 font-semibold"
                      >
                        {t("billing.payPromoMeta")}
                      </SpecularActionButton>
                    </div>
                  )}

                <div className="flex flex-col gap-4">
                  {conArmada && (
                  <div className="space-y-1.5">
                    <label htmlFor="codigo-armada" className="text-xs font-medium">{t("planes.especial.codigoTitulo")}</label>
                    <div className="flex gap-2">
                      <input
                        id="codigo-armada"
                        value={codigoArmada}
                        onChange={(e) => setCodigoArmada(e.target.value.toUpperCase())}
                        placeholder={t("planes.especial.codigoPlaceholder")}
                        autoComplete="off"
                        className="flex-1 h-9 rounded-md border bg-background px-3 text-sm font-mono tracking-wider"
                      />
                      <SpecularActionButton
                        tone="money"
                        onClick={handleCanjearCodigoArmada}
                        disabled={canjeando || !tenantId || codigoArmada.trim().length < 8}
                        className="h-9 px-4"
                      >
                        {t("planes.especial.codigoBoton")}
                      </SpecularActionButton>
                    </div>
                    <p className="text-xs text-muted-foreground">{t("planes.especial.codigoAyuda")}</p>
                  </div>
                  )}
                  {!conArmada && (
                  <div className="space-y-1.5">
                    <SpecularActionButton
                      tone="money"
                      onClick={handleAddCard}
                      disabled={processing || !tenantId || planNoCabe}
                      className="w-full h-9"
                    >
                      {t("billing.addCard")}
                    </SpecularActionButton>
                    <p className="text-xs text-muted-foreground">{t("billing.addCardNote")}</p>
                  </div>
                  )}

                  {!conArmada && (
                  <div className="space-y-1.5">
                    <SpecularActionButton
                      tone="money"
                      onClick={handlePagoUnico}
                      disabled={processing || !tenantId || planNoCabe}
                      className="w-full h-9"
                    >
                      {t("billing.payCash")}
                    </SpecularActionButton>
                    <p className="text-xs text-muted-foreground">{t("billing.payCashNote")}</p>
                  </div>
                  )}
                </div>

                {subscription?.status !== "active" && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder={t("billing.promoPlaceholder")}
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                      maxLength={40}
                      autoComplete="off"
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    />
                    <Button
                      onClick={handleApplyPromo}
                      disabled={promoApplying || !promoCode.trim()}
                      className="shrink-0"
                      variant="outline"
                      size="sm"
                    >
                      {promoApplying ? t("common.loading") : t("billing.promoApply")}
                    </Button>
                  </div>
                )}
              </div>

              {subscription?.status !== "canceled" && (
                <>
                  <Separator />
                  <SpecularActionButton
                    tone="destructive"
                    onClick={() => setShowCancelDialog(true)}
                    disabled={processing}
                    className="w-full h-8"
                  >
                    {t("billing.cancelSubscription")}
                  </SpecularActionButton>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Periodo de gracia de los Terminos (seccion 6): una cuenta vencida o
          cancelada solo llega a esta pagina, asi que aqui puede bajar sus datos. */}
      {tenantId && accesoCuenta.acceso === "solo_lectura" && (
        <DescargaDatosCuenta tenantId={tenantId} limite={accesoCuenta.limiteDatos} />
      )}

      <Card className="animate-fade-in-up stagger-4">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <Gift className="h-4 w-4 text-muted-foreground" />
            {t("referrals.title")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {t("referrals.subtitle")}
          </p>

          {referralCode ? (
            <>
              <div className="flex items-center gap-2 rounded-lg border bg-muted/50 p-3">
                <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="flex-1 truncate text-sm font-mono">
                  {referralUrl}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 shrink-0"
                  onClick={handleCopyReferral}
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1.5">
                    {copied ? t("referrals.copied") : t("referrals.copy")}
                  </span>
                </Button>
              </div>

              <Button
                size="sm"
                variant="outline"
                className="w-full"
                onClick={handleShareWhatsApp}
              >
                <MessageCircle className="mr-2 h-4 w-4" />
                {t("referrals.shareWhatsapp")}
              </Button>

              {subscription?.status !== "active" && (
                <div className="flex items-start gap-2 rounded-lg border border-blue-500/20 bg-blue-500/5 p-3 text-sm text-muted-foreground">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                  <span>{t("referrals.inactiveNote")}</span>
                </div>
              )}
            </>
          ) : null}

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg border p-3">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Users className="h-3.5 w-3.5" />
                {t("referrals.referralsCount")}
              </div>
              <div className="mt-1 text-xl font-semibold">
                {referrals.length}
              </div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Gift className="h-3.5 w-3.5" />
                {t("referrals.monthsWon")}
              </div>
              <div className="mt-1 text-xl font-semibold">
                {referrals.filter((r) => r.estado === "CONVERTIDO").length}
              </div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <CheckCircle className="h-3.5 w-3.5" />
                {t("referrals.creditsAvailable")}
              </div>
              <div className="mt-1 text-xl font-semibold">
                {subscription?.creditos_mes_gratis ?? 0}
              </div>
            </div>
          </div>

          {referrals.length > 0 && (
            <div className="space-y-2">
              {referrals.map((r) => {
                const refDate = r.registrado_en || r.convertido_en;
                return (
                  <div
                    key={r.id}
                    className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
                  >
                    <span className="text-muted-foreground">
                      {refDate
                        ? new Date(refDate).toLocaleDateString(locale)
                        : "—"}
                    </span>
                    <Badge
                      variant={r.estado === "CONVERTIDO" ? "default" : "secondary"}
                      className="text-[10px]"
                    >
                      {r.estado === "CONVERTIDO"
                        ? t("referrals.converted")
                        : t("referrals.registered")}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="animate-fade-in-up stagger-5">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <History className="h-4 w-4 text-muted-foreground" />
            {t("billing.paymentHistory")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <div className="text-sm text-muted-foreground text-center py-8">
              {t("billing.noPayments")}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs uppercase tracking-wider">{t("billing.page.colDate")}</TableHead>
                    <TableHead className="text-xs uppercase tracking-wider">{t("billing.page.colMethod")}</TableHead>
                    <TableHead className="text-right text-xs uppercase tracking-wider">{t("billing.page.colAmount")}</TableHead>
                    <TableHead className="text-xs uppercase tracking-wider">{t("billing.page.colStatus")}</TableHead>
                    <TableHead className="text-xs uppercase tracking-wider">{t("billing.page.colReference")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.map((payment) => (
                    <TableRow key={payment.id}>
                      <TableCell className="text-sm text-muted-foreground">
                        {new Date(payment.paid_at || payment.created_at).toLocaleString(localeIntl(locale), {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </TableCell>
                      <TableCell className="text-sm">
                        {getPaymentMethodLabel(payment.payment_method)}
                      </TableCell>
                      <TableCell className="text-right text-sm font-mono">
                        ${payment.amount.toFixed(2)} {payment.currency}
                      </TableCell>
                      <TableCell>{getPaymentStatusBadge(payment.status)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground font-mono">
                        {payment.conekta_order_id || payment.reference || "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={showCancelDialog} onOpenChange={setShowCancelDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("billing.cancelSubscription")}</DialogTitle>
            <DialogDescription>{t("billing.confirmCancel")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => setShowCancelDialog(false)}
              disabled={processing}
            >
              {t("common.cancel")}
            </Button>
            <SpecularActionButton
              tone="destructive"
              className="h-8"
              onClick={() => {
                setShowCancelDialog(false);
                setShowCancelReasonDialog(true);
              }}
              disabled={processing}
            >
              {t("billing.cancelSubscription")}
            </SpecularActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showCancelReasonDialog}
        onOpenChange={(open) => {
          setShowCancelReasonDialog(open);
          if (!open) {
            setCancelReason("");
            setCancelReasonOther("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("billing.cancelReasonTitle")}</DialogTitle>
            <DialogDescription>{t("billing.cancelReasonDescription")}</DialogDescription>
          </DialogHeader>

          <div role="radiogroup" aria-label={t("billing.cancelReasonTitle")} className="space-y-2">
            {(
              [
                "precio",
                "no_uso",
                "funciones",
                "problemas_tecnicos",
                "otra_opcion",
                "otro",
              ] as const
            ).map((code) => (
              <label
                key={code}
                className="flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm cursor-pointer hover:bg-muted/50"
              >
                <input
                  type="radio"
                  name="cancelReason"
                  value={code}
                  checked={cancelReason === code}
                  onChange={() => setCancelReason(code)}
                  className="h-4 w-4"
                />
                {t(`billing.cancelReasonOptions.${code}`)}
              </label>
            ))}

            {cancelReason === "otro" && (
              <textarea
                value={cancelReasonOther}
                onChange={(e) => setCancelReasonOther(e.target.value)}
                placeholder={t("billing.cancelReasonOtherPlaceholder")}
                maxLength={500}
                rows={3}
                className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => setShowCancelReasonDialog(false)}
              disabled={processing}
            >
              {t("billing.cancelReasonBack")}
            </Button>
            <SpecularActionButton
              tone="destructive"
              className="h-8"
              onClick={handleCancelSubscription}
              disabled={
                processing ||
                !cancelReason ||
                (cancelReason === "otro" && cancelReasonOther.trim().length === 0)
              }
            >
              {processing ? t("common.loading") : t("billing.cancelReasonConfirm")}
            </SpecularActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
