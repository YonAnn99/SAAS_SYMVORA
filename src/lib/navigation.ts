import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  ShoppingCartIcon,
  Wallet,
  Settings,
  Users,
  Contact,
  FileText,
  TrendingUp,
  CreditCard,
  Receipt,
  Lightbulb,
  Store,
  Globe,
  ClipboardList,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { permisosQueAbrenRuta, permissionForPath } from "@/lib/modules";
import { hasRole } from "@/lib/rbac";
import { FUNCIONES_HEREDADO, rutaPermitidaPorPlan, type FuncionesPlan } from "@/lib/niveles";
import type { UserRole } from "@/lib/types/database";

/**
 * Fuente unica del menu de navegacion del panel.
 *
 * POR QUE VIVE AQUI Y NO EN EL SIDEBAR: la busqueda global (Ctrl+K) mantenia su
 * propia copia con 8 de los 14 modulos y en otro orden. Dos listas separadas
 * divergen siempre — es el mismo motivo por el que en este repo ya son fuente
 * unica `modules.ts` (que modulo exige que permiso), `profit.ts`, `route-cache.ts`
 * y `stock-status.ts`. Un test fija el orden para que añadir un modulo al final
 * salga en rojo en vez de desordenar el menu en silencio.
 *
 * ⚠️ EL ORDEN IMPORTA MAS ALLA DE LO VISUAL: el tutorial localiza enlaces con
 * `document.querySelector('a[href*="..."]')`, que devuelve la PRIMERA
 * coincidencia del documento. Si se mete una ruta que sea prefijo de otra
 * (`/settings` lo es de `/settings/payments`), el selector puede resolver al
 * enlace equivocado. Ver `steps-data.tsx`, donde el selector de Configuracion
 * esta anclado con `$=` justo por esto.
 */
export interface NavItem {
  /** Clave i18n, no texto literal. */
  name: string;
  href: string;
  icon: LucideIcon;
  beta?: boolean;
  /**
   * Segundo filtro, solo para rutas sin permiso mapeado en `modules.ts`.
   * La decision principal es por permiso efectivo (migracion 055).
   */
  minRole?: UserRole;
  /** Fuera del menu sin borrar la entrada (modulo CFDI apagado). */
  hidden?: boolean;
}

/**
 * Orden pedido por el dueño del negocio: operacion diaria arriba,
 * administracion en medio, cuenta y ajustes al final.
 */
export const NAVIGATION: NavItem[] = [
  // --- Operacion diaria: lo que se toca cada dia, visible para todo el equipo.
  { name: "layout.dashboard", href: "/dashboard", icon: LayoutDashboard },
  { name: "layout.pos", href: "/pos", icon: ShoppingCart },
  { name: "layout.products", href: "/products", icon: Package },
  { name: "layout.customers", href: "/customers", icon: Contact },
  // Catalogo en linea (migraciones 124-125): la pagina publica de productos.
  { name: "layout.onlineCatalog", href: "/online-catalog", icon: Globe },
  // Pedidos del catalogo (migracion 141): lo que el cliente final manda desde la pagina publica.
  { name: "layout.orders", href: "/orders", icon: ClipboardList },

  // --- Dinero y analisis.
  // Finanzas ya NO lleva `minRole`: desde la migracion 062 la ruta exige
  // `cash.manage`, que tambien tiene el CAJERO para operar su propia caja. Un
  // `minRole: "ORG_ADMIN"` aqui seria codigo muerto (el permiso manda) y, peor,
  // haria creer que el cajero no entra — cuando tiene que entrar para poder
  // abrir caja y vender.
  { name: "layout.finances", href: "/finances", icon: Wallet },
  { name: "layout.reports", href: "/reports", icon: TrendingUp },

  // --- Abastecimiento.
  { name: "layout.purchases", href: "/purchases", icon: ShoppingCartIcon, minRole: "ORG_ADMIN" },
  { name: "layout.purchaseOrders", href: "/purchase-orders", icon: FileText, minRole: "ORG_ADMIN" },

  // --- Administracion del negocio.
  { name: "common.activityLog", href: "/activity", icon: FileText },
  { name: "layout.users", href: "/users", icon: Users, minRole: "SUPER_ADMIN" },
  // Siempre en el menu (para quien tenga `org.manage_branches`): con un solo
  // local invita a dar de alta el segundo; con dos o mas es el modulo completo.
  { name: "layout.branches", href: "/branches", icon: Store },

  // --- Cuenta y cobro.
  // "Metodos de pago" ya no es un modulo: es la pestaña "Mercado Pago Point" de
  // Configuracion (/settings?tab=payments; /settings/payments redirige alli).
  { name: "layout.billing", href: "/billing", icon: CreditCard, minRole: "SUPER_ADMIN" },
  // Modulo CFDI apagado por decision de negocio (sesion 2026-09-05). No se
  // borra: para reactivarlo basta con quitar `hidden` (ver CONTEXT.md).
  { name: "layout.facturas", href: "/facturas", icon: Receipt, beta: true, minRole: "ORG_ADMIN", hidden: true },

  // --- Buzon y ajustes, al final.
  { name: "layout.suggestions", href: "/suggestions", icon: Lightbulb },
  { name: "layout.settings", href: "/settings", icon: Settings, minRole: "ORG_ADMIN" },
];

/** Lo que se pinta: descarta los modulos apagados. */
export const VISIBLE_NAVIGATION = NAVIGATION.filter((item) => !item.hidden);

/**
 * Rutas que tienen titulo propio pero NO entrada de menu.
 *
 * `/variants`, `/lots` e `/inventory-adjustments` son redirecciones heredadas a
 * `/products?tab=…` (se dejaron vivas para no romper enlaces guardados, sesion
 * 2026-09-11). No deben aparecer en el menu, pero si alguien llega por un
 * enlace viejo el encabezado tiene que decir donde esta.
 */
const RUTAS_SIN_MENU: Record<string, string> = {
  "/variants": "layout.variants",
  "/lots": "layout.lots",
  "/inventory-adjustments": "layout.adjustments",
  // Se llega desde el boton de /products, no desde el menu lateral.
  "/products/price-lists": "layout.priceLists",
};

/** Candidatos ordenados de ruta MAS especifica a MENOS. */
const CANDIDATOS_TITULO = [
  // Se incluyen tambien los ocultos: /facturas no sale en el menu pero la
  // pagina existe y necesita titulo.
  ...NAVIGATION.map((i) => ({ ruta: i.href, clave: i.name })),
  ...Object.entries(RUTAS_SIN_MENU).map(([ruta, clave]) => ({ ruta, clave })),
].sort((a, b) => b.ruta.length - a.ruta.length);

/** Quita el prefijo de idioma para poder comparar rutas por igualdad. */
export function stripLocale(path: string): string {
  return path.replace(/^\/(es|en)(?=\/|$)/, "") || "/";
}

/**
 * Clave i18n del titulo que corresponde a una ruta, o `null` si no se reconoce.
 *
 * ORDENA POR LONGITUD Y COMPARA POR IGUALDAD O PREFIJO DE SEGMENTO, igual que
 * `permissionForPath` en `modules.ts`. El encabezado hacia antes
 * `path.includes(ruta)` recorriendo un objeto en orden de declaracion, y eso
 * tenia dos fallos: `/settings/payments` resolvia a "Configuracion" porque
 * `/settings` estaba declarado antes y es subcadena, y cualquier ruta ausente
 * del mapa caia a un fallback que afirmaba "Dashboard" — decir el modulo
 * equivocado es peor que no decir ninguno.
 */
export function moduleLabelKeyForPath(path: string): string | null {
  const limpia = stripLocale(path);
  const match = CANDIDATOS_TITULO.find(
    (c) => limpia === c.ruta || limpia.startsWith(`${c.ruta}/`)
  );
  return match?.clave ?? null;
}

/**
 * Que modulos puede ver esta persona. La comparten el menu lateral y la
 * busqueda global: si cada uno filtrara por su cuenta volverian a divergir,
 * que es como la busqueda acabo enseñando Usuarios y Configuracion a los
 * cajeros.
 *
 * Decide por PERMISO EFECTIVO, no por rol: desde la migracion 055 el
 * SUPER_ADMIN puede conceder o quitar modulos a un usuario concreto, asi que
 * dos personas con el mismo rol pueden ver menus distintos. `minRole` queda
 * como segundo filtro solo para las rutas que no estan mapeadas en
 * `modules.ts` (Dashboard, Clientes, Bitacora, Sugerencias).
 *
 * ⚠️ Llamar solo cuando el rol ya resolvio. Con `role` en `null`,
 * `hasRole` devuelve `false` para todo lo que tenga `minRole` y se pinta unos
 * cientos de ms el subconjunto de CAJERO aunque la persona sea dueña (el bug
 * del sidebar del 2026-09-04). Quien llame debe esperar a `loading`.
 */
export function filterNavigation(
  role: UserRole | null,
  can: (permission: string) => boolean,
  plan: FuncionesPlan = FUNCIONES_HEREDADO
): NavItem[] {
  return NAVIGATION.filter((item) => puedeVerRuta(item.href, role, can, plan));
}

/**
 * Si esta persona puede entrar a una ruta del menu. Es la regla de
 * `filterNavigation` para una sola ruta; tambien la usa el tutorial para no
 * llevar a nadie a un modulo sin acceso.
 */
export function puedeVerRuta(
  href: string,
  role: UserRole | null,
  can: (permission: string) => boolean,
  plan: FuncionesPlan = FUNCIONES_HEREDADO
): boolean {
  const item = NAVIGATION.find((i) => i.href === href);
  if (item?.hidden) return false;
  // Lo que el nivel de suscripcion no incluye (Basico: Sucursales y Catalogo en linea). Por defecto
  // `FUNCIONES_HEREDADO`: sin nivel no se esconde nada.
  if (!rutaPermitidaPorPlan(href, plan)) return false;
  const permission = permissionForPath(href);
  if (permission) return permisosQueAbrenRuta(href).some((p) => can(p));
  return !item?.minRole || hasRole(role, item.minRole);
}

/** Los 4 módulos fijos del dock de celular, en este orden (decisión del dueño). */
export const DOCK_PREFERIDOS = ["/pos", "/products", "/finances", "/purchase-orders"];
export const DOCK_FIJOS = 4;

/**
 * Reparte los módulos visibles entre el dock de celular (`fijos`) y la hoja
 * "Más" (`resto`). Recibe la salida de `filterNavigation`, así respeta los
 * mismos permisos que el menú lateral.
 *
 * Si la persona no ve alguno de los preferidos (un cajero no ve Finanzas ni
 * Órdenes), el hueco se rellena con los siguientes módulos visibles en el
 * orden del menú: un dock con dos botones dejaría la barra medio vacía y
 * escondería en "Más" cosas que sí puede usar.
 */
export function navegacionDock(visibles: NavItem[]): { fijos: NavItem[]; resto: NavItem[] } {
  const preferidos = DOCK_PREFERIDOS.map((href) => visibles.find((i) => i.href === href)).filter(
    (i): i is NavItem => Boolean(i)
  );
  const relleno = visibles.filter((i) => !preferidos.includes(i));
  const fijos = [...preferidos, ...relleno].slice(0, DOCK_FIJOS);
  return { fijos, resto: visibles.filter((i) => !fijos.includes(i)) };
}
