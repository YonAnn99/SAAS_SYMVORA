"use client";

import { useMoneda } from "@/hooks/use-moneda";

import { usePermissions } from "@/hooks/use-permissions";
import { usePlan } from "@/hooks/use-plan";
import { galeriaDeProducto, limiteDeImagenes, separarGaleria, urlsQuitadas } from "@/lib/imagenes-producto";
import { FotosAdicionalesProducto, type FotoExtra } from "./fotos-adicionales-producto";
import { InsumosServicioEditor } from "./insumos-servicio-editor";
import { useTranslations } from "next-intl";
import {
  UNIDADES,
  contenidoCapturado,
  contenidoDesdeTexto,
  enUnidad,
  esFraccionable,
  formatearContenido,
  abreviatura,
  pareceEmpaquetado,
} from "@/lib/unidades";
import { AvisoEmpaquetado, CampoContenido, OpcionesUnidad } from "../unidad-y-contenido";
import { unidadesOfrecidas } from "@/lib/modulos";
import { useModulos } from "@/hooks/use-modulos";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SpecularActionButton } from "@/components/ui/specular-action-button";
import { DeslizarParaConfirmar } from "@/components/ui/deslizar-para-confirmar";
import { COLOR_ALTA, SONIDO_ALTA, celebrarAlta, precargarSonido } from "@/lib/celebracion";
import { BotonEscanear } from "@/components/escaner/boton-escanear";
import { SelectorCategoria } from "./selector-categoria";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { calcularMargenProducto } from "@/lib/profit";
import { FileUpload } from "@/components/ui/file-upload";
import { IMAGEN_PRODUCTO } from "@/lib/imagen-validacion";
import { Accordion, AccordionItem } from "@/components/ui/accordion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { productSchema } from "@/lib/validations/schemas";
import { useSucursal } from "@/contexts/sucursal-context";
import { toast } from "sonner";
import type { Producto } from "../../types/inventory.types";
import {
  defaultProductFormData,
  type ProductFormData,
} from "../../types/inventory.types";
import {
  borrarImagenesProducto,
  subirImagenProducto,
  type ProductInput,
} from "../../services/product-service";
import { generateNextBarcode, generateNextSku, leerStockProducto } from "../../services/product-service";
import { BotonGenerarCodigo } from "../boton-generar-codigo";
import { VariantesRapidasSeccion } from "./variantes-rapidas-seccion";
import {
  agregarValores,
  problemaDeFilas,
  puedeConvertirEnVariantes,
  sugerenciaDeVariantes,
  type ElegibilidadVariantes,
  type FilaVariante,
  type ProblemaFilas,
} from "../../variantes-rapidas";

/** En que seccion del formulario vive cada campo (para abrirla si falta). */
const SECCION_DE_CAMPO: Record<string, number> = {
  nombre: 0,
  descripcion: 0,
  unidad_medida: 0,
  categoria: 0,
  precio_venta: 1,
  costo_compra: 1,
  stock_actual: 2,
  stock_minimo: 2,
  codigo_barras: 3,
  sku: 3,
};

interface ProductDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingProduct: Producto | null;
  saving: boolean;
  /** `true` si quedo guardado. Cerrar lo decide el dialogo. */
  onSave: (input: ProductInput) => Promise<boolean>;
  tenantId: string;
  /** Categorias que ya usan los productos (para el desplegable). */
  categorias?: string[];
  /** Subcategorías que ya usa cada categoría (migración 178). */
  subcategoriasPorCategoria?: Record<string, string[]>;
  /** Módulo de variantes del negocio: ofrece la lista rápida al CREAR. */
  permiteVariantes?: boolean;
  /** Crea el producto general con sus variantes (lo arma la página). `true` si quedó guardado. */
  /** `productoExistenteId` va al EDITAR un producto único que pasa a variantes. */
  onSaveConVariantes?: (
    producto: ProductInput,
    filas: FilaVariante[],
    tipo: string,
    productoExistenteId?: string
  ) => Promise<boolean>;
}

export function ProductDialog({
  open,
  onOpenChange,
  editingProduct,
  saving,
  onSave,
  tenantId,
  categorias = [],
  subcategoriasPorCategoria = {},
  permiteVariantes = false,
  onSaveConVariantes,
}: ProductDialogProps) {
  const { formatear } = useMoneda();
  const t = useTranslations();
  // " por kg" en las de medida: el precio se captura por unidad (`porUnidad`, traducido).
  const porU = (u: string) =>
    esFraccionable(u) ? t("products.form.perUnit", { unidad: abreviatura(u, 1) }) : "";
  // Modulos del negocio (Configuracion -> Modulos): deciden que unidades y que
  // opciones se ofrecen. Lo que el producto YA usa se muestra siempre.
  const { modulos } = useModulos();
  const { can } = usePermissions();
  const [formData, setFormData] = useState<ProductFormData>(
    defaultProductFormData
  );
  const [generating, setGenerating] = useState(false);
  const [autoBarcode, setAutoBarcode] = useState(true);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const [imagenFile, setImagenFile] = useState<File | null>(null);
  const [imagenPreview, setImagenPreview] = useState<string | null>(null);
  /**
   * URL ya guardada de la foto principal mientras no se elija una nueva (`imagenFile`). Es lo que se
   * conserva al guardar; `null` = sin foto principal. Cambia al quitar la foto o al usar otra como principal.
   */
  const [imagenPrincipalUrl, setImagenPrincipalUrl] = useState<string | null>(null);
  /** Fotos adicionales (migración 159), después de la principal. */
  const [fotosExtra, setFotosExtra] = useState<FotoExtra[]>([]);
  const { funciones, listo: planListo } = usePlan();
  const limiteFotos = limiteDeImagenes(funciones);
  const [uploadingImage, setUploadingImage] = useState(false);

  const syncFromEditing = (product: Producto | null) => {
    setImagenFile(null);
    setImagenPrincipalUrl(product?.imagen_url ?? null);
    setFotosExtra(
      (product?.imagenes_extra ?? []).map((url) => ({ id: url, url, file: null, preview: url }))
    );
    setImagenPreview(product?.imagen_url ?? null);
    if (product) {
      setFormData({
        nombre: product.nombre,
        descripcion: product.descripcion || "",
        codigo_barras: product.codigo_barras || "",
        sku: product.sku || "",
        unidad_medida: product.unidad_medida,
        contenido_cantidad:
          product.contenido_cantidad != null ? String(Number(product.contenido_cantidad)) : "",
        contenido_unidad: product.contenido_unidad ?? "",
        precio_venta: product.precio_venta.toString(),
        costo_compra: product.costo_compra.toString(),
        stock_actual: product.stock_actual.toString(),
        stock_minimo: product.stock_minimo.toString(),
        es_servicio: product.es_servicio,
        categoria: product.categoria || "",
        subcategoria: product.subcategoria || "",
        permite_lotes: product.permite_lotes,
        permite_variantes: product.permite_variantes,
      });
    } else {
      setFormData(defaultProductFormData);
    }
  };

  const generateCodes = async () => {
    if (editingProduct) return;
    setGenerating(true);
    try {
      const [barcode, sku] = await Promise.all([
        generateNextBarcode(tenantId),
        generateNextSku(tenantId),
      ]);
      setFormData((prev) => ({ ...prev, codigo_barras: barcode, sku }));
    } catch (error) {
      console.error("Error generating codes:", error);
    } finally {
      setGenerating(false);
    }
  };

  const handleAutoBarcodeToggle = async (enabled: boolean) => {
    setAutoBarcode(enabled);
    if (!enabled) {
      updateField("codigo_barras", "");
      setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 50);
    } else {
      setGenerating(true);
      try {
        const barcode = await generateNextBarcode(tenantId);
        updateField("codigo_barras", barcode);
      } catch (error) {
        console.error("Error generating barcode:", error);
      } finally {
        setGenerating(false);
      }
    }
  };

  // Seccion abierta (0 = Datos del producto). Siempre se empieza por ahi.
  const [seccion, setSeccion] = useState(0);
  // Variantes en la ventana (solo al crear y con el módulo de variantes encendido).
  const [variantesActivo, setVariantesActivo] = useState(false);
  const [tipoVariante, setTipoVariante] = useState("Sabor");
  const [filasVariante, setFilasVariante] = useState<FilaVariante[]>([]);
  const [problemaFilas, setProblemaFilas] = useState<ProblemaFilas | null>(null);
  const [sugerenciaCerrada, setSugerenciaCerrada] = useState(false);
  // Stock total del producto al editar (null = todavía no llega; se guarda con su id para no mezclarlo).
  const [stockLeido, setStockLeido] = useState<{ id: string; total: number } | null>(null);
  const stockTotal = editingProduct && stockLeido?.id === editingProduct.id ? stockLeido.total : null;
  // Al editar, un producto único puede pasar a variantes si no tiene stock (ver puedeConvertirEnVariantes).
  // El stock que cuenta es el TOTAL del producto (el mismo que revisa el guardado), no el de la
  // sucursal que muestra la tabla. Se lee al abrir «Editar»; mientras llega, la sección no decide.
  const cargandoStock = Boolean(editingProduct) && permiteVariantes && stockTotal === null;
  const elegibilidad: ElegibilidadVariantes = editingProduct
    ? puedeConvertirEnVariantes({
        permite_variantes: editingProduct.permite_variantes,
        es_servicio: editingProduct.es_servicio,
        stock_actual: stockTotal ?? 0,
      })
    : { ok: true };
  const elegible = elegibilidad.ok && !cargandoStock;
  const bloqueadoPorStock = !cargandoStock && "motivo" in elegibilidad && elegibilidad.motivo === "con-stock";
  const mostrarSeccionVariantes =
    permiteVariantes && (!editingProduct || (!cargandoStock && (elegibilidad.ok || bloqueadoPorStock)));
  const variantesOn = permiteVariantes && variantesActivo && elegible;
  // Sugerencia por el nombre (bebida, proteína, ropa): se ofrece, nunca se activa sola.
  const sugerencia = useMemo(
    () =>
      permiteVariantes && elegible && !variantesActivo && !sugerenciaCerrada
        ? sugerenciaDeVariantes(formData.nombre, formData.categoria)
        : null,
    [permiteVariantes, elegible, variantesActivo, sugerenciaCerrada, formData.nombre, formData.categoria]
  );
  const aceptarSugerencia = () => {
    if (!sugerencia) return;
    setVariantesActivo(true);
    setTipoVariante(sugerencia.tipo);
    setFilasVariante(agregarValores([], sugerencia.valores.join(", "), formData.precio_venta));
    setProblemaFilas(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setSeccion(0);
      setFormData(defaultProductFormData);
      setImagenFile(null);
      setImagenPreview(null);
      setImagenPrincipalUrl(null);
      setFotosExtra([]);
      setAutoBarcode(true);
      setVariantesActivo(false);
      setFilasVariante([]);
      setProblemaFilas(null);
      setSugerenciaCerrada(false);
      setTipoVariante("Sabor");
    }
    onOpenChange(next);
  };

  // Al crear se confirma deslizando, con sonido: se deja descargado al abrir.
  // Al editar, lee el stock total del producto para decidir si puede pasar a variantes.
  useEffect(() => {
    if (!open || !editingProduct || !permiteVariantes || !tenantId) return;
    let vigente = true;
    const productoId = editingProduct.id;
    void leerStockProducto(tenantId, productoId).then((total) => {
      if (vigente && total !== null) setStockLeido({ id: productoId, total });
    });
    return () => {
      vigente = false;
    };
  }, [open, editingProduct, permiteVariantes, tenantId]);

  useEffect(() => {
    if (open && !editingProduct) precargarSonido(SONIDO_ALTA);
  }, [open, editingProduct]);

  useEffect(() => {
    if (!open) return;
    const timeout = window.setTimeout(() => {
      syncFromEditing(editingProduct);
      setVariantesActivo(false);
      setFilasVariante([]);
      setProblemaFilas(null);
      setSugerenciaCerrada(false);
      if (!editingProduct) {
        setAutoBarcode(true);
        generateCodes();
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [open, editingProduct, tenantId]);

  const updateField = (field: keyof ProductFormData, value: string | boolean) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  // Contenido del envase (migracion 114): solo para lo que se vende por pieza.
  const admiteContenido =
    !formData.es_servicio &&
    formData.unidad_medida !== "SERVICIO" &&
    !esFraccionable(formData.unidad_medida);
  const medidaEnNombre = contenidoDesdeTexto(formData.nombre);
  // Granel + una medida en el nombre ("Coca Cola 2.5 L" en Litro): se avisa.
  const avisarEmpaquetado =
    esFraccionable(formData.unidad_medida) && pareceEmpaquetado(formData.nombre);
  const venderPorPieza = () =>
    setFormData((prev) => ({
      ...prev,
      unidad_medida: "PIEZA",
      ...(medidaEnNombre && prev.contenido_cantidad.trim() === ""
        ? {
            contenido_cantidad: String(medidaEnNombre.cantidad),
            contenido_unidad: medidaEnNombre.unidad,
          }
        : {}),
    }));

  /**
   * Marcar un producto como servicio arrastra dos cosas más.
   *
   * La unidad pasa a SERVICIO porque la edición en línea YA lo exige
   * (`unidadesPermitidas` en `inline-edit.ts`), y su propio comentario admitía
   * la incoherencia: quedaban servicios en PIEZA por haber usado el diálogo.
   *
   * El stock se pone a 0 porque los campos desaparecen de la pantalla: dejar
   * ahí el 5 del valor por defecto guardaría un número que nadie puede ver ni
   * corregir.
   */
  const alternarServicio = (esServicio: boolean) => {
    setFormData((prev) => ({
      ...prev,
      es_servicio: esServicio,
      ...(esServicio
        ? {
            unidad_medida: "SERVICIO" as const,
            stock_actual: "0",
            stock_minimo: "0",
            contenido_cantidad: "",
            contenido_unidad: "" as const,
          }
        : {}),
    }));
  };

  const handleImagenSelect = (file: File) => {
    setImagenFile(file);
    setImagenPreview(URL.createObjectURL(file));
  };

  const handleImagenRemove = () => {
    setImagenFile(null);
    setImagenPreview(null);
    setImagenPrincipalUrl(null);
  };

  /** Intercambia la foto principal con la adicional `indice`: la principal de antes ocupa su lugar. */
  const hacerPrincipalExtra = (indice: number) => {
    const elegida = fotosExtra[indice];
    if (!elegida) return;
    const anterior: FotoExtra | null = imagenPreview
      ? {
          id: crypto.randomUUID(),
          url: imagenFile ? null : imagenPrincipalUrl,
          file: imagenFile,
          preview: imagenPreview,
        }
      : null;
    setImagenFile(elegida.file);
    setImagenPreview(elegida.preview);
    setImagenPrincipalUrl(elegida.url);
    setFotosExtra(
      anterior
        ? fotosExtra.map((f, i) => (i === indice ? anterior : f))
        : fotosExtra.filter((_, i) => i !== indice)
    );
  };

  /** Valida, sube la imagen y guarda. `true` si quedo guardado. */
  const handleSave = async (): Promise<boolean> => {
    // Precio VACIO no es precio 0: antes se guardaba en 0 sin avisar, y con el
    // precio dentro de una seccion cerrada es facil pasarlo por alto. Un 0
    // escrito a proposito (regalo, promocion) sigue valiendo.
    // Con variantes, el precio del producto general no se usa: cada variante lleva el suyo.
    if (!variantesOn && formData.nombre.trim() && formData.precio_venta.trim() === "") {
      toast.error(t("products.form.enterPrice"));
      setSeccion(SECCION_DE_CAMPO.precio_venta);
      return false;
    }
    if (variantesOn) {
      const problema = problemaDeFilas(filasVariante, tipoVariante);
      if (problema) {
        setProblemaFilas(problema);
        toast.error(problema.mensaje);
        return false;
      }
    }
    const parsed = productSchema.safeParse({
      ...formData,
      precio_venta: parseFloat(formData.precio_venta) || 0,
      costo_compra: parseFloat(formData.costo_compra) || 0,
      stock_actual: parseFloat(formData.stock_actual) || 0,
      stock_minimo: parseFloat(formData.stock_minimo) || 0,
    });

    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      toast.error(issue.message);
      // El dato que falta puede estar en una seccion cerrada: se abre esa.
      const campo = String(issue.path[0] ?? "");
      if (campo in SECCION_DE_CAMPO) setSeccion(SECCION_DE_CAMPO[campo]);
      return false;
    }

    // El contenido solo aplica a lo que se vende por pieza; a granel o servicio
    // se guarda vacio aunque hubiera algo escrito antes de cambiar la unidad.
    const contenido = admiteContenido
      ? contenidoCapturado(formData.contenido_cantidad, formData.contenido_unidad)
      : ({ ok: true, contenido_cantidad: null, contenido_unidad: null } as const);
    if (!contenido.ok) {
      toast.error(contenido.error);
      setSeccion(SECCION_DE_CAMPO.unidad_medida);
      return false;
    }

    // Fotos: las nuevas se suben en orden (principal primero) y el producto se guarda con la galería
    // resultante. Si algo falla, lo ya subido en este intento se borra: no queda huérfano en Storage.
    const galeriaAntes = editingProduct ? galeriaDeProducto(editingProduct) : [];
    const subidas: string[] = [];
    let principal: string | null = imagenPrincipalUrl;
    const extras: string[] = [];

    if (imagenFile || fotosExtra.some((f) => f.file)) setUploadingImage(true);
    try {
      if (imagenFile) {
        principal = await subirImagenProducto(imagenFile, tenantId);
        subidas.push(principal);
      }
      for (const foto of fotosExtra) {
        if (foto.file) {
          const url = await subirImagenProducto(foto.file, tenantId);
          subidas.push(url);
          extras.push(url);
        } else if (foto.url) {
          extras.push(foto.url);
        }
      }
    } catch (error) {
      await borrarImagenesProducto(subidas, tenantId);
      toast.error(
        t("products.form.uploadError", {
          detalle: error instanceof Error ? error.message : t("products.form.tryAgain"),
        })
      );
      return false;
    } finally {
      setUploadingImage(false);
    }

    // Sin principal pero con adicionales, la primera adicional pasa a principal.
    const galeria = separarGaleria([principal, ...extras].filter((u): u is string => Boolean(u)));
    const imagen_url = galeria.imagen_url;
    // La columna solo se manda si el negocio usa fotos adicionales o las tenia: un guardado normal no la toca.
    const mandarExtras = galeria.imagenes_extra.length > 0 || (editingProduct?.imagenes_extra?.length ?? 0) > 0;

    const entrada: ProductInput = {
      nombre: formData.nombre,
      descripcion: formData.descripcion || null,
      codigo_barras: formData.codigo_barras || null,
      sku: formData.sku || null,
      unidad_medida: formData.unidad_medida,
      contenido_cantidad: contenido.contenido_cantidad,
      contenido_unidad: contenido.contenido_unidad,
      precio_venta: parseFloat(formData.precio_venta) || 0,
      costo_compra: parseFloat(formData.costo_compra) || 0,
      stock_actual: parseFloat(formData.stock_actual) || 0,
      stock_minimo: parseFloat(formData.stock_minimo) || 0,
      es_servicio: formData.es_servicio,
      categoria: formData.categoria || null,
      // Sin categoría no hay subcategoría (la base la guarda NULL).
      subcategoria: formData.categoria && formData.subcategoria ? formData.subcategoria : null,
      permite_lotes: formData.permite_lotes,
      permite_variantes: formData.permite_variantes,
      imagen_url,
      ...(mandarExtras ? { imagenes_extra: galeria.imagenes_extra } : {}),
    };
    const guardado =
      variantesOn && onSaveConVariantes
        ? await onSaveConVariantes(entrada, filasVariante, tipoVariante, editingProduct?.id)
        : await onSave(entrada);

    // Guardado: se borran de Storage las fotos que el producto ya no usa. No guardado: las recien subidas.
    if (guardado) {
      await borrarImagenesProducto(
        urlsQuitadas(galeriaAntes, [imagen_url, ...galeria.imagenes_extra].filter((u): u is string => Boolean(u))),
        tenantId
      );
    } else {
      await borrarImagenesProducto(subidas, tenantId);
    }
    return guardado;
  };

  // Editar: boton de siempre, y se cierra al guardar.
  const guardarEdicion = async () => {
    if (await handleSave()) handleOpenChange(false);
  };

  // Crear: se desliza. Si algo no pasa (validacion, imagen, base) se rechaza
  // para que la pastilla muestre el error y regrese; el aviso ya salio.
  const crearDeslizando = async () => {
    if (!(await handleSave())) throw new Error(t("products.form.notSaved"));
  };

  // Tras la pastilla azul: sonido y destello desde el control, y se cierra
  // cuando el destello ya cubrio la pantalla (mismo ritmo que el POS).
  const trasCrear = (origen: DOMRect | null) => {
    celebrarAlta(origen);
    window.setTimeout(() => handleOpenChange(false), 900);
  };

  // Margen en vivo mientras se escribe. Sale del mismo módulo que usan
  // Reportes y Dashboard, para que el número que ves al fijar el precio sea
  // exactamente el que verás después en los reportes.
  const margenEnVivo = useMemo(
    () =>
      calcularMargenProducto(
        parseFloat(formData.precio_venta),
        formData.costo_compra === "" ? null : parseFloat(formData.costo_compra)
      ),
    [formData.precio_venta, formData.costo_compra]
  );

  // DE QUE LOCAL HABLA EL CAMPO DE EXISTENCIAS. Con varias sucursales un
  // "Stock actual" a secas es ambiguo: ¿el de este local o el de todo el
  // negocio? Se dice explicitamente, y con "Todas" se bloquea la edicion
  // (el total no tiene un local donde aplicar el cambio).
  const { hayVarias, seleccionada, sucursales } = useSucursal();
  const nombreSucursal = sucursales.find((x) => x.id === seleccionada)?.nombre;
  const stockBloqueado = hayVarias && !seleccionada && Boolean(editingProduct);
  const notaStock = !hayVarias
    ? null
    : nombreSucursal
      ? t("products.form.stockAt", { sucursal: nombreSucursal })
      : editingProduct
        ? t("products.form.stockTotalNote")
        : t("products.form.stockPickBranch");

  // Lo que se ve de cada seccion cerrada.
  const resumenDatos = [
    formData.unidad_medida ? t(`products.units.${formData.unidad_medida}`) : null,
    admiteContenido
      ? formatearContenido(formData.contenido_cantidad.replace(",", "."), formData.contenido_unidad) || null
      : null,
    formData.categoria || null,
  ]
    .filter(Boolean)
    .join(" · ");
  const resumenPrecio = formData.precio_venta
    ? `${formatear(parseFloat(formData.precio_venta || "0"))}${
        margenEnVivo && !margenEnVivo.esPerdida
          ? ` · ${t("products.form.marginSummary", { pct: margenEnVivo.margenPct.toFixed(1) })}`
          : margenEnVivo?.esPerdida
            ? ` · ${t("products.form.withLoss")}`
            : ""
      }`
    : t("products.form.noPrice");
  const resumenInventario = formData.es_servicio
    ? t("products.badges.service")
    : t("products.table.inStock", { stock: formData.stock_actual || 0 });
  const resumenCodigos = [formData.codigo_barras, formData.sku].filter(Boolean).join(" · ");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto mx-4 sm:mx-0">
        <DialogHeader>
          <DialogTitle className="text-base">
            {editingProduct ? t("products.form.editTitle") : t("products.form.createTitle")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {editingProduct
              ? t("products.form.editDesc")
              : t("products.form.createDesc")}
          </DialogDescription>
        </DialogHeader>
        {/* En secciones desplegables (una abierta a la vez), como la creacion
            de cuenta: la ventana con todos los campos seguidos era muy larga.
            Cerrada, cada seccion resume lo capturado. */}
        <Accordion variante="panel" activeIndex={seccion} onActiveIndexChange={setSeccion}>
          <AccordionItem title={t("products.form.secData")} index={0} resumen={resumenDatos}>
            <div className="space-y-4 pt-1">
            {sugerencia && (
              <div className="rounded-md border border-border bg-muted/40 p-2.5 space-y-2">
                <p className="text-xs">{t(`products.quickVariants.suggest.${sugerencia.motivo}`)}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={aceptarSugerencia}>
                    {t(`products.quickVariants.accept.${sugerencia.motivo}`, { valores: sugerencia.valores.join(" · ") })}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setSugerenciaCerrada(true)}>
                    {t("products.quickVariants.dismiss")}
                  </Button>
                </div>
              </div>
            )}
          <div className="space-y-1.5">
            <Label className="text-xs">{t("products.form.name")} *</Label>
            <Input
              placeholder={t("products.form.namePlaceholder")}
              value={formData.nombre}
              onChange={(e) => updateField("nombre", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("products.form.description")}</Label>
            <Textarea
              placeholder={t("products.form.descriptionPlaceholder")}
              value={formData.descripcion}
              onChange={(e) => updateField("descripcion", e.target.value)}
              className="text-sm min-h-[60px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("products.form.howSold")} *</Label>
              <Select
                items={Object.fromEntries(UNIDADES.map((u) => [u, t(`products.units.${u}`)]))}
                value={formData.unidad_medida}
                onValueChange={(v) => v && updateField("unidad_medida", v)}
              >
                <SelectTrigger className="h-8 w-full text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* De `@/lib/unidades`: agregar una unidad alli la trae aqui. */}
                  <OpcionesUnidad
                    unidades={unidadesOfrecidas(modulos, formData.unidad_medida)}
                    etiqueta={(u) => t(`products.units.${u}`)}
                  />
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("products.form.category")}</Label>
              <SelectorCategoria
                value={formData.categoria}
                onChange={(c) => {
                  // Si la subcategoría no existe en la nueva categoría, se quita.
                  if (!(subcategoriasPorCategoria[c] ?? []).includes(formData.subcategoria)) updateField("subcategoria", "");
                  updateField("categoria", c);
                }}
                categorias={categorias}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("products.form.subcategory")}</Label>
              {formData.categoria ? (
                <SelectorCategoria
                  value={formData.subcategoria}
                  onChange={(s) => updateField("subcategoria", s)}
                  categorias={subcategoriasPorCategoria[formData.categoria] ?? []}
                />
              ) : (
                <p className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                  {t("products.form.subcategoryNeedsCategory")}
                </p>
              )}
            </div>
          </div>
          {avisarEmpaquetado && (
            <AvisoEmpaquetado sugerencia={medidaEnNombre} onVenderPorPieza={venderPorPieza} />
          )}
          {admiteContenido && (
            <CampoContenido
              cantidad={formData.contenido_cantidad}
              unidad={formData.contenido_unidad}
              sugerencia={medidaEnNombre}
              onCambio={(cambio) =>
                setFormData((prev) => ({
                  ...prev,
                  ...(cambio.cantidad !== undefined ? { contenido_cantidad: cambio.cantidad } : {}),
                  ...(cambio.unidad !== undefined
                    ? { contenido_unidad: cambio.unidad as ProductFormData["contenido_unidad"] }
                    : {}),
                }))
              }
            />
          )}
            </div>
          </AccordionItem>
          <AccordionItem title={t("products.form.secPrice")} index={1} resumen={resumenPrecio}>
            <div className="space-y-4 pt-1">
            {variantesOn && <p className="text-[11px] text-muted-foreground">{t("products.quickVariants.perVariantNote")}</p>}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("products.form.salePrice")}{porU(formData.unidad_medida)} *</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={formData.precio_venta}
                onChange={(e) => updateField("precio_venta", e.target.value)}
                className="h-8 text-sm font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("products.form.cost")}{porU(formData.unidad_medida)} *</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={formData.costo_compra}
                onChange={(e) => updateField("costo_compra", e.target.value)}
                className="h-8 text-sm font-mono"
              />
            </div>
          </div>

          {/* Margen en vivo. Se muestran margen Y markup por su nombre porque
              se confunden constantemente: $15 con costo $10 es 33.3% de margen
              pero 50% de markup, y poner precios creyendo que se gana 50%
              cuando se gana 33% es un error caro. */}
          {margenEnVivo && (
            <div
              className={`rounded-md border px-3 py-2 text-xs ${
                margenEnVivo.esPerdida
                  ? "border-red-500/50 bg-red-500/10 text-red-600 dark:text-red-400"
                  : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              }`}
            >
              {margenEnVivo.esPerdida ? (
                <span className="font-medium">
                  {t("products.form.lossWarning", { monto: formatear(Math.abs(margenEnVivo.gananciaUnitaria)) })}
                </span>
              ) : (
                <span>
                  <strong>{t("products.form.earn", { monto: formatear(margenEnVivo.gananciaUnitaria) })}</strong>{" "}
                  {t("products.form.marginLine", {
                    margen: margenEnVivo.margenPct.toFixed(1),
                    markup: margenEnVivo.markupPct.toFixed(1),
                  })}
                </span>
              )}
            </div>
          )}
            </div>
          </AccordionItem>
          <AccordionItem title={t("products.form.secInventory")} index={2} resumen={resumenInventario}>
            <div className="space-y-4 pt-1">
            {variantesOn && <p className="text-[11px] text-muted-foreground">{t("products.quickVariants.perVariantNote")}</p>}
          {/* En un servicio los campos de stock DESAPARECEN, no se deshabilitan:
              dejarlos en gris seguiría sugiriendo que importan, y no importan —
              la venta de un servicio ya no descuenta existencias. */}
          {!formData.es_servicio && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">{t("products.form.stock")}{enUnidad(formData.unidad_medida)}</Label>
                <Input
                  type="number"
                  step={esFraccionable(formData.unidad_medida) ? "any" : undefined}
                  min="0"
                  placeholder="0"
                  value={formData.stock_actual}
                  onChange={(e) => updateField("stock_actual", e.target.value)}
                  disabled={stockBloqueado}
                  className="h-8 text-sm font-mono"
                />
                {notaStock && (
                  <p className="text-[11px] text-muted-foreground">{notaStock}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">{t("products.form.minStock")}{enUnidad(formData.unidad_medida)}</Label>
                <Input
                  type="number"
                  step={esFraccionable(formData.unidad_medida) ? "any" : undefined}
                  min="0"
                  placeholder="0"
                  value={formData.stock_minimo}
                  onChange={(e) => updateField("stock_minimo", e.target.value)}
                  className="h-8 text-sm font-mono"
                />
              </div>
            </div>
          )}
          {/* Los tres llevan una línea que dice QUÉ cambia al activarlos. Sin
              ella el usuario movía el interruptor, no veía nada distinto y
              concluía —con razón— que no servían para nada. */}
          {(modulos.permite_servicios || formData.es_servicio) && (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Switch
                checked={formData.es_servicio}
                onCheckedChange={(v) => alternarServicio(v)}
              />
              <Label className="text-xs">{t("products.form.isService")}</Label>
            </div>
            <p className="ml-11 text-[11px] text-muted-foreground">
              {t("products.form.isServiceHint")}
            </p>
          </div>
          )}
          {/* Insumos por servicio (migracion 117): la receta se edita sobre un
              servicio ya guardado, porque necesita su id. */}
          {formData.es_servicio &&
            (editingProduct?.es_servicio && can("inventory.manage") ? (
              <InsumosServicioEditor tenantId={tenantId} servicioId={editingProduct.id} />
            ) : !editingProduct ? (
              <p className="ml-11 text-[11px] text-muted-foreground">
                {t("products.form.suppliesHint")}
              </p>
            ) : null)}
          {(modulos.permite_lotes_caducidad || formData.permite_lotes) && (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Switch
                checked={formData.permite_lotes}
                onCheckedChange={(v) => updateField("permite_lotes", v)}
              />
              <Label className="text-xs">{t("products.form.hasLots")}</Label>
            </div>
            <p className="ml-11 text-[11px] text-muted-foreground">
              {t("products.form.hasLotsHint")}
            </p>
          </div>
          )}
          {(modulos.permite_variantes || formData.permite_variantes) && (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Switch
                checked={formData.permite_variantes}
                onCheckedChange={(v) => updateField("permite_variantes", v)}
              />
              <Label className="text-xs">{t("products.form.hasVariants")}</Label>
            </div>
            <p className="ml-11 text-[11px] text-muted-foreground">
              {t("products.form.hasVariantsHint")}
            </p>
          </div>
          )}
            </div>
          </AccordionItem>
          <AccordionItem title={t("products.form.secCodes")} index={3} resumen={resumenCodigos}>
            <div className="space-y-4 pt-1">
            {variantesOn && <p className="text-[11px] text-muted-foreground">{t("products.quickVariants.perVariantNote")}</p>}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs">
                  {t("products.form.barcode")}
                  {!editingProduct && autoBarcode && formData.codigo_barras && (
                    <span className="text-emerald-500 ml-1 text-[10px] font-normal">(auto)</span>
                  )}
                </Label>
                {!editingProduct && (
                  <div className="flex items-center gap-1.5">
                    <Checkbox
                      id="auto-barcode"
                      checked={autoBarcode}
                      onCheckedChange={(checked) => handleAutoBarcodeToggle(Boolean(checked))}
                    />
                    <label
                      htmlFor="auto-barcode"
                      className="text-[11px] text-muted-foreground cursor-pointer select-none"
                    >
                      {t("products.form.auto")}
                    </label>
                  </div>
                )}
                {/* Al editar no hay "Automático": un producto sin codigo puede generarlo aqui. */}
                {editingProduct && <BotonGenerarCodigo onCodigo={(codigo) => updateField("codigo_barras", codigo)} />}
              </div>
              <div className="relative">
                <Input
                  ref={barcodeInputRef}
                  placeholder={!editingProduct && !autoBarcode ? t("products.form.typeOrScan") : editingProduct ? t("products.form.scanOrGenerate") : "EAN-13"}
                  value={formData.codigo_barras}
                  onChange={(e) => updateField("codigo_barras", e.target.value)}
                  className="h-8 pr-9 text-sm font-mono"
                  readOnly={!editingProduct && autoBarcode}
                />
                <BotonEscanear
                  modo="uno"
                  titulo={t("products.form.scanCode")}
                  onCodigo={(codigo) => {
                    // Se leyo el codigo real del empaque: manda sobre el automatico.
                    if (autoBarcode) setAutoBarcode(false);
                    updateField("codigo_barras", codigo);
                  }}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs">
                  SKU
                  {!editingProduct && formData.sku && (
                    <span className="text-emerald-500 ml-1 text-[10px] font-normal">(auto)</span>
                  )}
                </Label>
              </div>
              <Input
                placeholder="SKU-001"
                value={formData.sku}
                onChange={(e) => updateField("sku", e.target.value)}
                className="h-8 text-sm font-mono"
              />
            </div>
          </div>
            </div>
          </AccordionItem>
          <AccordionItem title={t("products.form.secImage")} index={4} resumen={imagenPreview ? t("products.form.withPhoto") : t("products.form.noPhoto")}>
            <div className="space-y-4 pt-1">
          {/* `allowCamera` dibuja "Tomar foto" solo en móvil. El texto de ayuda
              ya no habla de 2MB ni de formatos: entra cualquier foto de celular
              y sale un webp cuadrado, y decía "JPG, PNG" mientras aceptaba SVG. */}
          <FileUpload
            preview={imagenPreview}
            onFileSelect={handleImagenSelect}
            onFileRemove={handleImagenRemove}
            dragDropText={t("products.form.dragPhoto")}
            maxSizeText={t("products.form.photoHint")}
            opciones={IMAGEN_PRODUCTO}
            accept="image/*"
            allowCamera
          />

          {/* Más fotos (Pro y Premium). Con el plan Básico, el control de siempre y un aviso discreto;
              un negocio que bajó de plan sigue viendo las que ya tiene y solo puede quitarlas. */}
          {limiteFotos > 1 || fotosExtra.length > 0 ? (
            <div className="space-y-1.5 border-t border-border pt-3">
              <FotosAdicionalesProducto
                fotos={fotosExtra}
                onChange={setFotosExtra}
                onHacerPrincipal={hacerPrincipalExtra}
                puedeAgregar={Boolean(imagenPreview) && (imagenPreview ? 1 : 0) + fotosExtra.length < limiteFotos}
              />
              <p className="text-[11px] text-muted-foreground">
                {t("products.form.gallery.countHint", {
                  n: (imagenPreview ? 1 : 0) + fotosExtra.length,
                  max: Math.max(limiteFotos, (imagenPreview ? 1 : 0) + fotosExtra.length),
                })}
              </p>
            </div>
          ) : (
            planListo && (
              <p className="text-[11px] text-muted-foreground">{t("products.form.gallery.planHint")}</p>
            )
          )}
            </div>
          </AccordionItem>
          {mostrarSeccionVariantes && (
            <AccordionItem
              title={t("products.quickVariants.title")}
              index={5}
              resumen={bloqueadoPorStock ? t("products.quickVariants.blockedShort") : variantesActivo ? t("products.quickVariants.count", { n: filasVariante.length }) : t("products.quickVariants.closedNone")}
            >
              {bloqueadoPorStock ? (
                <p className="pt-1 text-xs text-muted-foreground">
                  {t("products.quickVariants.blockedStock", { stock: stockTotal ?? 0 })}
                </p>
              ) : (
              <div className="pt-1">
                <VariantesRapidasSeccion
                  activo={variantesActivo}
                  onActivoChange={setVariantesActivo}
                  tipo={tipoVariante}
                  onTipoChange={setTipoVariante}
                  filas={filasVariante}
                  onFilasChange={(nuevas) => {
                    setFilasVariante(nuevas);
                    setProblemaFilas(null);
                  }}
                  precioBase={formData.precio_venta}
                  problema={problemaFilas}
                />
              </div>
              )}
            </AccordionItem>
          )}
        </Accordion>
        {editingProduct ? (
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => handleOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <SpecularActionButton
              tone="add"
              className="h-8"
              onClick={() => void guardarEdicion()}
              disabled={saving || uploadingImage}
            >
              {uploadingImage
                ? t("products.form.uploadingImage")
                : saving
                  ? t("common.loading")
                  : t("products.form.saveChanges")}
            </SpecularActionButton>
          </DialogFooter>
        ) : (
          // Mismo "desliza para confirmar" que cobrar en el POS, en azul.
          <div className="flex flex-col items-stretch gap-2">
            <DeslizarParaConfirmar
              label={t("products.form.slideCreate")}
              doneLabel={t("products.form.created")}
              errorLabel={t("products.form.notSaved")}
              successColor={COLOR_ALTA}
              onConfirm={crearDeslizando}
              onDone={trasCrear}
            />
            <Button
              variant="ghost"
              size="sm"
              className="h-8 self-center text-muted-foreground"
              onClick={() => handleOpenChange(false)}
              disabled={saving || uploadingImage}
            >
              {t("common.cancel")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}