"use client";

import React, { useRef } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import Image from "next/image";
import { ThemeToggleFab } from "@/components/marketing/theme-toggle-fab";
import { BarraCtaMovil } from "@/components/marketing/barra-cta-movil";
import { EtiquetaPromo, useTextoPromo } from "@/components/marketing/etiqueta-promo";
import { useTranslations } from "next-intl";
import { CAPSULA, CAPSULA_CHICA, CLARA, FLECHA_CAPSULA } from "@/components/marketing/boton-capsula";
import { ArrowRight } from "lucide-react";

// BubbleMenu arrastra gsap entero, y AppFrame envuelve TODA la landing: sin
// esto, cada visita descarga gsap solo por el menu movil. VoiceNarrator vive
// bajo el fold y solo actua al pulsarlo. Los dos se cargan aparte.
const BubbleMenu = dynamic(() => import("./bubble-menu"), { ssr: false });
const VoiceNarrator = dynamic(
  () =>
    import("@/components/marketing/voice-narrator").then((m) => ({
      default: m.VoiceNarrator,
    })),
  { ssr: false }
);

/**
 * `inicio`: prefijo de las anclas del encabezado ("Precios", "Contáctanos").
 * En la landing va vacio (`#pricing`); en otras paginas que reutilizan el
 * marco —Aprende, Nosotros, las de cada giro— es "/es", para que el enlace
 * lleve a la seccion de la landing y no a un ancla que ahi no existe.
 * "Productos" se quito: hay un solo producto y es el que describe la landing.
 */
export function AppFrame({
  children,
  inicio = "",
}: {
  children: React.ReactNode;
  inicio?: string;
}) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // «−50%» junto a «Precios» mientras la promocion de lanzamiento este activa.
  const textoPromo = useTextoPromo();
  const tPromo = useTranslations("landing.promo");

  // En la landing (`inicio` vacio) el logo sube al principio de la pagina. En
  // las demas que usan este marco (Aprende, paginas de giro) lleva a la
  // landing: antes era siempre `href="#"` y ahi no hacia nada.
  const alLogo = (e: React.MouseEvent) => {
    if (inicio) return;
    e.preventDefault();
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({
        top: 0,
        behavior: "smooth"
      });
    }
  };

  return (
    <div className="h-[100dvh] bg-black p-2 sm:p-3 md:p-4 lg:p-5 flex flex-col font-sans relative overflow-hidden">
      
      <div className="lg:hidden">
        <BubbleMenu
          items={[
            { label: "Iniciar sesión", href: "/login", rotation: -8 },
            {
              label: "Prueba gratis",
              href: "/signup",
              rotation: 8,
              // Color opuesto al modo (variables en globals.css).
              bgColor: "var(--bubble-cta-bg)",
              textColor: "var(--bubble-cta-text)",
              hoverStyles: { bgColor: "var(--bubble-cta-bg)", textColor: "var(--bubble-cta-text)" },
            },
            {
              label: "Precios",
              href: `${inicio}#pricing`,
              rotation: -8,
              etiqueta: textoPromo,
              ariaLabel: textoPromo ? tPromo("aria") : undefined,
            },
            { label: "Aprende", href: "/es/aprende", rotation: 8 },
            { label: "Nosotros", href: "/es/nosotros", rotation: -8 },
            { label: "Contáctanos", href: `${inicio}#footer-contacto`, rotation: 8 },
          ]}
          logo={
            <a href={inicio || "#"} onClick={alLogo} aria-label="SYMVORA, ir al inicio" data-splash-destino="logo-movil" className="block w-[100px] h-[28px] overflow-hidden">
              <img 
                src="/symvora-logo.webp" 
                alt="SYMVORA" 
                width="100" 
                height="28"
                className="w-full h-full object-contain dark:brightness-0 dark:invert transition-all"
                style={{ objectFit: 'contain' }}
              />
            </a>
          }
          menuBg="var(--bubble-bg)"
          menuContentColor="var(--bubble-text)"
          useFixedPosition={false}
        />
      </div>

      <div className="relative flex-1 bg-white dark:bg-zinc-900 rounded-[32px] sm:rounded-[40px] overflow-hidden shadow-2xl flex flex-col">
        
        {/* `data-splash-*`: destinos del vuelo del logo del splash de la landing
            (components/marketing/splash-entrada.tsx). Si cambia el header, revisar el vuelo. */}
        <header data-splash-cabecera className="absolute top-0 left-1/2 -translate-x-1/2 w-[95%] sm:w-[90%] max-w-4xl bg-zinc-950 text-white rounded-b-[24px] sm:rounded-b-[32px] px-6 py-4 z-50 items-center justify-between shadow-sm h-[88px] hidden lg:flex">
          
          <svg className="absolute -top-[1px] -left-6 w-6 h-[26px] text-zinc-950" viewBox="0 0 24 24" fill="currentColor">
            <path d="M24 24V0H0C13.2548 0 24 10.7452 24 24Z" />
          </svg>
          
          <svg className="absolute -top-[1px] -right-6 w-6 h-[26px] text-zinc-950" viewBox="0 0 24 24" fill="currentColor">
            <path d="M0 24V0H24C10.7452 0 0 10.7452 0 24Z" />
          </svg>

          <a href={inicio || "#"} onClick={alLogo} aria-label="SYMVORA, ir al inicio" className="flex items-center gap-2.5 hover:opacity-90 transition-opacity cursor-pointer">
            <Image 
              src="/symvora-logo.webp" 
              alt="SYMVORA" 
              width={80} 
              height={56} 
              className="w-[80px] h-[56px] object-contain brightness-0 invert"
              data-splash-destino="logo"
            />
            <span data-splash-destino="marca" className="marca-symvora text-lg tracking-tight text-white">SYMVORA</span>
          </a>

          <nav className="flex items-center gap-8 text-sm font-medium text-zinc-400">
            <Link
              href={`${inicio}#pricing`}
              aria-label={textoPromo ? tPromo("aria") : undefined}
              className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
            >
              Precios
              <EtiquetaPromo />
            </Link>
            <Link href="/es/aprende" className="hover:text-white transition-colors">Aprende</Link>
            <Link href="/es/nosotros" className="hover:text-white transition-colors">Nosotros</Link>
            <Link href={`${inicio}#footer-contacto`} className="hover:text-white transition-colors">Contáctanos</Link>
          </nav>

          <div className="flex items-center gap-4">
            <Link href="/login" className="text-sm font-medium text-zinc-300 hover:text-white transition-colors">
              Iniciar sesión
            </Link>
            <Link href="/signup" className={`${CAPSULA} ${CAPSULA_CHICA} ${CLARA}`}>
              Prueba gratis
              <ArrowRight className={`w-4 h-4 ${FLECHA_CAPSULA}`} aria-hidden="true" />
            </Link>
          </div>
        </header>

        <main
          ref={scrollContainerRef}
          data-audio-scroll-root=""
          className="tipografia-marca flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain pt-20 lg:pt-28 pb-0 scrollbar-hide relative scroll-smooth"
        >
          {children}
        </main>

        {/* Hermanos del contenedor de scroll, no hijos: se quedan quietos
            mientras la landing se desplaza. */}
        <ThemeToggleFab />
        <BarraCtaMovil />
        <VoiceNarrator />
      </div>
    </div>
  );
}