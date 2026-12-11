"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { entregarCumpleLealtad, estadoDinamicas, fetchPrograma, tarjetaDeCliente, tarjetaPorCodigo, tarjetaPorId, type EstadoDinamicas, type TarjetaConCliente } from "./lealtad-service";
import type { ContextoLealtadPedido } from "@/features/pedidos/descuento-pedido";
import { usePlan } from "@/hooks/use-plan";
import type { ProgramaLealtad } from "./types";

/**
 * Tarjeta de lealtad adjunta a la venta en curso del POS (migracion 115).
 *
 * Sin programa activo todo queda en `null` y el POS se comporta como siempre.
 * La tarjeta se adjunta al escanear su QR o al elegir un cliente que ya tiene
 * una; cambiar de cliente la suelta.
 */
export function usePosLealtad(tenantId: string | null) {
  const [programa, setPrograma] = useState<ProgramaLealtad | null>(null);
  const [tarjeta, setTarjeta] = useState<TarjetaConCliente | null>(null);
  const [canjear, setCanjear] = useState(false);
  const [dinamicas, setDinamicas] = useState<EstadoDinamicas | null>(null);
  // Tarjeta a la que pertenece `dinamicas`: si no coincide con la adjunta, no se muestra.
  const [dinamicasDe, setDinamicasDe] = useState<string | null>(null);
  const [canjearPuntos, setCanjearPuntos] = useState(0);
  const [prestada, setPrestada] = useState(false);
  const [usarCupon, setUsarCupon] = useState(false);
  // La ultima busqueda gana: elegir dos clientes seguidos no debe dejar
  // adjunta la tarjeta del primero si su respuesta llega tarde.
  const turno = useRef(0);

  useEffect(() => {
    if (!tenantId) return;
    let vigente = true;
    fetchPrograma(tenantId)
      .then((p) => vigente && setPrograma(p))
      .catch(() => vigente && setPrograma(null));
    return () => {
      vigente = false;
    };
  }, [tenantId]);

  // Sin tarjetas de lealtad en el nivel (Basico, migracion 140) el POS se comporta como si no hubiera programa.
  const { permite, planEspecial } = usePlan();
  const activo = permite("lealtad") && Boolean(programa?.activo);
  // Dinamicas (niveles, cashback, VIP) solo con el plan especial de Armada (migracion 153).
  const conDinamicas = activo && planEspecial === "armada";

  // Estado de nivel y puntos de la tarjeta adjunta (solo negocios con dinamicas).
  useEffect(() => {
    if (!conDinamicas || !tarjeta) return;
    const id = tarjeta.id;
    let vigente = true;
    estadoDinamicas(id)
      .then((e) => {
        if (!vigente) return;
        setDinamicas(e?.dinamicas ? e : null);
        setDinamicasDe(id);
      })
      .catch(() => {
        if (!vigente) return;
        setDinamicas(null);
        setDinamicasDe(id);
      });
    return () => {
      vigente = false;
    };
  }, [conDinamicas, tarjeta]);

  const soltar = useCallback(() => {
    turno.current++;
    setTarjeta(null);
    setCanjear(false);
    setCanjearPuntos(0);
    setPrestada(false);
    setUsarCupon(false);
  }, []);

  /** Busca la tarjeta por su codigo y la adjunta. `null` si no existe en este negocio. */
  const adjuntarPorCodigo = useCallback(
    async (codigo: string): Promise<TarjetaConCliente | null> => {
      if (!activo) return null;
      const mio = ++turno.current;
      const encontrada = await tarjetaPorCodigo(codigo).catch(() => null);
      if (mio !== turno.current) return encontrada;
      setTarjeta(encontrada);
      setCanjear(false);
      setCanjearPuntos(0);
      setPrestada(false);
      setUsarCupon(false);
      return encontrada;
    },
    [activo]
  );

  /** Al elegir cliente en el selector: adjunta su tarjeta si tiene, si no suelta la anterior. */
  const adjuntarPorCliente = useCallback(
    async (clienteId: string | null) => {
      const mio = ++turno.current;
      setCanjear(false);
      setCanjearPuntos(0);
      setPrestada(false);
      setUsarCupon(false);
      if (!activo || !clienteId) {
        setTarjeta(null);
        return;
      }
      if (tarjeta?.cliente_id === clienteId) return;
      setTarjeta(null);
      const encontrada = await tarjetaDeCliente(clienteId).catch(() => null);
      if (mio === turno.current) setTarjeta(encontrada);
    },
    [activo, tarjeta?.cliente_id]
  );

  /**
   * Al editar un pedido (Armada): vuelve a adjuntar SU tarjeta con las marcas que guardó el pedido
   * (canjear, puntos, prestada, cupón). Sin plan especial o sin tarjeta no hace nada.
   */
  const adjuntarPedido = useCallback(
    async (contexto: ContextoLealtadPedido) => {
      if (!activo) return;
      const mio = ++turno.current;
      const encontrada = await tarjetaPorId(contexto.tarjetaId).catch(() => null);
      if (mio !== turno.current) return;
      setTarjeta(encontrada);
      setCanjear(contexto.canjear);
      setCanjearPuntos(contexto.canjearPuntos);
      setPrestada(contexto.prestada);
      setUsarCupon(contexto.usarCupon);
    },
    [activo]
  );

  /** Entrega el regalo de cumpleanos de la tarjeta adjunta y refresca su estado. */
  const entregarCumple = useCallback(async () => {
    if (!tarjeta) return;
    const estado = await entregarCumpleLealtad(tarjeta.id);
    setDinamicas(estado);
  }, [tarjeta]);

  return {
    entregarCumple,
    programa: activo ? programa : null,
    tarjeta: activo ? tarjeta : null,
    canjear: activo && tarjeta ? canjear : false,
    setCanjear,
    /** Estado de niveles y puntos (solo plan Armada); null en cualquier otro negocio. */
    dinamicas: conDinamicas && tarjeta && dinamicasDe === tarjeta.id ? dinamicas : null,
    canjearPuntos: conDinamicas && tarjeta && dinamicasDe === tarjeta.id && dinamicas ? canjearPuntos : 0,
    setCanjearPuntos,
    /** Tarjeta compartida: la compra la hace un amigo con esta tarjeta (solo si la compartida esta activa). */
    prestada: conDinamicas && tarjeta && dinamicasDe === tarjeta.id ? prestada : false,
    setPrestada,
    /** Cupon de regreso activo en esta compra (solo si la tarjeta lo tiene disponible). */
    usarCupon: conDinamicas && tarjeta && dinamicasDe === tarjeta.id && dinamicas?.cupon_disponible ? usarCupon : false,
    setUsarCupon,
    adjuntarPorCodigo,
    adjuntarPorCliente,
    adjuntarPedido,
    soltar,
  };
}
