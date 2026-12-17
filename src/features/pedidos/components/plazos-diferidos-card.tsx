"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { SpecularActionButton } from "@/components/ui/specular-action-button";
import {
  DIAS_MAX,
  DIAS_MIN,
  LARGO_NOMBRE_PLAZO,
  MAX_PLAZOS_DIFERIDOS,
  nuevoIdPlazo,
  validarPlazos,
  type PlazoCapturado,
  type PlazoDiferido,
} from "@/features/pedidos/pagos-diferidos";

/**
 * Editor de los plazos de «Pagos diferidos» (Configuración → Métodos de pago).
 * El negocio escribe un nombre libre y los días; al cobrar un pedido con diferido
 * salen solo estos plazos. La validación es la de `validarPlazos`; el servidor
 * vuelve a comprobarla al cobrar.
 */
export function PlazosDiferidosCard({
  valor,
  onGuardar,
}: {
  valor: PlazoDiferido[];
  onGuardar: (plazos: PlazoDiferido[]) => Promise<void>;
}) {
  const t = useTranslations("orders");
  const [filas, setFilas] = useState<PlazoCapturado[]>(() =>
    valor.map((p) => ({ id: p.id, nombre: p.nombre, dias: String(p.dias) }))
  );
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cambiar = (indice: number, parche: Partial<PlazoCapturado>) => {
    setError(null);
    setFilas((prev) => prev.map((f, i) => (i === indice ? { ...f, ...parche } : f)));
  };

  const quitar = (indice: number) => {
    setError(null);
    setFilas((prev) => prev.filter((_, i) => i !== indice));
  };

  const agregar = () => {
    setError(null);
    setFilas((prev) => [...prev, { id: nuevoIdPlazo(), nombre: "", dias: "" }]);
  };

  const guardar = async () => {
    const r = validarPlazos(filas);
    if (!r.ok) {
      setError(t("deferred.err." + r.error, { fila: r.indice + 1, max: MAX_PLAZOS_DIFERIDOS, largo: LARGO_NOMBRE_PLAZO, min: DIAS_MIN, dmax: DIAS_MAX }));
      return;
    }
    setGuardando(true);
    try {
      await onGuardar(r.plazos);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Card>
      <CardContent className="space-y-4 py-4">
        <div className="space-y-0.5">
          <p className="text-sm font-medium">{t("deferred.title")}</p>
          <p className="text-[11px] text-muted-foreground">{t("deferred.hint")}</p>
        </div>

        {filas.length === 0 && <p className="text-xs text-muted-foreground">{t("deferred.empty")}</p>}

        <div className="space-y-2">
          {filas.map((fila, i) => (
            <div key={fila.id} className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1 space-y-1">
                <span className="text-[11px] text-muted-foreground">{t("deferred.name")}</span>
                <Input
                  value={fila.nombre}
                  maxLength={LARGO_NOMBRE_PLAZO + 10}
                  placeholder={t("deferred.namePlaceholder")}
                  onChange={(e) => cambiar(i, { nombre: e.target.value })}
                />
              </label>
              <label className="w-28 space-y-1">
                <span className="text-[11px] text-muted-foreground">{t("deferred.days")}</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={DIAS_MIN}
                  max={DIAS_MAX}
                  value={fila.dias}
                  onChange={(e) => cambiar(i, { dias: e.target.value })}
                />
              </label>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("deferred.remove")}
                onClick={() => quitar(i)}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>

        {error && (
          <p className="text-xs text-red-700 dark:text-red-400" role="alert">
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {filas.length < MAX_PLAZOS_DIFERIDOS && (
            <SpecularActionButton tone="neutral" onClick={agregar}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("deferred.add")}
            </SpecularActionButton>
          )}
          <SpecularActionButton tone="principal" disabled={guardando} onClick={() => void guardar()}>
            {t("deferred.save")}
          </SpecularActionButton>
        </div>
      </CardContent>
    </Card>
  );
}
