import { NextResponse } from "next/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server.server";
import { requireTenantAccess } from "@/lib/supabase/auth";
import { assertNotDemo } from "@/lib/supabase/demo-guard";
import { getAppUrl } from "@/lib/site";
import {
  COBROS_OFERTA_REGRESO,
  clavePlanDeNivel,
  cobrosPromoInicialesNivel,
  claveDePlanNuevo,
  cobrosPromoIniciales,
  ofertaRegresoVigente,
  precioCobroCents,
  precioNivelCobroCents,
} from "@/features/payments/promocion";
import { esNivel, esPlanEspecialArmada, funcionesDe, nivelesActivos, NIVELES_ORDEN, PLAN_ESPECIAL_ARMADA, type Nivel } from "@/lib/niveles";
import { METODOS_POR_TIPO, metodoPendiente } from "@/features/payments/metodo-pago-conekta";
import {
  PROMO_META_99,
  esPromoMeta99Vigente,
  esCodigoPromoMeta99,
} from "@/lib/pricing";

// Presupuesto de ejecucion explicito. Sin el, una llamada lenta a un tercero
// deja la funcion ocupada hasta el tope por defecto de la plataforma.
export const maxDuration = 30;

const APP_URL = getAppUrl();

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { tenant_id, type } = body;
    const codigoPromoParam =
      typeof body.codigo_promo === "string" ? body.codigo_promo.trim().toUpperCase() : null;
    const locale = typeof body.locale === "string" && /^(es|en)$/.test(body.locale)
      ? body.locale
      : "es";
    const period = body.period === "yearly" ? "yearly" : "monthly";
    // Nivel de suscripcion (migracion 140). Solo cuenta con los niveles encendidos; sin el, o sin `nivel`
    // en la peticion (pestañas abiertas de antes del deploy), se cobra el plan unico de siempre.
    const nivelElegido: Nivel | null =
      nivelesActivos() && esNivel(body.nivel) ? body.nivel : null;
    if (nivelesActivos() && body.nivel != null && !esNivel(body.nivel)) {
      return NextResponse.json(
        { error: "nivel_invalido", niveles: NIVELES_ORDEN },
        { status: 400 }
      );
    }

    // Plan especial de Armada Nutrition (`tenants.plan_especial`, migracion 150). Solo lo contrata el negocio
    // con el interruptor encendido; el interruptor no se puede activar desde la app.
    const quierePlanArmada = body.plan_especial === "armada";

    if (!tenant_id) {
      return NextResponse.json(
        { error: "tenant_id is required" },
        { status: 400 }
      );
    }

    // Solo el dueno (SUPER_ADMIN) contrata o cambia el plan de pago.
    const auth = await requireTenantAccess(request, {
      tenantId: tenant_id,
      permission: "subscription.manage",
    });
    if (!auth.ok) return auth.response;

    const demo = await assertNotDemo();
    if (!demo.ok) return demo.response;

    if (!process.env.CONEKTA_PRIVATE_KEY) {
      return NextResponse.json(
        { error: "CONEKTA_PRIVATE_KEY not configured" },
        { status: 500 }
      );
    }

    const supabase = createSupabaseServiceRoleClient();

    // Get subscription
    const { data: subscription, error: subError } = await supabase
      .from("subscriptions")
      .select("id, conekta_customer_id, conekta_subscription_id, status, last_payment_at, promo_codigo_campana")
      .eq("tenant_id", tenant_id)
      .single();

    if (subError || !subscription) {
      return NextResponse.json(
        { error: `No subscription found for tenant: ${subError?.message || "not found"}` },
        { status: 404 }
      );
    }

    // El periodo y la promocion se guardan en el MISMO update: el CHECK de la
    // migracion 073 exige que el contador y el plan promocional sean coherentes,
    // y en dos updates separados la fila queda un instante en un estado que la
    // base rechaza.
    //
    // La promocion solo se siembra en una cuenta que aun no paga. Sin esa
    // condicion, un cliente de un año que entra a /billing a cambiar de tarjeta
    // se regalaria tres meses a mitad de precio con cada clic.
    //
    // Oferta de regreso (migracion 096): su propia lectura y sin comprobar el
    // error, para que el checkout siga funcionando si la columna aun no existe.
    const { data: oferta } = await supabase
      .from("subscriptions")
      .select("oferta_regreso_hasta")
      .eq("id", subscription.id)
      .maybeSingle();
    const conOfertaRegreso = ofertaRegresoVigente(
      (oferta as { oferta_regreso_hasta?: string | null } | null)?.oferta_regreso_hasta,
      period
    );

    const { data: tenantPlan } = await supabase
      .from("tenants")
      .select("plan_especial")
      .eq("id", tenant_id)
      .maybeSingle();
    const tieneArmada = esPlanEspecialArmada((tenantPlan as { plan_especial?: string | null } | null)?.plan_especial);
    if (quierePlanArmada && !tieneArmada) {
      return NextResponse.json({ error: "plan_no_disponible" }, { status: 403 });
    }
    if (tieneArmada && !quierePlanArmada) {
      return NextResponse.json({ error: "plan_especial_activo" }, { status: 409 });
    }
    if (quierePlanArmada && period !== "monthly") {
      return NextResponse.json({ error: "periodo_no_disponible" }, { status: 400 });
    }
    if (quierePlanArmada && type !== "card") {
      // El plan de Armada es una suscripcion con tarjeta: no hay orden de pago unico (OXXO, SPEI).
      return NextResponse.json({ error: "solo_tarjeta" }, { status: 400 });
    }

    const yaPaga = Boolean(subscription.last_payment_at);
    if (quierePlanArmada && yaPaga && subscription.conekta_subscription_id) {
      return NextResponse.json({ error: "cambio_por_soporte" }, { status: 409 });
    }
    const esNuevoCliente = !yaPaga;
    const esCampanaMeta99 =
      !yaPaga &&
      esPromoMeta99Vigente() &&
      (esCodigoPromoMeta99(codigoPromoParam ?? "") ||
        subscription.promo_codigo_campana === PROMO_META_99.codigo);

    // Un nivel NO se mezcla con las promociones del plan unico (decision pendiente para los niveles) ni
    // con una cuenta que ya paga: cambiar de nivel a quien ya tiene una suscripcion activa es otro flujo
    // (cambiarPlan) que aun no esta; crear aqui una segunda suscripcion cobraria doble.
    // Con suscripcion recurrente el cambio va por `/api/conekta/cambiar-plan`; quien paga con pagos unicos
    // (efectivo, SPEI) puede elegir otro nivel aqui: queda en `nivel_pendiente` y lo confirma ese pago.
    if (nivelElegido && yaPaga && subscription.conekta_subscription_id) {
      return NextResponse.json({ error: "cambio_de_nivel_no_disponible" }, { status: 409 });
    }
    if (nivelElegido) {
      // Si ya tiene mas sucursales activas de las que incluye el nivel, que cierre alguna o elija otro:
      // `asignar_nivel` lo rechazaria despues de cobrar.
      const max = funcionesDe(nivelElegido).sucursalesMax;
      if (max !== null) {
        const { count } = await supabase
          .from("sucursales")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", tenant_id)
          .eq("activa", true);
        if ((count ?? 0) > max) {
          return NextResponse.json(
            { error: "demasiadas_sucursales", max, usadas: count ?? 0 },
            { status: 409 }
          );
        }
      }
    }

    const clavePlan = quierePlanArmada
      ? "armadaMonthly"
      : nivelElegido
      ? clavePlanDeNivel(nivelElegido, period, true)
      : conOfertaRegreso
        ? "monthlyPromo"
        : claveDePlanNuevo(period, esNuevoCliente);
    const esPromo = clavePlan === "monthlyPromo";

    const cambios: Record<string, unknown> = { billing_period: period };
    // El nivel elegido espera al pago: lo confirma el webhook con `asignar_nivel`. Si el pago no se
    // completa, el negocio sigue con lo que ya tenia.
    if (nivelElegido) cambios.nivel_pendiente = nivelElegido;
    if (quierePlanArmada) cambios.nivel_pendiente = "premium";
    if (esCampanaMeta99 && !nivelElegido) {
      cambios.promo_codigo_campana = PROMO_META_99.codigo;
    }
    // Cobros promocionales del nivel (−50 % los primeros 6, solo Pro/Premium mensual). Quien ya paga no llega
    // aqui (409 arriba), asi que siempre es una cuenta que aun no paga: el contador nace con la suscripcion.
    const cobrosPromoNivel = nivelElegido && !yaPaga ? cobrosPromoInicialesNivel(nivelElegido, period) : 0;
    if (nivelElegido) {
      cambios.promo_cobros_restantes = cobrosPromoNivel;
      if (cobrosPromoNivel > 0) {
        const { CONEKTA_PLAN_IDS } = await import("@/features/payments/services/conekta/config");
        cambios.promo_plan = CONEKTA_PLAN_IDS[clavePlan as "proMonthlyPromo" | "premiumMonthlyPromo"];
      } else {
        cambios.promo_plan = null;
      }
    } else if (conOfertaRegreso && !quierePlanArmada) {
      // A diferencia de la promocion de lanzamiento, esta SI se siembra en
      // quien ya pago: es justo a quien va dirigida. Un solo cobro.
      const { CONEKTA_PLAN_IDS } = await import(
        "@/features/payments/services/conekta/config"
      );
      cambios.promo_cobros_restantes = COBROS_OFERTA_REGRESO;
      cambios.promo_plan = CONEKTA_PLAN_IDS.monthlyPromo;
    } else if (!yaPaga) {
      // Import dinamico como el resto de Conekta en este archivo: `config.ts`
      // instancia el SDK al cargarse, y este route corta antes por permisos o
      // por tenant demo en la mayoria de las llamadas.
      const { CONEKTA_PLAN_IDS } = await import(
        "@/features/payments/services/conekta/config"
      );
      cambios.promo_cobros_restantes = esPromo ? cobrosPromoIniciales(period) : 0;
      cambios.promo_plan = esPromo ? CONEKTA_PLAN_IDS.monthlyPromo : null;
    }

    await supabase
      .from("subscriptions")
      .update(cambios)
      .eq("id", subscription.id);

    // Get tenant info
    const { data: tenant, error: tenantError } = await supabase
      .from("tenants")
      .select("nombre_comercial, email, telefono")
      .eq("id", tenant_id)
      .single();

    if (tenantError || !tenant) {
      return NextResponse.json(
        { error: `No tenant found: ${tenantError?.message || "not found"}` },
        { status: 404 }
      );
    }

    // Create Conekta customer if needed
    let customerId = subscription.conekta_customer_id;
    if (!customerId) {
      try {
        // Usar el correo de login del superadmin (dueño del tenant) para
        // que las notificaciones de Conekta (referencia de pago, etc.)
        // lleguen a la cuenta con la que inicia sesión, no al email de
        // contacto de negocio (tenants.email) que es texto libre/opcional.
        const { data: ownerMembership } = await supabase
          .from("tenant_memberships")
          .select("user_id")
          .eq("tenant_id", tenant_id)
          .eq("role", "SUPER_ADMIN")
          .limit(1)
          .maybeSingle();

        let ownerEmail: string | null = null;
        let ownerName: string | null = null;
        if (ownerMembership) {
          const { data: ownerUser } = await supabase.auth.admin.getUserById(
            ownerMembership.user_id
          );
          ownerEmail = ownerUser?.user?.email ?? null;
          ownerName = (ownerUser?.user?.user_metadata?.nombre as string | undefined) ?? null;
        }

        // Conekta rechaza el "name" del cliente si no parece un nombre de
        // persona (rechaza dígitos y símbolos, ej. "01232ts" -> 422
        // conekta.errors.parameter_validation.name.invalid). nombre_comercial
        // es texto libre del negocio y puede ser cualquier cosa, así que se
        // prioriza el nombre real del dueño y se sanea el resultado.
        const sanitizeConektaName = (value: string | null | undefined): string => {
          const cleaned = (value || "")
            .replace(/[^\p{L}\s]/gu, "")
            .replace(/\s+/g, " ")
            .trim();
          return cleaned.length >= 2 ? cleaned : "";
        };
        const customerName =
          sanitizeConektaName(ownerName) ||
          sanitizeConektaName(tenant.nombre_comercial) ||
          "SYMVORA User";

        const { createCustomer } = await import("@/features/payments/services/conekta/customers");
        customerId = await createCustomer({
          name: customerName,
          email: ownerEmail || tenant.email || "user@symvora.com",
          // Conekta requires `phone` (it's not marked optional in their
          // schema) — sending "" is what caused the 422. `telefono` isn't
          // captured anywhere in signup yet, so fall back to a
          // placeholder valid-format number until that's added.
          phone: tenant.telefono || "5555555555",
        });

        await supabase
          .from("subscriptions")
          .update({ conekta_customer_id: customerId })
          .eq("tenant_id", tenant_id);
      } catch (customerError: unknown) {
        // Axios errors carry the real validation detail in
        // error.response.data — the generic .message is just "Request
        // failed with status code 422" and hides which field failed.
        const errObj = customerError as {
          response?: { data?: unknown; status?: number };
          message?: string;
        };
        const detail = errObj.response?.data
          ? JSON.stringify(errObj.response.data)
          : errObj.message || String(customerError);
        console.error("Error creating Conekta customer:", detail);
        return NextResponse.json(
          { error: `Error creating customer: ${detail}` },
          { status: 500 }
        );
      }
    }

    // Determine allowed payment methods (Conekta v2.3 current methods)
    const ALL_METHODS: string[] = [
      "card",
      "cash",
      "bank_transfer",
      "bnpl",
      "pay_by_bank",
      "apple",
      "google",
    ];

    // "unico" ("Otros metodos de pago"): efectivo, SPEI, BBVA y Aplazo en el
    // mismo checkout (`features/payments/metodo-pago-conekta.ts`).
    const allowedMethods = METODOS_POR_TIPO[type] ?? ALL_METHODS;

    // Monto en centavos: mensual $399 MXN, anual $3,588 MXN cobrados de una vez
    // ($299/mes, 25% de ahorro vs pagar mes a mes). Sale de la misma constante
    // que usa el plan de Conekta para que tarjeta y efectivo nunca cobren
    // distinto: esta rama (efectivo/transferencia) arma line_items a mano,
    // mientras que la de tarjeta delega el monto al plan.
    // Efectivo/transferencia arma el monto a mano, asi que tiene que aplicar la
    // promocion por su cuenta: si no, la landing anunciaria $199 y el cliente
    // que elige OXXO se encontraria una ficha de $399.
    const cobrosPromo = nivelElegido
      ? cobrosPromoNivel
      : conOfertaRegreso
        ? COBROS_OFERTA_REGRESO
        : esPromo && !yaPaga
          ? cobrosPromoIniciales(period)
          : 0;
    const amount = quierePlanArmada
      ? PLAN_ESPECIAL_ARMADA.centavos
      : nivelElegido
      ? precioNivelCobroCents(nivelElegido, period, cobrosPromo)
      : esCampanaMeta99
        ? PROMO_META_99.precioCents
        : precioCobroCents(period, cobrosPromo, esNuevoCliente);
    const nombreNivel = nivelElegido
      ? { basico: "Basico", pro: "Pro", premium: "Premium" }[nivelElegido]
      : null;
    const description = quierePlanArmada
      ? "SYMVORA Armada - Mensual"
      : nivelElegido
      ? `SYMVORA ${nombreNivel} - ${period === "yearly" ? "Anual" : "Mensual"}${cobrosPromo > 0 ? " (promo -50%)" : ""}`
      : esCampanaMeta99
      ? "SYMVORA - Promoción Fin de Año ($99 MXN)"
      : clavePlan === "yearlyTablet"
        ? "SYMVORA ANUAL TABLET"
        : period === "yearly"
          ? "SYMVORA Basico - Anual"
          : cobrosPromo > 0
            ? "SYMVORA Basico - Mensual (promo -50%)"
            : "SYMVORA Basico - Mensual";

    // Tarjeta = cobro recurrente real (Conekta solo soporta suscripciones con
    // tarjeta): en vez de una orden de una sola exhibición, se crea el checkout
    // con un plan — Conekta guarda la tarjeta y cobra sola cada periodo.
    // Para la campaña SYMVORA99 ($99 hasta fin de año), es una orden de pago único
    // (no recurrente inmediata), disponible con tarjeta, transferencia o efectivo.
    // (La campaña de $99 no aplica a un nivel: con nivel elegido, la tarjeta es siempre la suscripcion.)
    const isCardSubscription = type === "card" && (!esCampanaMeta99 || Boolean(nivelElegido));

    let order;
    try {
      if (isCardSubscription) {
        const { ensurePlanExists } = await import("@/features/payments/services/conekta/plans");
        const { createSubscriptionCheckout } = await import("@/features/payments/services/conekta/orders");
        const planId = await ensurePlanExists(clavePlan);
        order = await createSubscriptionCheckout({
          customerId: customerId!,
          planId,
          successUrl: `${APP_URL}/${locale}/billing/success?type=card`,
          cancelUrl: `${APP_URL}/${locale}/billing`,
          failureUrl: `${APP_URL}/${locale}/billing`,
        });
      } else {
        const { createHostedCheckoutOrder } = await import("@/features/payments/services/conekta/orders");
        order = await createHostedCheckoutOrder({
          customerId: customerId!,
          amount,
          description,
          successUrl: `${APP_URL}/${locale}/billing/success?type=${encodeURIComponent(type || "unico")}`,
          cancelUrl: `${APP_URL}/${locale}/billing`,
          failureUrl: `${APP_URL}/${locale}/billing`,
          allowedPaymentMethods: allowedMethods,
          metadata:
            esCampanaMeta99 && !nivelElegido
              ? { promo_campana: PROMO_META_99.codigo, tenant_id }
              : undefined,
        });
      }
    } catch (orderError: unknown) {
      // Mismo caso que la creación de cliente: el .message de axios solo dice
      // "Request failed with status code 422" — el detalle real (qué campo
      // rechazó Conekta) viene en error.response.data.
      const errObj = orderError as {
        response?: { data?: unknown; status?: number };
        message?: string;
      };
      const detail = errObj.response?.data
        ? JSON.stringify(errObj.response.data)
        : errObj.message || String(orderError);
      console.error("Error creating Conekta order:", detail);
      return NextResponse.json(
        { error: `Error creating order: ${detail}` },
        { status: 500 }
      );
    }

    // Get checkout URL
    const orderData = order as Record<string, unknown>;
    const checkout = orderData.checkout as Record<string, unknown> | undefined;
    const checkoutUrl = checkout?.url as string | undefined;

    if (!checkoutUrl) {
      console.error("No checkout URL in response:", JSON.stringify(order));
      return NextResponse.json(
        { error: "Checkout created but no URL returned. Response: " + JSON.stringify(checkout || orderData).slice(0, 500) },
        { status: 500 }
      );
    }

    // Marca del intento de pago (tarjeta o efectivo) para el seguimiento de
    // pago abandonado por WhatsApp (`lib/seguimiento-whatsapp.ts`). Un fallo
    // aqui no frena el checkout.
    const { error: errorMarcaCheckout } = await supabase
      .from("subscriptions")
      .update({ checkout_iniciado_en: new Date().toISOString() })
      .eq("id", subscription.id);
    if (errorMarcaCheckout) {
      console.error("No se pudo marcar checkout_iniciado_en:", errorMarcaCheckout.message);
    }

    // Registrar el intento como "pendiente" solo para el pago único: ahí la
    // orden (referencia de efectivo o SPEI) es cobrable aunque el cliente cierre
    // la pestaña; si no se paga, `order.expired` la marca como vencida. Para tarjeta, si nunca llega a pagar en la página de Conekta no
    // hay nada procesándose — el webhook de suscripción inserta el registro
    // cuando el cobro realmente se confirma.
    if (!isCardSubscription) {
      await supabase.from("payment_history").insert({
        subscription_id: subscription.id,
        amount: amount / 100,
        currency: "MXN",
        // `type` ("unico") no es del enum: un metodo valido provisional; el
        // webhook `order.paid` lo cambia por el real.
        payment_method: metodoPendiente(type),
        status: "pending",
        conekta_order_id: (orderData.id as string) || null,
      });
    }

    return NextResponse.json({ checkout_url: checkoutUrl });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error("Unexpected error creating checkout:", msg);
    return NextResponse.json(
      { error: `Unexpected error: ${msg}` },
      { status: 500 }
    );
  }
}
