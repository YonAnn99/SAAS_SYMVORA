import { CustomersApi, Configuration, PlansApi, SubscriptionsApi } from "conekta";
import https from "https";
import {
  SUBSCRIPTION_PRICE_CENTS,
  PROMO_LANZAMIENTO,
  PROMO_ANUAL_TABLET,
} from "@/lib/pricing";
import { TIMEOUTS } from "@/lib/http/timeout";
import { PLAN_ESPECIAL_ARMADA, PRECIOS_NIVEL_CENTS, precioPromoNivelCents } from "@/lib/niveles";

const apiKey = process.env.CONEKTA_PRIVATE_KEY;

if (!apiKey) {
  console.warn("CONEKTA_PRIVATE_KEY not set. Conekta integration will not work.");
}

// The conekta SDK's ESM build references a CA bundle file
// (dist/esm/cert/ca_bundle.crt) that isn't actually included in the
// published package — only dist/cert/ca_bundle.crt exists. That causes
// "ENOENT ... dist/esm/cert/ca_bundle.crt" on every request. Passing our
// own httpsAgent short-circuits that code path (the SDK only loads the
// cert when no httpsAgent is already set), using Node's default trust
// store, which is sufficient for HTTPS to api.conekta.io.
const conektaHttpsAgent = new https.Agent({
  // Corta conexiones que se quedan abiertas sin datos. El agente por defecto no
  // tiene ningun limite, asi que un socket colgado sobrevivia a la funcion.
  timeout: TIMEOUTS.conekta,
});

const config = new Configuration({
  accessToken: apiKey || "",
  baseOptions: {
    httpsAgent: conektaHttpsAgent,
    // El SDK de Conekta va sobre axios: `timeout` aborta la peticion y rechaza
    // con ECONNABORTED. Sin esto, una caida lenta de Conekta cuelga la funcion
    // serverless entera hasta agotar su presupuesto, sin error util.
    timeout: TIMEOUTS.conekta,
  },
});

export const conektaCustomersApi = new CustomersApi(config);
export const conektaPlansApi = new PlansApi(config);
export const conektaSubscriptionsApi = new SubscriptionsApi(config);

// Conekta NO permite cambiar el monto de un plan ya creado: `createPlan` sobre
// un id existente responde "ya existe" y el plan conserva su precio original.
// Por eso cada cambio de precio obliga a versionar el id — los planes viejos
// quedan huérfanos sirviendo a quienes ya estaban suscritos (que conservan su
// precio a propósito).
//   v1  -> $400 / $3,840, con el bug de trial_period_days duplicado
//   v2  -> $400 / $3,840, trial corregido
//   v3  -> $399 / $3,588 (25% de ahorro anual)
//
// `monthlyPromo` es la promocion de lanzamiento: $199 los tres primeros cobros.
// No es una version nueva del plan mensual, es un plan PARALELO — las dos
// suscripciones conviven, y al agotarse los tres cobros la suscripcion se pasa
// del promocional al normal con `cambiarPlan()`. Si algun dia cambia el precio
// de la promocion, este id tambien tiene que versionarse (-v2): igual que los
// demas, su monto es inmutable una vez creado en Conekta.
//   promo50-v1 -> $199, tres cobros, luego symvora-basic-monthly-v3
//   symvora-anual-tablet -> $4,788, anual con tablet incluida (promo nov 2026)
export const CONEKTA_PLAN_IDS = {
  monthly: "symvora-basic-monthly-v3",
  yearly: "symvora-basic-yearly-v3",
  yearlyTablet: "symvora-anual-tablet",
  monthlyPromo: "symvora-basic-monthly-promo50-v1",
  // Niveles (migracion 140). Montos inmutables: si una cifra de `PRECIOS_NIVEL_CENTS` cambia, versionar
  // el id (-v2). `niveles.test.ts` / `conekta-niveles.test.ts` vigilan que cada id lleve su monto.
  //   $249 / $2,244 · $449 / $4,044 · $599 / $5,388
  basicoMonthly: "symvora-basico-monthly-v1",
  basicoYearly: "symvora-basico-yearly-v1",
  proMonthly: "symvora-pro-monthly-v1",
  proYearly: "symvora-pro-yearly-v1",
  premiumMonthly: "symvora-premium-monthly-v1",
  premiumYearly: "symvora-premium-yearly-v1",
  // Promocion de lanzamiento de los niveles: -50 % los primeros cobros, SOLO Pro y Premium y solo mensual.
  // Planes PARALELOS (como `monthlyPromo`): al agotarse el contador la suscripcion vuelve al plan normal del
  // nivel con `cambiarPlan()`. Montos inmutables: si cambia el precio o el descuento, versionar el id (-v2).
  //   $225 (Pro) · $299 (Premium), redondeados (`PRECIOS_PROMO_NIVEL_CENTS`)
  proMonthlyPromo: "symvora-pro-monthly-promo50-v1",
  premiumMonthlyPromo: "symvora-premium-monthly-promo50-v1",
  // Plan especial de Armada Nutrition: $800 MXN/mes (monto inmutable; si cambia, versionar -v2).
  armadaMonthly: "symvora-armada-monthly-v1",
} as const;

// Monto de cada plan, en centavos. Los dos normales salen de la fuente unica de
// precio; el promocional, de la constante de la promocion — los tres viven en
// `lib/pricing.ts` para que no puedan separarse.
export const CONEKTA_PLAN_AMOUNTS = {
  ...SUBSCRIPTION_PRICE_CENTS,
  yearlyTablet: PROMO_ANUAL_TABLET.precioCents,
  monthlyPromo: PROMO_LANZAMIENTO.precioCents,
  basicoMonthly: PRECIOS_NIVEL_CENTS.basico.monthly,
  basicoYearly: PRECIOS_NIVEL_CENTS.basico.yearly,
  proMonthly: PRECIOS_NIVEL_CENTS.pro.monthly,
  proYearly: PRECIOS_NIVEL_CENTS.pro.yearly,
  premiumMonthly: PRECIOS_NIVEL_CENTS.premium.monthly,
  premiumYearly: PRECIOS_NIVEL_CENTS.premium.yearly,
  proMonthlyPromo: precioPromoNivelCents("pro"),
  premiumMonthlyPromo: precioPromoNivelCents("premium"),
  armadaMonthly: PLAN_ESPECIAL_ARMADA.centavos,
} as const;
