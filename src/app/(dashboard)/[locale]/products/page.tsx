"use client";

import { useMoneda } from "@/hooks/use-moneda";

import { useModulos } from "@/hooks/use-modulos";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { SpecularActionButton } from "@/components/ui/specular-action-button";
import { Input } from "@/components/ui/input";
import { Search, Package, Palette, Calendar, Wrench, Archive, FolderTree, SlidersHorizontal, ChevronDown, Download, Barcode } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTableToolbar } from "@/components/ui/data-table-toolbar";
import { useCurrentTenant } from "@/hooks/use-current-tenant";
import { usePermissions } from "@/hooks/use-permissions";
import { useAccionRapida } from "@/hooks/use-accion-rapida";
import dynamic from "next/dynamic";
// Rutas directas y no el indice `@/features/inventory`: el indice reexporta
// TODO el modulo (compras, ordenes, lotes...) y lo arrastraba a esta pagina.
import { useProducts } from "@/features/inventory/hooks/use-products";
import { ProductsTable } from "@/features/inventory/components/products/products-table";
import { QuickFilters } from "@/features/inventory/components/products/quick-filters";
import { ProductsFilterDialog } from "@/features/inventory/components/products/products-filter-dialog";
import { BotonEscanear } from "@/components/escaner/boton-escanear";
import { BarraProductosMovil } from "@/features/inventory/components/products/barra-productos-movil";
import { AccionesMasivas } from "@/features/inventory/components/products/acciones-masivas";
import { BarraTotalesInventario } from "@/features/inventory/components/products/barra-totales-inventario";
import { totalesInventario } from "@/features/inventory/valor-inventario";
import { BotonActualizar } from "@/components/ui/boton-actualizar";
import { Button } from "@/components/ui/button";

import { useVariants } from "@/features/inventory/hooks/use-variants";

import type { ProductoOption, VarianteProducto } from "@/features/inventory/types/inventory.types";
import type { Producto } from "@/features/inventory/types/inventory.types";
import { crearProductoConVariantes, deleteProduct, leerStockProducto, type ProductInput } from "@/features/inventory/services/product-service";
import { baseSkuDe, inputDeTarjeta } from "@/features/inventory/tarjetas-variante";
import { tarjetaDeFila, type FilaVariante } from "@/features/inventory/variantes-rapidas";

// Ventanas y pestañas que no se ven al entrar: cada una en su propio archivo
// JS, que el navegador baja despues de pintar el catalogo (plan de rendimiento,
// fase 1). Siguen montadas como antes; solo cambia cuando se descarga su codigo.
const ProductDialog = dynamic(
  () => import("@/features/inventory/components/products/product-dialog").then((m) => m.ProductDialog),
  { ssr: false }
);
const ImportProductsDialog = dynamic(
  () =>
    import("@/features/inventory/components/products/import/import-products-dialog").then(
      (m) => m.ImportProductsDialog
    ),
  { ssr: false }
);
const ImprimirEtiquetasDialog = dynamic(
  () =>
    import("@/features/inventory/etiquetas/imprimir-etiquetas-dialog").then((m) => m.ImprimirEtiquetasDialog),
  { ssr: false }
);
const VariantDialog = dynamic(
  () => import("@/features/inventory/components/variants/variant-dialog").then((m) => m.VariantDialog),
  { ssr: false }
);
const CrearVariantesDialog = dynamic(
  () =>
    import("@/features/inventory/components/variants/crear-variantes-dialog").then(
      (m) => m.CrearVariantesDialog
    ),
  { ssr: false }
);
const LotsSection = dynamic(
  () => import("@/features/inventory/components/inventory-tabs").then((m) => m.LotsSection),
  { ssr: false }
);
const CategoriasTab = dynamic(
  () =>
    import("@/features/inventory/components/categorias/categorias-tab").then((m) => m.CategoriasTab),
  { ssr: false }
);
const ProductosArchivadosSeccion = dynamic(
  () =>
    import("@/features/inventory/components/products/productos-archivados").then(
      (m) => m.ProductosArchivadosSeccion
    ),
  { ssr: false }
);
const AdjustmentsSection = dynamic(
  () => import("@/features/inventory/components/inventory-tabs").then((m) => m.AdjustmentsSection),
  { ssr: false }
);
import { resumenConVariantes } from "@/features/inventory/resumen-variantes";
import { SucursalSelector } from "@/features/sucursales/components/sucursal-selector";
import { EncabezadoModulo } from "@/components/dashboard/encabezado-modulo";
import { descargarPlantillaProductos } from "@/features/inventory/plantilla-productos";
import { toast } from "sonner";
import { useNovedades } from "@/features/novedades/use-novedades";
import { EtiquetaNuevo } from "@/features/novedades/etiqueta-nuevo";

export default function ProductsPage() {
  const { formatear } = useMoneda();
  const t = useTranslations();
  const router = useRouter();
  const { tenantId, loading: tenantLoading } = useCurrentTenant();
  const { can, loading: permsLoading } = usePermissions();
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  // Variantes: ya no tienen pestaña propia. Se despliegan bajo su producto en
  // el catalogo (escritorio) o en una hoja (celular), y se crean desde
  // "Agregar producto -> Producto variante". Al cambiarlas se refrescan los
  // productos: el stock del padre puede cambiar.
  //
  // Van ANTES que `useProducts`: el estado de un producto con variantes (y por
  // tanto los chips "Agotado / Stock bajo") sale de ellas. El refresco de
  // productos llega por ref porque `useProducts` se declara despues.
  const refetchProductosRef = useRef<() => Promise<void> | void>(() => {});
  const avisarCambioVariantes = useCallback(() => void refetchProductosRef.current(), []);
  const variantes = useVariants(tenantId, tenantLoading, avisarCambioVariantes, {
    cargarProductos: false,
  });
  const variantesPorProducto = useMemo(() => {
    const mapa: Record<string, VarianteProducto[]> = {};
    for (const v of variantes.variants) (mapa[v.producto_id] ??= []).push(v);
    return mapa;
  }, [variantes.variants]);
  const estadoDe = useCallback(
    (p: Producto) => resumenConVariantes(p, variantesPorProducto[p.id]).estado,
    [variantesPorProducto]
  );

  const {
    products,
    filteredProducts,
    search,
    busquedaAplicada,
    setSearch,
    filters,
    setFilters,
    stockCounts,
    categories,
    subcategoriasPorCategoria,
    sinCategoriaCount,
    activeFilterCount,
    loading,
    showDialog,
    setShowDialog,
    editingProduct,
    saving,
    refetch,
    openCreateDialog,
    openEditDialog,
    handleSave,
    handleInlineSave,
    guardandoInline,
    favoritos,
    favoritosCount,
    sinMinimoCount,
    handleToggleFavorito,
    handleDelete,
    handleArchive,
    archivar: archivarProducto,
    archivadosVersion,
  } = useProducts(tenantId, tenantLoading, estadoDe);
  // Archivar la ULTIMA variante activa archiva su producto completo
  // (`features/inventory/archivar-variante.ts`).
  const productoDeLaVariante = useCallback(
    (v: VarianteProducto) => {
      const producto = products.find((p) => p.id === v.producto_id);
      return producto
        ? { nombre: producto.nombre, archivar: () => archivarProducto(producto) }
        : undefined;
    },
    [products, archivarProducto]
  );
  // Lista para las ventanas de variantes, armada de los productos ya cargados
  // (antes `useVariants` los volvia a consultar).
  const productosOpcion = useMemo<ProductoOption[]>(
    () =>
      products.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        permite_variantes: p.permite_variantes,
        permite_lotes: p.permite_lotes,
        stock_minimo: p.stock_minimo,
        unidad_medida: p.unidad_medida,
        es_servicio: p.es_servicio,
      })),
    [products]
  );
  useEffect(() => {
    refetchProductosRef.current = refetch;
  }, [refetch]);

  // Por PERMISO EFECTIVO, no por rol. Esta página se quedó atrás cuando el
  // sidebar y el middleware pasaron a permisos (migración 055): conceder
  // Inventario a un cajero guardaba el permiso pero las pestañas no aparecían,
  // porque aquí se seguía mirando `role`.
  const canImport = can("inventory.manage");

  // Variantes, Lotes y Ajustes son ORG_ADMIN+: antes vivían en /settings (que
  // es admin-only) y este movimiento NO amplía permisos. Lo respalda la
  // migración 053 en la base de datos — este gate solo evita enseñar pestañas
  // que no se pueden usar.
  const canManageInventory = can("inventory.manage");

  // Productos marcados para exportar "Solo seleccionados". Se conserva al
  // buscar o filtrar, para juntar productos de varias busquedas; al exportar se
  // cruza con `products`, asi un producto borrado se ignora solo.
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set());
  const [etiquetasAbiertas, setEtiquetasAbiertas] = useState(false);
  // Novedad «etiquetas-codigos» (`lib/novedades.ts`): pastilla «Nuevo» en el
  // botón hasta que la persona lo usa.
  const { funcionNueva, usarFuncion } = useNovedades();
  const etiquetasNuevas = funcionNueva("etiquetas");
  const abrirEtiquetas = () => {
    usarFuncion("etiquetas");
    setEtiquetasAbiertas(true);
  };
  const productosSeleccionados = useMemo(
    () => products.filter((p) => seleccionados.has(p.id)),
    [products, seleccionados]
  );
  // Barra de totales (como Kyte): lo marcado, o la lista filtrada si no hay nada marcado.
  const productosParaTotales = productosSeleccionados.length > 0 ? productosSeleccionados : filteredProducts;
  const totalesInv = useMemo(
    () => totalesInventario(productosParaTotales, variantesPorProducto),
    [productosParaTotales, variantesPorProducto]
  );
  // Lo que recibe `ProductsTable` (con `memo`) debe ser ESTABLE entre pintados:
  // si no, la tabla entera se repinta en cada tecla del buscador.
  // Solo cuentan los que siguen existiendo (uno borrado deja de contar).
  const idsSeleccionados = useMemo(
    () => new Set(productosSeleccionados.map((p) => p.id)),
    [productosSeleccionados]
  );
  const toggleSeleccion = useCallback(
    (id: string) =>
      setSeleccionados((prev) => {
        const siguiente = new Set(prev);
        if (siguiente.has(id)) siguiente.delete(id);
        else siguiente.add(id);
        return siguiente;
      }),
    []
  );
  const seleccionarVisibles = useCallback(
    (marcar: boolean) =>
      setSeleccionados((prev) => {
        const siguiente = new Set(prev);
        for (const p of filteredProducts) {
          if (marcar) siguiente.add(p.id);
          else siguiente.delete(p.id);
        }
        return siguiente;
      }),
    [filteredProducts]
  );
  const limpiarSeleccion = useCallback(() => setSeleccionados(new Set()), []);
  const borrarProducto = useCallback(
    (p: Producto) => handleDelete(p, variantesPorProducto[p.id]?.length ?? 0),
    [handleDelete, variantesPorProducto]
  );
  const archivarProductoFila = useCallback(
    (p: Producto) => handleArchive(p, variantesPorProducto[p.id]?.length ?? 0),
    [handleArchive, variantesPorProducto]
  );
  const { handleDelete: borrarVar, handleArchive: archivarVar, openCreateForProduct } = variantes;
  const borrarVariante = useCallback(
    (v: VarianteProducto) => borrarVar(v, productoDeLaVariante(v)),
    [borrarVar, productoDeLaVariante]
  );
  const archivarVariante = useCallback(
    (v: VarianteProducto) => archivarVar(v, productoDeLaVariante(v)),
    [archivarVar, productoDeLaVariante]
  );
  const agregarVariante = useCallback(
    (p: Producto) =>
      openCreateForProduct({
        id: p.id,
        nombre: p.nombre,
        permite_variantes: p.permite_variantes,
        permite_lotes: p.permite_lotes,
        stock_minimo: p.stock_minimo,
        unidad_medida: p.unidad_medida,
        es_servicio: p.es_servicio,
      }),
    [openCreateForProduct]
  );
  const claveFiltro = useMemo(
    () => `${busquedaAplicada}|${JSON.stringify(filters)}`,
    [busquedaAplicada, filters]
  );

  // No se pinta la barra hasta resolver el rol. Es la misma lección del fix
  // del sidebar (2026-09-04): calcular con `role` aún en null mostraba unos
  // cientos de ms el subconjunto equivocado. Aquí se verían pestañas que
  // desaparecen.
  const showInventoryTabs = !permsLoading && canManageInventory;

  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  // Sube con "Actualizar": vuelve a cargar tambien la pestaña Archivados.
  const [actualizaciones, setActualizaciones] = useState(0);
  // "Actualizar" del catalogo: productos, variantes y (con `actualizaciones`)
  // lo que depende de ellos.
  const actualizarCatalogo = async () => {
    setActualizaciones((v) => v + 1);
    await Promise.all([refetch(), variantes.refetch()]);
  };
  const [activeTab, setActiveTab] = useState(
    requestedTab && ["lots", "adjustments", "categories", "archived"].includes(requestedTab)
      ? requestedTab
      : "catalog"
  );
  // Si el rol no da para inventario, cualquier ?tab= cae de vuelta al catálogo.
  // Modulos (Configuracion -> Modulos): sin variantes o sin lotes, su pestaña
  // no se ofrece. Los datos siguen ahi; al encenderlo vuelve la pestaña.
  const { modulos } = useModulos();
  const tabOculta = activeTab === "lots" && !modulos.permite_lotes_caducidad;
  const currentTab = showInventoryTabs && !tabOculta ? activeTab : "catalog";

  // Llegada desde el POS («Editar» de la ventana al mantener el dedo sobre un
  // producto): abre su formulario una sola vez y quita el parámetro de la URL,
  // para que al recargar no vuelva a abrirse.
  const editarId = searchParams.get("editar");
  const editarAtendido = useRef(false);
  useEffect(() => {
    if (!editarId || editarAtendido.current || loading || products.length === 0) return;
    editarAtendido.current = true;
    const producto = products.find((p) => p.id === editarId);
    if (producto) openEditDialog(producto);
    router.replace("/products");
  }, [editarId, loading, products, openEditDialog, router]);

  // "Agregar producto -> Producto variante" (y la busqueda rapida para lotes y
  // ajustes): pasa a la pestaña y le pide abrir su ventana de crear (el dialogo
  // y su hook viven alli). Solo se ofrece si la pestaña existe.
  const ofrecerVariante = showInventoryTabs && modulos.permite_variantes;
  // Editar un producto único y pasarlo a variantes. Se revalida el stock (otra pestaña
  // pudo vender); si tiene stock no se convierte. El producto se guarda con stock 0 y
  // las existencias van en cada variante. Si no se crea ninguna variante, el producto
  // ya existía, así que no se borra: solo se avisa.
  const convertirEnVariantes = useCallback(
    async (producto: ProductInput, filas: FilaVariante[], tipo: string, productoId: string): Promise<boolean> => {
      if (!tenantId) return false;
      const stockActual = await leerStockProducto(tenantId, productoId);
      if (stockActual === null) {
        toast.error(t("products.variants.createError"));
        return false;
      }
      if (stockActual > 0) {
        toast.error(t("products.quickVariants.blockedStock", { stock: stockActual }));
        return false;
      }
      const guardado = await handleSave({ ...producto, stock_actual: 0 });
      if (!guardado) return false;
      const baseSku = baseSkuDe(producto.nombre.trim());
      let creadas = 0;
      const ok = await variantes.handleSaveMany(
        filas.map((fila) =>
          inputDeTarjeta(tarjetaDeFila(fila, tipo), {
            productoId,
            baseSku,
            imagenUrl: null,
            unidadProducto: producto.unidad_medida,
          })
        ),
        () => {
          creadas += 1;
        }
      );
      await Promise.all([refetch(), variantes.refetch()]);
      return ok || creadas > 0;
    },
    [tenantId, variantes, refetch, handleSave, t]
  );
  // Lista rápida de «Crear producto»: el producto general y sus variantes, con los mismos pasos de
  // «Producto con variantes». Si no se crea ninguna variante, el general se borra (no tiene historial).
  const guardarProductoConVariantes = useCallback(
    async (
      producto: ProductInput,
      filas: FilaVariante[],
      tipo: string,
      productoExistenteId?: string
    ): Promise<boolean> => {
      if (!tenantId) return false;
      const nombre = producto.nombre.trim();
      const repetido = productosOpcion.find(
        (p) => p.id !== productoExistenteId && p.nombre.trim().toLowerCase() === nombre.toLowerCase()
      );
      if (repetido) {
        toast.error(t("products.variants.alreadyExists", { nombre: repetido.nombre }));
        return false;
      }
      if (productoExistenteId) {
        return convertirEnVariantes(producto, filas, tipo, productoExistenteId);
      }
      let productoId: string;
      try {
        productoId = await crearProductoConVariantes(tenantId, {
          nombre,
          unidad_medida: producto.unidad_medida,
          categoria: producto.categoria ?? null,
          permite_lotes: producto.permite_lotes,
          descripcion: producto.descripcion ?? null,
          imagen_url: producto.imagen_url ?? null,
        });
      } catch {
        toast.error(t("products.variants.createError"));
        return false;
      }
      const baseSku = baseSkuDe(nombre);
      let creadas = 0;
      const ok = await variantes.handleSaveMany(
        filas.map((fila) =>
          inputDeTarjeta(tarjetaDeFila(fila, tipo), {
            productoId,
            baseSku,
            imagenUrl: null,
            unidadProducto: producto.unidad_medida,
          })
        ),
        () => {
          creadas += 1;
        }
      );
      if (creadas === 0) {
        await deleteProduct(productoId).catch(() => undefined);
        void refetch();
        return false;
      }
      // Si faltaron algunas, handleSaveMany ya dijo cuáles: se agregan con «+ Agregar variante».
      await Promise.all([refetch(), variantes.refetch()]);
      return ok || creadas > 0;
    },
    [tenantId, productosOpcion, variantes, refetch, t, convertirEnVariantes]
  );
  const [pedidoCrear, setPedidoCrear] = useState<"lots" | "adjustments" | null>(null);
  const crearEnPestana = (pestana: "lots" | "adjustments") => {
    setActiveTab(pestana);
    setPedidoCrear(pestana);
  };
  // Sin pestaña de variantes: abre su ventana aqui mismo.
  const crearVariante = variantes.openCreateDialog;
  const pedidoAtendido = useCallback(() => setPedidoCrear(null), []);

  // Desde la busqueda rapida (Ctrl/Cmd+K).
  const listo = !loading && !permsLoading;
  useAccionRapida("agregar-producto", openCreateDialog, listo);
  useAccionRapida(
    "importar-catalogo",
    () => canImport && setShowImportDialog(true),
    listo
  );
  useAccionRapida(
    "agregar-variante",
    () => ofrecerVariante && crearVariante(),
    listo
  );
  useAccionRapida(
    "agregar-lote",
    () => showInventoryTabs && modulos.permite_lotes_caducidad && crearEnPestana("lots"),
    listo
  );
  useAccionRapida(
    "nuevo-ajuste",
    () => showInventoryTabs && crearEnPestana("adjustments"),
    listo
  );

  const exportColumns = [
    { header: t("products.page.colName"), accessor: (p: Producto) => p.nombre },
    {
      header: t("products.page.colBarcode"),
      accessor: (p: Producto) => p.codigo_barras || "-",
    },
    { header: t("products.page.colUnit"), accessor: (p: Producto) => p.unidad_medida },
    {
      header: t("products.page.colPrice"),
      accessor: (p: Producto) => `${formatear(p.precio_venta)}`,
    },
    { header: t("products.page.colStock"), accessor: (p: Producto) => p.stock_actual },
    { header: t("products.page.colMinStock"), accessor: (p: Producto) => p.stock_minimo },
  ];

  return (
    <div className="space-y-6 md:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in-up stagger-1">
        <div className="flex items-center justify-between gap-3">
          {/* `EncabezadoModulo` es un fragmento (titulo + descripcion): sin
              este bloque, la fila flex los ponia lado a lado. */}
          <div className="min-w-0">
            <EncabezadoModulo
              titulo={t("products.title")}
              descripcion={t("products.page.subtitle")}
            />
          </div>
          {/* En celular la sucursal va junto al titulo, en el espacio libre de
              la derecha. Las dos instancias comparten `useSucursal()`. */}
          <SucursalSelector className="h-8 w-auto shrink-0 sm:hidden" />
        </div>
        {/* En celular, cuadricula de 2 columnas: arriba Agregar producto (lo
            del dia) e Importar, abajo Lista de precios y Descargar plantilla;
            la sucursal va junto al titulo. El orden visual sale de `order-*`;
            desde `sm` vuelve a ser una fila con el orden de siempre.
            "Actualizar" va junto a la busqueda de cada pestaña, no aqui. */}
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          {/* Con varias sucursales, la columna de existencias es la del local
              elegido aqui. No se dibuja en un negocio de un solo local. En
              celular va junto al titulo (arriba). */}
          <SucursalSelector className="hidden h-8 sm:flex sm:w-auto" />
          {/* Listas de precios: liquidaciones, mayoreo, precio de distribuidor.
              Va el primero porque es lo que menos se usa a diario; los dos de
              la derecha son los del trabajo del día. */}
          {canManageInventory && (
            <SpecularActionButton
              tone="money"
              className="order-3 h-8 w-full active:scale-[0.98] transition-transform sm:order-none sm:w-auto"
              onClick={() => router.push("/products/price-lists")}
            >
              {t("products.page.priceList")}
            </SpecularActionButton>
          )}
          {canImport && (
            <SpecularActionButton
              tone="contorno"
              className="order-2 h-8 w-full active:scale-[0.98] transition-transform sm:order-none sm:w-auto"
              onClick={() => setShowImportDialog(true)}
            >
              {t("products.import.title")}
            </SpecularActionButton>
          )}
          {/* Plantilla de Excel en blanco para llenar y subir con "Importar
              catalogo". En celular va junto a Lista de precios. */}
          {canImport && (
            <SpecularActionButton
              tone="contorno"
              className="order-4 h-8 w-full gap-1.5 active:scale-[0.98] transition-transform sm:order-none sm:w-auto"
              onClick={() => {
                void descargarPlantillaProductos().catch(() =>
                  toast.error(t("products.import.templateError"))
                );
              }}
            >
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {t("products.import.downloadTemplate")}
            </SpecularActionButton>
          )}
          <span id="tutorial-add-product-btn" className="order-1 flex sm:order-none">
            {ofrecerVariante ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <SpecularActionButton
                      tone="principal"
                      className="boton-principal-productos h-8 w-full gap-1.5 active:scale-[0.98] transition-transform"
                    />
                  }
                >
                  {t("products.addProduct")}
                  <ChevronDown className="h-3.5 w-3.5 opacity-80" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuItem
                    className="cursor-pointer flex-col items-start gap-0.5"
                    onClick={openCreateDialog}
                  >
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <Package className="h-3.5 w-3.5" />
                      {t("products.page.singleProduct")}
                    </span>
                    <span className="pl-5.5 text-xs text-muted-foreground">
                      {t("products.page.singleProductDesc")}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="cursor-pointer flex-col items-start gap-0.5"
                    onClick={crearVariante}
                  >
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <Palette className="h-3.5 w-3.5" />
                      {t("products.page.variantProduct")}
                    </span>
                    <span className="pl-5.5 text-xs text-muted-foreground">
                      {t("products.page.variantProductDesc")}
                    </span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <SpecularActionButton
                tone="principal"
                className="boton-principal-productos h-8 w-full active:scale-[0.98] transition-transform"
                onClick={openCreateDialog}
              >
                {t("products.addProduct")}
              </SpecularActionButton>
            )}
          </span>
        </div>
      </div>

      <Tabs value={currentTab} onValueChange={setActiveTab} className="w-full">
        {showInventoryTabs && (
          <TabsList className="mb-4">
            <TabsTrigger value="catalog" className="gap-1.5 text-xs">
              <Package className="h-3.5 w-3.5 max-sm:hidden" />
              {t("products.page.tabCatalog")}
            </TabsTrigger>
            {modulos.permite_lotes_caducidad && (
              <TabsTrigger value="lots" className="gap-1.5 text-xs">
                <Calendar className="h-3.5 w-3.5 max-sm:hidden" />
                {t("products.page.tabLots")}
              </TabsTrigger>
            )}
            <TabsTrigger value="adjustments" className="gap-1.5 text-xs">
              <Wrench className="h-3.5 w-3.5 max-sm:hidden" />
              {t("products.page.tabAdjustments")}
            </TabsTrigger>
            <TabsTrigger value="categories" className="gap-1.5 text-xs">
              <FolderTree className="h-3.5 w-3.5 max-sm:hidden" />
              {t("products.page.tabCategories")}
            </TabsTrigger>
            <TabsTrigger value="archived" className="gap-1.5 text-xs">
              <Archive className="h-3.5 w-3.5 max-sm:hidden" />
              {t("products.page.tabArchived")}
            </TabsTrigger>
          </TabsList>
        )}

        <TabsContent value="catalog" className="space-y-6 md:space-y-8">
      {/* Celular: busqueda + Filtros/CSV/PDF en un renglon y los filtros
          como etiquetas (Multi Select de beUI) en otro. La barra de abajo, de
          ~970 px en un solo renglon, desbordaba la pantalla. */}
      <div className="animate-fade-in-up stagger-2 md:hidden">
        <BarraProductosMovil
          search={search}
          onSearchChange={setSearch}
          filters={filters}
          onFiltersChange={setFilters}
          activeFilterCount={activeFilterCount}
          onAbrirFiltros={() => setShowFilters(true)}
          stockCounts={stockCounts}
          sinMinimoCount={sinMinimoCount}
          favoritosCount={favoritosCount}
          categories={categories}
          sinCategoriaCount={sinCategoriaCount}
          placeholderBusqueda={t("common.search")}
          actualizar={<BotonActualizar soloIcono onActualizar={actualizarCatalogo} />}
          imprimirEtiquetas={
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 px-2.5 text-xs"
              onClick={abrirEtiquetas}
            >
              <Barcode className="h-4 w-4" />
              {t("products.page.labels")}
              {etiquetasNuevas && <EtiquetaNuevo className="ml-0.5" />}
            </Button>
          }
          acciones={
            tenantId ? (
              <AccionesMasivas
                compacto
                tenantId={tenantId}
                seleccion={productosSeleccionados}
                totalActivos={products.length}
                puedeGestionar={canManageInventory}
                onHecho={async () => {
                  await Promise.all([refetch(), variantes.refetch()]);
                  limpiarSeleccion();
                }}
              />
            ) : undefined
          }
          exportar={
            <DataTableToolbar
              data={filteredProducts}
              columns={exportColumns}
              title={t("products.page.exportTitle")}
              filename="productos"
              seleccion={productosSeleccionados}
              nombreFilas={t("products.page.rowsName")}
            />
          }
        />
      </div>

      {/* Search + Export (tablet y escritorio) */}
      <div className="hidden items-center gap-2 animate-fade-in-up stagger-2 md:flex">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t("common.search")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 pr-9 h-8 text-sm"
          />
          {/* La busqueda ya filtra por codigo de barras: el leido se escribe ahi. */}
          <BotonEscanear modo="uno" titulo={t("products.page.searchByCode")} onCodigo={setSearch} />
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-8 shrink-0 gap-1.5 text-xs"
          onClick={() => setShowFilters(true)}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {t("products.page.filters")}
          {activeFilterCount > 0 && (
            <span className="ml-0.5 rounded bg-primary px-1.5 text-[10px] font-medium text-primary-foreground">
              {activeFilterCount}
            </span>
          )}
        </Button>
        <BotonActualizar soloIcono onActualizar={actualizarCatalogo} />
        <Button
          variant="outline"
          size="sm"
          className="h-8 shrink-0 gap-1.5 text-xs"
          onClick={abrirEtiquetas}
          title={
            productosSeleccionados.length > 0
              ? t("products.page.labelsSelected", { count: productosSeleccionados.length })
              : t("products.page.labelsTitle")
          }
        >
          <Barcode className="h-3.5 w-3.5" />
          {t("products.page.labels")}
          {etiquetasNuevas && <EtiquetaNuevo className="ml-0.5" />}
          {productosSeleccionados.length > 0 && (
            <span className="ml-0.5 rounded bg-primary px-1.5 text-[10px] font-medium text-primary-foreground">
              {productosSeleccionados.length}
            </span>
          )}
        </Button>
        {tenantId && (
          <AccionesMasivas
            tenantId={tenantId}
            seleccion={productosSeleccionados}
            totalActivos={products.length}
            puedeGestionar={canManageInventory}
            onHecho={async () => {
              await Promise.all([refetch(), variantes.refetch()]);
              limpiarSeleccion();
            }}
          />
        )}
        <DataTableToolbar
          data={filteredProducts}
          columns={exportColumns}
          title={t("products.page.exportTitle")}
          filename="productos"
          seleccion={productosSeleccionados}
          nombreFilas={t("products.page.rowsName")}
        />
        <QuickFilters
          filters={filters}
          onChange={setFilters}
          stockBajoCount={stockCounts.bajo}
          sinMinimoCount={sinMinimoCount}
          favoritosCount={favoritosCount}
        />
      </div>

      {/* Products table */}
      <ProductsTable
        products={products}
        filteredProducts={filteredProducts}
        claveFiltro={claveFiltro}
        loading={loading}
        onEdit={openEditDialog}
        onDelete={borrarProducto}
        onArchive={archivarProductoFila}
        onAdd={openCreateDialog}
        onInlineSave={handleInlineSave}
        canEdit={canManageInventory}
        guardando={guardandoInline}
        favoritos={favoritos}
        onToggleFavorito={handleToggleFavorito}
        seleccionados={idsSeleccionados}
        onToggleSeleccion={toggleSeleccion}
        onSeleccionarVisibles={seleccionarVisibles}
        onLimpiarSeleccion={limpiarSeleccion}
        variantesPorProducto={variantesPorProducto}
        onEditVariante={variantes.openEditDialog}
        onDeleteVariante={borrarVariante}
        onArchiveVariante={archivarVariante}
        variantesFavoritas={variantes.favoritas}
        onToggleFavoritaVariante={variantes.toggleFavorita}
        onInlineSaveVariante={variantes.handleInlineSaveVariante}
        guardandoVariantes={variantes.guardandoVariantes}
        onAgregarVariante={agregarVariante}
      />

      {productosParaTotales.length > 0 && (
        <BarraTotalesInventario
          totales={totalesInv}
          cantidad={productosParaTotales.length}
          marcados={productosSeleccionados.length > 0}
          mostrarCosto={canManageInventory}
          onLimpiar={productosSeleccionados.length > 0 ? limpiarSeleccion : undefined}
        />
      )}

        </TabsContent>

        {showInventoryTabs && (
          <>
            <TabsContent value="lots">
              <LotsSection
                tenantId={tenantId}
                tenantLoading={tenantLoading}
                abrirCrear={pedidoCrear === "lots"}
                onAbrirCrearAtendido={pedidoAtendido}
              />
            </TabsContent>
            <TabsContent value="adjustments">
              <AdjustmentsSection
                tenantId={tenantId}
                tenantLoading={tenantLoading}
                abrirCrear={pedidoCrear === "adjustments"}
                onAbrirCrearAtendido={pedidoAtendido}
              />
            </TabsContent>
            <TabsContent value="categories">
              {tenantId && (
                <CategoriasTab
                  tenantId={tenantId}
                  products={products}
                  onCambio={() => void refetch()}
                />
              )}
            </TabsContent>
            <TabsContent value="archived">
              {tenantId && (
                <ProductosArchivadosSeccion
                  tenantId={tenantId}
                  version={archivadosVersion + variantes.archivadosVersion + actualizaciones}
                  onRestaurado={() => {
                    void refetch();
                    void variantes.refetch();
                  }}
                />
              )}
            </TabsContent>
          </>
        )}
      </Tabs>

      {/* Crear variantes: producto general nuevo o agregar a uno existente. */}
      <CrearVariantesDialog
        open={variantes.showCrear}
        onOpenChange={variantes.setShowCrear}
        productoBase={variantes.productoBase}
        products={productosOpcion}
        variantes={variantes.variants}
        categorias={categories}
        saving={variantes.saving}
        onSaveMany={variantes.handleSaveMany}
      />
      {/* Editar una variante. */}
      <VariantDialog
        open={variantes.showDialog}
        onOpenChange={variantes.setShowDialog}
        editingVariant={variantes.editingVariant}
        products={productosOpcion}
        variantes={variantes.variants}
        saving={variantes.saving}
        onSave={variantes.handleSave}
      />

      <ProductDialog
        open={showDialog}
        onOpenChange={setShowDialog}
        editingProduct={editingProduct}
        saving={saving}
        onSave={handleSave}
        tenantId={tenantId ?? ""}
        categorias={categories}
        subcategoriasPorCategoria={subcategoriasPorCategoria}
        permiteVariantes={ofrecerVariante}
        onSaveConVariantes={guardarProductoConVariantes}
      />

      {/* Imprimir etiquetas con codigo de barras (de los marcados o buscando). */}
      {etiquetasAbiertas && (
        <ImprimirEtiquetasDialog
          open={etiquetasAbiertas}
          onOpenChange={setEtiquetasAbiertas}
          seleccion={productosSeleccionados}
          productos={products}
          variantesPorProducto={variantesPorProducto}
          puedeGenerar={canManageInventory}
          onCodigosGenerados={() => {
            void refetch();
            void variantes.refetch();
          }}
        />
      )}

      {/* Import Catalog Dialog */}
      {canImport && (
        <ImportProductsDialog
          open={showImportDialog}
          onOpenChange={setShowImportDialog}
          tenantId={tenantId ?? ""}
          onImported={refetch}
        />
      )}

      <ProductsFilterDialog
        open={showFilters}
        onOpenChange={setShowFilters}
        filters={filters}
        onApply={setFilters}
        categories={categories}
        stockCounts={stockCounts}
        sinCategoriaCount={sinCategoriaCount}
        subcategoriasPorCategoria={subcategoriasPorCategoria}
      />
    </div>
  );
}