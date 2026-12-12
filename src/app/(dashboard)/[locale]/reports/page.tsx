"use client";

import { agruparPorMetodo } from "@/lib/agrupar-por-metodo";
import { useState, useEffect, useCallback, useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { localeIntl } from "@/lib/idioma";
import { clavePagoI18n } from "@/features/pos/ticket-format";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CalendarIcon, ChevronDown, Download, FileSpreadsheet, FileText, Loader2, TrendingUp, Package, Users, CreditCard, ChevronLeft, ChevronRight } from "lucide-react";
import {
  IngresosGananciaChart,
  PaymentMethodsChart,
  SalesChart,
  TopCategoriasChart,
  TopProductsChart,
  VentasPorDiaSemanaChart,
  VentasPorHoraChart,
} from "@/components/charts/dynamic-charts";
import {
  agrupacionDe,
  alinearComparacion,
  groupSalesByPeriod,
  ingresosYGananciaPorPeriodo,
  ventasPorCategoria,
  ventasPorDiaSemana,
  ventasPorHora,
} from "@/features/reports/series-graficas";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { leerPorTramos } from "@/lib/leer-por-tramos";
import { useCurrentTenant } from "@/hooks/use-current-tenant";
import { usePermissions } from "@/hooks/use-permissions";
import { useSucursal } from "@/contexts/sucursal-context";
import { SucursalSelector } from "@/features/sucursales/components/sucursal-selector";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Link } from "@/i18n/navigation";
import {
  esPeriodo,
  formatMonthYear,
  formatShortDate,
  getDaysInMonth,
  getFirstDayOfMonth,
  isDateAfterOrEqual,
  isSameDay,
  PERIODOS,
  rangoAnterior,
  rangoDePeriodo,
  startOfDay,
  type Periodo,
} from "@/lib/periodo";
import { SalesHistoryCard } from "@/features/sales/components/sales-history-card";
import { ComprasPeriodoCard } from "@/features/inventory/components/compras-periodo-card";
import { calcularGanancia, gananciaPorProducto } from "@/lib/profit";
import { EncabezadoModulo } from "@/components/dashboard/encabezado-modulo";
import { BotonActualizar } from "@/components/ui/boton-actualizar";
import { ContadorAnimado } from "@/components/ui/contador-animado";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  armarSeccionesReporte,
  exportarReporteExcel,
  exportarReportePdf,
  nombreArchivoReporte,
  traerVentasParaExportar,
} from "@/features/reports/exportar-reporte";
import { guardarCache, leerCache } from "@/lib/cache-datos";

interface ReportData {
  ventasPorPeriodo: { date: string; ventas: number }[];
  /** Mismo largo que `ventasPorPeriodo`, alineado por posicion. */
  ventasAnterior: number[];
  ventasPorHora: { hora: string; total: number; ventas: number }[];
  ventasPorDiaSemana: { dia: string; total: number; ventas: number }[];
  ingresosGanancia: { date: string; ingresos: number; ganancia: number }[];
  topProductos: { nombre: string; cantidad: number; total: number }[];
  topCategorias: { name: string; value: number }[];
  metodosPago: { name: string; value: number }[];
  clientesFrecuentes: { nombre: string; compras: number; total: number }[];
  resumen: {
    totalVentas: number;
    totalTransacciones: number;
    ticketPromedio: number;
    productosVendidos: number;
  };
  ganancia: {
    ingresos: number;
    costoVendido: number;
    ganancia: number;
    margenPct: number;
    /** Cuántas líneas quedaron fuera por no tener costo capturado. */
    lineasSinCosto: number;
    productosSinCosto: number;
    /** Ordenado por lo que más deja, no por lo que más factura. */
    // `id`: dos productos pueden llamarse igual («Kong Correa» ×2); la llave de
    // la lista no puede ser el nombre. Opcional por la cache de una version vieja.
    topPorGanancia: { id?: string; nombre: string; ganancia: number; ingresos: number }[];
  };
}

/**
 * La pagina se parte en pestañas: se ve un grupo a la vez, en celular y en
 * escritorio. Con todo seguido habia que bajar demasiado.
 */
type GrupoReporte = "resumen" | "ventas" | "productos" | "clientes" | "historial";
/** El texto de cada pestaña es `reports.tabs.<grupo>`. */
const GRUPOS: GrupoReporte[] = ["resumen", "ventas", "productos", "clientes", "historial"];

/** Iniciales del calendario (lunes a domingo): `reports.calendarDays.<n>`. */
const DIAS_CALENDARIO = ["0", "1", "2", "3", "4", "5", "6"] as const;
/** Nombres cortos de la grafica por dia de la semana: `reports.weekdays.<n>`. */
const DIAS_GRAFICA = ["0", "1", "2", "3", "4", "5", "6"] as const;

/**
 * Tope de ventas por reporte. Todo lo de abajo (agrupar por periodo, top de
 * productos, ganancia, clientes frecuentes) se calcula en el navegador sobre
 * estos arrays, asi que el limite protege la pestaña del comerciante, no al
 * servidor. Con "último año" y un negocio activo se superaba de largo.
 */
const MAX_VENTAS_REPORTE = 5000;

/**
 * Tamaño de lote para el `.in("venta_id", ...)` de `detalle_ventas`. PostgREST
 * recibe esos ids en la URL, y unos cientos de UUID bastan para superar el
 * limite de longitud y provocar un 414 que tumba el reporte completo.
 */
const DETALLE_BATCH_SIZE = 200;

/** Clave de cache de un reporte: todo lo que cambia sus cifras. */
function claveReporte(
  tenantId: string | null,
  sucursalId: string | null,
  periodo: string,
  fecha: Date | null,
  locale: string
) {
  // El idioma tambien: las etiquetas de las graficas se arman ya traducidas.
  return ["reportes", tenantId, sucursalId, periodo, fecha?.toDateString() ?? null, new Date().toDateString(), locale];
}

export default function ReportsPage() {
  const t = useTranslations();
  const tr = useTranslations("reports");
  const locale = useLocale();
  const li = localeIntl(locale);
  const { tenantId, tenantName, moneda, loading: tenantLoading } = useCurrentTenant();
  const { seleccionada: sucursalId, sucursales } = useSucursal();
  const { can, loading: permisosCargando } = usePermissions();
  // Las cifras del negocio (resumen, ventas, productos, clientes) piden `sales.view_reports`. Sin
  // ese permiso (cajero con `sales.void`) la pantalla es solo el Historial de SUS ventas: no se piden cifras.
  const puedeCifras = !permisosCargando && can("sales.view_reports");
  // Cache entre modulos (`lib/cache-datos.ts`), por negocio, sucursal, periodo,
  // fecha elegida y DIA de hoy (el "mes" de hoy no es el de mañana). La vista
  // inicial es "mes" sin fecha: es la que se pinta al instante al volver.
  const [enCache] = useState(() =>
    leerCache<{ datos: ReportData; truncado: boolean }>(
      claveReporte(tenantId, sucursalId, "mes", null, locale)
    )
  );
  const [reportData, setReportData] = useState<ReportData>(() => enCache?.datos ?? {
    ventasPorPeriodo: [],
    ventasAnterior: [],
    ventasPorHora: [],
    ventasPorDiaSemana: [],
    ingresosGanancia: [],
    topProductos: [],
    topCategorias: [],
    metodosPago: [],
    clientesFrecuentes: [],
    resumen: {
      totalVentas: 0,
      totalTransacciones: 0,
      ticketPromedio: 0,
      productosVendidos: 0,
    },
    ganancia: {
      ingresos: 0,
      costoVendido: 0,
      ganancia: 0,
      margenPct: 0,
      lineasSinCosto: 0,
      productosSinCosto: 0,
      topPorGanancia: [],
    },
  });
  const [loading, setLoading] = useState(() => !enCache);
  // Se avisa cuando el periodo tenia mas ventas que el tope: un reporte
  // truncado en silencio se lee como si fueran las cifras completas del
  // negocio, que es peor que no mostrarlo.
  const [reporteTruncado, setReporteTruncado] = useState(() => enCache?.truncado ?? false);
  const [periodo, setPeriodo] = useState<Periodo>("mes");
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(new Date());

  const today = useMemo(() => startOfDay(new Date()), []);

  // Sube con "Actualizar": el historial de ventas vuelve a pedir su pagina.
  const [versionHistorial, setVersionHistorial] = useState(0);

  const fetchReportData = useCallback(async () => {
    if (!tenantId || !puedeCifras) return;
    const clave = claveReporte(tenantId, sucursalId, periodo, selectedDate, locale);
    const previo = leerCache<{ datos: ReportData; truncado: boolean }>(clave);
    // Periodo ya visto: se pinta lo guardado y se actualiza por detras.
    if (previo) {
      setReportData(previo.datos);
      setReporteTruncado(previo.truncado);
    } else {
      setLoading(true);
    }
    const supabase = createSupabaseBrowserClient();

    // El rango lo decide `rangoDePeriodo`, compartido con el historial de
    // ventas: si cada pantalla lo calculara por su cuenta acabarian mostrando
    // periodos distintos sin que nada avisara.
    //
    // Devuelve null con periodo "dia" y sin fecha elegida: el usuario todavia
    // no ha escogido el dia en el calendario.
    const rango = rangoDePeriodo(periodo, selectedDate);
    if (!rango) {
      setLoading(false);
      return;
    }
    const { desde: startDate, hasta: endDate } = rango;

    // UNA consulta nueva por tramo (`leerPorTramos`): el constructor de Supabase
    // se muta al encadenar `.range()`, asi que no se puede reutilizar entre tramos.
    const armarVentas = () => {
      let q = supabase
        .from("ventas")
        .select("id, total, metodo_pago, fecha_venta, estado, cliente_id, venta_pagos(metodo_pago, tarjeta_tipo, monto)")
        .eq("tenant_id", tenantId)
        .gte("fecha_venta", startDate.toISOString())
        .lte("fecha_venta", endDate.toISOString())
        .eq("estado", "COMPLETADA");
      // Mismo criterio que el dashboard: `null` = todas las sucursales. Todo el
      // reporte (graficas, top de productos, clientes) sale de estas ventas y del
      // detalle de ESTAS ventas, asi que filtrar aqui acota el reporte entero.
      if (sucursalId) q = q.eq("sucursal_id", sucursalId);
      return q;
    };

    // Periodo anterior, solo para la linea de comparacion: fecha y total, con
    // los mismos filtros. Va en el mismo `Promise.all` (no suma otra espera).
    const anterior = rangoAnterior(periodo, rango);
    const armarVentasAnterior = () => {
      let q = supabase
        .from("ventas")
        .select("fecha_venta, total")
        .eq("tenant_id", tenantId)
        .gte("fecha_venta", anterior.desde.toISOString())
        .lte("fecha_venta", anterior.hasta.toISOString())
        .eq("estado", "COMPLETADA");
      if (sucursalId) q = q.eq("sucursal_id", sucursalId);
      return q;
    };

    // Mismo contrato que una respuesta de Supabase (`data`/`error`) para no tocar
    // el resto de la funcion.
    const comoRespuesta = <T,>(lectura: Promise<T[]>) =>
      lectura.then(
        (data) => ({ data, error: null as { message: string } | null }),
        (error: { message: string }) => ({ data: null as T[] | null, error })
      );

    const [
      { data: ventas, error: ventasError },
      { data: productos },
      { data: clientes },
      { data: ventasPrevias },
    ] = await Promise.all([
      // Tope duro (`maximo`): todo el reporte se agrega en el navegador, asi que
      // sin limite un negocio con un año de historial congela la pestaña del
      // comerciante. Se ordena por fecha descendente para que, si se trunca, lo
      // que se conserve sea lo mas reciente (lo util) y no un corte arbitrario.
      // Antes era `.limit(5000)`, pero Supabase entrega 1,000 como maximo: con
      // mas de 1,000 ventas el reporte salia CORTADO y sin el aviso de truncado.
      comoRespuesta(
        leerPorTramos(
          (desde, hasta) =>
            armarVentas()
              .order("fecha_venta", { ascending: false })
              .order("id")
              .range(desde, hasta),
          { maximo: MAX_VENTAS_REPORTE }
        )
      ),
      comoRespuesta(
        leerPorTramos((desde, hasta) =>
          supabase
            .from("productos")
            .select("id, nombre, categoria")
            .eq("tenant_id", tenantId)
            .order("id")
            .range(desde, hasta)
        )
      ),
      comoRespuesta(
        leerPorTramos((desde, hasta) =>
          supabase
            .from("clientes")
            .select("id, nombre")
            .eq("tenant_id", tenantId)
            .order("id")
            .range(desde, hasta)
        )
      ),
      comoRespuesta(
        leerPorTramos(
          (desde, hasta) =>
            armarVentasAnterior()
              .order("fecha_venta", { ascending: false })
              .order("id")
              .range(desde, hasta),
          { maximo: MAX_VENTAS_REPORTE }
        )
      ),
    ]);

    const truncado = (ventas?.length ?? 0) >= MAX_VENTAS_REPORTE;
    setReporteTruncado(truncado);

    const ventaIds = (ventas ?? []).map((v) => v.id);

    // El `.in(...)` viaja en la URL: con unos cientos de UUID se supera el
    // limite de longitud del servidor y la consulta falla entera con 414. Por
    // eso se trocea en lotes en vez de mandar todos los ids de golpe.
    type DetalleVenta = {
      cantidad: number;
      precio_unitario: number;
      subtotal: number;
      descuento: number;
      costo_unitario: number | null;
      producto_id: string;
      venta_id: string;
    };

    const lotes: string[][] = [];
    for (let i = 0; i < ventaIds.length; i += DETALLE_BATCH_SIZE) {
      lotes.push(ventaIds.slice(i, i + DETALLE_BATCH_SIZE));
    }

    const resultados = await Promise.all(
      lotes.map((lote) =>
        supabase
          .from("detalle_ventas")
          // `subtotal`/`descuento`/`costo_unitario` son lo que necesita el
          // cálculo de ganancia. Se usa el subtotal (pre-IVA) y NUNCA
          // `ventas.total`, que incluye el IVA — ese dinero se cobra para el
          // SAT, no es ingreso del negocio, y contarlo inflaría la ganancia.
          .select(
            "cantidad, precio_unitario, subtotal, descuento, costo_unitario, producto_id, venta_id"
          )
          .in("venta_id", lote)
      )
    );

    const detalleVentas = resultados.flatMap(
      (r) => (r.data ?? []) as DetalleVenta[]
    );

    if (ventasError) {
      toast.error(tr("loadError"));
      setLoading(false);
      return;
    }

    if (ventas && detalleVentas && productos) {
      const groupBy = agrupacionDe(periodo === "dia", startDate, endDate);

      const ventasPorPeriodo = groupSalesByPeriod(
        ventas,
        startDate,
        endDate,
        groupBy,
        li
      );
      // Misma agrupacion que el actual para que las cubetas se correspondan.
      const ventasAnterior = alinearComparacion(
        ventasPorPeriodo.length,
        groupSalesByPeriod(ventasPrevias ?? [], anterior.desde, anterior.hasta, groupBy, li).map(
          (c) => c.ventas
        )
      );

      const productoventasMap = new Map<
        string,
        { cantidad: number; total: number }
      >();
      detalleVentas.forEach((dv) => {
        const existing = productoventasMap.get(dv.producto_id) || {
          cantidad: 0,
          total: 0,
        };
        productoventasMap.set(dv.producto_id, {
          cantidad: existing.cantidad + dv.cantidad,
          total: existing.total + dv.cantidad * dv.precio_unitario,
        });
      });

      // Ganancia del periodo. Las líneas sin `costo_unitario` (ventas previas a
      // la migración 052, o productos a los que nunca se les puso costo) se
      // excluyen por completo — ni su ingreso ni su costo entran. Incluir su
      // ingreso sin su costo daría un margen artificialmente alto.
      const resumenGanancia = calcularGanancia(detalleVentas);
      const rankingGanancia = gananciaPorProducto(detalleVentas);

      const topProductos = Array.from(productoventasMap.entries())
        .map(([productoId, data]) => {
          const producto = productos.find((p) => p.id === productoId);
          return {
            nombre: producto?.nombre || tr("unknownProduct"),
            cantidad: data.cantidad,
            total: data.total,
          };
        })
        .sort((a, b) => b.total - a.total)
        .slice(0, 10);

      // De TODAS las lineas del periodo, por id de producto (ver
      // `ventasPorCategoria`); antes salia solo del top 10 y por nombre.
      const topCategorias = ventasPorCategoria(detalleVentas, productos, 5, {
        sinCategoria: tr("noCategory"),
        otras: tr("otherCategories"),
      });

      const metodosPagoMap = agruparPorMetodo(ventas);

      const metodosPago = Object.entries(metodosPagoMap)
        .map(([name, value]) => ({
          name: t(clavePagoI18n(name)),
          value,
        }))
        .sort((a, b) => b.value - a.value);

      const customerMap = new Map<
        string,
        { compras: number; total: number }
      >();
      ventas.forEach((v) => {
        if (v.cliente_id) {
          const existing = customerMap.get(v.cliente_id) || {
            compras: 0,
            total: 0,
          };
          customerMap.set(v.cliente_id, {
            compras: existing.compras + 1,
            total: existing.total + v.total,
          });
        }
      });

      const clientesFrecuentes = Array.from(customerMap.entries())
        .map(([clienteId, data]) => {
          const cliente = clientes?.find((c) => c.id === clienteId);
          return {
            nombre: cliente?.nombre || tr("generalCustomer"),
            compras: data.compras,
            total: data.total,
          };
        })
        .sort((a, b) => b.compras - a.compras)
        .slice(0, 10);

      const totalVentas = ventas.reduce((sum, v) => sum + v.total, 0);
      const totalTransacciones = ventas.length;
      const ticketPromedio =
        totalTransacciones > 0 ? totalVentas / totalTransacciones : 0;
      const productosVendidos = detalleVentas.reduce(
        (sum, dv) => sum + dv.cantidad,
        0
      );

      const nuevos: ReportData = {
        ventasPorPeriodo,
        ventasAnterior,
        ventasPorHora: ventasPorHora(ventas),
        ventasPorDiaSemana: ventasPorDiaSemana(
          ventas,
          DIAS_GRAFICA.map((d) => tr(`weekdays.${d}`))
        ),
        ingresosGanancia: ingresosYGananciaPorPeriodo(
          ventas,
          detalleVentas,
          startDate,
          endDate,
          groupBy,
          li
        ),
        topProductos,
        topCategorias,
        metodosPago,
        clientesFrecuentes,
        resumen: {
          totalVentas,
          totalTransacciones,
          ticketPromedio,
          productosVendidos,
        },
        ganancia: {
          ingresos: resumenGanancia.ingresos,
          costoVendido: resumenGanancia.costoVendido,
          ganancia: resumenGanancia.ganancia,
          margenPct: resumenGanancia.margenPct,
          lineasSinCosto: resumenGanancia.lineasSinCosto,
          productosSinCosto: resumenGanancia.productosSinCosto.length,
          topPorGanancia: rankingGanancia.slice(0, 5).map((r) => ({
            id: r.productoId,
            nombre:
              productos.find((p) => p.id === r.productoId)?.nombre ||
              tr("unknownProduct"),
            ganancia: r.ganancia,
            ingresos: r.ingresos,
          })),
        },
      };
      setReportData(nuevos);
      guardarCache(clave, { datos: nuevos, truncado });
    }

    setLoading(false);
  }, [periodo, tenantId, selectedDate, sucursalId, locale, li, t, tr, puedeCifras]);

  useEffect(() => {
    if (!tenantLoading && tenantId && puedeCifras) {
      if (periodo === "dia" && !selectedDate) return;
      // Diferido, convencion del repo: `fetchReportData` hace setState de
      // inmediato y llamarlo dentro del efecto encadena renders.
      const t = window.setTimeout(() => void fetchReportData(), 0);
      return () => window.clearTimeout(t);
    }
  }, [tenantLoading, tenantId, fetchReportData, periodo, selectedDate, puedeCifras]);

  const handleSelectDay = useCallback(
    (date: Date) => {
      setSelectedDate(date);
      setPeriodo("dia");
      setCalendarOpen(false);
    },
    []
  );

  const handleCalendarButtonClick = useCallback(() => {
    if (periodo !== "dia") {
      setPeriodo("dia");
    }
    setCalendarOpen((prev) => !prev);
  }, [periodo]);

  const [exportando, setExportando] = useState(false);
  const [grupo, setGrupo] = useState<GrupoReporte>("resumen");
  // Sin cifras, la única pestaña es el Historial.
  const grupoActivo: GrupoReporte = puedeCifras ? grupo : "historial";
  const grupoClase = (g: GrupoReporte) =>
    cn("space-y-6 md:space-y-8", grupoActivo !== g && "hidden");

  // Exporta lo que se ve: el mismo periodo, sucursal y cifras de la pantalla,
  // mas la lista de ventas (RPC `listar_ventas`: un cajero solo las suyas).
  const handleExport = async (formato: "excel" | "pdf") => {
    const rango = rangoDePeriodo(periodo, selectedDate);
    if (!tenantId || !rango || exportando) return;
    setExportando(true);
    const aviso = toast.loading(tr("exportPreparing"));
    try {
      const { ventas, truncado } = await traerVentasParaExportar({
        tenantId,
        desde: rango.desde,
        hasta: rango.hasta,
        sucursalId,
      });
      const meta = {
        negocio: tenantName || "Mi negocio",
        sucursal: sucursalId ? (sucursales.find((s) => s.id === sucursalId)?.nombre ?? null) : null,
        periodo:
          periodo === "dia" && selectedDate
            ? formatShortDate(selectedDate)
            : (PERIODOS.find((p) => p.valor === periodo)?.etiqueta ?? periodo),
        desde: rango.desde,
        hasta: rango.hasta,
        generado: new Date(),
        resumenTruncado: reporteTruncado,
        ventasTruncadas: truncado,
        esDia: periodo === "dia",
        moneda,
      };
      const secciones = armarSeccionesReporte(reportData, ventas, meta);
      const archivo = nombreArchivoReporte(meta);
      if (formato === "excel") await exportarReporteExcel(secciones, archivo, moneda);
      else await exportarReportePdf(secciones, meta, archivo);
      toast.success(formato === "excel" ? tr("exportedExcel") : tr("exportedPdf"), { id: aviso });
    } catch {
      toast.error(tr("exportError"), { id: aviso });
    } finally {
      setExportando(false);
    }
  };
  const sinRango = periodo === "dia" && !selectedDate;

  const cambiarGrupo = (valor: unknown) => {
    if (typeof valor !== "string" || !GRUPOS.some((g) => g === valor)) return;
    setGrupo(valor as GrupoReporte);
    // La barra queda fija arriba; el contenido nuevo empieza bajo ella.
    document.getElementById("pestanas-reporte")?.scrollIntoView({ block: "start" });
  };

  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const daysInMonth = getDaysInMonth(year, month);
    const firstDay = getFirstDayOfMonth(year, month);
    const days: Array<{ date: Date; disabled: boolean; isToday: boolean }> = [];

    for (let i = 0; i < firstDay; i++) {
      days.push({ date: new Date(0), disabled: true, isToday: false });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(year, month, d);
      const isToday = isSameDay(date, today);
      const disabled = isDateAfterOrEqual(date, today);
      days.push({ date, disabled, isToday });
    }

    return days;
  }, [calendarMonth, today]);

  const canGoNextMonth = useMemo(() => {
    const nextMonth = new Date(calendarMonth);
    nextMonth.setMonth(nextMonth.getMonth() + 1);
    return !isDateAfterOrEqual(
      new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 1),
      new Date(today.getFullYear(), today.getMonth(), 1)
    );
  }, [calendarMonth, today]);

  const selectDisplayValue = useMemo(() => {
    if (periodo === "dia" && selectedDate) {
      return formatShortDate(selectedDate, li);
    }
    return tr("periods.dia");
  }, [periodo, selectedDate, li, tr]);

  return (
    <div className="space-y-6 md:space-y-8">
      {reporteTruncado && (
        <div
          role="status"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"
        >
          {tr("truncated", { max: MAX_VENTAS_REPORTE.toLocaleString(li) })}
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in-up stagger-1">
        <div>
          <EncabezadoModulo
            // En celular solo «Reportes»; desde `sm`, el titulo completo.
            titulo={
              puedeCifras ? (
                <>{tr("title")}<span className="max-sm:hidden"> {tr("titleSuffix")}</span></>
              ) : (
                tr("limitedTitle")
              )
            }
            descripcion={puedeCifras ? tr("subtitle") : tr("limitedSubtitle")}
          />
        </div>
        {/* En celular se acomodan en dos filas: sucursal y periodo, y abajo
            calendario, Exportar y Actualizar. En una sola fila median ~550 px. */}
        <div className="flex flex-wrap items-center gap-2">
          <SucursalSelector className="h-8 min-w-[140px] flex-1 sm:w-[170px] sm:flex-none" />
          <Select value={periodo} onValueChange={(v) => v && esPeriodo(v) && setPeriodo(v)}>
            <SelectTrigger className="h-8 min-w-[140px] flex-1 sm:w-[160px] sm:flex-none">
              <CalendarIcon className="h-3.5 w-3.5 mr-2" />
              {periodo === "dia" && selectedDate ? (
                <span className="flex flex-1 text-left">{selectDisplayValue}</span>
              ) : (
                <SelectValue>{(v: string) => (v ? tr(`periods.${v}`) : "")}</SelectValue>
              )}
            </SelectTrigger>
            <SelectContent>
              {PERIODOS.map((p) => (
                <SelectItem key={p.valor} value={p.valor}>
                  {tr(`periods.${p.valor}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 w-8 p-0"
                  aria-label={tr("selectDay")}
                />
              }
            >
              <CalendarIcon className="h-3.5 w-3.5" />
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <div className="p-3">
                <div className="flex items-center justify-between mb-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() =>
                      setCalendarMonth((prev) => {
                        const next = new Date(prev);
                        next.setMonth(next.getMonth() - 1);
                        return next;
                      })
                    }
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="text-sm font-medium capitalize">
                    {formatMonthYear(calendarMonth, li)}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    disabled={!canGoNextMonth}
                    onClick={() =>
                      setCalendarMonth((prev) => {
                        const next = new Date(prev);
                        next.setMonth(next.getMonth() + 1);
                        return next;
                      })
                    }
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>

                <div className="grid grid-cols-7 gap-0.5 mb-1">
                  {DIAS_CALENDARIO.map((d) => (
                    <div
                      key={d}
                      className="text-center text-[10px] font-medium text-muted-foreground py-1"
                    >
                      {tr(`calendarDays.${d}`)}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-0.5">
                  {calendarDays.map((day, i) => {
                    if (day.date.getTime() === 0) {
                      return <div key={`empty-${i}`} />;
                    }

                    const isSelected =
                      selectedDate && isSameDay(day.date, selectedDate);

                    return (
                      <button
                        key={day.date.toISOString()}
                        disabled={day.disabled}
                        onClick={() => handleSelectDay(day.date)}
                        className={`
                          relative h-8 w-8 rounded-md text-xs font-medium transition-colors
                          ${day.disabled ? "text-muted-foreground/30 cursor-not-allowed" : "text-foreground hover:bg-accent cursor-pointer"}
                          ${isSelected ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""}
                          ${day.isToday && !isSelected ? "ring-1 ring-ring" : ""}
                        `}
                      >
                        {day.date.getDate()}
                      </button>
                    );
                  })}
                </div>
              </div>
            </PopoverContent>
          </Popover>

          {puedeCifras && (
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={loading || exportando || sinRango}
              render={<Button variant="outline" size="sm" className="h-8 gap-2" />}
            >
              {exportando ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {tr("export")}
              <ChevronDown className="h-3 w-3 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem className="cursor-pointer gap-2" onClick={() => void handleExport("excel")}>
                <FileSpreadsheet className="h-4 w-4" />
                Excel (.xlsx)
              </DropdownMenuItem>
              <DropdownMenuItem className="cursor-pointer gap-2" onClick={() => void handleExport("pdf")}>
                <FileText className="h-4 w-4" />
                PDF
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          )}
          <BotonActualizar
            onActualizar={async () => {
              setVersionHistorial((v) => v + 1);
              await fetchReportData();
            }}
          />
        </div>
      </div>

      {/* Pestañas, fijas arriba (el scroll es el <main>). Sin cifras no hay pestañas: solo el Historial. */}
      {puedeCifras && (
      <Tabs
        id="pestanas-reporte"
        value={grupo}
        onValueChange={cambiarGrupo}
        className="sticky top-0 z-20 -mx-4 bg-background/95 px-4 py-2 backdrop-blur md:-mx-6 md:px-6"
      >
        <TabsList className="w-full sm:w-fit">
          {GRUPOS.map((g) => (
            <TabsTrigger
              key={g}
              value={g}
              className="max-sm:group-data-[variant=default]/tabs-list:px-1.5"
            >
              {tr(`tabs.${g}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      )}

      <div className={grupoClase("resumen")}>
      {/* Summary Cards */}
      <div className="grid gap-4 grid-cols-2 md:grid-cols-4">
        {[
          {
            title: tr("cards.totalSales"),
            value: <ContadorAnimado valor={reportData.resumen.totalVentas} dinero />,
            icon: TrendingUp,
          },
          {
            title: tr("cards.transactions"),
            value: <ContadorAnimado valor={reportData.resumen.totalTransacciones} />,
            icon: CreditCard,
          },
          {
            title: tr("cards.averageTicket"),
            value: <ContadorAnimado valor={reportData.resumen.ticketPromedio} dinero />,
            icon: Package,
          },
          {
            title: tr("cards.productsSold"),
            value: (
              // Con granel la cantidad trae fraccion (kg, l): entonces con 2 decimales.
              <ContadorAnimado
                valor={reportData.resumen.productosVendidos}
                decimales={Number.isInteger(reportData.resumen.productosVendidos) ? 0 : 2}
              />
            ),
            icon: Package,
          },
        ].map((card, i) => (
          <Card
            key={card.title}
            className={`animate-fade-in-up stagger-${i + 2}`}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {card.title}
              </CardTitle>
              <card.icon className="h-3.5 w-3.5 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-lg font-semibold tracking-tight font-mono sm:text-xl">
                {card.value}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Ganancia sobre productos */}
      <Card className="animate-fade-in-up stagger-5">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium">
            {tr("profit.title")}
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {tr("profit.desc")}
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                {tr("profit.revenue")}
              </p>
              <p className="text-xl font-semibold font-mono">
                <ContadorAnimado valor={reportData.ganancia.ingresos} dinero />
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                {tr("profit.cost")}
              </p>
              <p className="text-xl font-semibold font-mono text-muted-foreground">
                <ContadorAnimado valor={reportData.ganancia.costoVendido} dinero />
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                {tr("profit.profit")}
              </p>
              <p
                className={`text-xl font-semibold font-mono ${
                  reportData.ganancia.ganancia < 0
                    ? "text-red-600 dark:text-red-400"
                    : "text-emerald-600 dark:text-emerald-400"
                }`}
              >
                <ContadorAnimado valor={reportData.ganancia.ganancia} dinero />
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  <ContadorAnimado valor={reportData.ganancia.margenPct} sufijo="%" decimales={1} />
                </span>
              </p>
            </div>
          </div>

          {reportData.ganancia.productosSinCosto > 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              {tr("profit.noCost", { count: reportData.ganancia.productosSinCosto })}{" "}
              <Link href="/products" className="underline underline-offset-2">
                {tr("profit.seeProducts")}
              </Link>
            </div>
          )}

          {reportData.ganancia.topPorGanancia.length > 0 && (
            <div>
              <p className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">
                {tr("profit.topEarners")}
              </p>
              <div className="space-y-1.5">
                {reportData.ganancia.topPorGanancia.map((p, i) => (
                  <div
                    key={p.id ?? `${p.nombre}-${i}`}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="truncate">{p.nombre}</span>
                    <span className="shrink-0 font-mono text-emerald-600 dark:text-emerald-400">
                      <ContadorAnimado valor={p.ganancia} dinero />
                      <span className="ml-2 text-xs text-muted-foreground">
                        {tr("profit.of")} <ContadorAnimado valor={p.ingresos} dinero />
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="animate-fade-in-up stagger-5">
        <IngresosGananciaChart
          data={reportData.ingresosGanancia ?? []}
          title={tr("charts.revenueVsProfit")}
          productosSinCosto={reportData.ganancia.productosSinCosto}
        />
      </div>

      {/* Compras del periodo: en que se fue el dinero (vista de flujo, aparte
          de la ganancia). Mismo periodo y sucursal que el resto del reporte. */}
      <ComprasPeriodoCard
        tenantId={tenantId}
        periodo={periodo}
        fechaElegida={selectedDate}
        totalVentas={reportData.resumen.totalVentas}
      />

      </div>

      <div className={grupoClase("ventas")}>
      {/* Charts Grid */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="min-w-0 animate-fade-in-up stagger-6">
          <SalesChart
            data={reportData.ventasPorPeriodo}
            title={
              periodo === "dia" && selectedDate
                ? tr("charts.salesByHourOf", { fecha: formatShortDate(selectedDate, li) })
                : tr("charts.salesByPeriod")
            }
            comparacion={
              reportData.ventasAnterior?.length
                ? { etiqueta: tr(`previous.${periodo}`), datos: reportData.ventasAnterior }
                : undefined
            }
          />
        </div>
        <div className="min-w-0 animate-fade-in-up stagger-7">
          <PaymentMethodsChart
            data={reportData.metodosPago}
            title={tr("charts.paymentMethods")}
          />
        </div>
      </div>

      {/* ¿Cuando vende mas el negocio? Con "dia" solo hay un dia de la semana:
          esa grafica se omite. */}
      <div className={`grid gap-4 ${periodo === "dia" ? "" : "md:grid-cols-2"}`}>
        <div className="min-w-0 animate-fade-in-up stagger-8">
          <VentasPorHoraChart
            data={reportData.ventasPorHora ?? []}
            title={tr("charts.salesByHour")}
          />
        </div>
        {periodo !== "dia" && (
          <div className="min-w-0 animate-fade-in-up stagger-8">
            <VentasPorDiaSemanaChart
              data={reportData.ventasPorDiaSemana ?? []}
              title={tr("charts.salesByWeekday")}
            />
          </div>
        )}
      </div>

      </div>

      <div className={grupoClase("productos")}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="min-w-0 animate-fade-in-up stagger-8">
          <TopProductsChart
            data={reportData.topProductos.map((p) => ({
              nombre: p.nombre,
              cantidad: p.cantidad,
            }))}
            title={tr("charts.topProducts")}
          />
        </div>
        <div className="min-w-0 animate-fade-in-up stagger-9">
          <TopCategoriasChart
            data={reportData.topCategorias}
            title={tr("charts.topCategories")}
          />
        </div>
      </div>

      </div>

      <div className={grupoClase("clientes")}>
      {/* Top Customers */}
      <Card className="animate-fade-in-up stagger-10">
        <CardHeader>
          <CardTitle className="text-sm font-medium">
            {tr("customers.title")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {reportData.clientesFrecuentes.length === 0 ? (
            <div className="flex h-[200px] items-center justify-center text-sm text-muted-foreground">
              {tr("customers.empty")}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 font-medium text-muted-foreground">
                      {tr("customers.colCustomer")}
                    </th>
                    <th className="text-right py-2 font-medium text-muted-foreground">
                      {tr("customers.colPurchases")}
                    </th>
                    <th className="text-right py-2 font-medium text-muted-foreground">
                      {tr("customers.colTotal")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {reportData.clientesFrecuentes.map((cliente, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td className="py-2 font-medium">{cliente.nombre}</td>
                      <td className="py-2 text-right font-mono">
                        <ContadorAnimado valor={cliente.compras} />
                      </td>
                      <td className="py-2 text-right font-mono">
                        <ContadorAnimado valor={cliente.total} dinero />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      </div>

      <div className={grupoClase("historial")}>
      {/* El historial de ventas individuales. Va al final, despues de los
          agregados: primero el resumen del periodo, luego el detalle. Comparte
          el selector de periodo de arriba, asi que responde al mismo filtro que
          las graficas. */}
      <SalesHistoryCard
        tenantId={tenantId}
        periodo={periodo}
        fechaElegida={selectedDate}
        version={versionHistorial}
      />
      </div>
    </div>
  );
}
