"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TIPOS_ATRIBUTO, TIPO_COLOR, TIPO_PERSONALIZADO, sugerenciasDe } from "../../atributos-variante";
import {
  agregarValores,
  type FilaVariante,
  type ProblemaFilas,
} from "../../variantes-rapidas";

/** Tipos que se ofrecen en la lista rápida: Color y Personalizado necesitan más datos (muestras o nombre). */
const TIPOS_RAPIDOS = TIPOS_ATRIBUTO.map((t) => t.tipo).filter(
  (tipo) => tipo !== TIPO_COLOR && tipo !== TIPO_PERSONALIZADO
);

interface VariantesRapidasSeccionProps {
  activo: boolean;
  onActivoChange: (activo: boolean) => void;
  tipo: string;
  onTipoChange: (tipo: string) => void;
  filas: FilaVariante[];
  onFilasChange: (filas: FilaVariante[]) => void;
  /** Precio del producto: se copia a cada fila nueva. */
  precioBase: string;
  /** Primer problema de la lista (lo marca al guardar). */
  problema: ProblemaFilas | null;
}

/**
 * Variantes en la ventana «Crear producto»: un interruptor y, si está encendido,
 * la lista rápida (escribir o tocar sugerencias) con una fila por variante.
 * Lógica en `variantes-rapidas.ts`; el guardado lo hace el diálogo del producto.
 */
export function VariantesRapidasSeccion({
  activo,
  onActivoChange,
  tipo,
  onTipoChange,
  filas,
  onFilasChange,
  precioBase,
  problema,
}: VariantesRapidasSeccionProps) {
  const t = useTranslations("products.quickVariants");
  const [entrada, setEntrada] = useState("");
  const sugerencias = sugerenciasDe(tipo).filter(
    (valor) => !filas.some((f) => f.valor.trim().toLowerCase() === valor.toLowerCase())
  );

  const agregarEscritas = () => {
    if (!entrada.trim()) return;
    onFilasChange(agregarValores(filas, entrada, precioBase));
    setEntrada("");
  };

  const cambiarFila = (id: string, cambios: Partial<FilaVariante>) =>
    onFilasChange(filas.map((f) => (f.id === id ? { ...f, ...cambios } : f)));

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5">
          <Label className="text-xs">{t("switch")}</Label>
          <p className="text-[11px] text-muted-foreground">{t("switchHint")}</p>
        </div>
        <Switch checked={activo} onCheckedChange={onActivoChange} aria-label={t("switch")} />
      </div>

      {activo && (
        <>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("type")}</Label>
            <Select
              items={Object.fromEntries(TIPOS_RAPIDOS.map((x) => [x, x]))}
              value={tipo}
              onValueChange={(v) => v && onTipoChange(v)}
            >
              <SelectTrigger className="h-8 w-full text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIPOS_RAPIDOS.map((x) => (
                  <SelectItem key={x} value={x}>
                    {x}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("entry")}</Label>
            <div className="flex gap-2">
              <Input
                value={entrada}
                placeholder={t("entryPlaceholder")}
                onChange={(e) => setEntrada(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    agregarEscritas();
                  }
                }}
                className="h-8 text-sm"
              />
              <Button type="button" variant="outline" size="sm" className="h-8" onClick={agregarEscritas}>
                {t("add")}
              </Button>
            </div>
            {sugerencias.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                <span className="text-[11px] text-muted-foreground self-center">{t("suggestions")}</span>
                {sugerencias.map((valor) => (
                  <button
                    key={valor}
                    type="button"
                    onClick={() => onFilasChange(agregarValores(filas, valor, precioBase))}
                    className="rounded-full border border-border px-2 py-0.5 text-xs hover:bg-muted"
                  >
                    + {valor}
                  </button>
                ))}
              </div>
            )}
          </div>

          {filas.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("empty")}</p>
          ) : (
            <ul className="space-y-2">
              {filas.map((fila, i) => (
                <li
                  key={fila.id}
                  className={`rounded-md border p-2 space-y-1.5 ${
                    problema?.indice === i ? "border-amber-500" : "border-border"
                  }`}
                >
                  <div className="grid grid-cols-[1fr_6rem_4.5rem_auto] items-end gap-2">
                    <div className="space-y-1">
                      <Label className="text-[11px]">{t("colValue")}</Label>
                      <Input
                        value={fila.valor}
                        onChange={(e) => cambiarFila(fila.id, { valor: e.target.value })}
                        className="h-8 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">{t("colPrice")}</Label>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={fila.precio}
                        onChange={(e) => cambiarFila(fila.id, { precio: e.target.value })}
                        className="h-8 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">{t("colStock")}</Label>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        value={fila.stock}
                        onChange={(e) => cambiarFila(fila.id, { stock: e.target.value })}
                        className="h-8 text-sm"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      aria-label={t("remove")}
                      onClick={() => onFilasChange(filas.filter((f) => f.id !== fila.id))}
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">{t("colCode")}</Label>
                    <Input
                      value={fila.codigo}
                      onChange={(e) => cambiarFila(fila.id, { codigo: e.target.value })}
                      className="h-8 text-sm"
                    />
                  </div>
                  {problema?.indice === i && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">{problema.mensaje}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {filas.length > 0 && (
            <p className="text-[11px] text-muted-foreground">{t("count", { n: filas.length })}</p>
          )}
        </>
      )}
    </div>
  );
}

