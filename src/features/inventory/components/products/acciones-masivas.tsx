"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { SpecularActionButton } from "@/components/ui/specular-action-button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { logActivity } from "@/lib/supabase/activity-logger";
import type { PlanQuitarCero } from "@/lib/codigo-barras";
import {
  aplicarQuitarCero,
  eliminarProductosEnBloque,
  planearCeroSeleccion,
} from "../../services/acciones-masivas-service";
import type { Producto } from "../../types/inventory.types";

/** Palabra que hay que escribir para confirmar un borrado masivo. */
const PALABRA_ELIMINAR = "ELIMINAR";

interface Props {
  tenantId: string;
  /** Productos seleccionados en la tabla (vacio = no se muestra nada). */
  seleccion: Producto[];
  /** Productos activos del negocio: si la seleccion es todos, se advierte. */
  totalActivos: number;
  /** Se llama tras aplicar un cambio, para refrescar la tabla. */
  onHecho: () => void | Promise<void>;
  /** Solo con `inventory.manage`. */
  puedeGestionar: boolean;
  /** Estilo del boton: escritorio (chico) o celular. */
  compacto?: boolean;
}

function mensajeDe(error: unknown, respaldo: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const m = (error as { message?: unknown }).message;
    if (typeof m === "string" && m) return m;
  }
  return respaldo;
}

/**
 * Dos acciones en bloque para la seleccion de Productos: quitar el 0 inicial
 * de los codigos de barras y eliminar los productos seleccionados. Cada una
 * abre su propio dialogo; ninguna escribe nada antes de la confirmacion.
 */
export function AccionesMasivas({
  tenantId,
  seleccion,
  totalActivos,
  onHecho,
  puedeGestionar,
  compacto = false,
}: Props) {
  const t = useTranslations("products.acciones");
  const [abierto, setAbierto] = useState<"cero" | "eliminar" | null>(null);

  if (!puedeGestionar || seleccion.length === 0) return null;

  const claseBoton = compacto ? "h-9 px-2.5 text-xs" : "h-8 px-3 text-xs";

  return (
    <>
      <SpecularActionButton
        tone="neutral"
        className={claseBoton}
        onClick={() => setAbierto("cero")}
        title={t("ceroTitulo")}
      >
        {t("ceroBoton")}
      </SpecularActionButton>
      <SpecularActionButton
        tone="destructive"
        className={claseBoton}
        onClick={() => setAbierto("eliminar")}
        title={t("eliminarTitulo")}
      >
        {t("eliminarBoton", { count: seleccion.length })}
      </SpecularActionButton>

      {/* Se montan solo al abrirse: cada apertura empieza con estado limpio. */}
      {abierto === "cero" && (
        <DialogCero
          onCerrar={() => setAbierto(null)}
          tenantId={tenantId}
          ids={seleccion.map((p) => p.id)}
          onHecho={onHecho}
        />
      )}
      {abierto === "eliminar" && (
        <DialogEliminar
          onCerrar={() => setAbierto(null)}
          tenantId={tenantId}
          ids={seleccion.map((p) => p.id)}
          vaciaCatalogo={seleccion.length >= totalActivos && totalActivos > 0}
          onHecho={onHecho}
        />
      )}
    </>
  );
}

function DialogCero({
  onCerrar,
  tenantId,
  ids,
  onHecho,
}: {
  onCerrar: () => void;
  tenantId: string;
  ids: string[];
  onHecho: () => void | Promise<void>;
}) {
  const t = useTranslations("products.acciones");
  const [plan, setPlan] = useState<PlanQuitarCero | null>(null);
  const [cargando, setCargando] = useState(true);
  const [aplicando, setAplicando] = useState(false);

  // Al montarse (al abrir) calcula el plan con datos frescos.
  useEffect(() => {
    let vigente = true;
    planearCeroSeleccion(tenantId, ids)
      .then((p) => vigente && setPlan(p))
      .catch((e: unknown) => {
        if (vigente) toast.error(mensajeDe(e, t("error")));
      })
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
    // Solo al abrir: la seleccion no cambia mientras el dialogo esta abierto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const aplicar = async () => {
    if (!plan || plan.cambiar.length === 0) return;
    setAplicando(true);
    try {
      const r = await aplicarQuitarCero(plan);
      void logActivity({
        action: "UPDATE",
        entity: "producto",
        entityName: `Quitó el cero inicial de ${r.actualizados} códigos de barras`,
      });
      toast.success(t("ceroHecho", { count: r.actualizados }));
      if (r.omitidosEnBase > 0) {
        toast.warning(t("ceroOmitidosBase", { count: r.omitidosEnBase }));
      }
      await onHecho();
      onCerrar();
    } catch (e: unknown) {
      toast.error(mensajeDe(e, t("error")));
    } finally {
      setAplicando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !aplicando && onCerrar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("ceroTitulo")}</DialogTitle>
          <DialogDescription>{t("ceroDescripcion")}</DialogDescription>
        </DialogHeader>

        {cargando || !plan ? (
          <p className="py-4 text-sm text-muted-foreground">{t("cargando")}</p>
        ) : (
          <div className="space-y-3 text-sm">
            <p>
              <strong>{t("ceroCambian", { count: plan.cambiar.length })}</strong>
            </p>
            {plan.cambiar.slice(0, 3).map((c) => (
              <p key={c.item.id} className="font-mono text-xs text-muted-foreground">
                {c.item.codigo} → {c.nuevo} <span className="font-sans">({c.item.nombre})</span>
              </p>
            ))}
            {plan.choques.length > 0 && (
              <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
                <p className="font-medium">{t("ceroChocan", { count: plan.choques.length })}</p>
                <ul className="mt-1 list-disc pl-4">
                  {plan.choques.slice(0, 5).map((c) => (
                    <li key={c.item.id}>{c.item.nombre}</li>
                  ))}
                </ul>
              </div>
            )}
            {plan.sinCambio.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("ceroSinCambio", { count: plan.sinCambio.length })}
              </p>
            )}
            {plan.cambiar.length === 0 && (
              <p className="text-muted-foreground">{t("ceroNada")}</p>
            )}
          </div>
        )}

        <DialogFooter>
          <SpecularActionButton tone="neutral" onClick={onCerrar} disabled={aplicando}>
            {t("cancelar")}
          </SpecularActionButton>
          <SpecularActionButton
            tone="principal"
            onClick={aplicar}
            disabled={aplicando || cargando || !plan || plan.cambiar.length === 0}
          >
            {aplicando
              ? t("aplicando")
              : t("ceroAplicar", { count: plan?.cambiar.length ?? 0 })}
          </SpecularActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogEliminar({
  onCerrar,
  tenantId,
  ids,
  vaciaCatalogo,
  onHecho,
}: {
  onCerrar: () => void;
  tenantId: string;
  ids: string[];
  vaciaCatalogo: boolean;
  onHecho: () => void | Promise<void>;
}) {
  const t = useTranslations("products.acciones");
  const [escrito, setEscrito] = useState("");
  const [borrando, setBorrando] = useState(false);

  const confirmado = escrito.trim().toUpperCase() === PALABRA_ELIMINAR;

  const eliminar = async () => {
    if (!confirmado) return;
    setBorrando(true);
    try {
      const r = await eliminarProductosEnBloque(tenantId, ids);
      void logActivity({
        action: "DELETE",
        entity: "producto",
        entityName: `Eliminó ${r.eliminados} productos y archivó ${r.archivados}`,
      });
      toast.success(t("eliminarHecho", { eliminados: r.eliminados, archivados: r.archivados }));
      await onHecho();
      onCerrar();
    } catch (e: unknown) {
      toast.error(mensajeDe(e, t("error")));
    } finally {
      setBorrando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !borrando && onCerrar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("eliminarTitulo")}</DialogTitle>
          <DialogDescription>{t("eliminarDescripcion", { count: ids.length })}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          {vaciaCatalogo && (
            <p className="rounded-md border border-red-600/40 bg-red-600/10 p-2.5 text-xs font-medium text-red-700 dark:text-red-300">
              {t("eliminarVaciaCatalogo")}
            </p>
          )}
          <p className="text-xs text-muted-foreground">{t("eliminarArchivos")}</p>
          <label className="block space-y-1.5">
            <span className="text-xs">{t("eliminarEscribe", { palabra: PALABRA_ELIMINAR })}</span>
            <Input
              value={escrito}
              onChange={(e) => setEscrito(e.target.value)}
              autoComplete="off"
              disabled={borrando}
            />
          </label>
        </div>

        <DialogFooter>
          <SpecularActionButton tone="neutral" onClick={onCerrar} disabled={borrando}>
            {t("cancelar")}
          </SpecularActionButton>
          <SpecularActionButton
            tone="destructive"
            onClick={eliminar}
            disabled={!confirmado || borrando}
          >
            {borrando ? t("borrando") : t("eliminarConfirmar", { count: ids.length })}
          </SpecularActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
