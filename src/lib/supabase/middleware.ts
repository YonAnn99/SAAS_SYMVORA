import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { after, type NextRequest, NextResponse } from "next/server";
import { permisosQueAbrenRuta, permissionForPath } from "@/lib/modules";
import { inicioPara } from "@/lib/inicio";
import type { UserRole } from "@/lib/types/database";
import { isMarketingPath, stripLocale } from "@/lib/rutas-marketing";
import { urlDeLogin } from "@/lib/ruta-de-regreso";
import { esSesionPerdida, reportarSesionPerdida } from "@/lib/supabase/sesion-perdida";

const APP_HOST = "https://app.symvora.com.mx";
const MARKETING_HOST = "https://www.symvora.com.mx";
// Host dedicado para la demo publica: al vivir en su propio subdominio, el
// navegador aisla su cookie de sesion de Supabase de la de app.symvora.com.mx
// (ningun cliente de Supabase en este proyecto fija un `domain` explicito,
// asi que el alcance de cookie por host ya alcanza para separar ambas
// sesiones sin tocar nada mas). Ver docs/demo-isolation.md.
const DEMO_HOST = "demo.symvora.com.mx";
const PROD_HOSTS = new Set([
  "app.symvora.com.mx",
  "www.symvora.com.mx",
  "symvora.com.mx",
  DEMO_HOST,
]);

// Routes that require ORG_ADMIN or higher
const ADMIN_ONLY_PATHS = [
  "/users",
  "/settings",
  "/finances",
  "/purchases",
  "/purchase-orders",
  "/facturas",
  "/inventory-adjustments",
  "/variants",
  "/lots",
  // ⚠️ ESTA LISTA ES LA QUE ENCIENDE EL CONTROL, `modules.ts` solo dice QUE
  // permiso pedir. Declarar la ruta alli y no aqui la deja SIN PROTEGER: el
  // bloque de `permissionForPath` ni siquiera se ejecuta. Es el caso de
  // `/products/price-lists`, que cuelga de `/products` — una ruta abierta a
  // todo el equipo a proposito — pero donde se definen los precios de venta.
  "/products/price-lists",
  // El catálogo de productos es concedible (`inventory.view`, ver modules.ts):
  // existencias, valor y márgenes. Sin esta línea `modules.ts` no se aplicaría.
  "/products",
  "/pos",
  // Cifras del negocio y auditoria (migracion 088). `/dashboard` ya no esta
  // abierto a todos: el cajero va al POS (`inicioPara`). `/reports` estaba
  // declarado en modules.ts pero faltaba aqui, asi que nadie lo comprobaba.
  "/dashboard",
  "/reports",
  "/activity",
  // Catalogo en linea (migracion 125): `catalog.manage`, cedible a un cajero.
  "/online-catalog",
  // Pedidos del catalogo (migracion 141): `orders.manage`, cedible a un cajero.
  "/orders",
];

// Modules temporarily disabled for everyone, regardless of role.
// Not deleted — just gated off here until re-enabled.
const DISABLED_PATHS = ["/facturas"];

// Routes that require SUPER_ADMIN only
const SUPER_ADMIN_ONLY_PATHS = [
  "/billing",
  // Aqui y no en ADMIN_ONLY_PATHS a proposito. El control principal es por
  // permiso (`org.manage_branches`, cedible por usuario); pero si faltara el
  // contexto de permisos, el respaldo por rol exigiria SUPER_ADMIN en vez de
  // dejar pasar a cualquier ORG_ADMIN.
  "/branches",
];

const ROLE_HIERARCHY: Record<string, number> = {
  CAJERO: 1,
  ORG_ADMIN: 2,
  SUPER_ADMIN: 3,
};

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const host = request.headers.get("host") ?? "";

  // Host routing: app.symvora.com.mx sirve el sistema, www/apex el marketing.
  // En dev (localhost) y previews de Vercel no se aplica.
  if (PROD_HOSTS.has(host)) {
    const isAppHost = host === "app.symvora.com.mx" || host === DEMO_HOST;
    const isMarketing = isMarketingPath(request.nextUrl.pathname);

    if (isAppHost && isMarketing) {
      return NextResponse.redirect(
        new URL(request.nextUrl.pathname + request.nextUrl.search, MARKETING_HOST),
        308
      );
    }

    if (!isAppHost && !isMarketing) {
      return NextResponse.redirect(
        new URL(request.nextUrl.pathname + request.nextUrl.search, APP_HOST),
        308
      );
    }
  }

  // Las paginas de marketing son publicas y no usan la sesion: todo lo que
  // sigue (renovar el token, chequeos de rol y suscripcion) solo aplica al
  // sistema. Salir aqui evita un `auth.getUser()` -una ida y vuelta a Supabase
  // cuando el visitante trae cookie- en CADA visita a la landing, y no gasta
  // conexiones del pool en trafico de marketing. En el host de la app (y el de
  // la demo) ya se redirigio arriba.
  if (
    host !== "app.symvora.com.mx" &&
    host !== DEMO_HOST &&
    isMarketingPath(request.nextUrl.pathname)
  ) {
    return supabaseResponse;
  }

  // RUTA SIN IDIOMA (`/products`): ninguna pagina se sirve sin prefijo
  // (`localePrefix: "always"`), asi que `proxy.ts` la va a redirigir a
  // `/es/products` con next-intl, y ESA peticion pasa por aqui con todos los
  // controles. Verificar sesion y permisos tambien en esta era hacerlo dos
  // veces por clic (un `getUser` + el RPC de mas). `/pedido/*.pdf` y `/api`
  // ni siquiera pasan por el proxy.
  if (!/^\/(es|en)(\/|$)/.test(request.nextUrl.pathname) && request.nextUrl.pathname !== "/") {
    return supabaseResponse;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    console.error("Missing Supabase env vars:", { url: !!url, anonKey: !!anonKey });
    return supabaseResponse;
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  const isAuthRoute =
    request.nextUrl.pathname.includes("/login") ||
    request.nextUrl.pathname.includes("/signup") ||
    request.nextUrl.pathname.includes("/auth") ||
    request.nextUrl.pathname.includes("/reset-password") ||
    // Quien entra con Google por primera vez tiene sesion pero no negocio, y
    // aqui lo da de alta. No puede pasar por el chequeo de negocio de abajo:
    // ese chequeo es justo el que lo manda aqui.
    request.nextUrl.pathname.includes("/completar-registro");

  const isLegalRoute = ["/aviso-privacidad", "/terminos", "/politica-cookies"].some(
    (segment) => request.nextUrl.pathname.endsWith(segment)
  );

  // /billing se salta SOLO el chequeo de suscripcion (bug #9: una suscripcion
  // expirada redirige a /billing, y si /billing exigiera suscripcion se cicla).
  // El chequeo de ROL si debe correr ahi — no puede ciclarse porque manda a
  // /dashboard, otra ruta. Antes caia dentro de `!isPublicRoute` y por eso
  // SUPER_ADMIN_ONLY_PATHS era codigo muerto: cualquier CAJERO entraba a
  // /billing y podia cancelar la suscripcion del negocio.
  //
  // Tampoco es publica para el login: estuvo en `isPublicRoute` y quien abria
  // «Reactivar mi acceso» del correo sin sesion veia el panel vacio («No se
  // encontro la suscripcion del tenant») en vez de la pantalla de entrada.
  const isBillingRoute = (() => {
    const clean = stripLocale(request.nextUrl.pathname);
    return clean === "/billing" || clean.startsWith("/billing/");
  })();

  const isPublicRoute =
    request.nextUrl.pathname === "/" ||
    request.nextUrl.pathname.startsWith("/marketing") ||
    request.nextUrl.pathname.startsWith("/api/conekta") ||
    request.nextUrl.pathname.startsWith("/api/mercadopago/webhook") ||
    request.nextUrl.pathname.includes("/demo") ||
    // Tarjeta de lealtad del cliente final (migracion 115): la abre sin cuenta
    // desde el enlace que le compartio el negocio.
    stripLocale(request.nextUrl.pathname).startsWith("/tarjeta/") ||
    // Instalar SYMVORA como app (PWA): publica y en el host de la APP, no en
    // MARKETING_SEGMENTS (la mandaria a www, que es otro origen y otra app).
    stripLocale(request.nextUrl.pathname) === "/instalar" ||
    isLegalRoute ||
    isMarketingPath(request.nextUrl.pathname) ||
    /^\/(es|en)$/.test(request.nextUrl.pathname);

  // Sin sesion -> al login, con la pagina pedida en `?next=` para regresar a
  // ella al entrar (p. ej. el enlace del correo a /billing). Directo a /auth y
  // no a /login: esa ruta solo redirige y antes se perdian los parametros.
  if (!user && !isAuthRoute && !isPublicRoute) {
    // La sesión existía y se perdió (no es un visitante sin sesión): se reporta.
    if (userError && esSesionPerdida(userError)) {
      reportarSesionPerdida("middleware", request.nextUrl.pathname, userError);
    }
    return NextResponse.redirect(
      new URL(urlDeLogin(request.nextUrl.pathname, request.nextUrl.search), request.url)
    );
  }

  // Subscription + role access control for authenticated users on dashboard.
  //
  // UNA SOLA consulta para todo. Esto corre en cada navegacion autenticada, y
  // antes encadenaba hasta 4 round trips secuenciales (membresia -> tenant ->
  // suscripcion -> permisos efectivos) contra un PostgREST con pool pequeño.
  // `get_middleware_context` (migracion 060) los resuelve de una vez porque
  // todos cuelgan del mismo user_id.
  if (user && !isAuthRoute && (!isPublicRoute || isBillingRoute)) {
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (serviceRoleKey) {
      const supabaseAdmin = createClient(url, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const { data: contexto, error: errorContexto } = await supabaseAdmin
        .rpc("get_middleware_context", { p_user_id: user.id })
        .maybeSingle<{
          tenant_id: string;
          rol: UserRole;
          subscription_status: string | null;
          trial_end: string | null;
          permisos: string[];
          tiene_caja_abierta: boolean;
          // Migracion 096. Ausente si aun no se aplica: entonces rige el
          // bloqueo anterior (todo a /billing).
          acceso?: "completo" | "gracia" | "solo_lectura" | null;
        }>();

      // SIN NEGOCIO -> a terminar el registro. Pasa con la primera entrada con
      // Google: Supabase crea el usuario al volver, pero el negocio solo lo
      // crea el formulario. Antes se le dejaba pasar y veia un panel sin
      // nombre, sin rol y con medio menu.
      //
      // Solo si la consulta RESPONDIO sin negocio. Con un error (red, pool
      // lleno) no se sabe, y redirigir haria un bucle: la pagina de registro
      // comprueba la membresia por su cuenta y lo devolveria al dashboard.
      if (!contexto && !errorContexto) {
        const locale = request.nextUrl.pathname.split("/")[1] || "es";
        const completarUrl = request.nextUrl.clone();
        completarUrl.pathname = `/${locale === "en" ? "en" : "es"}/completar-registro`;
        completarUrl.search = "";
        return NextResponse.redirect(completarUrl);
      }

      // Se conserva la forma de `membership` para no tocar el resto del bloque.
      const membership = contexto
        ? { tenant_id: contexto.tenant_id, role: contexto.rol }
        : null;

      // --- Subscription check ---
      // Se salta en /billing a proposito: es la pagina a la que redirige este
      // mismo chequeo, y evaluarla ahi produce el redirect loop del bug #9.
      //
      // Con la migracion 096 (`contexto.acceso`) ya NO se bloquea todo: la
      // cuenta vencida entra en SOLO LECTURA. Los permisos de escritura ya
      // vienen recortados desde la base, asi que las rutas de escritura (POS,
      // compras...) se cierran solas mas abajo, y la base rechaza cualquier
      // escritura. Aqui solo queda la contabilidad de marcar la prueba vencida.
      const accesoPorEstado = contexto?.acceso != null;
      if (contexto && !isBillingRoute && accesoPorEstado) {
        if (
          contexto.subscription_status === "trial" &&
          contexto.trial_end &&
          new Date(contexto.trial_end) < new Date()
        ) {
          after(async () => {
            await supabaseAdmin
              .from("tenants")
              .update({ subscription_status: "expired" })
              .eq("id", contexto.tenant_id);
          });
        }
      }

      // Sin la migracion 096 (o si el contexto no trae `acceso`): bloqueo total
      // como antes, pero SOLO para quien puede pagar. Al cajero o al admin se
      // les mandaba tambien a /billing, que no pueden abrir; el chequeo de rol
      // los devolvia a su inicio, y de ahi otra vez a /billing: bucle infinito
      // (ERR_TOO_MANY_REDIRECTS). Sin poder pagar, /billing no les sirve; se
      // les deja pasar y los triggers de solo lectura (096) frenan escrituras.
      const puedePagar = contexto?.permisos.includes("subscription.manage") ?? false;
      if (contexto && !isBillingRoute && !accesoPorEstado && puedePagar) {
        const status = contexto.subscription_status;

        // Redirect to billing if expired or past_due
        if (status === "expired" || status === "past_due") {
          const billingUrl = request.nextUrl.clone();
          const locale = request.nextUrl.pathname.split("/")[1] || "es";
          billingUrl.pathname = `/${locale}/billing`;
          return NextResponse.redirect(billingUrl);
        }

        // Check if trial has expired
        if (
          status === "trial" &&
          contexto.trial_end &&
          new Date(contexto.trial_end) < new Date()
        ) {
          // La escritura NO bloquea el redirect: marcar el tenant como expirado
          // es contabilidad interna, y quien navega solo necesita llegar a
          // /billing. Dejarla en la ruta critica añadia un round trip a una
          // respuesta que de todas formas es una redireccion.
          after(async () => {
            await supabaseAdmin
              .from("tenants")
              .update({ subscription_status: "expired" })
              .eq("id", contexto.tenant_id);
          });

          const billingUrl = request.nextUrl.clone();
          const locale = request.nextUrl.pathname.split("/")[1] || "es";
          billingUrl.pathname = `/${locale}/billing`;
          return NextResponse.redirect(billingUrl);
        }
      }

      // --- Role-based route protection ---
      const cleanPath = stripLocale(request.nextUrl.pathname);

      const isDisabled = DISABLED_PATHS.some(
        (path) => cleanPath === path || cleanPath.startsWith(`${path}/`)
      );
      if (isDisabled) {
        const locale = request.nextUrl.pathname.split("/")[1] || "es";
        const inicioUrl = request.nextUrl.clone();
        inicioUrl.pathname = `/${locale}${inicioPara(contexto?.permisos ?? [])}`;
        return NextResponse.redirect(inicioUrl);
      }

      const requiresSuperAdmin = SUPER_ADMIN_ONLY_PATHS.some(
        (path) => cleanPath === path || cleanPath.startsWith(`${path}/`)
      );
      const requiresOrgAdmin = ADMIN_ONLY_PATHS.some(
        (path) => cleanPath === path || cleanPath.startsWith(`${path}/`)
      );

      if (requiresSuperAdmin || requiresOrgAdmin) {
        // Se decide por PERMISO EFECTIVO, no por rol. Desde la migración 055 el
        // SUPER_ADMIN puede conceder un módulo a un usuario concreto, y si esta
        // capa siguiera mirando el rol, esa persona tendría el permiso en la
        // base de datos pero el middleware le cerraría la ruta igualmente.
        const requiredPermission = permissionForPath(cleanPath);
        let allowed: boolean;

        if (requiredPermission && contexto) {
          // Los permisos efectivos ya vinieron en el mismo RPC de arriba: aqui
          // no hay consulta adicional.
          allowed = permisosQueAbrenRuta(cleanPath).some((p) => contexto.permisos.includes(p));
        } else {
          // Ruta protegida que no está mapeada en modules.ts: se cae al
          // criterio anterior por rol en vez de dejarla pasar.
          const userRole = membership?.role || "CAJERO";
          const requiredRole = requiresSuperAdmin
            ? "SUPER_ADMIN"
            : requiredPermission === "sales.create" || requiredPermission === "cash.manage"
            ? "CAJERO"
            : "ORG_ADMIN";
          allowed = (ROLE_HIERARCHY[userRole] || 0) >= ROLE_HIERARCHY[requiredRole];
        }

        if (!allowed) {
          const locale = request.nextUrl.pathname.split("/")[1] || "es";
          // En solo lectura, quien puede pagar va a /billing con el motivo
          // (p. ej. entro al POS): ahi ve por que y como reactivar.
          if (
            contexto?.acceso === "solo_lectura" &&
            contexto.permisos.includes("subscription.manage")
          ) {
            const billingUrl = request.nextUrl.clone();
            billingUrl.pathname = `/${locale}/billing`;
            billingUrl.search = "?motivo=solo_lectura";
            return NextResponse.redirect(billingUrl);
          }
          // A SU inicio y no al dashboard: el cajero tampoco puede verlo, y
          // mandarlo ahi seria otra negativa y otra redireccion (bucle).
          const inicioUrl = request.nextUrl.clone();
          inicioUrl.pathname = `/${locale}${inicioPara(contexto?.permisos ?? [])}`;
          return NextResponse.redirect(inicioUrl);
        }
      }
    }
  }

  return supabaseResponse;
}
