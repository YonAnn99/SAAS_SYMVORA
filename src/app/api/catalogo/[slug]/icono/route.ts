import sharp from "sharp";
import { TIMEOUTS, timeoutSignal } from "@/lib/http/timeout";
import { obtenerCatalogoPublico } from "@/features/catalogo/catalogo-publico.server";
import { MAX_BYTES_LOGO, TAMANO_ICONO, urlLogoPermitida } from "@/features/catalogo/icono-enlace";

/**
 * Ícono del enlace del catálogo (migración 176): el logo del negocio como PNG
 * de 180×180 para `apple-touch-icon`. iOS no acepta WebP, por eso se convierte.
 *
 * Solo para negocios con `logo_en_enlace` (Premium, Armada y heredados). Lo
 * demás responde 404 y el navegador usa el ícono de Symvora. Es solo lectura:
 * descarga únicamente logos de nuestro Storage (`urlLogoPermitida`).
 * El límite por IP lo aplica `obtenerCatalogoPublico`.
 */
export const dynamic = "force-dynamic";

const NO_ENCONTRADO = () => new Response("Not found", { status: 404 });

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  try {
    const datos = await obtenerCatalogoPublico(slug);
    const enc = datos?.encabezado;
    if (!enc?.logo_en_enlace) return NO_ENCONTRADO();

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    if (!urlLogoPermitida(enc.logo_url, supabaseUrl)) return NO_ENCONTRADO();

    const respuesta = await fetch(enc.logo_url!, {
      signal: timeoutSignal(TIMEOUTS.logoCatalogo),
    });
    if (!respuesta.ok) return NO_ENCONTRADO();

    const origen = Buffer.from(await respuesta.arrayBuffer());
    if (origen.byteLength === 0 || origen.byteLength > MAX_BYTES_LOGO) return NO_ENCONTRADO();

    const png = await sharp(origen)
      .resize(TAMANO_ICONO, TAMANO_ICONO, { fit: "contain", background: "#ffffff" })
      .flatten({ background: "#ffffff" })
      .png()
      .toBuffer();

    return new Response(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch (error) {
    console.error("[catalogo-icono] no se pudo generar el ícono:", error);
    return NO_ENCONTRADO();
  }
}
