"use client";

import { useMoneda } from "@/hooks/use-moneda";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  ArrowRightLeft,
  Banknote,
  CreditCard,
  PencilLine,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import { useCurrentTenant } from "@/hooks/use-current-tenant";
import {
  VariantPickerDialog,
  variantLabel,
  variantPrice,
} from "@/features/pos/components/variant-picker-dialog";
import { useOpenRegister } from "@/features/cash-register/hooks/use-open-register";
import {
  OpenRegisterDialog,
  OpenRegisterRequiredDialog,
  abrirCaja,
  useTextosAbrirCaja,
} from "@/features/cash-register";
import { useSucursal } from "@/contexts/sucursal-context";
import { usePermissions } from "@/hooks/use-permissions";
import { useModulos } from "@/hooks/use-modulos";
import { sucursalDelPos } from "@/features/sucursales/seleccion";
import { PosSucursalSelector } from "@/features/pos/components/pos-sucursal-selector";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { UNIDADES, esFraccionable, unidadDeVenta, type UnidadMedida } from "@/lib/unidades";
import { cartLineKey } from "@/features/pos/stores/cart";
import { animarAlCarrito } from "@/features/pos/vuelo-al-carrito";
import { CantidadDialog } from "@/features/pos/components/cantidad-dialog";
import { ALTO_PANEL_POS } from "@/components/dashboard/alto-panel";
import { primerNombre } from "@/lib/nombre-usuario";
import { motivoBloqueoCobro } from "@/features/pos/venta-bloqueada";
import {
  idLinea,
  lineasDeMetodoUnico,
  metodoPrincipal,
  pagosParaServidor,
  resumenPagos,
  type PagoLinea,
  type TipoTarjeta,
} from "@/features/pos/pagos-divididos";
import { tarjetaManualDisponible } from "@/features/pos/tarjeta-disponible";
import { useIsDemo } from "@/hooks/use-is-demo";

import { calculateSaleTotals, cobrarPedidoPos, completeSale, corregirVenta } from "@/features/pos/services/pos-service";
import { useCorreccionVenta } from "@/features/pos/hooks/use-correccion-venta";
import { useCobroPedido } from "@/features/pos/hooks/use-cobro-pedido";
import { clienteDelPedido, cobroInicialDelPedido } from "@/features/pedidos/cobro-pos";
import { useEdicionPedido } from "@/features/pos/hooks/use-edicion-pedido";
import { editarPedido } from "@/features/pedidos/pedidos-service";
import { contextoDePedido, descuentoItemDePropio, descuentoTicketDePedido, lealtadParaRpc, type ContextoLealtadPedido } from "@/features/pedidos/descuento-pedido";
import { codigoDeErrorPedido } from "@/features/pedidos/transiciones";
import type { Pedido } from "@/features/pedidos/types";
import type { VentaGuardada } from "@/features/sales/sale-receipt-builder";
import { avisosCancelacion, type RespuestaCancelacion } from "@/features/sales/cancelar-venta";
import { Button } from "@/components/ui/button";
import { usePosLealtad } from "@/features/lealtad/use-pos-lealtad";
import { TiraLealtadPos } from "@/features/lealtad/components/tira-lealtad-pos";
import { aplicarPremio, codigoDesdeEscaneo } from "@/features/lealtad/lealtad";
import { calcularDescuentos } from "@/features/lealtad/dinamicas";
import type { EstadoTarjeta } from "@/features/lealtad/types";
import { numeroOperacion } from "@/features/pos/ticket-format";
import { celebrarVenta } from "@/features/pos/celebracion-venta";
import { logActivity } from "@/lib/supabase/activity-logger";
import { resolverCodigo, useBarcodeScanner } from "@/features/pos/hooks/use-barcode-scanner";
import type { ResultadoEscaneo } from "@/components/escaner/escaner-camara";
import { useCashDrawer } from "@/features/pos/hooks/use-cash-drawer";
import { usePosCart } from "@/features/pos/hooks/use-pos-cart";
import { usePosCatalog } from "@/features/pos/hooks/use-pos-catalog";
import { CheckoutPanel } from "@/features/pos/components/checkout-panel";
import { CobroDialog } from "@/features/pos/components/cobro-dialog";
import type { PagosDivididosProps } from "@/features/pos/components/pagos-divididos-panel";
import { MobileCartBar } from "@/features/pos/components/mobile-cart-bar";
import { GuardarPedidoBoton, GuardarPedidoDialog } from "@/features/pos/components/guardar-pedido-pos";
import {
  PosSearchBar,
  SIN_LISTA,
  type PosViewMode,
} from "@/features/pos/components/pos-search-bar";
import {
  construirMapaLista,
  estaEnLista,
  filtrarCatalogoPorLista,
  precioConLista,
} from "@/features/pos/price-list-pos";
import { ProductGrid } from "@/features/pos/components/product-grid";
import { ProductoAccionesDialog, type DatosProductoAcciones } from "@/features/pos/components/producto-acciones-dialog";
import { stockStatus } from "@/features/inventory/stock-status";
import { resumenConVariantes } from "@/features/inventory/resumen-variantes";
import { puedeVerRuta } from "@/lib/navigation";
import { useVistaCatalogo } from "@/features/pos/use-vista-catalogo";
import { TerminalPaymentDialog } from "@/features/pos/components/terminal-payment-dialog";
import { TicketReceipt } from "@/features/pos/components/ticket-receipt";
import { etiquetaDescuento } from "@/features/pos/descuento-ticket";
import { productoEnFavoritos } from "@/features/pos/favoritos-pos";
import { NewCustomerDialog } from "@/features/customers/components/new-customer-dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type {
  CartItem,
  MetodoPagoDirecto,
  Producto,
  SaleReceipt,
  VarianteProducto,
} from "@/features/pos/types/pos.types";
import { insumosDeLinea, type RecetasServicio } from "@/features/inventory/insumos";
import { fetchRecetasServicios } from "@/features/inventory/services/insumos-service";
import { InsumosVentaDialog } from "@/features/pos/components/insumos-venta-dialog";

/** Vista del catalogo del POS (agrupada / desglosada), recordada en este navegador. */
/** La unidad de un renglón de pedido viene como texto de la base: solo se acepta una unidad del catálogo. */
function unidadDePedido(u: string | null): UnidadMedida {
  return u && (UNIDADES as readonly string[]).includes(u) ? (u as UnidadMedida) : "PIEZA";
}

const CLAVE_VISTA_POS = "pos_view_mode";
const oyentesVistaPos = new Set<() => void>();

function leerVistaPos(): PosViewMode {
  try {
    const guardada = localStorage.getItem(CLAVE_VISTA_POS);
    if (guardada === "unbundled" || guardada === "grouped") return guardada;
  } catch {
    // localStorage bloqueado: vista por defecto.
  }
  return "grouped";
}

function guardarVistaPos(modo: PosViewMode) {
  try {
    localStorage.setItem(CLAVE_VISTA_POS, modo);
  } catch {
    // Sin localStorage la vista no se recuerda, pero se cambia igual abajo.
  }
  vistaPosEnMemoria = modo;
  oyentesVistaPos.forEach((avisar) => avisar());
}

/** Respaldo en memoria para cuando localStorage no deja guardar. */
let vistaPosEnMemoria: PosViewMode | null = null;

function suscribirVistaPos(avisar: () => void) {
  oyentesVistaPos.add(avisar);
  return () => {
    oyentesVistaPos.delete(avisar);
  };
}

function leerVistaPosConRespaldo(): PosViewMode {
  return vistaPosEnMemoria ?? leerVistaPos();
}

export default function POSPage() {
  const { formatear } = useMoneda();
  const t = useTranslations();
  const textosAbrirCaja = useTextosAbrirCaja();
  const router = useRouter();
  const { tenantId, userId: usuarioContexto, role, userName, loading: tenantLoading } = useCurrentTenant();
  // "¡Hola, {nombre}!" solo para el cajero, que no entra al Dashboard; los
  // administradores lo ven alla y aqui no se repite.
  // Se arma aqui y no dentro del JSX: con el ternario de `t()` en el JSX, el
  // React Compiler deja de optimizar el componente entero.
  const nombreSaludo = primerNombre(userName);
  const saludo =
    role === "CAJERO"
      ? nombreSaludo
        ? t("common.greeting", { nombre: nombreSaludo })
        : t("common.greetingNoName")
      : null;
  const { activas, hayVarias, seleccionada, setSeleccionada } = useSucursal();
  const { can } = usePermissions();
  const { modulos, terminalExterna, pagosDiferidos } = useModulos();
  const esDemo = useIsDemo();
  // A donde se sale del POS si no se abre caja. Cada destino solo si la persona
  // puede verlo: si no, el middleware la devolveria al mismo aviso y cancelar no
  // haria nada. Sin dashboard ni catalogo, Clientes (abierto a todo el equipo).
  const salidaDelPos = can("sales.view_reports")
    ? "/dashboard"
    : can("inventory.view")
      ? "/products"
      : "/customers";
  // Solo el dueño cambia de sucursal desde aqui (ver `sucursalDelPos`).
  const modoDueno = role === "SUPER_ADMIN" && hayVarias;
  const sucursalPos = sucursalDelPos({
    esDueno: role === "SUPER_ADMIN",
    hayVarias,
    seleccionada,
    activas,
  });
  const { items, totals, itemCount, includeIva, addItem, removeItem, updateQuantity, updateInsumos, setIncludeIva, clearCart, descuentoTicket, setDescuentoTicket, restaurado: carritoRestaurado } =
    usePosCart(tenantId, usuarioContexto || null);

  // Insumos por servicio (migracion 117): las recetas se cargan aparte del
  // catalogo; si fallan, el servidor usa igual la receta al cobrar.
  const [recetas, setRecetas] = useState<RecetasServicio>(() => new Map());
  const [lineaInsumos, setLineaInsumos] = useState<CartItem | null>(null);
  useEffect(() => {
    if (!tenantId) return;
    let vigente = true;
    fetchRecetasServicios(tenantId)
      .then((r) => vigente && setRecetas(r))
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [tenantId]);
  // Un servicio sin receta solo ofrece "insumos" si el negocio ya los usa.
  const insumosDe = useCallback(
    (item: CartItem) =>
      insumosDeLinea(item, recetas) ??
      (recetas.size > 0 && item.unidad_medida === "SERVICIO" ? [] : null),
    [recetas]
  );
  // Estable mientras la ventana esta abierta: si cambiara en cada render, la
  // ventana reiniciaria lo que se esta editando.
  const insumosDeLaLinea = useMemo(
    () => (lineaInsumos ? insumosDe(lineaInsumos) : null),
    [lineaInsumos, insumosDe]
  );
  const {
    products,
    variantsByProduct,
    customers,
    priceLists,
    favoritos,
    variantesFavoritas,
    favoritosCount,
    userId,
    loadingProducts,
    cajaId,
    cajaSucursalId,
    refetchStock,
    refetchCustomers,
  } = usePosCatalog(tenantId, tenantLoading, sucursalPos, usuarioContexto || null);
  // El local que se esta atendiendo: el elegido o, en "Todas", el de su caja.
  const sucursalMostrador = sucursalPos ?? cajaSucursalId;
  // El middleware ya redirige si no hay caja, pero no corre en la navegacion
  // de cliente ni cuando la PWA abre el POS desde su cache sin conexion.
  const { hasOpenRegister, loading: loadingRegister } = useOpenRegister(tenantId);
  const [variantPickerFor, setVariantPickerFor] = useState<Producto | null>(null);
  // La foto de la ultima tarjeta tocada: de ahi despega el vuelo al carrito,
  // tambien despues de elegir variante o capturar «¿Cuánto?». `null` = sin vuelo.
  const origenVueloRef = useRef<HTMLElement | null>(null);
  // Producto por medida (kg, l, m…) esperando que el cajero diga cuánto.
  const [pidiendoCantidad, setPidiendoCantidad] = useState<{
    product: Producto;
    variant: VarianteProducto | null;
  } | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  // Vista guardada en localStorage. Con `useSyncExternalStore` el servidor y la
  // hidratacion pintan "grouped" y el valor guardado entra justo despues: leerlo
  // en el estado inicial hacia que el servidor y el navegador no coincidieran
  // (error de hidratacion en los botones Agrupada/Desglosada).
  const viewMode = useSyncExternalStore(suscribirVistaPos, leerVistaPosConRespaldo, () => "grouped" as PosViewMode);

  // Cuadrícula/lista y tamaño (preferencia de este navegador).
  const [vistaCatalogo, cambiarVistaCatalogo] = useVistaCatalogo();

  const handleViewModeChange = useCallback((mode: PosViewMode) => {
    guardarVistaPos(mode);
  }, []);

  const [selectedPriceList, setSelectedPriceList] =
    useState<string>(SIN_LISTA);
  const [selectedCustomer, setSelectedCustomer] = useState<string>("none");
  const [selectedPayment, setSelectedPayment] = useState<string>("");
  const [montoRecibido, setMontoRecibido] = useState<string>("");
  // Cobro dividido y tipo de tarjeta (migracion 161). Un solo metodo sigue siendo
  // el flujo de siempre; con "Tarjeta" se elige debito o credito.
  const [tarjetaTipo, setTarjetaTipo] = useState<TipoTarjeta | null>(null);
  const [dividido, setDividido] = useState(false);
  const [lineasPago, setLineasPago] = useState<PagoLinea[]>([]);
  const reiniciarPago = useCallback(() => {
    setSelectedPayment("");
    setMontoRecibido("");
    setTarjetaTipo(null);
    setDividido(false);
    setLineasPago([]);
  }, []);
  const [processingSale, setProcessingSale] = useState(false);
  // Sube con cada venta cobrada: reinicia el deslizador "Desliza para cobrar"
  // (tras "Venta completada" se queda en ese estado).
  const [ventasCobradas, setVentasCobradas] = useState(0);
  // Donde cae el foco al abrir la hoja del carrito en el celular. Sin esto, Base
  // UI enfocaba el buscador de clientes y se abria el teclado: la hoja se abre
  // desde codigo (la barra del carrito), no con un `Sheet.Trigger`, y no sabe
  // que fue con el dedo. Casi todo se vende a "Cliente general".
  const tituloCarritoRef = useRef<HTMLHeadingElement>(null);
  const [showNewCustomerDialog, setShowNewCustomerDialog] = useState(false);
  const [saleReceipt, setSaleReceipt] = useState<SaleReceipt | null>(null);
  // Cobro con terminal: el ticket se arma al INICIAR el cobro (es lo que se
  // mando a cobrar) y se muestra cuando Mercado Pago confirma el pago.
  const reciboTerminalRef = useRef<SaleReceipt | null>(null);
  const [reciboTerminal, setReciboTerminal] = useState<SaleReceipt | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  // Ventana de cobro (metodo de pago, dividido, efectivo y confirmacion).
  const [cobroAbierto, setCobroAbierto] = useState(false);
  // «Guardar pedido» abre su propio diálogo FUERA del cobro (no se apilan). Mientras está abierto, el cobro se
  // oculta sin cerrarse: «Volver» devuelve el método de pago tal como estaba.
  const [pedidoAbierto, setPedidoAbierto] = useState(false);
  // Cambia en cada apertura: el formulario del pedido arranca con el cliente del carrito.
  const [aperturaPedido, setAperturaPedido] = useState(0);

  // Tarjeta de lealtad de la venta (migracion 115). Sin programa activo todo
  // es null y el cobro sigue el camino de siempre.
  const lealtad = usePosLealtad(tenantId);
  // Tarjeta de Armada del carrito que se guarda con un pedido (migración 168). Solo plan especial:
  // en otros negocios la lealtad del pedido no existe y el pedido se guarda como siempre.
  const contextoLealtadPedido: ContextoLealtadPedido | null =
    lealtad.dinamicas && lealtad.tarjeta
      ? {
          tarjetaId: lealtad.tarjeta.id,
          canjear: lealtad.canjear,
          canjearPuntos: lealtad.canjearPuntos,
          prestada: lealtad.prestada,
          usarCupon: lealtad.usarCupon,
        }
      : null;

  // Corregir una venta ya cobrada (migracion 137): el detalle de la venta deja
  // la correccion pendiente y aqui se carga en el carrito, con su cliente, su
  // forma de pago, su lista y su IVA. Precios del catalogo de HOY (el servidor
  // los recalcula igual); lo que ya no esta en el catalogo se avisa.
  const tc = useTranslations("pos.correct");
  const cargarCorreccion = useCallback(
    (venta: VentaGuardada) => {
      clearCart();
      lealtad.soltar();
      const lista = venta.lista_precio_id
        ? priceLists.find((l) => l.id === venta.lista_precio_id) ?? null
        : null;
      const mapa = lista ? construirMapaLista(lista.renglones) : null;
      const omitidos: string[] = [];
      for (const r of venta.renglones) {
        const product = products.find((p) => p.id === r.producto_id);
        const variant = r.variante_id
          ? (variantsByProduct[r.producto_id] ?? []).find((v) => v.id === r.variante_id) ?? null
          : null;
        if (!product || (r.variante_id && !variant)) {
          omitidos.push(r.nombre);
          continue;
        }
        const precioBase = variant ? variantPrice(variant, product) : product.precio_venta;
        addItem({
          productId: product.id,
          varianteId: variant?.id ?? null,
          varianteLabel: variant ? variantLabel(variant) : null,
          nombre: product.nombre,
          cantidad: Number(r.cantidad),
          precioUnitario: precioConLista(precioBase, mapa, product.id, variant?.id ?? null),
          descuento: Number(r.descuento) || 0,
          unidad_medida: unidadDeVenta(product, variant),
        });
      }
      setSelectedPriceList(lista ? lista.id : SIN_LISTA);
      setSelectedCustomer(
        venta.cliente_id && customers.some((c) => c.id === venta.cliente_id) ? venta.cliente_id : "none"
      );
      reiniciarPago();
      if (venta.pago_mixto && (venta.pagos?.length ?? 0) > 1) {
        // Venta dividida: se restauran sus tramos (el efectivo, con lo que entrego el cliente).
        setDividido(true);
        setLineasPago(
          (venta.pagos ?? [])
            .filter((p) => p.metodo_pago !== "TARJETA_TERMINAL")
            .map((p) => {
              const tipo = p.tarjeta_tipo ?? null;
              const metodo = p.metodo_pago as PagoLinea["metodo"];
              return {
                id: idLinea(metodo, tipo),
                metodo,
                tarjetaTipo: tipo,
                monto: String(
                  metodo === "EFECTIVO" && p.monto_recibido != null ? p.monto_recibido : p.monto
                ),
                referencia: p.referencia ?? undefined,
              };
            })
        );
      } else {
        setSelectedPayment(venta.metodo_pago === "TARJETA_TERMINAL" ? "" : venta.metodo_pago);
        setTarjetaTipo(venta.pagos?.[0]?.tarjeta_tipo ?? null);
      }
      setIncludeIva(Number(venta.impuesto ?? 0) > 0);
      if (omitidos.length > 0) {
        toast.warning(tc("missing", { productos: omitidos.join(", ") }), { duration: 10000 });
      } else {
        toast.info(tc("loaded", { numero: numeroOperacion(venta.id) ?? "" }));
      }
    },
    [clearCart, lealtad, priceLists, products, variantsByProduct, addItem, customers, setIncludeIva, tc, reiniciarPago]
  );
  const { correccion, terminar: terminarCorreccion } = useCorreccionVenta(
    usuarioContexto || null,
    !loadingProducts && carritoRestaurado,
    cargarCorreccion
  );
  const salirDeCorreccion = useCallback(() => {
    terminarCorreccion();
    clearCart();
    setSelectedCustomer("none");
    setSelectedPayment("");
    setSelectedPriceList(SIN_LISTA);
    setMontoRecibido("");
  }, [terminarCorreccion, clearCart]);

  // Editar los productos de un pedido (Pedidos → «Editar productos»): el carrito recibe sus renglones y
  // se guarda con editar_pedido. NO se cobra aquí: el pago se marca desde Pedidos. Los precios son los del
  // catálogo (la base los recalcula al guardar), así que aquí solo se muestran los del catálogo de hoy.
  const tEdicion = useTranslations("pos.pedido.edit");
  const cargarEdicion = useCallback(
    (pedido: Pedido) => {
      clearCart();
      lealtad.soltar();
      setIncludeIva(false);
      // Editar no vende ni descuenta stock: se cargan TODOS los renglones del pedido. El catálogo del POS
      // solo trae lo que tiene existencias en la sucursal; un producto sin existencias (o archivado) se
      // carga con los datos del propio pedido, y al guardar el servidor dice si ya no se puede.
      const sinCatalogo: string[] = [];
      for (const r of pedido.pedido_items) {
        if (!r.producto_id) {
          sinCatalogo.push(r.nombre);
          continue;
        }
        const product = products.find((p) => p.id === r.producto_id) ?? null;
        if (product) {
          const variant = r.variante_id
            ? (variantsByProduct[product.id] ?? []).find((v) => v.id === r.variante_id) ?? null
            : null;
          if (!r.variante_id || variant) {
            addItem({
              productId: product.id,
              varianteId: variant?.id ?? null,
              varianteLabel: variant ? variantLabel(variant) : null,
              nombre: product.nombre,
              cantidad: Number(r.cantidad),
              precioUnitario: variant ? variantPrice(variant, product) : product.precio_venta,
              // El descuento de TODO el ticket vuelve aparte (abajo); aquí solo el propio del producto.
              descuento: Number(r.descuento ?? 0) - Number(r.descuento_ticket ?? 0),
              descuentoItem: descuentoItemDePropio(
                Number(r.descuento ?? 0) - Number(r.descuento_ticket ?? 0),
                Number(r.precio_unitario) * Number(r.cantidad)
              ),
              unidad_medida: unidadDeVenta(product, variant),
            });
            continue;
          }
        }
        sinCatalogo.push(r.nombre);
        addItem({
          productId: r.producto_id,
          varianteId: r.variante_id,
          varianteLabel: r.variante ?? null,
          nombre: r.nombre,
          cantidad: Number(r.cantidad),
          precioUnitario: Number(r.precio_unitario),
          descuento: Number(r.descuento ?? 0) - Number(r.descuento_ticket ?? 0),
          descuentoItem: descuentoItemDePropio(
            Number(r.descuento ?? 0) - Number(r.descuento_ticket ?? 0),
            Number(r.precio_unitario) * Number(r.cantidad)
          ),
          unidad_medida: unidadDePedido(r.unidad),
        });
      }
      // La tarjeta de Armada del pedido vuelve con sus marcas (canjear, puntos, prestada, cupón).
      const contextoTarjeta = contextoDePedido(pedido);
      if (contextoTarjeta) void lealtad.adjuntarPedido(contextoTarjeta);
      // El descuento de TODO el ticket vuelve como intención (10 %), así que se reparte igual que al guardar.
      setDescuentoTicket(descuentoTicketDePedido(pedido));
      if (sinCatalogo.length > 0) {
        toast.warning(tEdicion("missing", { productos: sinCatalogo.join(", ") }), { duration: 12000 });
      }
    },
    [clearCart, lealtad, products, variantsByProduct, addItem, setIncludeIva, setDescuentoTicket, tEdicion]
  );
  const { edicion, terminar: terminarEdicion } = useEdicionPedido(
    usuarioContexto || null,
    !loadingProducts && carritoRestaurado,
    cargarEdicion
  );
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);

  const [plazoCobro, setPlazoCobro] = useState<string | null>(null);
  // Cliente del pedido que no está registrado: se ofrece crearlo con sus datos (el cajero decide).
  const [clienteSinRegistrar, setClienteSinRegistrar] = useState<{ nombre: string; telefono: string } | null>(null);
  const [nuevoClienteVersion, setNuevoClienteVersion] = useState(0);
  // Cobrar un pedido (Pedidos → «Marcar pagado»): su carrito llega aquí y se cobra con `cobrar_pedido_pos`.
  // Reutiliza la carga de «Editar productos» (renglones, IVA apagado) y añade el cliente por teléfono.
  const tCobro = useTranslations("pos.pedido.charge");
  const cargarCobroPedido = useCallback(
    (pedido: Pedido) => {
      cargarEdicion(pedido);
      reiniciarPago();
      const coincide = clienteDelPedido(pedido, customers);
      setSelectedCustomer(coincide ?? "none");
      setClienteSinRegistrar(
        !coincide && pedido.cliente_telefono
          ? { nombre: pedido.cliente_nombre, telefono: pedido.cliente_telefono }
          : null
      );
      // Lo que eligió el cliente en el catálogo: el cajero puede cambiarlo.
      const inicial = cobroInicialDelPedido(pedido, {
        permiteCredito: modulos.permite_credito_fiado,
        plazos: pagosDiferidos,
      });
      if (inicial.dividido) {
        setDividido(true);
        setLineasPago(
          inicial.dividido.map((l) => ({ id: idLinea(l.metodo, null), metodo: l.metodo, tarjetaTipo: null, monto: l.monto }))
        );
      } else if (inicial.metodo) {
        setSelectedPayment(inicial.metodo);
      }
      setPlazoCobro(inicial.plazoId);
    },
    [cargarEdicion, reiniciarPago, customers, modulos.permite_credito_fiado, pagosDiferidos]
  );
  const { cobro: cobroPedido, terminar: terminarCobro } = useCobroPedido(
    usuarioContexto || null,
    !loadingProducts && carritoRestaurado,
    cargarCobroPedido
  );
  const salirDeCobroPedido = () => {
    terminarCobro();
    setPlazoCobro(null);
    setClienteSinRegistrar(null);
    clearCart();
    setSelectedCustomer("none");
    setSelectedPayment("");
    setMontoRecibido("");
  };
  // El plazo solo se pide cuando el cobro incluye crédito/fiado y el negocio configuró plazos.
  const mostrarPlazo =
    Boolean(cobroPedido) &&
    pagosDiferidos.length > 0 &&
    (dividido ? lineasPago.some((l) => l.metodo === "CREDITO") : selectedPayment === "CREDITO");
  const salirDeEdicion = useCallback(() => {
    terminarEdicion();
    clearCart();
  }, [terminarEdicion, clearCart]);
  const guardarEdicionPedido = async (): Promise<void> => {
    if (!edicion || guardandoEdicion) return;
    if (items.length === 0) {
      toast.error(t("pos.emptyCart"));
      return;
    }
    setGuardandoEdicion(true);
    try {
      await editarPedido(
        edicion.pedidoId,
        items.map((i) => ({
          producto_id: i.productId,
          variante_id: i.varianteId,
          cantidad: i.cantidad,
          descuento: i.descuento,
          descuento_ticket: i.descuentoTicket ?? 0,
        })),
        lealtadParaRpc(contextoLealtadPedido),
        descuentoTicket
      );
      toast.success(tEdicion("saved", { folio: edicion.folio }));
      terminarEdicion();
      clearCart();
      router.push("/orders");
    } catch (error) {
      const texto = (error as { message?: string } | null)?.message ?? "";
      toast.error(t(`pos.pedido.errors.${codigoDeErrorPedido(texto)}`));
    } finally {
      setGuardandoEdicion(false);
    }
  };
  // Con una edición en curso, «Cobrar» guarda los cambios del pedido en vez de abrir el cobro.
  const abrirCobroOGuardar = () => {
    if (edicion) void guardarEdicionPedido();
    else setCobroAbierto(true);
  };
  const etiquetaCobroEdicion = edicion
    ? guardandoEdicion
      ? tEdicion("saving")
      : tEdicion("save")
    : undefined;

  const conTerminal = selectedPayment === "TARJETA_TERMINAL";
  // El premio en los renglones, SOLO para mostrar el total que cobrara el
  // servidor (mismo algoritmo que `complete_sale_lealtad`). Al servidor se le
  // mandan los renglones sin premio y lo calcula el.
  const premioCalculado =
    lealtad.programa && lealtad.tarjeta
      ? aplicarPremio(items, {
          tipo: lealtad.programa.premio_tipo,
          productoId: lealtad.programa.premio_producto_id,
          varianteId: lealtad.programa.premio_variante_id,
          valor: lealtad.programa.premio_valor,
        })
      : null;
  // Corrigiendo una venta (137) no hay lealtad: la venta corregida no sella.
  const canjearPremio =
    lealtad.canjear &&
    !conTerminal &&
    !correccion &&
    premioCalculado !== null &&
    !premioCalculado.faltaProducto;
  const itemsCobro = canjearPremio && premioCalculado ? premioCalculado.items : items;
  // Plan Armada: descuento de nivel y canje de puntos, sobre lo que queda despues del premio.
  // Mismo orden que `complete_sale_dinamicas` (migracion 153): manual -> premio -> nivel -> puntos.
  // El servidor los vuelve a calcular; aqui solo se muestra el total que va a cobrar.
  const dinamicaCobro = (() => {
    const d = lealtad.dinamicas;
    if (!d || !lealtad.tarjeta || conTerminal || correccion) return null;
    const base = calculateSaleTotals(itemsCobro, includeIva);
    const premioSellos = canjearPremio && premioCalculado ? premioCalculado.monto : 0;
    const r = calcularDescuentos({
      subtotal: base.subtotal,
      descuentoManual: Math.round((base.descuento - premioSellos) * 100) / 100,
      premioSellos,
      // Con cupon de regreso no aplica el nivel (el cupon lo reemplaza).
      nivel: lealtad.usarCupon || !d.nivel
        ? null
        : { nombre: d.nivel.nombre, descuento_pct: d.nivel.descuento_pct, gasto_minimo: d.nivel.gasto_minimo },
      tarjeta: { permite_niveles: d.permite_niveles, permite_cashback: d.permite_cashback, regla_vip: d.regla_vip },
      config: {
        niveles_activos: d.niveles_activos,
        cashback_activo: d.cashback_activo,
        cashback_pct: d.cashback_pct,
        puntos_por_peso: d.puntos_por_peso,
        puntos_para_un_peso: d.puntos_para_un_peso,
      },
      puntosDisponibles: d.puntos,
      // Con tarjeta compartida o cupon no se canjean puntos.
      puntosACanjear: lealtad.prestada || lealtad.usarCupon ? 0 : lealtad.canjearPuntos,
    });
    const cupon = lealtad.usarCupon
      ? Math.round((Math.max(base.subtotal - base.descuento, 0) * d.reactivacion_pct) / 100 * 100) / 100
      : 0;
    return { ...r, cupon, aplicado: Math.round((r.nivelMonto + r.canjeMonto + cupon) * 100) / 100 };
  })();
  const aplicadoDinamicas = dinamicaCobro?.aplicado ?? 0;
  const itemsCobroFinal =
    aplicadoDinamicas > 0
      ? aplicarPremio(itemsCobro, { tipo: "monto", productoId: null, varianteId: null, valor: aplicadoDinamicas }).items
      : itemsCobro;
  const totalsCobro =
    canjearPremio || aplicadoDinamicas > 0 ? calculateSaleTotals(itemsCobroFinal, includeIva) : totals;
  const premioLealtad =
    (canjearPremio && premioCalculado && lealtad.programa) || aplicadoDinamicas > 0
      ? {
          etiqueta:
            canjearPremio && lealtad.programa
              ? `${t("pos.lealtad.premio")}: ${lealtad.programa.premio_descripcion}`
              : t("pos.lealtad.descuento"),
          monto: (canjearPremio && premioCalculado ? premioCalculado.monto : 0) + aplicadoDinamicas,
        }
      : null;

  // Elegir cliente adjunta su tarjeta (si tiene) y suelta la del anterior.
  const seleccionarCliente = useCallback(
    (id: string) => {
      setSelectedCustomer(id);
      void lealtad.adjuntarPorCliente(id === "none" ? null : id);
    },
    [lealtad]
  );

  // Precios de la lista elegida, indexados. `null` = sin lista, y entonces
  // todo el POS se comporta exactamente como antes.
  const mapaLista = useMemo(() => {
    if (selectedPriceList === SIN_LISTA) return null;
    const lista = priceLists.find((l) => l.id === selectedPriceList);
    // Si la lista desaparecio (la desactivaron mientras el POS estaba
    // abierto), se cae a precios normales en vez de cobrar a ciegas.
    if (!lista) return null;
    return construirMapaLista(lista.renglones);
  }, [priceLists, selectedPriceList]);

  // Precio final de una linea: base (variante o producto) y encima la lista.
  const precioDeLinea = useCallback(
    (product: Producto, variant: VarianteProducto | null) =>
      precioConLista(
        variant ? variantPrice(variant, product) : product.precio_venta,
        mapaLista,
        product.id,
        variant?.id ?? null
      ),
    [mapaLista]
  );

  // Agrega ya resuelta la variante (o `null` para la venta general).
  // Por medida (kg, l, m…) primero se pregunta la cantidad: antes siempre
  // entraba 1 y no habia forma de cobrar 0.750 kg.
  const addResolved = useCallback(
    (product: Producto, variant: VarianteProducto | null, cantidad?: number) => {
      // De donde despega la animacion al carrito: la foto de la tarjeta tocada.
      // Se consume aqui; si este toque abre «¿Cuánto?», la conserva el ref.
      const origen = origenVueloRef.current;
      // Al volver al POS se pinta el catalogo de la cache mientras llegan los
      // precios frescos (menos de un segundo). En ese rato no se agrega nada:
      // la linea guardaria el precio viejo y el ticket no cuadraria con lo
      // que cobra el servidor. Tampoco antes de restaurar el carrito guardado
      // de la pestaña: la restauracion reemplazaria lo agregado.
      if (loadingProducts || !carritoRestaurado) {
        toast.info(t("pos.msg.updatingPricesTryAgain"));
        return;
      }
      // La unidad de la variante si tiene la suya (migracion 104).
      if (cantidad === undefined && esFraccionable(unidadDeVenta(product, variant))) {
        setPidiendoCantidad({ product, variant });
        return;
      }
      origenVueloRef.current = null;
      // El precio base primero (la variante tiene el suyo; 0 = "usa el del
      // producto") y encima, si hay lista, el de la lista. Este es el mismo
      // orden que sigue el servidor en `_crear_venta_desde_items`: si aqui se
      // invirtiera, el ticket no cuadraria con lo cobrado.
      const precioBase = variant
        ? variantPrice(variant, product)
        : product.precio_venta;

      addItem({
        productId: product.id,
        varianteId: variant?.id ?? null,
        varianteLabel: variant ? variantLabel(variant) : null,
        nombre: product.nombre,
        cantidad: cantidad ?? 1,
        precioUnitario: precioConLista(
          precioBase,
          mapaLista,
          product.id,
          variant?.id ?? null
        ),
        unidad_medida: unidadDeVenta(product, variant),
      });
      animarAlCarrito(origen, cartLineKey(product.id, variant?.id ?? null));
    },
    [addItem, mapaLista, loadingProducts, carritoRestaurado, t]
  );

  // Conteo para el distintivo de la cuadrícula. Se deriva de la MISMA fuente
  // que decide si se abre el diálogo, unas líneas más abajo: si salieran de
  // sitios distintos, la insignia podría prometer variantes que el diálogo no
  // ofrece (o al revés).
  const variantCountByProduct = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(variantsByProduct).map(([id, vs]) => [id, vs.length])
      ),
    [variantsByProduct]
  );

  // Con una lista puesta, la cuadricula muestra SOLO sus productos: es lo
  // que se decidio con el usuario. Se aplica antes que la busqueda y la
  // categoria para que los contadores de esos filtros cuenten sobre la lista.
  const productosDeLista = useMemo(
    () => filtrarCatalogoPorLista(products, variantsByProduct, mapaLista),
    [products, variantsByProduct, mapaLista]
  );

  // Ids visibles con la lista puesta. El codigo de barras busca sobre TODO el
  // catalogo, asi que sin esto un escaneo colaria por la puerta de atras un
  // producto que la cuadricula esta ocultando, y se cobraria a precio base
  // dentro de un ticket de lista.
  const idsDeLista = useMemo(
    () => (mapaLista ? new Set(productosDeLista.map((p) => p.id)) : null),
    [mapaLista, productosDeLista]
  );

  const nombreListaElegida = useMemo(
    () => priceLists.find((l) => l.id === selectedPriceList)?.nombre ?? "",
    [priceLists, selectedPriceList]
  );

  // Mantener el dedo sobre una tarjeta (táctil): ventana con foto, precio,
  // existencias y botones Compartir / Editar / Agregar.
  const [acciones, setAcciones] = useState<DatosProductoAcciones | null>(null);
  const abrirAcciones = useCallback(
    (product: Producto, variant: VarianteProducto | null) => {
      const precioDeFila = (p: Producto, v: VarianteProducto | null) =>
        precioConLista(v ? variantPrice(v, p) : p.precio_venta, mapaLista, p.id, v?.id ?? null);
      if (variant) {
        const stock = Number(variant.stock_actual);
        const servicio = Boolean(product.es_servicio);
        const estado = servicio ? "servicio" : stock <= 0 ? "agotado" : stock <= product.stock_minimo ? "bajo" : "ok";
        setAcciones({ product, variant, precio: precioDeFila(product, variant), stock, estado });
        return;
      }
      const variantesDe = variantsByProduct?.[product.id] ?? [];
      if (variantesDe.length > 0) {
        const precio = Math.min(...variantesDe.map((v) => precioDeFila(product, v)));
        const stock = variantesDe.reduce((n, v) => n + Number(v.stock_actual), 0);
        const estado = resumenConVariantes(product, variantesDe).estado;
        setAcciones({ product, variant: null, precio, stock, estado });
        return;
      }
      setAcciones({
        product,
        variant: null,
        precio: precioDeFila(product, null),
        stock: Number(product.stock_actual),
        estado: stockStatus(product),
      });
    },
    [mapaLista, variantsByProduct]
  );

  // Editar: solo con el módulo Productos habilitado para quien usa el POS.
  const puedeEditarDesdePos = can("inventory.manage") && puedeVerRuta("/products", role, can);
  const editarDesdeAcciones = useCallback(() => {
    if (!acciones) return;
    const id = acciones.product.id;
    setAcciones(null);
    router.push(`/products?editar=${id}`);
  }, [acciones, router]);

  const handleAddProduct = useCallback(
    (product: Producto, origen?: HTMLElement | null) => {
      // Si abre las variantes, el vuelo sale de esta tarjeta al elegir una.
      origenVueloRef.current = origen ?? null;
      if (idsDeLista && !idsDeLista.has(product.id)) {
        toast.error(
          t("pos.msg.notInListSwitch", { nombre: product.nombre, lista: nombreListaElegida })
        );
        return;
      }

      const variants = variantsByProduct[product.id] ?? [];

      // Solo se pregunta si el producto TIENE variantes creadas. Uno marcado
      // como "permite variantes" pero sin ninguna (caso real: "Cafe") se vende
      // directo — obligar a elegir lo dejaría invendible.
      if (variants.length > 0) {
        setVariantPickerFor(product);
        return;
      }

      // Un servicio se cobra sin existencias: no hay nada que se acabe.
      if (!product.es_servicio && product.stock_actual <= 0) {
        toast.error(t("pos.msg.noStock"));
        return;
      }
      addResolved(product, null);
    },
    [variantsByProduct, addResolved, idsDeLista, nombreListaElegida, t]
  );

  // Agregar desde la ventana: lo mismo que tocar la tarjeta.
  const agregarDesdeAcciones = useCallback(() => {
    if (!acciones) return;
    const { product, variant } = acciones;
    setAcciones(null);
    if (variant) {
      if (idsDeLista && !idsDeLista.has(product.id)) {
        toast.error(t("pos.msg.notInListSwitch", { nombre: product.nombre, lista: nombreListaElegida }));
        return;
      }
      addResolved(product, variant);
      return;
    }
    handleAddProduct(product);
  }, [acciones, idsDeLista, nombreListaElegida, t, addResolved, handleAddProduct]);


  // Adjunta la tarjeta de lealtad leida (ya normalizada) y asigna su cliente a
  // la venta. Lo usan el buscador/escaner de productos y el boton del QR.
  const adjuntarTarjetaEscaneada = useCallback(
    (codigoTarjeta: string) => {
      const meta = lealtad.programa?.sellos_meta ?? 0;
      void lealtad.adjuntarPorCodigo(codigoTarjeta).then((tarjeta) => {
        if (!tarjeta) {
          toast.error(t("pos.msg.cardNotFromBusiness"));
          return;
        }
        setSelectedCustomer(tarjeta.cliente_id);
        toast.success(t("pos.msg.cardAttached", { nombre: tarjeta.cliente?.nombre ?? t("pos.msg.customerFallback"), sellos: tarjeta.sellos, meta }));
      });
    },
    [lealtad, t]
  );

  // Boton QR del POS: solo acepta tarjetas. Un codigo de producto suena mal y
  // la camara sigue abierta; una tarjeta la cierra.
  const leerTarjetaCamara = useCallback(
    (codigo: string): ResultadoEscaneo => {
      const codigoTarjeta = codigoDesdeEscaneo(codigo);
      if (!codigoTarjeta) return { tipo: "error", mensaje: t("pos.msg.notALoyaltyCard") };
      adjuntarTarjetaEscaneada(codigoTarjeta);
      return { tipo: "salir", mensaje: t("pos.msg.loyaltyCardRead") };
    },
    [adjuntarTarjetaEscaneada, t]
  );

  // Un codigo leido, venga del lector fisico (Enter en el buscador) o de la
  // camara. Mismas reglas que tocar el producto en la cuadricula, pero
  // respondiendo en vez de avisar: la camara en modo continuo necesita saber
  // si sonar bien, sonar mal o cerrarse para dejar paso a otra ventana.
  const agregarPorCodigo = useCallback(
    (codigo: string): ResultadoEscaneo => {
      // Un codigo no tiene tarjeta de origen: sin vuelo, solo el aterrizaje.
      origenVueloRef.current = null;
      // Mismo candado que `addResolved`: con el catalogo de la cache aun sin
      // confirmar no se agrega (el aviso sale en el escaner, no un toast).
      if (loadingProducts || !carritoRestaurado) {
        return { tipo: "error", mensaje: t("pos.msg.updatingPricesScanAgain") };
      }
      // Tarjeta de lealtad: su QR (la URL /tarjeta/...) o su codigo tecleado. Un
      // codigo de producto gana si coincide con uno del catalogo.
      const codigoTarjeta = lealtad.programa ? codigoDesdeEscaneo(codigo) : null;
      if (
        codigoTarjeta &&
        (/\/tarjeta\//i.test(codigo) || !resolverCodigo(codigo, products, variantsByProduct))
      ) {
        adjuntarTarjetaEscaneada(codigoTarjeta);
        return { tipo: "ok", mensaje: t("pos.msg.loyaltyCardRead") };
      }
      const encontrado = resolverCodigo(codigo, products, variantsByProduct);
      if (!encontrado) {
        return { tipo: "error", mensaje: t("pos.msg.codeNotFound", { codigo: codigo.trim() }) };
      }
      const { product, variant } = encontrado;
      if (idsDeLista && !idsDeLista.has(product.id)) {
        return { tipo: "error", mensaje: t("pos.msg.notInPriceList", { nombre: product.nombre, lista: nombreListaElegida }) };
      }
      const etiqueta = variant ? `${product.nombre} ${variantLabel(variant)}` : product.nombre;

      // El codigo del producto, que tiene tallas: hay que elegir cual.
      if (!variant && (variantsByProduct[product.id]?.length ?? 0) > 0) {
        setVariantPickerFor(product);
        return { tipo: "salir", mensaje: t("pos.msg.chooseVariant", { nombre: product.nombre }) };
      }
      const stock = variant ? variant.stock_actual : product.stock_actual;
      if (!product.es_servicio && stock <= 0) {
        return { tipo: "error", mensaje: t("pos.msg.itemNoStock", { etiqueta }) };
      }
      // Por medida (kg, l...) se pregunta la cantidad en su propia ventana.
      if (esFraccionable(unidadDeVenta(product, variant))) {
        addResolved(product, variant);
        return { tipo: "salir", mensaje: t("pos.msg.enterQuantity", { etiqueta }) };
      }
      addResolved(product, variant);
      return { tipo: "ok", mensaje: t("pos.msg.itemAdded", { etiqueta }) };
    },
    [products, variantsByProduct, idsDeLista, nombreListaElegida, addResolved, loadingProducts, carritoRestaurado, lealtad, adjuntarTarjetaEscaneada, t]
  );

  // "Agregar articulo" se quito: Enter en el buscador (y el lector de codigos,
  // que manda Enter solo) hace lo mismo via `handleKeyDown`.
  const { search, setSearch, handleKeyDown } = useBarcodeScanner(agregarPorCodigo);

  // Cambiar de local vacia la venta en curso: esos productos quiza no existen
  // en el otro, y la venta se rechazaria al cobrar por falta de stock.
  const cambiarSucursal = useCallback(
    (id: string) => {
      if (id === sucursalMostrador) return;
      if (itemCount > 0) {
        clearCart();
        toast.info(t("pos.msg.cartClearedBranch"));
      }
      setSeleccionada(id);
    },
    [sucursalMostrador, itemCount, clearCart, setSeleccionada, t]
  );

  // Si no abre caja en el local elegido: vuelve a la que ya tiene abierta, o al
  // panel si no tiene ninguna.
  const cancelarAperturaDueno = useCallback(() => {
    if (hasOpenRegister && seleccionada) {
      setSeleccionada(null);
      return;
    }
    router.push(salidaDelPos);
  }, [hasOpenRegister, seleccionada, setSeleccionada, router, salidaDelPos]);

  const finalizeSale = useCallback(() => {
    clearCart();
    setSelectedCustomer("none");
    lealtad.soltar();
    reiniciarPago();
    // La lista se suelta al cobrar, por decision del usuario: dejarla puesta
    // haria que el SIGUIENTE cliente, uno normal, se llevara el precio de
    // mayoreo sin que nadie se diera cuenta.
    setSelectedPriceList(SIN_LISTA);
    setMobileCartOpen(false);
    setCobroAbierto(false);
    // Cobrar solo cambia existencias: no se recargan clientes, listas ni
    // favoritos (ver `refetchStock`).
    void refetchStock();
  }, [clearCart, refetchStock, lealtad, reiniciarPago]);

  const {
    mpReady,
    terminalOrder,
    terminalStatus,
    cancellingTerminal,
    startTerminalSale,
    handleCancelTerminal,
    closeTerminalDialog,
  } = useCashDrawer({
    tenantId,
    tenantReady: !tenantLoading,
    // Cobro con terminal confirmado: la misma celebracion que el cobro directo,
    // y su ticket (antes no habia ticket de SYMVORA con terminal).
    onSaleCompleted: (ventaId) => {
      celebrarVenta(null);
      const recibo = reciboTerminalRef.current;
      reciboTerminalRef.current = null;
      if (recibo) setReciboTerminal({ ...recibo, reference: ventaId });
      finalizeSale();
    },
    // Ya no hay ventana de confirmar: al iniciar el cobro en la terminal se
    // cierra la hoja del carrito (celular) y queda la ventana de la terminal.
    onTerminalStarted: () => {
      setMobileCartOpen(false);
      setCobroAbierto(false);
    },
  });

  // Pago con terminal confirmado: un momento con «Pago recibido» a la vista y
  // luego se cierra esa ventana y se abre el ticket (con impresora conectada
  // sale solo), igual que tras el cobro directo.
  useEffect(() => {
    if (!reciboTerminal) return;
    const t = window.setTimeout(() => {
      setSaleReceipt(reciboTerminal);
      setReciboTerminal(null);
      void closeTerminalDialog();
    }, 900);
    return () => window.clearTimeout(t);
  }, [reciboTerminal, closeTerminalDialog]);

  // «Tarjeta» (manual) solo con una terminal con que cobrar: Mercado Pago Point
  // lista o una terminal externa declarada en Configuración → Métodos de pago.
  const tarjetaLista = tarjetaManualDisponible({ mpReady, terminalExterna, esDemo });

  // Lo que ya va en el carrito, para marcarlo sobre cada tarjeta ("×2").
  const enCarrito = useMemo(() => {
    const porProducto: Record<string, number> = {};
    const porVariante: Record<string, number> = {};
    for (const item of items) {
      porProducto[item.productId] = (porProducto[item.productId] ?? 0) + item.cantidad;
      if (item.varianteId) {
        porVariante[item.varianteId] = (porVariante[item.varianteId] ?? 0) + item.cantidad;
      }
    }
    return { porProducto, porVariante };
  }, [items]);

  const filteredProducts = useMemo(
    () =>
      productosDeLista.filter((p) => {
        const matchesCategory =
          selectedCategory === "all"
            ? true
            : selectedCategory === "favorites"
            ? productoEnFavoritos(p.id, favoritos, variantesFavoritas, variantsByProduct[p.id])
            : p.categoria === selectedCategory;

        if (!matchesCategory) return false;

        if (!search) return true;

        const term = search.toLowerCase();
        // Coincidencia directa en el producto
        if (
          p.nombre.toLowerCase().includes(term) ||
          p.codigo_barras?.toLowerCase().includes(term) ||
          p.sku?.toLowerCase().includes(term)
        ) {
          return true;
        }

        // Coincidencia en alguna de sus variantes (talla / color)
        const variants = variantsByProduct[p.id] ?? [];
        return variants.some(
          (v) =>
            v.talla?.toLowerCase().includes(term) ||
            v.color?.toLowerCase().includes(term)
        );
      }),
    [productosDeLista, selectedCategory, search, favoritos, variantesFavoritas, variantsByProduct]
  );

  // Las categorias salen de lo que la lista deja ver, no del catalogo entero:
  // si no, con una lista puesta el desplegable ofreceria categorias que no
  // tienen ni un producto detras.
  const categories = useMemo(
    () =>
      Array.from(
        new Set(productosDeLista.map((p) => p.categoria).filter(Boolean))
      ) as string[],
    [productosDeLista]
  );

  const selectedCustomerObj =
    selectedCustomer === "none"
      ? null
      : customers.find((c) => c.id === selectedCustomer) ?? null;
  const customerName = selectedCustomerObj?.nombre ?? null;
  const guardarPedidoPos = (
    <GuardarPedidoBoton
      items={items}
      onAbrir={() => {
        setAperturaPedido((n) => n + 1);
        setPedidoAbierto(true);
      }}
    />
  );

  const isEfectivo = selectedPayment === "EFECTIVO";
  const montoRecibidoNum = montoRecibido === "" ? null : Number(montoRecibido);
  const cambio =
    isEfectivo && montoRecibidoNum != null && !Number.isNaN(montoRecibidoNum)
      ? Math.round((montoRecibidoNum - totalsCobro.total) * 100) / 100
      : null;
  const montoRecibidoInsuficiente =
    !dividido &&
    isEfectivo &&
    items.length > 0 &&
    (montoRecibidoNum == null || Number.isNaN(montoRecibidoNum) || montoRecibidoNum < totalsCobro.total);

  // Cobro dividido: solo cuentan las lineas con monto escrito.
  const hayClienteCobro = selectedCustomer !== "none";
  const lineasEfectivas = useMemo(
    () => lineasPago.filter((l) => l.monto.trim() !== ""),
    [lineasPago]
  );
  const resumenDividido = useMemo(
    () => resumenPagos(totalsCobro.total, lineasEfectivas, { hayCliente: hayClienteCobro }),
    [totalsCobro.total, lineasEfectivas, hayClienteCobro]
  );
  const tarjetaSinTipo = !dividido && selectedPayment === "TARJETA" && tarjetaTipo === null;
  const pagosDivididosProps: PagosDivididosProps = {
    // La terminal de Mercado Pago es exclusiva; en una correccion sin terminal si se divide.
    disponible: selectedPayment !== "TARJETA_TERMINAL",
    activo: dividido,
    onActivar: (activo) => {
      setDividido(activo);
      if (activo) {
        setSelectedPayment("");
        setMontoRecibido("");
        setTarjetaTipo(null);
      } else {
        setLineasPago([]);
      }
    },
    lineas: lineasPago,
    onLineas: setLineasPago,
    resumen: resumenDividido,
    permiteCredito: Boolean(modulos.permite_credito_fiado),
    hayCliente: hayClienteCobro,
    total: totalsCobro.total,
    tarjetaTipo,
    onTarjetaTipo: setTarjetaTipo,
  };

  /**
   * Venta ya registrada que espera a que termine la animacion del slider para
   * limpiar el carrito y abrir el ticket (ver `handleVentaConfirmada`). Solo
   * la llena el cobro directo: el de terminal sigue su propio camino.
   */
  const ventaRegistrada = useRef<{
    receipt: SaleReceipt;
    descuento: { tipo: string; valor: number } | null;
    montoDescuento: number;
    subtotal: number;
    total: number;
  } | null>(null);

  /**
   * Registra la venta. Devuelve una promesa que se RESUELVE si quedo
   * registrada y se RECHAZA si no: el slider de "Desliza para cobrar" muestra
   * "Venta completada" o la sacudida de error segun eso. Los avisos se siguen
   * mostrando aqui.
   */
  const handleCompleteSale = async (): Promise<void> => {
    const fallar = (mensaje: string): never => {
      toast.error(mensaje);
      throw new Error(mensaje);
    };
    if (edicion) fallar(tEdicion("useSaveButton"));
    if (items.length === 0) fallar(t("pos.emptyCart"));
    if (!dividido && !selectedPayment) fallar(t("pos.msg.selectPayment"));
    if (dividido) {
      if (lineasEfectivas.length === 0) fallar(t("pos.msg.selectPayment"));
      if (resumenDividido.error === "credito-sin-cliente") fallar(t("pos.msg.selectCustomerCredit"));
      if (resumenDividido.error) fallar(t("pos.split.short"));
    }
    if (!dividido && selectedPayment === "CREDITO" && selectedCustomer === "none") {
      fallar(t("pos.msg.selectCustomerCredit"));
    }
    if (tarjetaSinTipo) fallar(t("pos.checkout.blocked.cardType"));
    if (isEfectivo && montoRecibidoInsuficiente) {
      fallar(t("pos.msg.amountTooLow"));
    }

    if (correccion && selectedPayment === "TARJETA_TERMINAL") {
      fallar(tc("noTerminal"));
    }
    if (cobroPedido && (selectedPayment === "TARJETA_TERMINAL" || lealtad.tarjeta)) {
      fallar(tCobro(lealtad.tarjeta ? "loyalty" : "noTerminal"));
    }

    if (selectedPayment === "TARJETA_TERMINAL") {
      // El ticket es lo que se manda a cobrar; se abre cuando Mercado Pago
      // confirma el pago (`onSaleCompleted`). Con terminal no hay lealtad.
      reciboTerminalRef.current = {
        items: [...items],
        total: totals.total,
        paymentMethod: selectedPayment,
        customerName,
        customerPhone: selectedCustomerObj?.telefono ?? null,
        reference: null,
        descuentoEtiqueta:
          totals.descuento > 0 ? etiquetaDescuento(descuentoTicket) : null,
      };
      // La hoja del carrito se cierra al iniciar el cobro (`onTerminalStarted`); la
      // celebracion suena cuando la terminal confirma el pago.
      await startTerminalSale(
        selectedCustomer === "none" ? null : selectedCustomer,
        items,
        selectedPriceList === SIN_LISTA ? null : selectedPriceList,
        includeIva
      );
      return;
    }

    const clienteId = selectedCustomer === "none" ? null : selectedCustomer;
    // Se manda el ID de la lista, NUNCA el precio: el servidor lo relee de
    // `precios_lista`. Mandar el precio desde aqui es el bug #5.
    const listaPrecioId =
      selectedPriceList === SIN_LISTA ? null : selectedPriceList;

    setProcessingSale(true);
    try {
      // El retorno del RPC trae la fila completa de `ventas`; su `id` es el
      // numero de operacion que imprime el ticket.
      // Tramos del cobro: dividido, o tarjeta (para guardar debito/credito). Un
      // solo metodo sin tarjeta sigue el camino de siempre (sin `p_pagos`).
      const lineasCobro: PagoLinea[] = dividido
        ? lineasEfectivas
        : selectedPayment === "TARJETA"
          ? lineasDeMetodoUnico(totalsCobro.total, {
              metodo: "TARJETA",
              tarjetaTipo,
              montoRecibido: "",
            })
          : [];
      const pagosCobro = lineasCobro.length > 0 ? pagosParaServidor(totalsCobro.total, lineasCobro) : null;
      const metodoCobro = (
        dividido ? metodoPrincipal(totalsCobro.total, lineasCobro) ?? "EFECTIVO" : selectedPayment
      ) as MetodoPagoDirecto;
      const efectivoDividido = pagosCobro?.find((p) => p.metodo_pago === "EFECTIVO") ?? null;
      const cobro = {
        tenantId,
        userId,
        clienteId,
        metodoPago: metodoCobro,
        items,
        includeIva,
        pagos: pagosCobro,
        montoRecibido: dividido
          ? efectivoDividido?.recibido ?? null
          : isEfectivo
            ? montoRecibidoNum
            : null,
        listaPrecioId,
        // La caja del local que se esta atendiendo. Sin ella, el servidor usaba
        // la caja abierta MAS RECIENTE del usuario: con una abierta en Principal
        // y otra en Norte, una venta de Principal se descontaba (y validaba el
        // stock) en Norte, y fallaba con "Stock insuficiente".
        cajaId: cajaId ?? null,
      };
      // Corrigiendo (137): cancela la original y cobra esta en una transaccion.
      // La clave evita que un reintento tras un corte de red cobre dos veces.
      const venta = (correccion
        ? await corregirVenta({
            ...cobro,
            ventaOriginalId: correccion.ventaId,
            motivo: correccion.motivo,
            idempotencyKey: crypto.randomUUID(),
          })
        : cobroPedido
          ? await cobrarPedidoPos({
              ...cobro,
              pedidoId: cobroPedido.pedidoId,
              plazoId: mostrarPlazo ? plazoCobro : null,
              idempotencyKey: crypto.randomUUID(),
            })
          : await completeSale({
            ...cobro,
            // Con tarjeta: misma venta + sello o canje (`complete_sale_lealtad`).
            // Con terminal no llega aqui (`startTerminalSale`), sin sello.
            tarjetaLealtadId: lealtad.tarjeta?.id ?? null,
            canjearPremio,
            dinamicas: Boolean(lealtad.dinamicas),
            canjearPuntos: lealtad.canjearPuntos,
            prestada: lealtad.prestada,
            usarCupon: lealtad.usarCupon,
          })) as { id?: string; lealtad?: EstadoTarjeta; cancelacion?: RespuestaCancelacion } | null;

      if (cobroPedido) {
        terminarCobro();
        setPlazoCobro(null);
        setClienteSinRegistrar(null);
        toast.success(tCobro("done", { folio: cobroPedido.folio }));
      }

      if (correccion) {
        const numeroOriginal = correccion.numero;
        terminarCorreccion();
        toast.success(tc("done", { numero: numeroOriginal }));
        for (const aviso of avisosCancelacion(venta?.cancelacion ?? {})) {
          if (aviso.codigo === "caja-abierta") continue;
          const mensaje = t(`reports.sale.cancel.after.${aviso.codigo}`, { monto: formatear(aviso.monto ?? 0) });
          if (aviso.tono === "aviso") toast.warning(mensaje, { duration: 12000 });
          else toast.info(mensaje, { duration: 8000 });
        }
      }

      const estadoLealtad = venta?.lealtad ?? null;
      // Con tarjeta, sin canje y sin sello: la venta no llego a la compra
      // minima del programa (el servidor solo sella si total >= minima).
      const compraMinima = Number(lealtad.programa?.compra_minima ?? 0);
      const sinSelloPorMinima = Boolean(
        estadoLealtad &&
          !estadoLealtad.reintento &&
          !estadoLealtad.premio_canjeado &&
          !estadoLealtad.sello_sumado &&
          compraMinima > 0
      );
      const lineaLealtad = estadoLealtad
        ? estadoLealtad.premio_canjeado
          ? `Premio canjeado: ${estadoLealtad.premio_descripcion}`
          : `Sellos: ${estadoLealtad.sellos}/${estadoLealtad.sellos_meta}${
              sinSelloPorMinima ? ` (compra menor a ${formatear(compraMinima)})` : ""
            }`
        : null;
      const descuentoManual = Math.round((totalsCobro.descuento - (premioLealtad?.monto ?? 0)) * 100) / 100;

      ventaRegistrada.current = {
        receipt: {
          items: [...itemsCobro],
          total: totalsCobro.total,
          paymentMethod: metodoCobro,
          customerName,
          customerPhone: selectedCustomerObj?.telefono ?? null,
          montoRecibido: dividido
            ? efectivoDividido?.recibido ?? null
            : isEfectivo
              ? montoRecibidoNum
              : null,
          cambio: dividido ? (efectivoDividido ? resumenDividido.cambio : null) : isEfectivo ? cambio : null,
          pagos: pagosCobro
            ? pagosCobro.map((p) => ({
                metodo: p.metodo_pago,
                tarjetaTipo: p.tarjeta_tipo ?? null,
                monto: p.monto,
                recibido: p.recibido ?? null,
                referencia: p.referencia ?? null,
              }))
            : null,
          reference: venta?.id ?? null,
          descuentoEtiqueta: premioLealtad
            ? descuentoManual > 0
              ? "Descuento y premio"
              : "Premio de lealtad"
            : totalsCobro.descuento > 0
              ? etiquetaDescuento(descuentoTicket)
              : null,
          lealtad: lineaLealtad,
        },
        descuento: descuentoTicket,
        // Solo el descuento MANUAL va a la Bitacora; el premio queda en la tarjeta.
        montoDescuento: descuentoManual,
        subtotal: totalsCobro.subtotal,
        total: totalsCobro.total,
      };
      toast.success(t("pos.msg.saleCompleted", { total: formatear(totalsCobro.total) }));
      if (estadoLealtad?.premio_canjeado) {
        toast.success(t("pos.msg.rewardRedeemed", { premio: estadoLealtad.premio_descripcion }));
      } else if (estadoLealtad?.sello_sumado) {
        toast.success(t("pos.msg.stampAdded", { sellos: estadoLealtad.sellos, meta: estadoLealtad.sellos_meta }));
      } else if (sinSelloPorMinima) {
        toast.info(t("pos.msg.noStampMinimum", { minimo: formatear(compraMinima) }));
      }
    } catch (error) {
      // Un fallo de red aqui deja la venta EN DUDA: la peticion pudo llegar al
      // servidor y confirmarse, y perderse solo la respuesta. Antes daba igual
      // porque la venta se encolaba; sin cola, volver a cobrar a ciegas es
      // duplicar el cargo al cliente. Por eso se distingue del error de
      // validacion, que si es inequivoco (el servidor rechazo y no guardo nada).
      // El error de Supabase no es un `Error` de JS: con `instanceof Error` se
      // perdia su mensaje y solo se veia "Error al procesar la venta".
      const mensaje =
        error instanceof Error
          ? error.message
          : typeof error === "object" && error !== null && "message" in error
            ? String((error as { message: unknown }).message)
            : "";
      const pareceFalloDeRed =
        error instanceof TypeError ||
        /fetch|network|failed to fetch|load failed/i.test(mensaje);

      if (pareceFalloDeRed) {
        toast.error(
          t("pos.msg.saleUncertain"),
          { duration: 12000 }
        );
      } else {
        toast.error(mensaje || t("pos.msg.saleError"));
      }
      throw error;
    } finally {
      setProcessingSale(false);
    }
  };

  /**
   * Terminada la animacion de exito del slider: sonido y destello verde, y un
   * momento despues se cierra el dialogo y se abre el ticket. Si se limpiara
   * al registrar, el dialogo se cerraria antes de verse "Venta completada".
   */
  const handleVentaConfirmada = (origen: DOMRect | null) => {
    const v = ventaRegistrada.current;
    if (!v) return;
    ventaRegistrada.current = null;
    celebrarVenta(origen);

    window.setTimeout(() => {
      setSaleReceipt(v.receipt);
      // Un descuento manual queda en la Bitacora: quien lo dio, cuanto y en
      // que venta. No se espera: que falle la Bitacora no frena el cobro.
      if (v.descuento && v.montoDescuento > 0) {
        const ref = v.receipt.reference;
        void logActivity({
          action: "DESCUENTO",
          entity: "venta",
          entityId: ref ?? undefined,
          entityName: ref ? `Venta #${numeroOperacion(ref) ?? ""}` : "Venta",
          details: {
            tipo: v.descuento.tipo,
            valor: v.descuento.valor,
            monto: v.montoDescuento,
            subtotal: v.subtotal,
            total: v.total,
          },
        });
      }
      clearCart();
      setSelectedCustomer("none");
      lealtad.soltar();
      reiniciarPago();
      setSelectedPriceList(SIN_LISTA);
      setMobileCartOpen(false);
      setCobroAbierto(false);
      setVentasCobradas((n) => n + 1);
      // Cobrar solo cambia existencias (ver `refetchStock`).
      void refetchStock();
    }, 900);
  };

  // Tarjeta de lealtad bajo el selector de cliente (las dos instancias del panel).
  const productoPremio =
    lealtad.programa?.premio_tipo === "producto"
      ? products.find((p) => p.id === lealtad.programa?.premio_producto_id) ?? null
      : null;
  const tiraLealtad =
    lealtad.tarjeta && lealtad.programa ? (
      <TiraLealtadPos
        tarjeta={lealtad.tarjeta}
        programa={lealtad.programa}
        canjear={canjearPremio}
        onCanjear={lealtad.setCanjear}
        dinamicas={lealtad.dinamicas}
        canjearPuntos={lealtad.canjearPuntos}
        onCanjearPuntos={lealtad.setCanjearPuntos}
        prestada={lealtad.prestada}
        onPrestada={lealtad.setPrestada}
        usarCupon={lealtad.usarCupon}
        onUsarCupon={lealtad.setUsarCupon}
        onEntregarCumple={lealtad.entregarCumple}
        onQuitar={lealtad.soltar}
        conTerminal={conTerminal}
        faltaProducto={Boolean(premioCalculado?.faltaProducto)}
        totalVenta={totalsCobro.total}
        onAgregarProductoPremio={
          productoPremio
            ? () => {
                // Se agrega como cualquier producto (variante o cantidad si
                // aplica) y el premio se aplica en cuanto la linea exista.
                handleAddProduct(productoPremio);
                lealtad.setCanjear(true);
              }
            : undefined
        }
      />
    ) : null;

  // Una sola fuente para las dos instancias del panel de cobro (escritorio y
  // hoja movil). Estaban escritas por separado, y esa duplicacion es la que
  // dejo sobrevivir un bloqueo obsoleto durante semanas.
  const motivoBloqueo = useMemo(
    () =>
      motivoBloqueoCobro({
        items: items.length,
        metodoPago: dividido ? (lineasEfectivas.length > 0 ? "DIVIDIDO" : "") : selectedPayment,
        tarjetaSinTipo,
        pagosIncompletos: dividido && resumenDividido.error === "insuficiente",
        pagosInvalidos:
          dividido && resumenDividido.error !== null && resumenDividido.error !== "insuficiente",
        // Mientras el catalogo se confirma con el servidor (al volver al POS se
        // pinta el de la cache) no se cobra: la caja y los precios tienen que
        // venir frescos.
        procesando: processingSale || loadingProducts,
        montoInsuficiente: montoRecibidoInsuficiente,
        tarjetaDisponible: tarjetaLista === true,
      }),
    [
      items.length,
      selectedPayment,
      processingSale,
      loadingProducts,
      montoRecibidoInsuficiente,
      tarjetaLista,
      dividido,
      lineasEfectivas.length,
      resumenDividido.error,
      tarjetaSinTipo,
    ]
  );

  const paymentMethods = [
    { key: "EFECTIVO", label: t("pos.paymentMethods.CASH"), icon: Banknote },
    { key: "TARJETA", label: t("pos.paymentMethods.CARD"), icon: CreditCard },
    { key: "TRANSFERENCIA", label: t("pos.paymentMethods.TRANSFER"), icon: ArrowRightLeft },
    // Sin el modulo de credito/fiado no se ofrece (Configuracion -> Modulos).
    // Los saldos que ya existan se siguen cobrando desde Clientes.
    ...(modulos.permite_credito_fiado
      ? [{ key: "CREDITO", label: t("pos.paymentMethods.CREDIT"), icon: AlertTriangle }]
      : []),
    { key: "TARJETA_TERMINAL", label: t("pos.paymentMethods.TERMINAL"), icon: Smartphone },
  ];

  // Sin caja abierta no se vende: las ventas no generarian movimiento y el
  // corte del dia no cuadraria.
  // Para el dueño con varias sucursales cuenta SOLO la caja del local elegido:
  // tener abierta la de Principal no le deja cobrar en Norte, porque el dinero
  // caeria en el cajon equivocado.
  const isRegisterOpen = modoDueno
    ? Boolean(cajaId)
    : hasOpenRegister === true || Boolean(cajaId);
  const isRegisterResolved = !tenantLoading && !loadingRegister && !loadingProducts;
  const showRegisterBlocked = isRegisterResolved && !isRegisterOpen;

  return (
    <>
      <div
        className={cn(
          // El alto exacto entre el encabezado y el pie: sin esto la pagina se
          // desplazaba y el pie quedaba fuera de la pantalla.
          "flex flex-col lg:flex-row gap-3 lg:gap-5 transition-all duration-200",
          ALTO_PANEL_POS,
          showRegisterBlocked && "filter blur-sm pointer-events-none select-none opacity-40"
        )}
      >
      {/* Left: Products grid / search.
          `min-w-0`: sin el, esta columna no podia ser mas angosta que su barra
          de herramientas y empujaba el carrito fuera de la pantalla en anchos
          de ~1280 px (laptops con la escala de Windows al 125 %). */}
      <div className="flex-1 flex flex-col gap-3 lg:gap-4 min-h-0 min-w-0">
        {/* Corrigiendo una venta (137): a la vista mientras dure. */}
        {edicion && (
          <div
            role="status"
            className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-xs text-foreground"
          >
            <PencilLine className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">{tEdicion("banner", { folio: edicion.folio })}</span>
            <Button variant="ghost" size="sm" className="h-7 shrink-0 text-xs" onClick={salirDeEdicion}>
              {tEdicion("exit")}
            </Button>
          </div>
        )}
        {cobroPedido && (
          <div
            role="status"
            className="flex shrink-0 items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200"
          >
            <span className="min-w-0 flex-1">{tCobro("banner", { folio: cobroPedido.folio })}</span>
            <Button variant="ghost" size="sm" className="h-7 shrink-0 text-xs" onClick={salirDeCobroPedido}>
              {tCobro("exit")}
            </Button>
          </div>
        )}
        {cobroPedido && clienteSinRegistrar && (
          <div
            role="status"
            className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
          >
            <span className="min-w-0 flex-1">
              {tCobro("clientNotFound", { nombre: clienteSinRegistrar.nombre, telefono: clienteSinRegistrar.telefono })}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 text-xs"
              onClick={() => {
                setNuevoClienteVersion((v) => v + 1);
                setShowNewCustomerDialog(true);
              }}
            >
              {tCobro("createClient")}
            </Button>
          </div>
        )}
        {correccion && (
          <div
            role="status"
            className="flex shrink-0 items-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs text-sky-800 dark:text-sky-200"
          >
            <PencilLine className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">{tc("banner", { numero: correccion.numero })}</span>
            <Button variant="ghost" size="sm" className="h-7 shrink-0 text-xs" onClick={salirDeCorreccion}>
              {tc("exit")}
            </Button>
          </div>
        )}
        {/* La columna es flex-col y la cuadricula ocupa lo que sobra: esta
            linea solo le quita alto a la cuadricula, no al panel completo. */}
        {saludo && (
          <p className="shrink-0 text-base font-semibold tracking-tight">
            {saludo}
          </p>
        )}
        <PosSearchBar
          search={search}
          onSearchChange={setSearch}
          onKeyDown={handleKeyDown}
          onCodigoCamara={agregarPorCodigo}
          onTarjetaCamara={lealtad.programa ? leerTarjetaCamara : undefined}
          categories={categories}
          selectedCategory={selectedCategory}
          onCategoryChange={setSelectedCategory}
          favoritosCount={favoritosCount}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          vista={vistaCatalogo}
          onVistaChange={cambiarVistaCatalogo}
          priceLists={priceLists}
          selectedPriceList={selectedPriceList}
          onPriceListChange={setSelectedPriceList}
          sucursalNombre={
            modoDueno ? activas.find((s) => s.id === sucursalMostrador)?.nombre ?? null : null
          }
          sucursalSlot={
            modoDueno ? (
              <PosSucursalSelector
                sucursales={activas}
                value={sucursalMostrador}
                onChange={cambiarSucursal}
              />
            ) : null
          }
        />

        <ProductoAccionesDialog
          datos={acciones}
          onOpenChange={(abierto) => {
            if (!abierto) setAcciones(null);
          }}
          onAgregar={agregarDesdeAcciones}
          onEditar={puedeEditarDesdePos ? editarDesdeAcciones : null}
        />

        <ProductGrid
          products={filteredProducts}
          onMantener={abrirAcciones}
          // Con catalogo en cache se muestra ya; el "cargando" solo sin nada que
          // enseñar.
          loading={loadingProducts && products.length === 0}
          hasSearch={Boolean(search)}
          viewMode={viewMode}
          disposicion={vistaCatalogo.disposicion}
          tamano={vistaCatalogo.tamano}
          isFavoritesFilter={selectedCategory === "favorites"}
          favoritos={favoritos}
          variantesFavoritas={variantesFavoritas}
          onAddProduct={handleAddProduct}
          onAddVariant={(product, variant, origen) => {
            origenVueloRef.current = origen ?? null;
            if (idsDeLista && !idsDeLista.has(product.id)) {
              toast.error(
                t("pos.msg.notInListSwitch", { nombre: product.nombre, lista: nombreListaElegida })
              );
              return;
            }
            addResolved(product, variant);
          }}
          variantsByProduct={variantsByProduct}
          variantCountByProduct={variantCountByProduct}
          enCarrito={enCarrito}
          precioDe={(p, v) => {
            const precioBase = v ? variantPrice(v, p) : p.precio_venta;
            return precioConLista(precioBase, mapaLista, p.id, v?.id ?? null);
          }}
        />

        <MobileCartBar
          itemCount={itemCount}
          total={totalsCobro.total}
          onOpen={() => setMobileCartOpen(true)}
        />
      </div>

      {/* Right: Cart (desktop only — on mobile it lives in the bottom sheet below) */}
      <div className="hidden lg:flex lg:w-80 shrink-0 flex-col animate-fade-in-up stagger-2">
        <CheckoutPanel
          // Con poca altura el panel se desplaza en vez de aplastar el carrito.
          // `-mx-1 px-1`: el scroll recorta tambien a lo ancho y se comia los
          // anillos de foco.
          className="h-full overflow-y-auto -mx-1 px-1"
          customers={customers}
          selectedCustomer={selectedCustomer}
          onSelectCustomer={seleccionarCliente}
          onNewCustomer={() => setShowNewCustomerDialog(true)}
          items={items}
          totals={totalsCobro}
          premioLealtad={premioLealtad}
          insumosDe={insumosDe}
          onEditarInsumos={setLineaInsumos}
          bajoCliente={tiraLealtad}
          itemCount={itemCount}
          includeIva={includeIva}
          onUpdateQuantity={updateQuantity}
          onRemove={removeItem}
          onToggleIva={setIncludeIva}
          onAbrirCobro={abrirCobroOGuardar}
              etiquetaCobro={etiquetaCobroEdicion}
          puedeCobrar={items.length > 0 && !guardandoEdicion}
          onClearCart={clearCart}
        />
      </div>

      <Sheet open={mobileCartOpen} onOpenChange={setMobileCartOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[85vh] overflow-y-auto p-0 lg:hidden"
          initialFocus={tituloCarritoRef}
        >
          <SheetHeader className="pb-0 sticky top-0 z-10 bg-popover">
            <SheetTitle ref={tituloCarritoRef} tabIndex={-1} className="outline-none">
              {t("pos.cart")}
              {itemCount > 0 && (
                <span className="ml-1.5 text-sm font-normal text-muted-foreground">
                  · {t("pos.msg.itemCount", { count: itemCount })}
                </span>
              )}
            </SheetTitle>
          </SheetHeader>
          <div className="px-4 pb-4 h-[68dvh]">
            <CheckoutPanel
              className="h-full"
              customers={customers}
              selectedCustomer={selectedCustomer}
              onSelectCustomer={seleccionarCliente}
              onNewCustomer={() => setShowNewCustomerDialog(true)}
              items={items}
              totals={totalsCobro}
              premioLealtad={premioLealtad}
              insumosDe={insumosDe}
              onEditarInsumos={setLineaInsumos}
              bajoCliente={tiraLealtad}
              itemCount={itemCount}
              includeIva={includeIva}
              onUpdateQuantity={updateQuantity}
              onRemove={removeItem}
              onToggleIva={setIncludeIva}
              onAbrirCobro={abrirCobroOGuardar}
              etiquetaCobro={etiquetaCobroEdicion}
              puedeCobrar={items.length > 0 && !guardandoEdicion}
              onClearCart={clearCart}
            />
          </div>
        </SheetContent>
      </Sheet>

      {!edicion && (
        <GuardarPedidoDialog
          key={`guardar-pedido-${aperturaPedido}`}
          tenantId={tenantId ?? ""}
          items={items}
          cliente={selectedCustomerObj ? { nombre: selectedCustomerObj.nombre, telefono: selectedCustomerObj.telefono ?? null } : null}
          lealtad={contextoLealtadPedido}
          descuentoTicket={descuentoTicket}
          abierto={pedidoAbierto}
          onAbiertoChange={setPedidoAbierto}
          onGuardado={() => {
            clearCart();
            setPedidoAbierto(false);
            setCobroAbierto(false);
          }}
        />
      )}

      <CobroDialog
        open={cobroAbierto && !pedidoAbierto}
        onOpenChange={setCobroAbierto}
        total={totalsCobro.total}
        itemCount={itemCount}
        accionesExtra={edicion ? undefined : guardarPedidoPos}
        paymentMethods={paymentMethods}
        selectedPayment={selectedPayment}
        onSelectPayment={(key) => {
          setSelectedPayment(key);
          if (key !== "EFECTIVO") setMontoRecibido("");
        }}
        mpReady={mpReady}
        tarjetaLista={tarjetaLista}
        isEfectivo={isEfectivo}
        montoRecibido={montoRecibido}
        onMontoRecibidoChange={setMontoRecibido}
        cambio={cambio}
        pagosDivididos={pagosDivididosProps}
        plazos={pagosDiferidos}
        mostrarPlazo={mostrarPlazo}
        plazoId={plazoCobro}
        onPlazo={setPlazoCobro}
        processingSale={processingSale}
        motivoBloqueo={motivoBloqueo}
        onCobrar={handleCompleteSale}
        onVentaConfirmada={handleVentaConfirmada}
        ventasCobradas={ventasCobradas}
      />

      <InsumosVentaDialog
        item={lineaInsumos}
        insumos={insumosDeLaLinea}
        tenantId={tenantId}
        onGuardar={(insumos) => {
          if (lineaInsumos) {
            updateInsumos(cartLineKey(lineaInsumos.productId, lineaInsumos.varianteId), insumos);
          }
          setLineaInsumos(null);
        }}
        onClose={() => setLineaInsumos(null)}
      />

      <CantidadDialog
        open={pidiendoCantidad !== null}
        nombre={
          pidiendoCantidad
            ? pidiendoCantidad.product.nombre +
              (pidiendoCantidad.variant ? ` · ${variantLabel(pidiendoCantidad.variant)}` : "")
            : ""
        }
        unidad={
          pidiendoCantidad
            ? unidadDeVenta(pidiendoCantidad.product, pidiendoCantidad.variant)
            : "KG"
        }
        precioUnitario={
          pidiendoCantidad ? precioDeLinea(pidiendoCantidad.product, pidiendoCantidad.variant) : 0
        }
        disponible={(() => {
          if (!pidiendoCantidad || pidiendoCantidad.product.es_servicio) return null;
          const { product, variant } = pidiendoCantidad;
          // Lo que queda por vender: existencias menos lo que ya va en el carrito.
          const stock = Number(variant ? variant.stock_actual : product.stock_actual);
          const enCarrito =
            items.find((i) => cartLineKey(i.productId, i.varianteId) === cartLineKey(product.id, variant?.id ?? null))
              ?.cantidad ?? 0;
          return Math.max(0, Math.round((stock - enCarrito) * 1000) / 1000);
        })()}
        onOpenChange={(open) => !open && setPidiendoCantidad(null)}
        onConfirm={(cantidad) => {
          if (!pidiendoCantidad) return;
          addResolved(pidiendoCantidad.product, pidiendoCantidad.variant, cantidad);
          setPidiendoCantidad(null);
        }}
      />

      <VariantPickerDialog
        product={variantPickerFor}
        variants={
          variantPickerFor ? (variantsByProduct[variantPickerFor.id] ?? []) : []
        }
        onOpenChange={(open) => !open && setVariantPickerFor(null)}
        precioDe={(variant) => {
          if (!variantPickerFor) return 0;
          const base = variant
            ? variantPrice(variant, variantPickerFor)
            : variantPickerFor.precio_venta;
          return precioConLista(
            base,
            mapaLista,
            variantPickerFor.id,
            variant?.id ?? null
          );
        }}
        onSelect={(variant) => {
          if (!variantPickerFor) return;
          // Un producto puede estar visible porque SOLO una de sus tallas
          // entro en la lista. Las demas no se venden con esa lista: si no,
          // el ticket mezclaria precios de lista con precios normales sin que
          // el cajero lo note. Misma regla que con el codigo de barras.
          if (
            mapaLista &&
            !estaEnLista(mapaLista, variantPickerFor.id, variant?.id ?? null)
          ) {
            toast.error(
              t("pos.msg.optionNotInList", { nombre: variantPickerFor.nombre, lista: nombreListaElegida })
            );
            return;
          }
          addResolved(variantPickerFor, variant);
          setVariantPickerFor(null);
        }}
      />

      <TerminalPaymentDialog
        status={terminalStatus}
        order={terminalOrder}
        cancelling={cancellingTerminal}
        onCancel={() => void handleCancelTerminal()}
        onClose={() => void closeTerminalDialog()}
      />

      <NewCustomerDialog
        key={`nuevo-cliente-${nuevoClienteVersion}`}
        open={showNewCustomerDialog}
        onOpenChange={setShowNewCustomerDialog}
        tenantId={tenantId}
        inicial={clienteSinRegistrar}
        onCreated={(customer) => {
          seleccionarCliente(customer.id);
          setClienteSinRegistrar(null);
          void refetchCustomers();
        }}
      />

      <TicketReceipt
        open={saleReceipt !== null}
        onOpenChange={(open) => {
          if (!open) setSaleReceipt(null);
        }}
        receipt={saleReceipt}
        // Venta recien cobrada: con impresora conectada sale sola.
        autoImprimir
      />
    </div>

    {/* El dueño abre la caja del local aqui mismo, sin ir a Finanzas. */}
    <OpenRegisterDialog
      open={showRegisterBlocked && modoDueno}
      sucursalInicial={sucursalPos}
      onOpenChange={(open) => {
        if (!open) cancelarAperturaDueno();
      }}
      onCancel={cancelarAperturaDueno}
      onConfirm={async (fondoInicial, sucursalId) => {
        const caja = await abrirCaja(tenantId, fondoInicial, sucursalId, textosAbrirCaja);
        // `abrirCaja` avisa y el catalogo se recarga solo. Se fija ademas la
        // sucursal elegida para que el POS se quede en ese local.
        if (caja?.sucursal_id) setSeleccionada(caja.sucursal_id);
      }}
    />

    <OpenRegisterRequiredDialog
      open={showRegisterBlocked && !modoDueno}
      onOpenChange={(open) => {
        if (!open) {
          router.push(salidaDelPos);
        }
      }}
      onCancel={() => {
        router.push(salidaDelPos);
      }}
    />
  </>
  );
}