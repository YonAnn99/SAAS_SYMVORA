"use client";

/**
 * Filtros y orden del catálogo de productos.
 *
 * Trabaja sobre un BORRADOR local y solo lo vuelca al pulsar "Aplicar". Si
 * cada clic filtrara la tabla de detrás, "Limpiar" no tendría sentido y la
 * lista bailaría mientras se eligen los filtros.
 *
 * Los tres grupos de stock salen de `stockStatus()`, la misma función que pinta
 * la etiqueta de la tabla: así el filtro y la etiqueta no pueden decir cosas
 * distintas del mismo producto.
 */

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  EMPTY_FILTERS,
  SIN_CATEGORIA,
  countActiveFilters,
  SORT_LABELS,
  type ProductFilters,
  type SortOption,
  type StockStatus,
} from "@/features/inventory/stock-status";

interface ProductsFilterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: ProductFilters;
  onApply: (filters: ProductFilters) => void;
  /** Categorías presentes en el catálogo. */
  categories: string[];
  /** Cuántos productos hay en cada grupo de stock. */
  stockCounts: Record<StockStatus, number>;
  /** Cuántos productos no tienen categoría. */
  sinCategoriaCount: number;
  /** Subcategorías que ya usa cada categoría (migración 178). */
  subcategoriasPorCategoria?: Record<string, string[]>;
}

// "servicio" al final: es el grupo que menos se consulta, pero tenerlo
// permite listar de un vistazo lo que se cobra sin inventario.
const STOCK_ORDER: StockStatus[] = ["ok", "bajo", "agotado", "servicio"];

export function ProductsFilterDialog({
  open,
  onOpenChange,
  filters,
  onApply,
  categories,
  stockCounts,
  sinCategoriaCount,
  subcategoriasPorCategoria = {},
}: ProductsFilterDialogProps) {
  const t = useTranslations("products.filters");
  const ts = useTranslations("products.stockStatus");
  const [draft, setDraft] = useState<ProductFilters>(filters);
  const [showSort, setShowSort] = useState(false);
  const [showCategories, setShowCategories] = useState(false);

  // Al reabrir se parte de los filtros vigentes, no de lo que quedó a medias
  // en el borrador la vez anterior. Diferido igual que en el resto del
  // proyecto: setState síncrono dentro de un efecto encadena renders
  // (react-hooks/set-state-in-effect).
  useEffect(() => {
    if (!open) return;
    const timeout = window.setTimeout(() => setDraft(filters), 0);
    return () => window.clearTimeout(timeout);
  }, [open, filters]);

  const toggleStock = (status: StockStatus) => {
    setDraft((d) => ({
      ...d,
      stock: d.stock.includes(status)
        ? d.stock.filter((s) => s !== status)
        : [...d.stock, status],
    }));
  };

  const categoriaLabel =
    draft.categoria === SIN_CATEGORIA
      ? t("noCategory")
      : draft.categoria && draft.subcategoria
        ? `${draft.categoria} › ${draft.subcategoria}`
        : (draft.categoria ?? t("allCategories"));
  const subcategorias = draft.categoria && draft.categoria !== SIN_CATEGORIA
    ? (subcategoriasPorCategoria[draft.categoria] ?? [])
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>

        {/* Ordenar */}
        <section>
          <button
            type="button"
            onClick={() => setShowSort((v) => !v)}
            className="flex w-full items-center justify-between py-1 text-left"
          >
            <span>
              <span className="block text-sm font-medium">{t("sort")}</span>
              <span className="block text-xs text-muted-foreground">
                {t(`sortOptions.${draft.sort}`)}
              </span>
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${showSort ? "rotate-180" : ""}`}
            />
          </button>

          {showSort && (
            <div className="mt-2 space-y-0.5">
              {(Object.keys(SORT_LABELS) as SortOption[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setDraft((d) => ({ ...d, sort: key }));
                    setShowSort(false);
                  }}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted"
                >
                  {t(`sortOptions.${key}`)}
                  {draft.sort === key && <Check className="h-3.5 w-3.5" />}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Categoría */}
        <section className="border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setShowCategories((v) => !v)}
            className="flex w-full items-center justify-between py-1 text-left"
          >
            <span>
              <span className="block text-sm font-medium">{t("category")}</span>
              <span className="block text-xs text-muted-foreground">
                {categoriaLabel}
              </span>
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${showCategories ? "rotate-180" : ""}`}
            />
          </button>

          {showCategories && (
            <div className="mt-2 max-h-56 space-y-0.5 overflow-y-auto">
              <CategoryOption
                label={t("allCategories")}
                selected={draft.categoria === null}
                onSelect={() => {
                  setDraft((d) => ({ ...d, categoria: null, subcategoria: null }));
                  setShowCategories(false);
                }}
              />
              {categories.map((c) => (
                <CategoryOption
                  key={c}
                  label={c}
                  selected={draft.categoria === c}
                  onSelect={() => {
                    // Cambiar de categoría quita la subcategoría vigente.
                    setDraft((d) => ({ ...d, categoria: c, subcategoria: null }));
                    if ((subcategoriasPorCategoria[c] ?? []).length === 0) setShowCategories(false);
                  }}
                />
              ))}
              {/* Subcategorías de la categoría elegida (si tiene). */}
              {subcategorias.length > 0 && (
                <div className="mt-2 border-t border-border pt-2">
                  <p className="px-2 pb-1 text-xs text-muted-foreground">{t("subcategory")}</p>
                  <CategoryOption
                    label={t("allSubcategories")}
                    selected={draft.subcategoria === null || draft.subcategoria === undefined}
                    onSelect={() => {
                      setDraft((d) => ({ ...d, subcategoria: null }));
                      setShowCategories(false);
                    }}
                  />
                  {subcategorias.map((s) => (
                    <CategoryOption
                      key={s}
                      label={s}
                      selected={draft.subcategoria === s}
                      onSelect={() => {
                        setDraft((d) => ({ ...d, subcategoria: s }));
                        setShowCategories(false);
                      }}
                    />
                  ))}
                </div>
              )}
              {/* Solo si hay alguno: ofrecer un filtro que devuelve cero
                  resultados es ruido. */}
              {sinCategoriaCount > 0 && (
                <CategoryOption
                  label={t("noCategory")}
                  count={sinCategoriaCount}
                  selected={draft.categoria === SIN_CATEGORIA}
                  onSelect={() => {
                    setDraft((d) => ({ ...d, categoria: SIN_CATEGORIA, subcategoria: null }));
                    setShowCategories(false);
                  }}
                />
              )}
            </div>
          )}
        </section>

        {/* Stock */}
        <section className="border-t border-border pt-3">
          <p className="mb-2 text-sm font-medium">{t("stock")}</p>
          <div className="flex flex-wrap gap-2">
            {STOCK_ORDER.map((status) => {
              const active = draft.stock.includes(status);
              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => toggleStock(status)}
                  className={`rounded-lg border px-3 py-1.5 text-xs transition-colors ${
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  {ts(status)}
                  {/* El conteo es lo que convierte esto en un diagnóstico
                      ("tienes 3 por acabarse") y no solo en un filtro. */}
                  <span className="ml-1.5 opacity-60">{stockCounts[status]}</span>
                </button>
              );
            })}
          </div>
        </section>

        <DialogFooter className="sm:justify-between">
          <Button
            variant="ghost"
            onClick={() => setDraft(EMPTY_FILTERS)}
            // Se apoya en `countActiveFilters` en vez de enumerar los campos a
            // mano: la lista escrita a mano se quedó atrás al añadir los chips
            // de acceso rápido, y "Limpiar" salía deshabilitado teniendo
            // filtros activos, que es justo cuando hace falta.
            disabled={countActiveFilters(draft) === 0}
          >
            {t("clear")}
          </Button>
          <Button
            onClick={() => {
              onApply(draft);
              onOpenChange(false);
            }}
          >
            {t("apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CategoryOption({
  label,
  count,
  selected,
  onSelect,
}: {
  label: string;
  count?: number;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted"
    >
      <span className="truncate">
        {label}
        {count !== undefined && (
          <span className="ml-1.5 text-xs text-muted-foreground">{count}</span>
        )}
      </span>
      {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
    </button>
  );
}
