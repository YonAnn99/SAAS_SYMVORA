"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { BotonActualizar } from "@/components/ui/boton-actualizar";
import { SelectSimple } from "@/components/ui/select-simple";
import { useMoneda } from "@/hooks/use-moneda";
import { localeIntl } from "@/lib/idioma";
import { useSucursal } from "@/contexts/sucursal-context";
import { formatShortDate, rangoDePeriodo, type Periodo } from "@/lib/periodo";
import { CalendarioDia } from "@/components/calendario-dia";
import { totalNoEfectivo, type TotalesMetodo } from "../totales-metodo";
import {
  cuadreDe,
  resumenCortes,
  type CorteParaResumen,
} from "../cortes";
import {
  fetchCajerosDelNegocio,
  fetchFilasCortes,
  type CajeroCortes,
  type FilaCorte,
} from "../services/cortes-service";
import { CorteDetalleDialog } from "./corte-detalle-dialog";

const PERIODOS: Periodo[] = ["dia", "semana", "mes", "trimestre", "ano"];
const SIN_FILTRO = "__todos__";

/**
 * Pantalla «Cortes» de Finanzas: los cortes del negocio por cajero y sucursal,
 * con las cifras por método de pago. Solo la ve el dueño (SUPER_ADMIN).
 */
export function CortesTab({ tenantId }: { tenantId: string }) {
  const t = useTranslations("finances.cuts");
  // Nombres de dias y mes del calendario: los mismos de Reportes.
  const tr = useTranslations("reports");
  const locale = useLocale();
  const { formatear } = useMoneda();
  const { activas, hayVarias } = useSucursal();

  const [periodo, setPeriodo] = useState<Periodo>("mes");
  // Dia elegido en el calendario (solo con periodo «dia»).
  const [dia, setDia] = useState<Date | null>(null);
  const [usuarioId, setUsuarioId] = useState<string | null>(null);
  const [sucursalId, setSucursalId] = useState<string | null>(null);
  const [cajeros, setCajeros] = useState<CajeroCortes[]>([]);
  const [filas, setFilas] = useState<FilaCorte[]>([]);
  const [cargando, setCargando] = useState(true);
  const [actualizadoEn, setActualizadoEn] = useState<Date | null>(null);
  const [detalle, setDetalle] = useState<FilaCorte | null>(null);
  // Solo se aplica la respuesta de la última petición (cambios rápidos de filtro).
  const peticion = useRef(0);

  useEffect(() => {
    let vigente = true;
    fetchCajerosDelNegocio(tenantId)
      .then((c) => {
        if (vigente) setCajeros(c);
      })
      .catch(() => {
        if (vigente) setCajeros([]);
      });
    return () => {
      vigente = false;
    };
  }, [tenantId]);

  const cargar = useCallback(async () => {
    const id = ++peticion.current;
    const rango = rangoDePeriodo(periodo, dia ?? new Date());
    if (!rango) return;
    setCargando(true);
    try {
      const datos = await fetchFilasCortes(
        tenantId,
        { desde: rango.desde, hasta: rango.hasta, usuarioId, sucursalId },
        cajeros
      );
      if (id === peticion.current) {
        setFilas(datos);
        setActualizadoEn(new Date());
      }
    } catch (error) {
      if (id === peticion.current) {
        toast.error(error instanceof Error ? error.message : t("error"));
      }
    } finally {
      if (id === peticion.current) setCargando(false);
    }
  }, [tenantId, periodo, dia, usuarioId, sucursalId, cajeros, t]);

  useEffect(() => {
    const t0 = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(t0);
  }, [cargar]);

  // «En vivo»: cada 30 s mientras la pestaña esté visible, y al volver a ella.
  // Las ventas no van por Realtime (el total de la caja sale del RPC), así que se consulta.
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === "visible") void cargar();
    };
    const intervalo = window.setInterval(alVolver, 30_000);
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      window.clearInterval(intervalo);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [cargar]);

  const resumen = useMemo(() => {
    const cerrados: CorteParaResumen[] = filas
      .filter((f) => !f.abierta)
      .map((f) => ({
        efectivo: f.cifras.efectivo,
        diferencia: f.cifras.diferencia ?? 0,
        totales: f.totales,
      }));
    return resumenCortes(cerrados);
  }, [filas]);

  const opcionesCajeros = [
    { value: SIN_FILTRO, label: t("todos") },
    ...cajeros.map((c) => ({ value: c.user_id, label: c.etiqueta })),
  ];
  const opcionesSucursal = [
    { value: SIN_FILTRO, label: t("todas") },
    ...activas.map((s) => ({ value: s.id, label: s.nombre })),
  ];
  // Con un dia elegido, la opcion «dia» muestra esa fecha (como en Reportes).
  const opcionesPeriodo = PERIODOS.map((p) => ({
    value: p,
    label: p === "dia" && dia ? formatShortDate(dia, localeIntl(locale)) : t(`periodos.${p}`),
  }));

  const metodos: Array<[string, number]> = (
    [
      ["debit", resumen.porMetodo.tarjetaDebito],
      ["credit", resumen.porMetodo.tarjetaCredito],
      ["card", resumen.porMetodo.tarjetaOtra],
      ["transfer", resumen.porMetodo.transferencia],
      ["onCredit", resumen.porMetodo.credito],
    ] as Array<[keyof TotalesMetodo | string, number]>
  )
    .filter(([, monto]) => monto > 0)
    .map(([clave, monto]) => [t(`metodos.${clave}`), monto]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-end gap-2">
        {actualizadoEn && (
          <span className="text-xs text-muted-foreground">
            {t("actualizado", {
              hora: actualizadoEn.toLocaleTimeString(localeIntl(locale), {
                timeZone: "America/Mexico_City",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              }),
            })}
          </span>
        )}
        <BotonActualizar onActualizar={cargar} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-40 flex-1 space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{t("periodo")}</p>
          <SelectSimple
            value={periodo}
            onChange={(v) => {
              if (!v) return;
              setPeriodo(v as Periodo);
              if (v !== "dia") setDia(null);
            }}
            opciones={opcionesPeriodo}
            ariaLabel={t("periodo")}
          />
        </div>
        <div className="pb-0.5">
          <CalendarioDia
            fechaElegida={dia}
            locale={localeIntl(locale)}
            onSeleccionar={(d) => {
              setDia(d);
              setPeriodo("dia");
            }}
            etiquetaDia={(n) => tr(`calendarDays.${n}`)}
            etiquetaBoton={tr("selectDay")}
          />
        </div>
        <div className="min-w-40 flex-1 space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{t("cajero")}</p>
          <SelectSimple
            value={usuarioId ?? SIN_FILTRO}
            onChange={(v) => setUsuarioId(!v || v === SIN_FILTRO ? null : v)}
            opciones={opcionesCajeros}
            ariaLabel={t("cajero")}
          />
        </div>
        {hayVarias && (
          <div className="min-w-40 flex-1 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{t("sucursal")}</p>
            <SelectSimple
              value={sucursalId ?? SIN_FILTRO}
              onChange={(v) => setSucursalId(!v || v === SIN_FILTRO ? null : v)}
              opciones={opcionesSucursal}
              ariaLabel={t("sucursal")}
            />
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="space-y-1 p-4">
            <p className="text-xs text-muted-foreground">{t("cortesCount", { n: resumen.cortes })}</p>
            <p className="text-lg font-semibold font-mono tabular-nums">{formatear(resumen.totalVendido)}</p>
            <p className="text-xs text-muted-foreground">{t("totalVendido")}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1 p-4">
            <p className="text-xs text-muted-foreground">{t("porMetodo")}</p>
            <p className="font-mono text-sm tabular-nums">
              {t("metodos.efectivo")}: {formatear(resumen.porMetodo.efectivo)}
            </p>
            {metodos.map(([nombre, monto]) => (
              <p key={nombre} className="font-mono text-sm tabular-nums">
                {nombre}: {formatear(monto)}
              </p>
            ))}
            {resumen.sinDesglose > 0 && (
              <p className="text-[11px] text-muted-foreground">
                {t("sinDesgloseCuenta", { n: resumen.sinDesglose })}
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1 p-4">
            <p className="text-xs text-muted-foreground">{t("otrosMedios")}</p>
            <p className="text-lg font-semibold font-mono tabular-nums">
              {formatear(totalNoEfectivo(resumen.porMetodo))}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1 p-4">
            <p className="text-xs text-muted-foreground">{t("diferencias")}</p>
            <p
              className={`text-lg font-semibold font-mono tabular-nums ${
                cuadreDe(resumen.diferencias) === "cuadra"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : cuadreDe(resumen.diferencias) === "faltan"
                    ? "text-red-600 dark:text-red-400"
                    : "text-amber-600 dark:text-amber-400"
              }`}
            >
              {formatear(resumen.diferencias)}
            </p>
          </CardContent>
        </Card>
      </div>

      {cargando && filas.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t("cargando")}</p>
      ) : filas.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t("vacio")}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {filas.map((f) => {
            const cuadre = f.cifras.diferencia === null ? null : cuadreDe(f.cifras.diferencia);
            return (
              <li key={f.caja.id}>
                <button
                  type="button"
                  onClick={() => setDetalle(f)}
                  className="flex w-full flex-col gap-1 px-4 py-3 text-left text-sm transition-colors hover:bg-muted sm:flex-row sm:items-center sm:gap-4"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{f.cajero}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {f.sucursalNombre ? `${f.sucursalNombre} · ` : ""}
                      {f.abierta
                        ? `${t("abierta")} · ${t("enVivo")}`
                        : new Date(f.caja.fecha_cierre ?? f.caja.fecha_apertura).toLocaleString(localeIntl(locale), {
                            timeZone: "America/Mexico_City",
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs tabular-nums sm:text-sm">
                    <span>
                      {t("colEfectivo")}: {formatear(f.cifras.efectivo)}
                    </span>
                    <span>
                      {t("colOtros")}:{" "}
                      {f.totales ? formatear(totalNoEfectivo(f.totales)) : t("sinDesgloseCorto")}
                    </span>
                    <span>
                      {t("colEsperado")}: {formatear(f.cifras.esperado)}
                    </span>
                    <span>
                      {t("colReal")}: {f.cifras.real === null ? "—" : formatear(f.cifras.real)}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 text-xs font-semibold ${
                      cuadre === null
                        ? "text-muted-foreground"
                        : cuadre === "cuadra"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : cuadre === "faltan"
                            ? "text-red-600 dark:text-red-400"
                            : "text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {cuadre === null
                      ? t("enCaja")
                      : cuadre === "cuadra"
                        ? t("cuadra")
                        : `${t(cuadre)} ${formatear(Math.abs(f.cifras.diferencia ?? 0))}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <CorteDetalleDialog fila={detalle} onOpenChange={(abierto) => !abierto && setDetalle(null)} />
    </div>
  );
}
