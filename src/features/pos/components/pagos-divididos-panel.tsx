"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useMoneda } from "@/hooks/use-moneda";
import {
  idLinea,
  montoDe,
  restanteParaLinea,
  type CodigoErrorPagos,
  type MetodoLinea,
  type PagoLinea,
  type ResumenPagos,
  type TipoTarjeta,
} from "../pagos-divididos";

/** Estado del cobro dividido que viaja del POS a las dos instancias del panel. */
export interface PagosDivididosProps {
  /** Se ofrece el botón «Dividir pago» (no con terminal, ni en una corrección sin datos). */
  disponible: boolean;
  activo: boolean;
  onActivar: (activo: boolean) => void;
  lineas: PagoLinea[];
  onLineas: (lineas: PagoLinea[]) => void;
  resumen: ResumenPagos;
  /** Fiado solo si el módulo de crédito está activo. */
  permiteCredito: boolean;
  hayCliente: boolean;
  total: number;
  /** Tipo de tarjeta del cobro de un solo método. */
  tarjetaTipo: TipoTarjeta | null;
  onTarjetaTipo: (tipo: TipoTarjeta) => void;
  referencia: string;
  onReferencia: (valor: string) => void;
}

const CLAVE_ERROR: Partial<Record<CodigoErrorPagos, string>> = {
  "credito-sin-cliente": "needsCustomer",
  excede: "exceeds",
  insuficiente: "short",
  "monto-invalido": "invalid",
};

/** Casillas del cobro dividido, en el orden en que se ofrecen. */
export function casillasDePago(permiteCredito: boolean): Array<{
  metodo: MetodoLinea;
  tarjetaTipo: TipoTarjeta | null;
}> {
  return [
    { metodo: "EFECTIVO", tarjetaTipo: null },
    { metodo: "TARJETA", tarjetaTipo: "DEBITO" },
    { metodo: "TARJETA", tarjetaTipo: "CREDITO" },
    { metodo: "TRANSFERENCIA", tarjetaTipo: null },
    ...(permiteCredito ? [{ metodo: "CREDITO" as const, tarjetaTipo: null }] : []),
  ];
}

/** Débito | Crédito para el cobro de un solo método con «Tarjeta». */
export function SelectorTipoTarjeta({
  tipo,
  onTipo,
  referencia,
  onReferencia,
}: {
  tipo: TipoTarjeta | null;
  onTipo: (t: TipoTarjeta) => void;
  referencia: string;
  onReferencia: (v: string) => void;
}) {
  const t = useTranslations("pos.card");
  return (
    <div className="mt-2 space-y-1.5" data-testid="selector-tipo-tarjeta">
      <span className="text-xs text-muted-foreground">{t("type")}</span>
      <div className="grid grid-cols-2 gap-1.5 max-lg:gap-2">
        {(["DEBITO", "CREDITO"] as const).map((valor) => (
          <Button
            key={valor}
            type="button"
            size="sm"
            variant={tipo === valor ? "default" : "outline"}
            aria-pressed={tipo === valor}
            className="h-8 text-xs max-lg:h-11 max-lg:rounded-xl max-lg:text-sm"
            onClick={() => onTipo(valor)}
          >
            {valor === "DEBITO" ? t("debit") : t("credit")}
          </Button>
        ))}
      </div>
      <input
        type="text"
        inputMode="numeric"
        maxLength={40}
        value={referencia}
        onChange={(e) => onReferencia(e.target.value)}
        placeholder={t("reference")}
        className="flex h-8 w-full rounded-md border border-input bg-transparent px-3 text-xs max-lg:h-11 max-lg:rounded-xl max-lg:text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      />
    </div>
  );
}

export function PagosDivididosPanel({
  lineas,
  onLineas,
  resumen,
  permiteCredito,
  total,
}: Pick<PagosDivididosProps, "lineas" | "onLineas" | "resumen" | "permiteCredito" | "total">) {
  const t = useTranslations("pos");
  const { formatear } = useMoneda();
  const casillas = casillasDePago(permiteCredito);

  const etiqueta = (metodo: MetodoLinea, tipo: TipoTarjeta | null) => {
    if (metodo === "EFECTIVO") return t("paymentMethods.CASH");
    if (metodo === "TARJETA") return tipo === "DEBITO" ? t("card.debitLong") : t("card.creditLong");
    if (metodo === "TRANSFERENCIA") return t("paymentMethods.TRANSFER");
    return t("paymentMethods.CREDIT");
  };

  const lineaDe = (id: string) => lineas.find((l) => l.id === id);
  const cambiar = (metodo: MetodoLinea, tipo: TipoTarjeta | null, parche: Partial<PagoLinea>) => {
    const id = idLinea(metodo, tipo);
    const existe = lineaDe(id);
    if (existe) {
      onLineas(lineas.map((l) => (l.id === id ? { ...l, ...parche } : l)));
    } else {
      onLineas([...lineas, { id, metodo, tarjetaTipo: tipo, monto: "", ...parche }]);
    }
  };

  const claveError = resumen.error ? CLAVE_ERROR[resumen.error] : null;

  return (
    <div className="mt-2 space-y-2" data-testid="pagos-divididos">
      <p className="text-xs font-semibold">{t("split.title")}</p>
      {casillas.map(({ metodo, tarjetaTipo }) => {
        const id = idLinea(metodo, tarjetaTipo);
        const linea = lineaDe(id);
        const falta = restanteParaLinea(total, lineas.filter((l) => montoDe(l.monto) !== null), id);
        return (
          <div key={id} className="space-y-1" data-testid={`pago-${id}`}>
            <div className="flex items-center gap-1.5">
              <span className="w-24 shrink-0 text-xs max-lg:text-sm">{etiqueta(metodo, tarjetaTipo)}</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                aria-label={`${etiqueta(metodo, tarjetaTipo)}: ${
                  metodo === "EFECTIVO" ? t("split.received") : t("split.amount")
                }`}
                value={linea?.monto ?? ""}
                onChange={(e) => cambiar(metodo, tarjetaTipo, { monto: e.target.value })}
                placeholder={formatear(0)}
                className="flex h-8 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2 text-sm max-lg:h-11 max-lg:rounded-xl shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2 text-[11px] max-lg:h-11 max-lg:rounded-xl max-lg:text-xs"
                disabled={falta <= 0}
                onClick={() => cambiar(metodo, tarjetaTipo, { monto: falta.toFixed(2) })}
              >
                {t("split.complete")}
              </Button>
            </div>
            {metodo === "TARJETA" && linea && montoDe(linea.monto) !== null && (
              <input
                type="text"
                maxLength={40}
                value={linea.referencia ?? ""}
                onChange={(e) => cambiar(metodo, tarjetaTipo, { referencia: e.target.value })}
                placeholder={t("split.reference")}
                className="flex h-7 w-full rounded-md border border-input bg-transparent px-2 text-xs max-lg:h-10 max-lg:rounded-xl shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            )}
          </div>
        );
      })}

      <dl className="space-y-0.5 rounded-md bg-muted/50 p-2 text-xs">
        <Fila nombre={t("split.total")} valor={formatear(resumen.total)} />
        <Fila nombre={t("split.paid")} valor={formatear(resumen.abonado)} />
        <Fila
          nombre={t("split.remaining")}
          valor={formatear(resumen.restante)}
          fuerte={resumen.restante > 0}
        />
        {resumen.cambio > 0 && (
          <Fila nombre={t("split.change")} valor={formatear(resumen.cambio)} fuerte />
        )}
      </dl>
      {claveError && lineas.length > 0 && (
        <p role="status" className="text-[11px] text-amber-600 dark:text-amber-400">
          {t(`split.${claveError}`)}
        </p>
      )}
    </div>
  );
}

function Fila({ nombre, valor, fuerte }: { nombre: string; valor: string; fuerte?: boolean }) {
  return (
    <div className={cn("flex justify-between", fuerte && "font-semibold")}>
      <dt className="text-muted-foreground">{nombre}</dt>
      <dd className="font-mono">{valor}</dd>
    </div>
  );
}
