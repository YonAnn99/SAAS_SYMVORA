"use client";

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMoneda } from "@/hooks/use-moneda";
import { localeIntl } from "@/lib/idioma";
import type { MovimientoCaja } from "@/lib/types/database";
import { fetchMovements } from "../services/cash-register-service";
import type { FilaCorte } from "../services/cortes-service";
import { cuadreDe } from "../cortes";
import { totalNoEfectivo } from "../totales-metodo";
import { DesgloseMetodos } from "./desglose-metodos";

/** Un corte, con todo lo que se guardó al cerrar y sus movimientos. */
export function CorteDetalleDialog({
  fila,
  onOpenChange,
}: {
  fila: FilaCorte | null;
  onOpenChange: (abierto: boolean) => void;
}) {
  const t = useTranslations("finances.cuts");
  const locale = useLocale();
  const { formatear } = useMoneda();
  // Movimientos de UNA caja: el estado guarda a qué caja pertenece, así no hace falta
  // resetearlo dentro del efecto (y al cambiar de caja no se ve la lista anterior).
  const [carga, setCarga] = useState<{ cajaId: string | null; lista: MovimientoCaja[] }>({
    cajaId: null,
    lista: [],
  });

  const cajaId = fila?.caja.id ?? null;
  useEffect(() => {
    if (!cajaId) return;
    let vigente = true;
    fetchMovements(cajaId)
      .then((lista) => {
        if (vigente) setCarga({ cajaId, lista });
      })
      .catch(() => {
        if (vigente) setCarga({ cajaId, lista: [] });
      });
    return () => {
      vigente = false;
    };
  }, [cajaId]);

  const movimientos = carga.cajaId === cajaId ? carga.lista : [];
  const cargando = cajaId !== null && carga.cajaId !== cajaId;

  if (!fila) return null;
  const { caja, cifras, totales, abierta } = fila;
  const fecha = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString(localeIntl(locale), {
          timeZone: "America/Mexico_City",
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "—";
  const cuadre = cifras.diferencia === null ? null : cuadreDe(cifras.diferencia);
  const colorCuadre =
    cuadre === "cuadra"
      ? "text-emerald-600 dark:text-emerald-400"
      : cuadre === "faltan"
        ? "text-red-600 dark:text-red-400"
        : "text-amber-600 dark:text-amber-400";

  const fila1 = (etiqueta: string, valor: string, clase = "") => (
    <div className={`flex justify-between gap-3 py-1 text-sm ${clase}`}>
      <dt className="text-muted-foreground">{etiqueta}</dt>
      <dd className="font-mono tabular-nums">{valor}</dd>
    </div>
  );

  return (
    <Dialog open={fila !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">
            {t("detalle")}: {fila.cajero}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {fila.sucursalNombre ? `${fila.sucursalNombre} · ` : ""}
            {abierta ? t("abierta") : t("cerrada")}
          </DialogDescription>
        </DialogHeader>

        <dl className="divide-y">
          {fila1(t("apertura"), fecha(caja.fecha_apertura))}
          {fila1(t("cierre"), abierta ? "—" : fecha(caja.fecha_cierre))}
          {fila1(t("colFondo"), formatear(cifras.esperado - cifras.efectivo - cifras.entradas + cifras.salidas))}
          {fila1(t("colEfectivo"), `+${formatear(cifras.efectivo)}`)}
          {fila1(t("colEntradas"), `+${formatear(cifras.entradas)}`)}
          {fila1(t("colSalidas"), `-${formatear(cifras.salidas)}`)}
          {fila1(t("colEsperado"), formatear(cifras.esperado))}
          {fila1(t("colReal"), cifras.real === null ? "—" : formatear(cifras.real))}
          {cuadre !== null &&
            fila1(
              t("colDiferencia"),
              `${formatear(cifras.diferencia ?? 0)} · ${t(cuadre)}`,
              colorCuadre
            )}
        </dl>

        {totales ? (
          <div className="space-y-1">
            <DesgloseMetodos totales={totales} className="rounded-lg border p-3" />
            <p className="text-xs text-muted-foreground">
              {t("totalOtros")}: {formatear(totalNoEfectivo(totales))}
            </p>
          </div>
        ) : (
          <p className="rounded-lg border p-3 text-xs text-muted-foreground">{t("sinDesglose")}</p>
        )}

        {caja.notas_cierre && (
          <p className="text-sm">
            <span className="font-medium">{t("notas")}:</span> {caja.notas_cierre}
          </p>
        )}

        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{t("movimientos")}</p>
          {cargando ? (
            <p className="text-xs text-muted-foreground">{t("cargando")}</p>
          ) : movimientos.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("sinMovimientos")}</p>
          ) : (
            <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
              {movimientos.map((m) => (
                <li key={m.id} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate text-muted-foreground">
                    {m.tipo === "ENTRADA" ? t("entrada") : t("salida")} · {m.descripcion}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums">
                    {m.tipo === "ENTRADA" ? "+" : "-"}
                    {formatear(Number(m.monto))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
