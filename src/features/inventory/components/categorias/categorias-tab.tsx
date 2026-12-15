"use client";

/**
 * Pestaña «Categorías» de Productos (migración 178): administra el árbol de
 * categorías y subcategorías del negocio. Crear, renombrar y eliminar. Borrar
 * una categoría NO borra sus productos: quedan sin ella.
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SpecularActionButton } from "@/components/ui/specular-action-button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  MAX_LARGO_CATEGORIA as MAX_LARGO,
  armarArbol,
  nombreRepetido,
  validarNombreCategoria,
  type FilaCategoria,
  type NodoCategoria,
} from "../../arbol-categorias";
import {
  crearCategoria,
  eliminarCategoria,
  fetchCategorias,
  renombrarCategoria,
} from "../../services/categoria-service";
import { mensajeDeError } from "../../error-message";

interface CategoriasTabProps {
  tenantId: string;
  /** Productos activos del catálogo: de ellos salen los conteos. */
  products: { categoria?: string | null; subcategoria?: string | null }[];
  /** Se llama tras un cambio para que el catálogo y los filtros se actualicen. */
  onCambio: () => void;
}

type Edicion = { id: string; nombre: string };

export function CategoriasTab({ tenantId, products, onCambio }: CategoriasTabProps) {
  const t = useTranslations("products.categorias");
  const [filas, setFilas] = useState<FilaCategoria[] | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState(false);
  const [nuevaRaiz, setNuevaRaiz] = useState("");
  const [nuevaSub, setNuevaSub] = useState<Record<string, string>>({});
  const [editando, setEditando] = useState<Edicion | null>(null);
  const [borrando, setBorrando] = useState<NodoCategoria | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // La lectura sale de promesas, no de un setState síncrono dentro del efecto.
  useEffect(() => {
    let vivo = true;
    fetchCategorias(tenantId)
      .then((f) => {
        if (!vivo) return;
        setFilas(f);
        setError(false);
      })
      .catch(() => {
        if (vivo) setError(true);
      });
    return () => {
      vivo = false;
    };
  }, [tenantId, version]);

  const recargar = () => {
    setVersion((v) => v + 1);
    onCambio();
  };

  const mensajeNombre = (motivo: "vacio" | "largo") =>
    motivo === "vacio" ? t("errors.empty") : t("errors.long");

  const crear = async (texto: string, padreId: string | null) => {
    const v = validarNombreCategoria(texto);
    if (!v.ok) return toast.error(mensajeNombre(v.motivo));
    const hermanos = (filas ?? []).filter((f) => f.padre_id === padreId);
    if (nombreRepetido(v.nombre, hermanos)) return toast.error(t("errors.duplicate"));
    setOcupado(true);
    try {
      await crearCategoria(tenantId, v.nombre, padreId);
      toast.success(t(padreId ? "created.sub" : "created.root"));
      if (padreId) setNuevaSub((s) => ({ ...s, [padreId]: "" }));
      else setNuevaRaiz("");
      recargar();
    } catch (err) {
      toast.error(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  const guardarEdicion = async () => {
    if (!editando || !filas) return;
    const v = validarNombreCategoria(editando.nombre);
    if (!v.ok) return toast.error(mensajeNombre(v.motivo));
    const actual = filas.find((f) => f.id === editando.id);
    const hermanos = filas.filter((f) => f.padre_id === (actual?.padre_id ?? null));
    if (nombreRepetido(v.nombre, hermanos, editando.id)) return toast.error(t("errors.duplicate"));
    setOcupado(true);
    try {
      const cambiados = await renombrarCategoria(editando.id, v.nombre);
      toast.success(t("renamed", { count: cambiados }));
      setEditando(null);
      recargar();
    } catch (err) {
      toast.error(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  const confirmarBorrado = async () => {
    if (!borrando) return;
    setOcupado(true);
    try {
      const sueltos = await eliminarCategoria(borrando.id);
      toast.success(t("deleted", { count: sueltos }));
      setBorrando(null);
      recargar();
    } catch (err) {
      toast.error(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  if (error) {
    return <p className="text-sm text-muted-foreground">{t("loadError")}</p>;
  }
  if (!filas) {
    return <p className="text-sm text-muted-foreground">{t("loading")}</p>;
  }

  const arbol = armarArbol(filas, products);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">{t("title")}</h2>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>

      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          void crear(nuevaRaiz, null);
        }}
      >
        <Input
          value={nuevaRaiz}
          onChange={(e) => setNuevaRaiz(e.target.value)}
          placeholder={t("newPlaceholder")}
          maxLength={MAX_LARGO}
          aria-label={t("newPlaceholder")}
          className="sm:max-w-xs"
        />
        <SpecularActionButton tone="add" disabled={ocupado || !nuevaRaiz.trim()} type="submit">
          {t("addRoot")}
        </SpecularActionButton>
      </form>

      {arbol.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <ul className="space-y-3">
          {arbol.map((raiz) => (
            <li key={raiz.id} className="rounded-lg border border-border bg-card p-3">
              <FilaNodo
                nodo={raiz}
                editando={editando}
                setEditando={setEditando}
                onGuardar={guardarEdicion}
                onBorrar={() => setBorrando(raiz)}
                ocupado={ocupado}
                t={t}
              />
              {raiz.hijos.length > 0 && (
                <ul className="mt-2 space-y-1 border-l-2 border-border pl-3">
                  {raiz.hijos.map((hija) => (
                    <li key={hija.id}>
                      <FilaNodo
                        nodo={hija}
                        editando={editando}
                        setEditando={setEditando}
                        onGuardar={guardarEdicion}
                        onBorrar={() => setBorrando(hija)}
                        ocupado={ocupado}
                        t={t}
                      />
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="mt-2 flex flex-col gap-2 pl-3 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void crear(nuevaSub[raiz.id] ?? "", raiz.id);
                }}
              >
                <Input
                  value={nuevaSub[raiz.id] ?? ""}
                  onChange={(e) => setNuevaSub((s) => ({ ...s, [raiz.id]: e.target.value }))}
                  placeholder={t("newSubPlaceholder")}
                  maxLength={MAX_LARGO}
                  aria-label={t("newSubPlaceholder")}
                  className="sm:max-w-xs"
                />
                <SpecularActionButton
                  tone="neutral"
                  disabled={ocupado || !(nuevaSub[raiz.id] ?? "").trim()}
                  type="submit"
                >
                  {t("addSub")}
                </SpecularActionButton>
              </form>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={borrando !== null} onOpenChange={(o) => !o && setBorrando(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("deleteTitle", { name: borrando?.nombre ?? "" })}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {borrando && cantidadAfectada(borrando) > 0
              ? t("deleteWithProducts", { count: cantidadAfectada(borrando) })
              : t("deleteEmpty")}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBorrando(null)} disabled={ocupado}>
              {t("cancel")}
            </Button>
            <Button variant="destructive" onClick={() => void confirmarBorrado()} disabled={ocupado}>
              {t("deleteConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Productos que pierden su categoría al borrar: los de la raíz más los de sus subcategorías. */
function cantidadAfectada(nodo: NodoCategoria): number {
  return nodo.total + nodo.hijos.reduce((suma, h) => suma + h.total, 0);
}

interface FilaNodoProps {
  nodo: NodoCategoria;
  editando: Edicion | null;
  setEditando: (e: Edicion | null) => void;
  onGuardar: () => void;
  onBorrar: () => void;
  ocupado: boolean;
  t: ReturnType<typeof useTranslations>;
}

function FilaNodo({ nodo, editando, setEditando, onGuardar, onBorrar, ocupado, t }: FilaNodoProps) {
  if (editando?.id === nodo.id) {
    return (
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onGuardar();
        }}
      >
        <Input
          value={editando.nombre}
          onChange={(e) => setEditando({ id: nodo.id, nombre: e.target.value })}
          maxLength={MAX_LARGO}
          aria-label={t("rename")}
          className="max-w-xs"
          autoFocus
        />
        <Button type="submit" size="sm" disabled={ocupado}>
          {t("save")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setEditando(null)} disabled={ocupado}>
          {t("cancel")}
        </Button>
      </form>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <span className="font-medium">{nodo.nombre}</span>
        <span className="ml-2 text-xs text-muted-foreground">{t("count", { count: nodo.total })}</span>
      </div>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setEditando({ id: nodo.id, nombre: nodo.nombre })}
          disabled={ocupado}
          aria-label={t("rename")}
        >
          <Pencil className="h-3.5 w-3.5" />
          <span className="max-sm:hidden">{t("rename")}</span>
        </Button>
        <Button variant="ghost" size="sm" onClick={onBorrar} disabled={ocupado} aria-label={t("delete")}>
          <Trash2 className="h-3.5 w-3.5" />
          <span className="max-sm:hidden">{t("delete")}</span>
        </Button>
      </div>
    </div>
  );
}
