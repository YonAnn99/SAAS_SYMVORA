"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { logActivity } from "@/lib/supabase/activity-logger";
import type { Caja, MovimientoCaja } from "../types/cash-register.types";
import {
  addMovement,
  calculateRegisterTotals,
  closeRegister,
  fetchActiveRegister,
  fetchMovements,
  fetchTotalesPorMetodo,
  getCurrentUserId,
  openRegister,
} from "../services/cash-register-service";
import { notifyCashRegisterChanged } from "./use-open-register";
import type { ConceptoSalida } from "../conceptos";
import { TOTALES_METODO_VACIOS, type TotalesMetodo } from "../totales-metodo";

export interface CashRegisterHookState {
  activeRegister: Caja | null;
  movements: MovimientoCaja[];
  /** Efectivo neto de ventas: lo único que suma al saldo esperado (mig. 163). */
  totalVentas: number;
  /** Lo cobrado por método, para mostrarlo aparte en el corte. */
  totalesMetodo: TotalesMetodo;
  totalEntradas: number;
  totalSalidas: number;
  saldoEsperado: number;
  loading: boolean;
  showOpenDialog: boolean;
  showMovementDialog: boolean;
  showCloseDialog: boolean;
  setShowOpenDialog: (open: boolean) => void;
  setShowMovementDialog: (open: boolean) => void;
  setShowCloseDialog: (open: boolean) => void;
  refetch: () => Promise<void>;
  handleOpenRegister: (
    fondoInicial: number,
    sucursalId?: string | null
  ) => Promise<Caja | null>;
  handleAddMovement: (
    tipo: "ENTRADA" | "SALIDA",
    monto: number,
    descripcion: string,
    concepto?: ConceptoSalida | null
  ) => Promise<void>;
  handleCloseRegister: (saldoReal: number, notasCierre: string) => Promise<void>;
}

/**
 * Abre la caja del usuario, con los avisos y el registro de actividad. Fuera
 * del hook para que el punto de venta la abra sin cargar todo el estado de
 * Finanzas (el dueño que cambia de sucursal la abre desde el propio POS).
 * Avisa a quien escuche (`notifyCashRegisterChanged`) para que recargue.
 */
export async function abrirCaja(
  tenantId: string | null,
  fondoInicial: number,
  sucursalId: string | null = null,
  textos: TextosAbrirCaja = TEXTOS_ABRIR_CAJA_ES
): Promise<Caja | null> {
  if (!tenantId) {
    toast.error(textos.sinNegocio);
    return null;
  }
  if (!(fondoInicial >= 0)) {
    toast.error(textos.fondoNegativo);
    return null;
  }
  try {
    const userId = await getCurrentUserId();
    if (!userId) {
      toast.error(textos.sinUsuario);
      return null;
    }

    const register = await openRegister(userId, tenantId, fondoInicial, sucursalId);
    await logActivity({
      action: "CREATE",
      entity: "caja",
      entityId: register.id,
      details: { fondo_inicial: fondoInicial, sucursal_id: sucursalId },
    });
    toast.success(textos.abierta);
    notifyCashRegisterChanged();
    return register;
  } catch (error) {
    // Postgres 23505: ya tiene una caja abierta en ese local (migracion 086).
    const code = (error as { code?: string } | null)?.code;
    toast.error(
      code === "23505"
        ? textos.yaAbierta
        : error instanceof Error
          ? error.message
          : (error as { message?: string } | null)?.message ?? textos.error
    );
    return null;
  }
}

/** Los avisos de `abrirCaja` (no es hook: el punto de venta tambien la llama). */
export interface TextosAbrirCaja {
  sinNegocio: string;
  fondoNegativo: string;
  sinUsuario: string;
  abierta: string;
  yaAbierta: string;
  error: string;
}

export const TEXTOS_ABRIR_CAJA_ES: TextosAbrirCaja = {
  sinNegocio: "No se pudo identificar el tenant",
  fondoNegativo: "El fondo inicial no puede ser negativo",
  sinUsuario: "No se pudo identificar el usuario",
  abierta: "Caja abierta correctamente. ¡Listo para vender!",
  yaAbierta: "Ya tienes una caja abierta en esa sucursal",
  error: "Error al abrir la caja",
};

/** Los avisos de `abrirCaja` en el idioma de la interfaz. */
export function useTextosAbrirCaja(): TextosAbrirCaja {
  const t = useTranslations("finances.openMsg");
  return {
    sinNegocio: t("noTenant"),
    fondoNegativo: t("negativeFloat"),
    sinUsuario: t("noUser"),
    abierta: t("opened"),
    yaAbierta: t("alreadyOpen"),
    error: t("error"),
  };
}

/**
 * La caja del usuario que se muestra y se opera.
 *
 * `sucursalId`: el usuario puede tener una caja abierta en cada local
 * (migracion 086). Con un local elegido se trabaja con la de ese local; con
 * `null` ("Todas", o un negocio de un solo local), con la mas reciente.
 */
export function useCashRegister(
  tenantId: string | null,
  sucursalId: string | null = null
): CashRegisterHookState {
  const t = useTranslations("finances.movementMsg");
  const textosAbrir = useTextosAbrirCaja();
  const [activeRegister, setActiveRegister] = useState<Caja | null>(null);
  const [movements, setMovements] = useState<MovimientoCaja[]>([]);
  const [totalesMetodo, setTotalesMetodo] = useState<TotalesMetodo>(TOTALES_METODO_VACIOS);
  const totalVentas = totalesMetodo.efectivo;
  const [loading, setLoading] = useState(true);
  const [showOpenDialog, setShowOpenDialog] = useState(false);
  const [showMovementDialog, setShowMovementDialog] = useState(false);
  const [showCloseDialog, setShowCloseDialog] = useState(false);

  // Al cambiar de sucursal rapido, la respuesta de la anterior puede llegar
  // despues: solo se aplica la de la ultima peticion.
  const peticion = useRef(0);
  const sucursalCargada = useRef<string | null | undefined>(undefined);

  const refetch = useCallback(async () => {
    const id = ++peticion.current;
    // Al cambiar de local no se deja a la vista (ni con "Cerrar caja" a mano)
    // la caja del anterior mientras llega la nueva.
    if (sucursalCargada.current !== sucursalId) {
      sucursalCargada.current = sucursalId;
      setLoading(true);
    }
    // Pase lo que pase, el "Cargando" se apaga (si esta sigue siendo la ultima
    // peticion): antes, sin usuario o con un error, se quedaba fijo hasta F5.
    try {
      const userId = await getCurrentUserId();
      if (!userId) return;

      const register = await fetchActiveRegister(userId, sucursalId);
      if (register) {
        const [movementData, ventasTotal] = await Promise.all([
          fetchMovements(register.id),
          fetchTotalesPorMetodo(
            register.tenant_id,
            userId,
            register.fecha_apertura,
            register.sucursal_id ?? null
          ),
        ]);
        if (id !== peticion.current) return;
        setActiveRegister(register);
        setMovements(movementData);
        setTotalesMetodo(ventasTotal);
      } else {
        if (id !== peticion.current) return;
        setActiveRegister(null);
        setMovements([]);
        setTotalesMetodo(TOTALES_METODO_VACIOS);
      }
    } finally {
      if (id === peticion.current) setLoading(false);
    }
  }, [sucursalId]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void refetch(), 0);
    return () => window.clearTimeout(timeout);
  }, [refetch]);

  const handleOpenRegister = useCallback(
    async (
      fondoInicial: number,
      sucursalId: string | null = null
    ): Promise<Caja | null> => {
      const register = await abrirCaja(tenantId, fondoInicial, sucursalId, textosAbrir);
      if (register) {
        setActiveRegister(register);
        setShowOpenDialog(false);
        void refetch();
      }
      return register;
    },
    [tenantId, refetch, textosAbrir]
  );

  const handleAddMovement = useCallback(
    async (
      tipo: "ENTRADA" | "SALIDA",
      monto: number,
      descripcion: string,
      concepto: ConceptoSalida | null = null
    ) => {
      if (!activeRegister) return;
      if (!(monto > 0)) {
        toast.error(t("amountPositive"));
        return;
      }
      if (!descripcion.trim()) {
        toast.error(t("descriptionRequired"));
        return;
      }
      await addMovement(activeRegister.id, tipo, monto, descripcion, concepto);
      await logActivity({
        action: "CREATE",
        entity: "movimiento_caja",
        entityName: descripcion,
        details: { tipo, monto, concepto, caja_id: activeRegister.id },
      });
      setShowMovementDialog(false);
      void refetch();
    },
    [activeRegister, refetch, t]
  );

  const { totalEntradas, totalSalidas } = useMemo(
    () => calculateRegisterTotals(movements),
    [movements]
  );

  const saldoEsperado =
    (activeRegister?.fondo_inicial ?? 0) +
    totalEntradas -
    totalSalidas +
    totalVentas;

  const handleCloseRegister = useCallback(
    async (saldoReal: number, notasCierre: string) => {
      if (!activeRegister) return;

      await closeRegister(activeRegister.id, {
        totalVentas,
        totalEntradas,
        totalSalidas,
        saldoEsperado,
        saldoReal,
        notasCierre: notasCierre || null,
        totalesMetodo,
      });
      await logActivity({
        action: "UPDATE",
        entity: "caja",
        entityId: activeRegister.id,
        details: { saldo_real: saldoReal, saldo_esperado: saldoEsperado, diferencia: saldoReal - saldoEsperado },
      });

      // Aviso del corte al dueño (si quien cierra no es el). Sin esperar: la
      // caja ya esta cerrada y un correo lento no debe frenar la pantalla. El
      // servidor lee las cifras de la base, decide si toca avisar y evita
      // duplicados (migracion 089).
      fetch("/api/email/cierre-caja", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cajaId: activeRegister.id }),
        keepalive: true,
      }).catch((err) => console.error("[caja] aviso de cierre no enviado:", err));

      setActiveRegister(null);
      setMovements([]);
      setTotalesMetodo(TOTALES_METODO_VACIOS);
      setShowCloseDialog(false);
      notifyCashRegisterChanged();
    },
    [activeRegister, totalVentas, totalesMetodo, totalEntradas, totalSalidas, saldoEsperado]
  );

  return {
    activeRegister,
    movements,
    totalVentas,
    totalesMetodo,
    totalEntradas,
    totalSalidas,
    saldoEsperado,
    loading,
    showOpenDialog,
    showMovementDialog,
    showCloseDialog,
    setShowOpenDialog,
    setShowMovementDialog,
    setShowCloseDialog,
    refetch,
    handleOpenRegister,
    handleAddMovement,
    handleCloseRegister,
  };
}