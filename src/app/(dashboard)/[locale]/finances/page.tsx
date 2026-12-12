"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { toast } from "sonner";

import { SpecularActionButton } from "@/components/ui/specular-action-button";
import { useCurrentTenant } from "@/hooks/use-current-tenant";
import { useAccionRapida } from "@/hooks/use-accion-rapida";
import { useCashRegister } from "@/features/cash-register/hooks/use-cash-register";
import { CloseRegisterDialog } from "@/features/cash-register/components/close-register-dialog";
import { MovementDialog } from "@/features/cash-register/components/movement-dialog";
import { MovementsTable } from "@/features/cash-register/components/movements-table";
import { OpenRegisterDialog } from "@/features/cash-register/components/open-register-dialog";
import { CortesTab } from "@/features/cash-register/components/cortes-tab";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RegisterSummaryCards } from "@/features/cash-register/components/register-summary-cards";
import { OpenSinceTooltip } from "@/features/cash-register/components/open-since-tooltip";
import { useTutorialContext } from "@/components/tutorial/tutorial-provider";
import { useSucursal } from "@/contexts/sucursal-context";
import { SucursalSelector } from "@/features/sucursales/components/sucursal-selector";
import { destinoPorDefecto, sucursalDelPos } from "@/features/sucursales/seleccion";
import { EncabezadoModulo } from "@/components/dashboard/encabezado-modulo";
import { BotonActualizar } from "@/components/ui/boton-actualizar";

export default function FinancesPage() {
  const t = useTranslations();
  const router = useRouter();
  const { tenantId, role, loading: tenantLoading } = useCurrentTenant();
  const { sucursales, activas, hayVarias, seleccionada } = useSucursal();
  // El dueño tiene una caja por local (migracion 086) y aqui ve la del que
  // elija; con "Todas", la mas reciente. El resto, su caja de siempre: misma
  // regla que el punto de venta, para que Finanzas y el POS hablen de la misma.
  const esDueno = role === "SUPER_ADMIN";
  const sucursalCaja = sucursalDelPos({ esDueno, hayVarias, seleccionada, activas });
  const cash = useCashRegister(tenantId, sucursalCaja);
  const nombreSucursalCaja = hayVarias
    ? sucursales.find((s) => s.id === cash.activeRegister?.sucursal_id)?.nombre
    : undefined;
  const autoOpenedRef = useRef(false);
  // «Cortes» (todos los cierres por cajero) es solo del dueño; el resto ve «Mi caja».
  const [pestana, setPestana] = useState<"mi-caja" | "cortes">("mi-caja");

  const { isActive: tutorialActivo, minimized: tutorialMinimizado } = useTutorialContext();

  // Abre automáticamente la ventana de fondo inicial al entrar a Finanzas sin caja abierta.
  // Con el tutorial en curso NO: su paso "Abre la caja" señala el botón con una
  // flecha, y el diálogo abierto solo la tapaba (primer acceso de cuentas nuevas).
  useEffect(() => {
    if (tutorialActivo || tutorialMinimizado) return;
    if (!cash.loading && !tenantLoading && !cash.activeRegister && !autoOpenedRef.current) {
      autoOpenedRef.current = true;
      cash.setShowOpenDialog(true);
    }
  }, [cash.loading, tenantLoading, cash.activeRegister, cash, tutorialActivo, tutorialMinimizado]);

  // Desde la busqueda rapida (Ctrl/Cmd+K): "abrir caja", "corte", "retiro"...
  const cajaLista = !cash.loading && !tenantLoading;
  useAccionRapida(
    "abrir-caja",
    () => {
      if (cash.activeRegister) toast.info(t("finances.quick.alreadyOpen"));
      else cash.setShowOpenDialog(true);
    },
    cajaLista
  );
  useAccionRapida(
    "cerrar-caja",
    () => {
      if (cash.activeRegister) cash.setShowCloseDialog(true);
      else toast.info(t("finances.quick.noneToClose"));
    },
    cajaLista
  );
  useAccionRapida(
    "movimiento-caja",
    () => {
      if (cash.activeRegister) cash.setShowMovementDialog(true);
      else toast.info(t("finances.quick.openFirst"));
    },
    cajaLista
  );

  if (cash.loading || tenantLoading) {
    return (
      <div className="flex h-[400px] items-center justify-center text-sm text-muted-foreground">
        {t("common.loading")}
      </div>
    );
  }

  const barraPestanas = esDueno ? (
    <Tabs value={pestana} onValueChange={(v) => setPestana(v as "mi-caja" | "cortes")}>
      <TabsList>
        <TabsTrigger value="mi-caja">{t("finances.cuts.miCaja")}</TabsTrigger>
        <TabsTrigger value="cortes">{t("finances.cuts.tab")}</TabsTrigger>
      </TabsList>
    </Tabs>
  ) : null;

  if (esDueno && pestana === "cortes" && tenantId) {
    return (
      <div className="space-y-6 md:space-y-8">
        {barraPestanas}
        <CortesTab tenantId={tenantId} />
      </div>
    );
  }

  return (
    <div className="space-y-6 md:space-y-8">
      {barraPestanas}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in-up stagger-1">
        <OpenSinceTooltip fechaApertura={cash.activeRegister?.fecha_apertura}>
          <EncabezadoModulo
            titulo={t("finances.title")}
            descripcion={
              nombreSucursalCaja
                ? t("finances.registerOf", { sucursal: nombreSucursalCaja })
                : t("finances.subtitleFull")
            }
          />
        </OpenSinceTooltip>
        <div className="flex items-center gap-2">
        <BotonActualizar onActualizar={cash.refetch} />
        {esDueno && <SucursalSelector />}
        {!cash.activeRegister ? (
          <span id="tutorial-open-cash-btn">
            <SpecularActionButton
              tone="money"
              onClick={() => cash.setShowOpenDialog(true)}
              className="h-8 active:scale-[0.98] transition-transform"
            >

              {t("pos.openRegister")}
            </SpecularActionButton>
          </span>
        ) : (
          <span id="tutorial-close-cash-btn">
            <SpecularActionButton
              tone="destructive"
              onClick={() => cash.setShowCloseDialog(true)}
              className="h-8 active:scale-[0.98] transition-transform"
            >
              {t("pos.closeRegister")}
            </SpecularActionButton>
          </span>
        )}
        </div>
      </div>

      <RegisterSummaryCards
        activeRegisterFondoInicial={cash.activeRegister?.fondo_inicial ?? 0}
        totalVentas={cash.totalVentas}
        totalesMetodo={cash.totalesMetodo}
        totalEntradas={cash.totalEntradas}
        totalSalidas={cash.totalSalidas}
        saldoEsperado={cash.saldoEsperado}
      />

      <MovementsTable
        movements={cash.movements}
        canAdd={Boolean(cash.activeRegister)}
        onAdd={() => cash.setShowMovementDialog(true)}
      />

      <OpenRegisterDialog
        open={cash.showOpenDialog}
        sucursalInicial={destinoPorDefecto(seleccionada, activas)}
        onOpenChange={cash.setShowOpenDialog}
        onConfirm={async (fondoInicial, sucursalId) => {
          const reg = await cash.handleOpenRegister(fondoInicial, sucursalId);
          if (reg) {
            router.push("/pos");
          }
        }}
      />

      <MovementDialog
        open={cash.showMovementDialog}
        onOpenChange={cash.setShowMovementDialog}
        onConfirm={(tipo, monto, descripcion, concepto) =>
          void cash.handleAddMovement(tipo, monto, descripcion, concepto)
        }
      />

      <CloseRegisterDialog
        open={cash.showCloseDialog}
        onOpenChange={cash.setShowCloseDialog}
        register={cash.activeRegister}
        totalVentas={cash.totalVentas}
        totalesMetodo={cash.totalesMetodo}
        totalEntradas={cash.totalEntradas}
        totalSalidas={cash.totalSalidas}
        saldoEsperado={cash.saldoEsperado}
        onConfirm={(saldoReal, notasCierre) =>
          void cash.handleCloseRegister(saldoReal, notasCierre)
        }
      />
    </div>
  );
}