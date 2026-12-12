"use client";

import { useMemo, useState } from "react";
import { CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  formatMonthYear,
  getDaysInMonth,
  getFirstDayOfMonth,
  isDateAfterOrEqual,
  isSameDay,
} from "@/lib/periodo";

/** Dias de la semana, de lunes a domingo, en el orden de la cuadricula. */
const DIAS = ["0", "1", "2", "3", "4", "5", "6"] as const;

/**
 * Boton de calendario para elegir UN dia (mismo aspecto que el de Reportes).
 * Los dias de hoy en adelante no se pueden elegir. `locale` es el de
 * `localeIntl` ("es-MX" | "en-US"); `etiquetaDia(n)` da el nombre corto del
 * dia n (0 = lunes) y `etiquetaBoton` el texto accesible del boton.
 */
export function CalendarioDia({
  fechaElegida,
  onSeleccionar,
  locale,
  etiquetaDia,
  etiquetaBoton,
  hoy = new Date(),
}: {
  fechaElegida: Date | null;
  onSeleccionar: (dia: Date) => void;
  locale: "es-MX" | "en-US";
  etiquetaDia: (n: string) => string;
  etiquetaBoton: string;
  hoy?: Date;
}) {
  const [abierto, setAbierto] = useState(false);
  const [mes, setMes] = useState(() => new Date(hoy));

  const dias = useMemo(() => {
    const year = mes.getFullYear();
    const month = mes.getMonth();
    const total = getDaysInMonth(year, month);
    const primero = getFirstDayOfMonth(year, month);
    const celdas: Array<{ date: Date | null; disabled: boolean; esHoy: boolean }> = [];
    for (let i = 0; i < primero; i++) celdas.push({ date: null, disabled: true, esHoy: false });
    for (let d = 1; d <= total; d++) {
      const date = new Date(year, month, d);
      celdas.push({
        date,
        disabled: isDateAfterOrEqual(date, hoy),
        esHoy: isSameDay(date, hoy),
      });
    }
    return celdas;
  }, [mes, hoy]);

  const puedeAvanzar = useMemo(() => {
    const siguiente = new Date(mes);
    siguiente.setMonth(siguiente.getMonth() + 1);
    return !isDateAfterOrEqual(
      new Date(siguiente.getFullYear(), siguiente.getMonth(), 1),
      new Date(hoy.getFullYear(), hoy.getMonth(), 1)
    );
  }, [mes, hoy]);

  const mover = (meses: number) =>
    setMes((prev) => {
      const next = new Date(prev);
      next.setMonth(next.getMonth() + meses);
      return next;
    });

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger
        render={<Button variant="outline" size="sm" className="h-8 w-8 p-0" aria-label={etiquetaBoton} />}
      >
        <CalendarIcon className="h-3.5 w-3.5" />
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0">
        <div className="p-3">
          <div className="mb-3 flex items-center justify-between">
            <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => mover(-1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm font-medium capitalize">{formatMonthYear(mes, locale)}</span>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0"
              disabled={!puedeAvanzar}
              onClick={() => mover(1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          <div className="mb-1 grid grid-cols-7 gap-0.5">
            {DIAS.map((d) => (
              <div key={d} className="py-1 text-center text-[10px] font-medium text-muted-foreground">
                {etiquetaDia(d)}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5">
            {dias.map((celda, i) => {
              if (!celda.date) return <div key={`vacio-${i}`} />;
              const seleccionado = fechaElegida !== null && isSameDay(celda.date, fechaElegida);
              return (
                <button
                  key={celda.date.toISOString()}
                  type="button"
                  disabled={celda.disabled}
                  onClick={() => {
                    if (celda.date) onSeleccionar(celda.date);
                    setAbierto(false);
                  }}
                  className={`relative h-8 w-8 rounded-md text-xs font-medium transition-colors ${
                    celda.disabled
                      ? "cursor-not-allowed text-muted-foreground/30"
                      : "cursor-pointer text-foreground hover:bg-accent"
                  } ${seleccionado ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""} ${
                    celda.esHoy && !seleccionado ? "ring-1 ring-ring" : ""
                  }`}
                >
                  {celda.date.getDate()}
                </button>
              );
            })}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
