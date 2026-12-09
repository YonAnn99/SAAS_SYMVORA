"use client";

import { useMoneda } from "@/hooks/use-moneda";

import { useTranslations } from "next-intl";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Wallet,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { TotalesMetodo } from "../totales-metodo";
import { DesgloseMetodos } from "./desglose-metodos";

interface RegisterSummaryCardsProps {
  totalesMetodo?: TotalesMetodo;
  activeRegisterFondoInicial: number;
  totalVentas: number;
  totalEntradas: number;
  totalSalidas: number;
  saldoEsperado: number;
}

export function RegisterSummaryCards({
  activeRegisterFondoInicial,
  totalVentas,
  totalesMetodo,
  totalEntradas,
  totalSalidas,
  saldoEsperado,
}: RegisterSummaryCardsProps) {
  const { formatear } = useMoneda();
  const t = useTranslations();

  const cards = [
    {
      title: t("pos.initialFund"),
      value: `${formatear(activeRegisterFondoInicial)}`,
      icon: Wallet,
      color: "",
    },
    {
      title: t("finances.close.cashSales"),
      value: `+${formatear(totalVentas)}`,
      icon: ArrowUpCircle,
      color: "text-blue-600 dark:text-blue-400",
    },
    {
      title: t("finances.movementTypes.ENTRADA"),
      value: `+${formatear(totalEntradas)}`,
      icon: ArrowUpCircle,
      color: "text-[#346538] dark:text-[#7BC67E]",
    },
    {
      title: t("finances.movementTypes.SALIDA"),
      value: `-${formatear(totalSalidas)}`,
      icon: ArrowDownCircle,
      color: "text-[#9F2F2D] dark:text-[#F2A5A4]",
    },
    {
      title: t("finances.balance"),
      value: `${formatear(saldoEsperado)}`,
      icon: Wallet,
      color: "",
    },
  ];

  return (
    <div className="space-y-3">
    <div className="grid gap-4 md:grid-cols-5">
      {cards.map((card, i) => (
        <Card
          key={card.title}
          className={`animate-fade-in-up stagger-${i + 2}`}
        >
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              {card.title}
            </CardTitle>
            <card.icon
              className={`h-3.5 w-3.5 ${card.color || "text-muted-foreground"}`}
            />
          </CardHeader>
          <CardContent>
            <div
              className={`text-lg font-semibold tracking-tight font-mono ${card.color}`}
            >
              {card.value}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
    {totalesMetodo && <DesgloseMetodos totales={totalesMetodo} className="rounded-lg border p-3 md:max-w-sm" />}
    </div>
  );
}