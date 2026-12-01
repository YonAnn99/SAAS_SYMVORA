"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useMoneda } from "@/hooks/use-moneda";
import type { EstadoDinamicas } from "@/features/lealtad/lealtad-service";

/**
 * Dinámicas de UNA tarjeta (plan especial, migración 153): saldo de puntos, nivel, regla VIP y permisos,
 * y ajuste manual de puntos con motivo. Las escrituras van por RPC; la base valida todo.
 */
export function DinamicasTarjeta({ tarjetaId, puedeConfigurar }: { tarjetaId: string; puedeConfigurar: boolean }) {
  const t = useTranslations("customers.loyalty.dinamicas.tarjeta");
  const { formatear } = useMoneda();
  const [estado, setEstado] = useState<EstadoDinamicas | null>(null);
  const [cargando, setCargando] = useState(true);
  const [vip, setVip] = useState("");
  const [permiteNiveles, setPermiteNiveles] = useState(true);
  const [permiteCashback, setPermiteCashback] = useState(true);
  const [cantidad, setCantidad] = useState("");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const aplicarEstado = (e: EstadoDinamicas) => {
    setEstado(e);
    setVip(e.regla_vip ?? "");
    setPermiteNiveles(e.permite_niveles);
    setPermiteCashback(e.permite_cashback);
  };

  useEffect(() => {
    let vigente = true;
    (async () => {
      try {
        const { data, error } = await createSupabaseBrowserClient().rpc("estado_dinamicas_tarjeta", {
          p_tarjeta_id: tarjetaId,
        });
        if (error) throw error;
        const e = data as EstadoDinamicas | null;
        if (vigente && e?.dinamicas) aplicarEstado(e);
      } catch {
        if (vigente) toast.error(t("errorCargar"));
      } finally {
        if (vigente) setCargando(false);
      }
    })();
    return () => {
      vigente = false;
    };
  }, [tarjetaId, t]);

  const guardarPermisos = async () => {
    setOcupado(true);
    try {
      const { data, error } = await createSupabaseBrowserClient().rpc("configurar_tarjeta_dinamicas", {
        p_tarjeta_id: tarjetaId,
        p_regla_vip: vip.trim() || null,
        p_permite_niveles: permiteNiveles,
        p_permite_cashback: permiteCashback,
      });
      if (error) throw error;
      aplicarEstado(data as EstadoDinamicas);
      toast.success(t("guardado"));
    } catch (error) {
      toast.error(t("errorGuardar", { detalle: error instanceof Error ? error.message : "" }));
    } finally {
      setOcupado(false);
    }
  };

  const cambiarCupon = async (activo: boolean) => {
    setOcupado(true);
    try {
      const { data, error } = await createSupabaseBrowserClient().rpc("emitir_cupon_lealtad", {
        p_tarjeta_id: tarjetaId,
        p_activo: activo,
      });
      if (error) throw error;
      aplicarEstado(data as EstadoDinamicas);
      toast.success(activo ? t("cuponEmitido") : t("cuponRetirado"));
    } catch (error) {
      toast.error(t("errorCupon", { detalle: error instanceof Error ? error.message : "" }));
    } finally {
      setOcupado(false);
    }
  };

  const ajustar = async () => {
    const cant = Math.trunc(Number(cantidad));
    if (!Number.isFinite(cant) || cant === 0) {
      toast.error(t("cantidadInvalida"));
      return;
    }
    setOcupado(true);
    try {
      const { data, error } = await createSupabaseBrowserClient().rpc("ajustar_puntos_lealtad", {
        p_tarjeta_id: tarjetaId,
        p_cantidad: cant,
        p_nota: motivo,
      });
      if (error) throw error;
      aplicarEstado(data as EstadoDinamicas);
      setCantidad("");
      setMotivo("");
      toast.success(t("ajusteOk"));
    } catch (error) {
      toast.error(t("errorAjuste", { detalle: error instanceof Error ? error.message : "" }));
    } finally {
      setOcupado(false);
    }
  };

  if (cargando) {
    return (
      <div className="flex justify-center py-4">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />
      </div>
    );
  }
  if (!estado) return null;

  return (
    <div className="space-y-4 rounded-lg border border-border p-3">
      <div className="space-y-1 text-sm">
        <p className="font-medium">
          {t("saldo", { nombre: estado.nombre_puntos, puntos: estado.puntos, pesos: formatear(estado.puntos) })}
        </p>
        <p className="text-xs text-muted-foreground">
          {estado.nivel
            ? t("nivelActual", { nombre: estado.nivel.nombre, pct: estado.nivel.descuento_pct })
            : t("sinNivel")}
          {estado.siguiente_nivel
            ? ` · ${t("siguiente", { nombre: estado.siguiente_nivel.nombre, monto: formatear(estado.siguiente_nivel.gasto_minimo) })}`
            : ""}
        </p>
      </div>

      <div className="space-y-3 border-t border-border pt-3">
        <p className="text-sm font-medium">{t("vipTitulo")}</p>
        <div className="space-y-1">
          <Label className="text-xs">{t("reglaVip")}</Label>
          <Input value={vip} maxLength={80} disabled={!puedeConfigurar} onChange={(e) => setVip(e.target.value)} placeholder={t("reglaVipPlaceholder")} />
          <p className="text-[11px] text-muted-foreground">{t("vipAyuda")}</p>
        </div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="t-niveles" className="text-sm">{t("permiteNiveles")}</Label>
          <Switch id="t-niveles" checked={permiteNiveles} disabled={!puedeConfigurar} onCheckedChange={setPermiteNiveles} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="t-cashback" className="text-sm">{t("permiteCashback")}</Label>
          <Switch id="t-cashback" checked={permiteCashback} disabled={!puedeConfigurar} onCheckedChange={setPermiteCashback} />
        </div>
        {puedeConfigurar && (
          <div className="flex justify-end">
            <Button type="button" size="sm" onClick={guardarPermisos} disabled={ocupado}>
              {t("guardarPermisos")}
            </Button>
          </div>
        )}
      </div>

      {puedeConfigurar && (estado.inactiva || estado.cupon_disponible) && (
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <p className="text-sm">
            {estado.cupon_disponible ? t("cuponActivo", { pct: estado.reactivacion_pct }) : t("cuponInactiva", { dias: estado.reactivacion_dias })}
          </p>
          <Button type="button" size="sm" variant={estado.cupon_disponible ? "outline" : "default"} disabled={ocupado} onClick={() => cambiarCupon(!estado.cupon_disponible)}>
            {estado.cupon_disponible ? t("retirarCupon") : t("emitirCupon")}
          </Button>
        </div>
      )}

      {puedeConfigurar && (
        <div className="space-y-3 border-t border-border pt-3">
          <p className="text-sm font-medium">{t("ajusteTitulo")}</p>
          <p className="text-[11px] text-muted-foreground">{t("ajusteAyuda")}</p>
          <div className="grid grid-cols-[7rem_1fr] gap-2">
            <div>
              <Label className="text-xs">{t("cantidad")}</Label>
              <Input type="number" step={1} value={cantidad} onChange={(e) => setCantidad(e.target.value)} placeholder="+10 / -5" />
            </div>
            <div>
              <Label className="text-xs">{t("motivo")}</Label>
              <Input value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder={t("motivoPlaceholder")} />
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="button" size="sm" onClick={ajustar} disabled={ocupado || !cantidad || motivo.trim().length < 3}>
              {t("aplicarAjuste")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
