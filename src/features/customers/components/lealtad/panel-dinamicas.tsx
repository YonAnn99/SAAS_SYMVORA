"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * Dinámicas del plan especial (migración 153): niveles por gasto histórico, cashback en puntos y su
 * bienvenida. Lo ve solo el negocio con `tenants.plan_especial = 'armada'` (lo decide el padre).
 * Lee con RLS (SELECT) y guarda por RPC `guardar_config_dinamicas`, que valida todo en la base.
 */

interface Nivel {
  nombre: string;
  descuento_pct: number;
  gasto_minimo: number;
}

interface Config {
  niveles_activos: boolean;
  cashback_activo: boolean;
  cashback_pct: number;
  puntos_por_peso: number;
  puntos_para_un_peso: number;
  puntos_bienvenida: number;
  nombre_puntos: string;
  mostrar_gasto_en_pase: boolean;
  promo_activa: boolean;
  promo_texto: string;
  promo_inicio: string;
  promo_fin: string;
  cumple_activo: boolean;
  cumple_texto: string;
  compartida_activa: boolean;
  compartida_bono_pts: number;
  reactivacion_dias: number;
  reactivacion_pct: number;
}

const CONFIG_INICIAL: Config = {
  niveles_activos: false,
  cashback_activo: false,
  cashback_pct: 5,
  puntos_por_peso: 1,
  puntos_para_un_peso: 1,
  puntos_bienvenida: 50,
  nombre_puntos: "Puntos",
  mostrar_gasto_en_pase: true,
  promo_activa: false,
  promo_texto: "",
  promo_inicio: "",
  promo_fin: "",
  cumple_activo: false,
  cumple_texto: "",
  compartida_activa: false,
  compartida_bono_pts: 50,
  reactivacion_dias: 45,
  reactivacion_pct: 25,
};

const NIVELES_INICIALES: Nivel[] = [{ nombre: "Principiante", descuento_pct: 5, gasto_minimo: 0 }];

export function PanelDinamicas({ tenantId, puedeConfigurar }: { tenantId: string; puedeConfigurar: boolean }) {
  const t = useTranslations("customers.loyalty.dinamicas");
  const [config, setConfig] = useState<Config>(CONFIG_INICIAL);
  const [niveles, setNiveles] = useState<Nivel[]>(NIVELES_INICIALES);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vigente = true;
    const supabase = createSupabaseBrowserClient();
    Promise.all([
      supabase
        .from("config_dinamicas_lealtad")
        .select("niveles_activos, cashback_activo, cashback_pct, puntos_por_peso, puntos_para_un_peso, puntos_bienvenida, nombre_puntos, mostrar_gasto_en_pase, promo_activa, promo_texto, promo_inicio, promo_fin, cumple_activo, cumple_texto, compartida_activa, compartida_bono_pts, reactivacion_dias, reactivacion_pct")
        .eq("tenant_id", tenantId)
        .maybeSingle(),
      supabase
        .from("niveles_lealtad")
        .select("nombre, descuento_pct, gasto_minimo")
        .eq("tenant_id", tenantId)
        .order("gasto_minimo", { ascending: true }),
    ])
      .then(([cfg, niv]) => {
        if (!vigente) return;
        if (cfg.data) {
          const c = cfg.data as Record<string, unknown>;
          setConfig({
            ...CONFIG_INICIAL,
            ...(c as Partial<Config>),
            cashback_pct: Number(c.cashback_pct),
            puntos_por_peso: Number(c.puntos_por_peso),
            puntos_para_un_peso: Number(c.puntos_para_un_peso ?? 1),
            puntos_bienvenida: Number(c.puntos_bienvenida),
            promo_texto: (c.promo_texto as string | null) ?? "",
            promo_inicio: (c.promo_inicio as string | null) ?? "",
            promo_fin: (c.promo_fin as string | null) ?? "",
            cumple_texto: (c.cumple_texto as string | null) ?? "",
            compartida_bono_pts: Number(c.compartida_bono_pts ?? 50),
            reactivacion_dias: Number(c.reactivacion_dias ?? 45),
            reactivacion_pct: Number(c.reactivacion_pct ?? 25),
          });
        }
        if (niv.data && niv.data.length > 0) {
          setNiveles(
            (niv.data as Array<Nivel & { descuento_pct: number | string; gasto_minimo: number | string }>).map((n) => ({
              nombre: n.nombre,
              descuento_pct: Number(n.descuento_pct),
              gasto_minimo: Number(n.gasto_minimo),
            }))
          );
        }
      })
      .catch(() => vigente && toast.error(t("errorCargar")))
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, [tenantId, t]);

  const cambiarNivel = (i: number, campo: keyof Nivel, valor: string) => {
    setNiveles((prev) =>
      prev.map((n, j) => (j === i ? { ...n, [campo]: campo === "nombre" ? valor : Number(valor) } : n))
    );
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("guardar_config_dinamicas", {
        p_tenant_id: tenantId,
        p_config: config,
        p_niveles: niveles,
      });
      if (error) throw error;
      toast.success(t("guardado"));
    } catch (error) {
      toast.error(t("errorGuardar", { detalle: error instanceof Error ? error.message : "" }));
    } finally {
      setGuardando(false);
    }
  };

  if (cargando) {
    return (
      <div className="flex justify-center py-6">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="w-full space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-medium">{t("nivelesTitulo")}</p>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="niveles-on" className="text-sm">{t("nivelesActivos")}</Label>
          <Switch
            id="niveles-on"
            checked={config.niveles_activos}
            disabled={!puedeConfigurar}
            onCheckedChange={(v) => setConfig({ ...config, niveles_activos: v })}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="gasto-on" className="text-sm">{t("mostrarGasto")}</Label>
          <Switch
            id="gasto-on"
            checked={config.mostrar_gasto_en_pase}
            disabled={!puedeConfigurar}
            onCheckedChange={(v) => setConfig({ ...config, mostrar_gasto_en_pase: v })}
          />
        </div>
        <div className="space-y-2">
          {niveles.map((n, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_2rem] items-end gap-2">
              <div>
                <Label className="text-xs">{t("nombreNivel")}</Label>
                <Input value={n.nombre} disabled={!puedeConfigurar} maxLength={40} onChange={(e) => cambiarNivel(i, "nombre", e.target.value)} />
              </div>
              <div>
                <Label className="text-xs">{t("porcentaje")}</Label>
                <Input type="number" min={0} max={50} step="0.5" value={n.descuento_pct} disabled={!puedeConfigurar} onChange={(e) => cambiarNivel(i, "descuento_pct", e.target.value)} />
              </div>
              <div>
                <Label className="text-xs">{t("desde")}</Label>
                <Input type="number" min={0} step="100" value={n.gasto_minimo} disabled={!puedeConfigurar || i === 0} onChange={(e) => cambiarNivel(i, "gasto_minimo", e.target.value)} />
              </div>
              {puedeConfigurar && niveles.length > 1 && i > 0 ? (
                <Button type="button" variant="ghost" size="icon" aria-label={t("quitarNivel")} onClick={() => setNiveles(niveles.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : (
                <span />
              )}
            </div>
          ))}
          {puedeConfigurar && niveles.length < 10 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => setNiveles([...niveles, { nombre: t("nuevoNivel"), descuento_pct: 0, gasto_minimo: 0 }])}
            >
              <Plus className="h-3.5 w-3.5" /> {t("agregarNivel")}
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-medium">{t("cashbackTitulo")}</p>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="cashback-on" className="text-sm">{t("cashbackActivo")}</Label>
          <Switch
            id="cashback-on"
            checked={config.cashback_activo}
            disabled={!puedeConfigurar}
            onCheckedChange={(v) => setConfig({ ...config, cashback_activo: v })}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">{t("cashbackPct")}</Label>
            <Input type="number" min={0} max={50} step="0.5" value={config.cashback_pct} disabled={!puedeConfigurar} onChange={(e) => setConfig({ ...config, cashback_pct: Number(e.target.value) })} />
          </div>
          <div>
            <Label className="text-xs">{t("bienvenida")}</Label>
            <Input type="number" min={0} max={10000} value={config.puntos_bienvenida} disabled={!puedeConfigurar} onChange={(e) => setConfig({ ...config, puntos_bienvenida: Number(e.target.value) })} />
          </div>
          <div>
            <Label className="text-xs">{t("nombrePuntos")}</Label>
            <Input value={config.nombre_puntos} maxLength={40} disabled={!puedeConfigurar} onChange={(e) => setConfig({ ...config, nombre_puntos: e.target.value })} />
          </div>
          <div>
            <Label className="text-xs">{t("puntosParaUnPeso")}</Label>
            <Input type="number" min={1} max={1000} step={1} value={config.puntos_para_un_peso} disabled={!puedeConfigurar} onChange={(e) => setConfig({ ...config, puntos_para_un_peso: Math.min(1000, Math.max(1, Math.floor(Number(e.target.value) || 1))) })} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t("ayudaCashback", { puntos: config.puntos_para_un_peso })}</p>
      </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-medium">{t("promoTitulo")}</p>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="promo-on" className="text-sm">{t("promoActiva")}</Label>
          <Switch id="promo-on" checked={config.promo_activa} disabled={!puedeConfigurar} onCheckedChange={(v) => setConfig({ ...config, promo_activa: v })} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Label className="text-xs">{t("promoTexto")}</Label>
            <Input value={config.promo_texto} maxLength={80} disabled={!puedeConfigurar} onChange={(e) => setConfig({ ...config, promo_texto: e.target.value })} placeholder={t("promoEjemplo")} />
          </div>
          <div>
            <Label className="text-xs">{t("promoInicio")}</Label>
            <Input type="date" value={config.promo_inicio} disabled={!puedeConfigurar} onChange={(e) => setConfig({ ...config, promo_inicio: e.target.value })} />
          </div>
          <div>
            <Label className="text-xs">{t("promoFin")}</Label>
            <Input type="date" value={config.promo_fin} disabled={!puedeConfigurar} onChange={(e) => setConfig({ ...config, promo_fin: e.target.value })} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t("promoAyuda")}</p>
      </div>

      <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-medium">{t("cumpleTitulo")}</p>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="cumple-on" className="text-sm">{t("cumpleActivo")}</Label>
          <Switch id="cumple-on" checked={config.cumple_activo} disabled={!puedeConfigurar} onCheckedChange={(v) => setConfig({ ...config, cumple_activo: v })} />
        </div>
        <div>
          <Label className="text-xs">{t("cumpleTexto")}</Label>
          <Input value={config.cumple_texto} maxLength={80} disabled={!puedeConfigurar} onChange={(e) => setConfig({ ...config, cumple_texto: e.target.value })} placeholder={t("cumpleEjemplo")} />
        </div>
        <p className="text-xs text-muted-foreground">{t("cumpleAyuda")}</p>
      </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-medium">{t("compartidaTitulo")}</p>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="comp-on" className="text-sm">{t("compartidaActiva")}</Label>
          <Switch id="comp-on" checked={config.compartida_activa} disabled={!puedeConfigurar} onCheckedChange={(v) => setConfig({ ...config, compartida_activa: v })} />
        </div>
        <div>
          <Label className="text-xs">{t("compartidaBono")}</Label>
          <Input type="number" min={0} max={10000} value={config.compartida_bono_pts} disabled={!puedeConfigurar} onChange={(e) => setConfig({ ...config, compartida_bono_pts: Number(e.target.value) })} />
        </div>
        <p className="text-xs text-muted-foreground">{t("compartidaAyuda")}</p>
      </div>

      <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-medium">{t("reactivacionTitulo")}</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">{t("reactivacionDias")}</Label>
            <Input type="number" min={7} max={365} value={config.reactivacion_dias} disabled={!puedeConfigurar} onChange={(e) => setConfig({ ...config, reactivacion_dias: Number(e.target.value) })} />
          </div>
          <div>
            <Label className="text-xs">{t("reactivacionPct")}</Label>
            <Input type="number" min={0} max={50} step="0.5" value={config.reactivacion_pct} disabled={!puedeConfigurar} onChange={(e) => setConfig({ ...config, reactivacion_pct: Number(e.target.value) })} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t("reactivacionAyuda")}</p>
      </div>
      </div>

      {puedeConfigurar && (
        <div className="flex justify-end">
          <Button type="button" onClick={guardar} disabled={guardando} className="gap-1.5">
            {guardando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t("guardar")}
          </Button>
        </div>
      )}
    </div>
  );
}
