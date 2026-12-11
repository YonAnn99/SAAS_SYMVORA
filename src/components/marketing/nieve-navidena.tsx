"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  acumulaNieve,
  columnasPara,
  depositarNieve,
  nieveActiva,
  rutaConNieve,
} from "@/lib/nieve-navidena";

/**
 * Copo de nieve (SVG, viewBox 24×24, centrado en 12,12). Mismo tamaño que los
 * puntos de antes: el ancho del copo es 2·r (r = 1–3 px).
 */
const COPO_SVG = "M12.00 22.00L12.00 2.00M12.00 18.20L10.07 15.90M12.00 18.20L13.93 20.50M12.00 18.20L13.93 15.90M12.00 18.20L10.07 20.50M12.00 5.80L10.07 3.50M12.00 5.80L13.93 8.10M12.00 5.80L13.93 3.50M12.00 5.80L10.07 8.10M20.66 17.00L3.34 7.00M17.37 15.10L14.41 15.62M17.37 15.10L20.32 14.58M17.37 15.10L16.34 12.28M17.37 15.10L18.40 17.92M6.63 8.90L3.68 9.42M6.63 8.90L9.59 8.38M6.63 8.90L5.60 6.08M6.63 8.90L7.66 11.72M20.66 7.00L3.34 17.00M17.37 8.90L16.34 11.72M17.37 8.90L18.40 6.08M17.37 8.90L14.41 8.38M17.37 8.90L20.32 9.42M6.63 15.10L5.60 17.92M6.63 15.10L7.66 12.28M6.63 15.10L3.68 14.58M6.63 15.10L9.59 15.62";

/** Copo: posición, radio (1–3 px), velocidad, vaivén, giro y empuje (px/cuadro). */
interface Copo {
  x: number;
  y: number;
  r: number;
  velocidad: number;
  fase: number;
  vaiven: number;
  rot: number;
  giro: number;
  vx: number;
  vy: number;
}

/** Copo que sale volando al dispersarse el montón (landing, al hacer scroll). */
interface Disperso {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  rot: number;
  giro: number;
  vida: number;
}

/** Tope de copos dispersos a la vez: evita crecer sin límite con scroll rápido. */
const MAX_DISPERSOS = 300;
/** En el panel los copos bajan a la mitad de velocidad para no cansar la vista. */
const FACTOR_VELOCIDAD_APP = 0.5;

/** Dibuja un copo (el SVG escalado para que su ancho sea 2·r). */
function pintarCopo(
  ctx: CanvasRenderingContext2D,
  copo: Path2D,
  x: number,
  y: number,
  r: number,
  rot: number
) {
  // El grosor de trazo no baja de 0.6 px para que se siga viendo en los más chicos.
  const escala = r / 12;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(escala, escala);
  ctx.translate(-12, -12);
  ctx.lineWidth = Math.max(0.6, r * 0.5) / escala;
  ctx.stroke(copo);
  ctx.restore();
}

/** La nieve solo se ve en tema oscuro (en claro se pierde): blanca. */
const COLOR_OSCURO = "rgba(255, 255, 255, 0.85)";
const DPR_MAX = 1.5;
/** Ancho de cada columna del montón, px. */
const PASO_MONTON = 3;
/** Altura máxima del montón: fracción del alto de la pantalla. */
const TOPE_MONTON = 0.14;
/** Radio de influencia del dedo, px, y fuerza del empuje. */
const RADIO_DEDO = 110;
const FUERZA_DEDO = 5;
/** Impulso máximo del scroll por evento (px/cuadro) y subida máxima del resorte (px). */
const IMPULSO_MAX = 2.5;
const SUBIDA_MAX = 6;

/** Cantidad de copos según el ancho: menos en pantallas angostas o táctiles. */
function cantidadPara(ancho: number, tactil: boolean): number {
  const base = Math.min(80, Math.round(ancho / 18));
  return tactil ? Math.round(base / 2) : base;
}

function nuevoCopo(ancho: number, alto: number, inicial: boolean): Copo {
  const r = 1 + Math.random() * 2;
  return {
    x: Math.random() * ancho,
    y: inicial ? Math.random() * alto : -r * 2,
    r,
    // Los copos grandes caen más rápido: da sensación de profundidad.
    velocidad: 0.4 + r * 0.35,
    fase: Math.random() * Math.PI * 2,
    vaiven: 0.3 + Math.random() * 0.4,
    rot: Math.random() * Math.PI * 2,
    giro: (Math.random() - 0.5) * 0.02,
    vx: 0,
    vy: 0,
  };
}

/**
 * Nieve que cae sobre toda la pantalla (solo en temporada, ver
 * `lib/nieve-navidena.ts`). Canvas fijo sin clics (`pointer-events: none`),
 * detrás de ventanas y avisos. La nieve se acumula en el borde inferior y el
 * dedo la empuja: un toque la aparta y arrastrar hace una ráfaga que la barre.
 * Hoy no acumula en ninguna página (`acumulaNieve` en `lib/nieve-navidena.ts`):
 * cae y se recicla a la velocidad de la app.
 * Escucha en `window` con listeners pasivos, así el scroll sigue igual. Se
 * pausa con la pestaña oculta y se apaga con `prefers-reduced-motion`.
 */
export function NieveNavidena() {
  const pathname = usePathname();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!nieveActiva(new Date()) || !rutaConNieve(pathname)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let ancho = 0;
    let alto = 0;
    let copos: Copo[] = [];
    let montón = new Float32Array(0);
    // Física del montón: desplazamiento de cada columna y su velocidad (resorte con vecinos).
    let desplaz = new Float32Array(0);
    let vel = new Float32Array(0);
    let frame = 0;
    let cuadro = 0;
    const copo = new Path2D(COPO_SVG);
    let oscuro = document.documentElement.classList.contains("dark");
    const tactil = window.matchMedia("(pointer: coarse)").matches;
    // Último punto del dedo (y de dónde venía) para medir el arrastre.
    let dedo: { x: number; y: number; px: number; py: number } | null = null;
    // Solo la landing acumula; en el panel la nieve cae y se recicla.
    const acumula = acumulaNieve();
    const factorVelocidad = acumula ? 1 : FACTOR_VELOCIDAD_APP;
    const dispersos: Disperso[] = [];

    const medir = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
      ancho = window.innerWidth;
      alto = window.innerHeight;
      canvas.width = Math.round(ancho * dpr);
      canvas.height = Math.round(alto * dpr);
      canvas.style.width = `${ancho}px`;
      canvas.style.height = `${alto}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      copos = Array.from({ length: cantidadPara(ancho, tactil) }, () =>
        nuevoCopo(ancho, alto, true)
      );
      montón = new Float32Array(columnasPara(ancho, PASO_MONTON));
      desplaz = new Float32Array(montón.length);
      vel = new Float32Array(montón.length);
    };

    /** Mueve los copos cercanos al punto `(x,y)` según el arrastre `(dx,dy)`. */
    const empujar = (x: number, y: number, dx: number, dy: number, fuerza: number) => {
      for (const c of copos) {
        const ex = c.x - x;
        const ey = c.y - y;
        const d = Math.hypot(ex, ey);
        if (d > RADIO_DEDO || d === 0) continue;
        const f = (1 - d / RADIO_DEDO) * fuerza;
        c.vx += (ex / d) * f * 0.6 + dx * 0.15 * (1 - d / RADIO_DEDO);
        c.vy += (ey / d) * f * 0.6 + dy * 0.15 * (1 - d / RADIO_DEDO);
      }
    };

    const alBajar = (e: PointerEvent) => {
      dedo = { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY };
      empujar(e.clientX, e.clientY, 0, 0, FUERZA_DEDO * 1.6);
    };
    const alMover = (e: PointerEvent) => {
      if (!dedo) return;
      const dx = e.clientX - dedo.px;
      const dy = e.clientY - dedo.py;
      dedo.x = e.clientX;
      dedo.y = e.clientY;
      dedo.px = e.clientX;
      dedo.py = e.clientY;
      // Ráfaga: cuanto más rápido el arrastre, más lejos salen los copos.
      if (Math.hypot(dx, dy) > 1) empujar(e.clientX, e.clientY, dx, dy, FUERZA_DEDO);
    };
    const alSoltar = () => {
      dedo = null;
    };
    // Posición anterior de cada elemento que hace scroll (la landing desplaza un
    // contenedor interno, no la ventana, y el scroll de un elemento no sube a window).
    const posicionesScroll = new WeakMap<EventTarget, number>();
    // Scroll en la landing: el montón se dispersa en copos que salen volando.
    const alScroll = (e: Event) => {
      const objetivo = e.target;
      const esDocumento = objetivo === document || objetivo === window || objetivo === null;
      const y = esDocumento
        ? window.scrollY
        : (objetivo as HTMLElement).scrollTop ?? 0;
      const anterior = posicionesScroll.get(objetivo ?? window) ?? y;
      posicionesScroll.set(objetivo ?? window, y);
      const dy = y - anterior;
      // Solo al bajar: subir el scroll no toca la nieve.
      if (!acumula || dy < 1 || montón.length === 0) return;
      const d = dy;
      // Impulso: el montón se sacude en sentido contrario al scroll, con variación por columna.
      // Tope por evento: un scroll rápido no puede disparar el montón de un golpe.
      const impulso = Math.max(-IMPULSO_MAX, Math.min(IMPULSO_MAX, -dy * 0.08));
      for (let i = 0; i < vel.length; i++) {
        vel[i] += impulso * (0.4 + Math.random() * 0.6);
      }
      const quita = d * 0.12;
      for (let i = 0; i < montón.length; i++) {
        const antes = montón[i];
        if (antes <= 0) continue;
        montón[i] = Math.max(0, antes - quita);
        if (dispersos.length < MAX_DISPERSOS && Math.random() < 0.08) {
          dispersos.push({
            x: i * PASO_MONTON + Math.random() * PASO_MONTON,
            y: alto - antes + Math.random() * Math.min(antes, quita + 1),
            r: 1 + Math.random() * 2,
            vx: (Math.random() - 0.5) * 3,
            vy: -(0.5 + Math.random() * 2.5),
            rot: Math.random() * Math.PI * 2,
            giro: (Math.random() - 0.5) * 0.04,
            vida: 90 + Math.random() * 60,
          });
        }
      }
    };

    const dibujar = () => {
      cuadro++;
      if (cuadro % 60 === 0) {
        // Al pasar el 31 de diciembre la nieve se apaga sin recargar.
        if (!nieveActiva(new Date())) {
          ctx.clearRect(0, 0, ancho, alto);
          frame = 0;
          return;
        }
      }
      ctx.clearRect(0, 0, ancho, alto);
      const color = COLOR_OSCURO;
      const tope = alto * TOPE_MONTON;

      ctx.strokeStyle = color;
      ctx.lineCap = "round";
      for (const c of copos) {
        // El empuje del dedo se frena con el tiempo y vuelve a la caída normal.
        c.vx *= 0.92;
        c.vy *= 0.92;
        c.y += c.velocidad * factorVelocidad + c.vy;
        c.fase += 0.01;
        c.rot += c.giro;
        c.x += Math.sin(c.fase) * c.vaiven + c.vx;

        if (c.x < -4) c.x = ancho + 4;
        if (c.x > ancho + 4) c.x = -4;

        // ¿Llegó al montón? Se deposita y el copo vuelve arriba.
        const col = Math.min(montón.length - 1, Math.max(0, Math.floor(c.x / PASO_MONTON)));
        const superficie = alto - Math.max(0, montón[col] + desplaz[col]);
        if (acumula && c.y + c.r >= superficie) {
          depositarNieve(montón, col, c.r * 1.6, tope);
          Object.assign(c, nuevoCopo(ancho, alto, false));
          continue;
        }
        if (c.y - c.r > alto) {
          Object.assign(c, nuevoCopo(ancho, alto, false));
        }
        pintarCopo(ctx, copo, c.x, c.y, c.r, c.rot);
      }

      // Copos dispersos del montón: caen con su propio empuje y se borran al salir.
      for (let i = dispersos.length - 1; i >= 0; i--) {
        const q = dispersos[i];
        q.vx *= 0.985;
        q.vy += 0.04;
        q.x += q.vx;
        q.y += q.vy;
        q.rot += q.giro;
        q.vida -= 1;
        if (q.vida <= 0 || q.y > alto + 10 || q.x < -10 || q.x > ancho + 10) {
          dispersos.splice(i, 1);
          continue;
        }
        pintarCopo(ctx, copo, q.x, q.y, q.r, q.rot);
      }

      // Física del montón: cada columna vuelve a su altura con un resorte y
      // se contagia de sus vecinas, así el impulso del scroll se propaga como onda.
      if (acumula) {
        const n = montón.length;
        for (let i = 0; i < n; i++) {
          const izq = i > 0 ? desplaz[i - 1] : 0;
          const der = i < n - 1 ? desplaz[i + 1] : 0;
          vel[i] += -0.12 * desplaz[i] - 0.08 * vel[i] + 0.05 * (izq + der - 2 * desplaz[i]);
        }
        for (let i = 0; i < n; i++) {
          desplaz[i] += vel[i];
          const h = montón[i] + desplaz[i];
          if (h < 0) {
            desplaz[i] = -montón[i];
            vel[i] = 0;
          } else if (desplaz[i] > SUBIDA_MAX) {
            // El resorte solo sube unos px: el montón no se levanta de golpe al subir el scroll.
            desplaz[i] = SUBIDA_MAX;
            vel[i] = 0;
          } else if (h > tope) {
            desplaz[i] = tope - montón[i];
            vel[i] = 0;
          }
        }
      }

      // El montón: una franja ondulada pegada al borde inferior.
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, alto);
      for (let i = 0; i < montón.length; i++) {
        ctx.lineTo(i * PASO_MONTON, alto - Math.max(0, montón[i] + desplaz[i]));
      }
      ctx.lineTo(ancho, alto - Math.max(0, montón[montón.length - 1] + desplaz[montón.length - 1]));
      ctx.lineTo(ancho, alto);
      ctx.closePath();
      ctx.fill();

      frame = requestAnimationFrame(dibujar);
    };

    const arrancar = () => {
      if (!frame && !document.hidden && oscuro) frame = requestAnimationFrame(dibujar);
    };
    const pausar = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    const alVisibilidad = () => (document.hidden ? pausar() : arrancar());
    // Al cambiar de tema: en claro la nieve se apaga y se borra; en oscuro vuelve.
    const observador = new MutationObserver(() => {
      const ahoraOscuro = document.documentElement.classList.contains("dark");
      if (ahoraOscuro === oscuro) return;
      oscuro = ahoraOscuro;
      if (oscuro) {
        arrancar();
      } else {
        pausar();
        ctx.clearRect(0, 0, ancho, alto);
      }
    });
    observador.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    medir();
    // Diferido: no compite con la pintura de la landing (LCP).
    const idle: { cancelar: () => void } = window.requestIdleCallback
      ? (() => {
          const id = window.requestIdleCallback(arrancar);
          return { cancelar: () => window.cancelIdleCallback(id) };
        })()
      : (() => {
          const id = window.setTimeout(arrancar, 300);
          return { cancelar: () => window.clearTimeout(id) };
        })();
    const alRedimensionar = () => medir();
    window.addEventListener("resize", alRedimensionar);
    document.addEventListener("visibilitychange", alVisibilidad);
    // Pasivos: no bloquean el scroll ni los toques de la página.
    const opciones = { passive: true } as const;
    window.addEventListener("pointerdown", alBajar, opciones);
    window.addEventListener("pointermove", alMover, opciones);
    window.addEventListener("pointerup", alSoltar, opciones);
    window.addEventListener("pointercancel", alSoltar, opciones);
    // Captura en `document`: el evento `scroll` de un contenedor interno no sube a window.
    document.addEventListener("scroll", alScroll, { ...opciones, capture: true });

    return () => {
      idle.cancelar();
      observador.disconnect();
      window.removeEventListener("resize", alRedimensionar);
      document.removeEventListener("visibilitychange", alVisibilidad);
      window.removeEventListener("pointerdown", alBajar);
      window.removeEventListener("pointermove", alMover);
      window.removeEventListener("pointerup", alSoltar);
      window.removeEventListener("pointercancel", alSoltar);
      document.removeEventListener("scroll", alScroll, { capture: true });
      pausar();
      ctx.clearRect(0, 0, ancho, alto);
    };
  }, [pathname]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[5] print:hidden"
      style={{ width: "100vw", height: "100vh" }}
    />
  );
}
