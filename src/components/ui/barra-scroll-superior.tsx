"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"

/**
 * Pone una barra de desplazamiento horizontal ARRIBA de una tabla ancha.
 * La barra nativa de `Table` queda al final de la tabla y, con cientos de
 * filas, hay que bajar hasta el último renglón para alcanzarla. Esta es una
 * barra espejo: sigue al contenedor `[data-slot=table-container]` de adentro
 * (y viceversa) sin tocar el componente `Table`. Se oculta si no hay desborde.
 *
 * Nunca hace `setState` por cuadro de scroll: solo al cambiar el ancho.
 */
export function BarraScrollSuperior({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  const envoltorioRef = useRef<HTMLDivElement>(null)
  const barraRef = useRef<HTMLDivElement>(null)
  const [ancho, setAncho] = useState(0)
  const [desborda, setDesborda] = useState(false)

  useEffect(() => {
    const envoltorio = envoltorioRef.current
    const barra = barraRef.current
    const contenedor = envoltorio?.querySelector<HTMLElement>(
      "[data-slot=table-container]"
    )
    if (!envoltorio || !barra || !contenedor) return

    // Solo se escribe el otro lado si de verdad difiere. Antes, una bandera
    // que se limpiaba en el siguiente cuadro dejaba pasar el eco del otro
    // lado: con el táctil (inercia, valores fraccionales) las dos barras se
    // corregían una a la otra y la tabla vibraba al desplazarse de lado.
    const deBarra = () => {
      if (Math.abs(contenedor.scrollLeft - barra.scrollLeft) < 1) return
      contenedor.scrollLeft = barra.scrollLeft
    }
    const deTabla = () => {
      if (Math.abs(barra.scrollLeft - contenedor.scrollLeft) < 1) return
      barra.scrollLeft = contenedor.scrollLeft
    }
    const medir = () => {
      setAncho(contenedor.scrollWidth)
      setDesborda(contenedor.scrollWidth > contenedor.clientWidth + 1)
    }

    barra.addEventListener("scroll", deBarra, { passive: true })
    contenedor.addEventListener("scroll", deTabla, { passive: true })
    const observador = new ResizeObserver(medir)
    observador.observe(contenedor)
    const tabla = contenedor.querySelector("table")
    if (tabla) observador.observe(tabla)
    medir()

    return () => {
      barra.removeEventListener("scroll", deBarra)
      contenedor.removeEventListener("scroll", deTabla)
      observador.disconnect()
    }
  }, [])

  return (
    <div ref={envoltorioRef} className={className}>
      <div
        ref={barraRef}
        data-testid="barra-scroll-superior"
        aria-hidden="true"
        className={`overflow-x-auto overflow-y-hidden ${desborda ? "" : "hidden"}`}
        style={{ height: 14 }}
      >
        <div style={{ width: ancho, height: 1 }} />
      </div>
      {children}
    </div>
  )
}
