import { Montserrat } from "next/font/google";
import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { CreditCard, Smartphone } from "lucide-react";
import { TarjetaVisual } from "@/features/lealtad/components/tarjeta-visual";
import { TarjetaViva } from "@/features/lealtad/components/tarjeta-viva";
import { obtenerTarjetaPublica } from "@/features/lealtad/tarjeta-publica.server";
import { paletaDeTarjeta, urlTarjeta } from "@/features/lealtad/lealtad";
import { qrSvg } from "@/features/lealtad/qr";
import { BotonGoogleWallet } from "@/components/lealtad/boton-google-wallet";
import { obtenerConfigGoogleWallet } from "@/features/lealtad/google-wallet/jwt";

/**
 * Tarjeta de lealtad del cliente final (migracion 115). Publica: la abre el
 * cliente desde el enlace que le compartio el negocio, SIN cuenta. El
 * middleware la deja pasar sin sesion (`/tarjeta/`), y la consulta va con el
 * cliente anonimo y rate limit (`obtenerTarjetaPublica`).
 *
 * Dinamica: los sellos cambian con cada compra, nunca se sirve una copia vieja.
 */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ locale: string; codigo: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { codigo } = await params;
  const tarjeta = await obtenerTarjetaPublica(codigo);
  return {
    title: tarjeta ? `${tarjeta.programa} · ${tarjeta.negocio}` : "Tarjeta de lealtad",
    // Cada tarjeta es de una persona: nada de buscadores.
    robots: { index: false, follow: false },
    // "Agregar a pantalla de inicio" abre ESTA tarjeta, con el nombre del negocio.
    manifest: tarjeta ? `/api/tarjeta/${tarjeta.codigo}/manifest` : undefined,
  };
}

// Tipografia de la tarjeta Armada (migracion 154): solo se usa cuando el tema es 'armada'.
const montserrat = Montserrat({ subsets: ["latin"], weight: ["600", "700", "800", "900"], display: "swap" });

export default async function TarjetaPage({ params }: Props) {
  const { locale, codigo } = await params;
  setRequestLocale(locale);

  const tarjeta = await obtenerTarjetaPublica(codigo);

  if (!tarjeta) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-100 px-4 py-10 text-slate-900">
        <div className="max-w-sm space-y-3 text-center">
          <CreditCard className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
          <h1 className="text-lg font-semibold">Tarjeta no encontrada</h1>
          <p className="text-sm text-slate-600">
            Revisa que el enlace esté completo o pídele al negocio que te lo comparta otra vez.
          </p>
        </div>
      </main>
    );
  }

  const svg = await qrSvg(urlTarjeta(tarjeta.codigo, locale));
  // Con fondo libre, lo de alrededor sigue al fondo de la tarjeta, no a la paleta.
  // Tema Armada (migracion 154): negro, panel #0e0b16 y morado. Lo decide la base por el plan especial.
  const armada = tarjeta.tema === "armada";
  const colores = armada
    ? paletaDeTarjeta("oscura", "#7C3AED", "#0E0B16")
    : paletaDeTarjeta(tarjeta.paleta, tarjeta.color_acento, tarjeta.color_fondo);
  const oscura = colores.oscuro;
  const colorAcento = armada ? "#7C3AED" : tarjeta.color_acento;
  const colorFondo = armada ? "#0E0B16" : tarjeta.color_fondo;

  return (
    <main
      style={armada ? { backgroundColor: "#050507" } : undefined}
      className={`flex min-h-dvh flex-col items-center gap-6 px-4 py-8 ${
        armada ? `${montserrat.className} text-slate-100` : oscura ? "bg-slate-950 text-slate-100" : "bg-slate-100 text-slate-900"
      }`}
    >
      <TarjetaViva
        codigo={tarjeta.codigo}
        sellos={tarjeta.sellos}
        canjes={tarjeta.premios_canjeados}
        meta={tarjeta.sellos_meta}
        acento={colores.acento}
        oscura={oscura}
      >
        <TarjetaVisual
          datos={{
            negocio: tarjeta.negocio,
            logoUrl: tarjeta.logo_url,
            programa: tarjeta.programa,
            paleta: tarjeta.paleta,
            colorAcento,
            iconoSello: tarjeta.icono_sello,
            colorFondo,
            sellos: tarjeta.sellos,
            sellosMeta: tarjeta.sellos_meta,
            premio: tarjeta.premio_descripcion,
            cliente: tarjeta.cliente,
            codigo: tarjeta.codigo,
            qrSvg: svg,
            activa: tarjeta.activa,
          }}
        />
      </TarjetaViva>

      {tarjeta.dinamicas && (
        <section className="w-full max-w-sm space-y-2 rounded-2xl border border-purple-500/30 bg-[#0E0B16] p-4 text-sm text-slate-100">
          <p className="font-semibold">
            {tarjeta.dinamicas.nombre_puntos}: {tarjeta.dinamicas.puntos} pts (${tarjeta.dinamicas.puntos})
          </p>
          {tarjeta.dinamicas.nivel ? (
            <p className="text-slate-300">
              Nivel {tarjeta.dinamicas.nivel.nombre} · {tarjeta.dinamicas.nivel.descuento_pct} % OFF
            </p>
          ) : null}
          {tarjeta.dinamicas.regla_vip ? (
            <p className="text-purple-300">⭐ {tarjeta.dinamicas.regla_vip}</p>
          ) : null}
          {tarjeta.dinamicas.promo_texto ? (
            <p className="text-amber-300">Promo: {tarjeta.dinamicas.promo_texto}</p>
          ) : null}
          {tarjeta.dinamicas.cumple_disponible ? (
            <p className="text-pink-300">🎂 Tienes un regalo de cumpleaños: pídelo en caja.</p>
          ) : null}
        </section>
      )}

      {/* Google Wallet: solo con las credenciales de SYMVORA configuradas. El
          boton se oculta solo en iPhone/iPad (no hay Google Wallet en iOS). */}
      {obtenerConfigGoogleWallet() && tarjeta.activa && (
        <BotonGoogleWallet codigo={tarjeta.codigo} oscura={oscura} />
      )}

      {/* Alternativa: guardar como acceso directo en pantalla de inicio */}
      <details
        className={`w-full max-w-md rounded-2xl border px-4 py-3 text-sm ${
          oscura ? "border-slate-800 bg-slate-900" : "border-slate-200 bg-white"
        }`}
      >
        <summary className="flex cursor-pointer items-center gap-2 font-medium">
          <Smartphone className="h-4 w-4" aria-hidden="true" />
          Guárdala en tu celular
        </summary>
        <div className={`mt-3 space-y-2 ${oscura ? "text-slate-300" : "text-slate-600"}`}>
          <p>
            <span className="font-medium">Android (Chrome):</span> toca el menú ⋮ y elige «Agregar a la
            pantalla principal».
          </p>
          <p>
            <span className="font-medium">iPhone (Safari):</span> toca Compartir y elige «Agregar a
            inicio».
          </p>
          <p>Así la abres con un toque, como una app, y siempre ves tus sellos al día.</p>
        </div>
      </details>

      <p className={`text-xs ${oscura ? "text-slate-500" : "text-slate-400"}`}>Tarjeta digital por SYMVORA</p>
    </main>
  );
}
