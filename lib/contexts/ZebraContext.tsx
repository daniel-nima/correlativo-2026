'use client'

/**
 * ZebraContext — fuente ÚNICA de verdad para el estado de conexión Zebra.
 *
 * FASE 2 — COMPORTAMIENTO AUTOMÁTICO:
 *
 * Al montar el provider, se intenta detectar Browser Print automáticamente.
 * Si funciona: estado = 'conectada'. El usuario no hace nada.
 *
 * Re-intentos inteligentes (sin polling agresivo):
 *  - Al recuperar foco de ventana  (window 'focus')
 *  - Al volver a la pestaña       (visibilitychange)
 *  Ambos con throttle de 30 s para no bombardear localhost.
 *
 * CORRECCIÓN loop (iteración 3):
 *  - `sondear` ya NO depende de `zebraInfo` ni de ninguna parte del estado.
 *  - Accede al agente anterior vía `zebraInfoRef` (ref mutable, no dependencia).
 *  - `setZebraInfo` usa actualización funcional con bail-out por valor para
 *    evitar re-renders cuando el estado no cambia semánticamente.
 *  - `sondearSiProcede` e `intentarConectar` dependen de `sondear` que ahora
 *    es estable (sin deps variables), por lo que tampoco se recrean.
 */

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
} from 'react'
import { inspeccionarAgente, type EstadoAgente } from '@/lib/impresion/browser-print'
import { consultarZebraCloud } from '@/lib/impresion/zebra-cloud'

export type EstadoZebraCtx =
  | 'mirando'       // sondeo en curso
  | 'conectada'     // Browser Print encontró al menos una impresora
  | 'desconectada'  // no responde, o no hay impresoras
  | 'necesita-cert' // HTTPS: probablemente falta aceptar el certificado

export interface ZebraInfo {
  estado: EstadoZebraCtx
  nombreImpresora: string | null
  /** El EstadoAgente completo, para que PanelZebra lo use sin re-sondear */
  agente: EstadoAgente | null
}

interface ZebraCtxValue {
  zebraInfo: ZebraInfo
  /** Lanza un sondeo manual (p.ej. al pulsar "Conectar"). Devuelve el resultado. */
  intentarConectar: () => Promise<EstadoAgente>
  /** PanelZebra puede actualizar el nombre de impresora elegida */
  setNombreImpresora: (nombre: string | null) => void
}

const ZebraCtx = createContext<ZebraCtxValue | null>(null)

/** Mínimo de ms entre dos sondeos automáticos (por focus/visibility). */
const THROTTLE_MS = 30_000

export function ZebraProvider({ children }: { children: React.ReactNode }) {
  const [zebraInfo, setZebraInfo] = useState<ZebraInfo>({
    estado: 'mirando',
    nombreImpresora: null,
    agente: null,
  })

  // Ref que siempre apunta al estado actual sin ser una dependencia de useCallback.
  // Permite que `sondear` acceda al agente anterior sin recrearse cuando cambia el estado.
  const zebraInfoRef = useRef(zebraInfo)
  useEffect(() => { zebraInfoRef.current = zebraInfo }, [zebraInfo])

  const ultimoSondeoRef = useRef<number>(0)
  const sondeoEnCursoRef = useRef(false)
  const cloudActivoRef = useRef(false)
  /** true cuando ya se consultó Zebra Cloud; antes de eso NO se sondea localhost. */
  const cloudVerificadoRef = useRef(false)

  /**
   * Ejecuta inspeccionarAgente() y actualiza el contexto.
   *
   * ESTABILIDAD: no tiene dependencias en su array (deps=[]).
   * Accede al agente actual vía zebraInfoRef (ref mutable).
   * Usa setZebraInfo funcional con bail-out para evitar re-renders innecesarios.
   */
  const sondear = useCallback(async (): Promise<EstadoAgente> => {
    if (sondeoEnCursoRef.current) {
      // Ya hay uno corriendo — devolvemos el estado actual como aproximación
      return zebraInfoRef.current.agente ?? { hay: false, motivo: 'Conectando…', puedeSerCertificado: false }
    }
    sondeoEnCursoRef.current = true
    ultimoSondeoRef.current = Date.now()

    // Estado intermedio: "mirando" — bail-out si ya estaba mirando
    setZebraInfo((prev) =>
      prev.estado === 'mirando' ? prev : { ...prev, estado: 'mirando' }
    )

    try {
      const r = await inspeccionarAgente()
      if (r.hay) {
        const prioridad = r.porDefecto ?? r.impresoras[0] ?? null
        const nuevoNombre = prioridad?.name ?? null
        setZebraInfo((prev) => {
          // Bail-out: no actualizar si el estado es equivalente.
          // Comparamos estado + nombre. El agente `r` es siempre un objeto nuevo,
          // pero sus campos semánticos son los que determinan si algo cambió.
          if (
            prev.estado === 'conectada' &&
            prev.nombreImpresora === nuevoNombre &&
            prev.agente?.hay === true &&
            prev.agente.base === r.base &&
            // Si se conectó o quitó una impresora (p. ej. la ZD230 por USB) hay que actualizar
            prev.agente.impresoras.map((i) => i.uid).join() === r.impresoras.map((i) => i.uid).join()
          ) {
            return prev
          }
          return { estado: 'conectada', nombreImpresora: nuevoNombre, agente: r }
        })
      } else {
        const esHttps = typeof location !== 'undefined' && location.protocol === 'https:'
        const nuevoEstado: EstadoZebraCtx =
          esHttps && r.puedeSerCertificado ? 'necesita-cert' : 'desconectada'
        setZebraInfo((prev) => {
          if (prev.estado === nuevoEstado && prev.nombreImpresora === null) {
            return prev
          }
          return { estado: nuevoEstado, nombreImpresora: null, agente: r }
        })
      }
      return r
    } finally {
      sondeoEnCursoRef.current = false
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Sin dependencias: accede al estado vía zebraInfoRef

  /** Sondeo con throttle — para eventos automáticos de focus/visibility. */
  const sondearSiProcede = useCallback(() => {
    // Nunca tocar localhost mientras se verifica Zebra Cloud o si Cloud está activo.
    if (!cloudVerificadoRef.current || cloudActivoRef.current) return
    // En HTTPS (Vercel) no se sondea localhost automáticamente: Chrome mostraría
    // el aviso "Acceder a otras aplicaciones y servicios de este dispositivo".
    if (typeof location !== 'undefined' && location.protocol === 'https:') return
    const ahora = Date.now()
    if (ahora - ultimoSondeoRef.current < THROTTLE_MS) return
    if (sondeoEnCursoRef.current) return
    void sondear()
  }, [sondear])

  /** Sondeo manual sin throttle — para el botón "Conectar". */
  const intentarConectar = useCallback(async (): Promise<EstadoAgente> => {
    return sondear()
  }, [sondear])

  const setNombreImpresora = useCallback((nombre: string | null) => {
    setZebraInfo((prev) => ({ ...prev, nombreImpresora: nombre }))
  }, [])

  // ── Sondeo inicial al montar ──────────────────────────────────────────────
  // Primero comprobamos Zebra Cloud (/api/zebra/cloud-print). Si está activo,
  // NO tocamos https://localhost:9101 para evitar que Chrome marque el sitio
  // como "No seguro" por el certificado autofirmado de Browser Print.
  useEffect(() => {
    let cancelado = false
    void (async () => {
      const cloud = await consultarZebraCloud()
      if (cancelado) return
      cloudVerificadoRef.current = true
      if (cloud.configurado) {
        cloudActivoRef.current = true
        setZebraInfo({
          estado: 'conectada',
          nombreImpresora: `Zebra Cloud ZT411 (${cloud.sn ?? 'SN'})`,
          agente: null,
        })
        return
      }
      // Sin Zebra Cloud: en HTTPS solo se busca Browser Print al pulsar "Conectar"
      // (evita el aviso de acceso a la red local de Chrome al abrir la página).
      if (typeof location !== 'undefined' && location.protocol === 'https:') {
        setZebraInfo({ estado: 'desconectada', nombreImpresora: null, agente: null })
        return
      }
      void sondear()
    })()
    return () => { cancelado = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Re-intentos inteligentes ──────────────────────────────────────────────
  useEffect(() => {
    const alFoco = () => sondearSiProcede()
    const alVisibility = () => {
      if (document.visibilityState === 'visible') sondearSiProcede()
    }

    window.addEventListener('focus', alFoco)
    document.addEventListener('visibilitychange', alVisibility)
    return () => {
      window.removeEventListener('focus', alFoco)
      document.removeEventListener('visibilitychange', alVisibility)
    }
  }, [sondearSiProcede])

  return (
    <ZebraCtx.Provider value={{ zebraInfo, intentarConectar, setNombreImpresora }}>
      {children}
    </ZebraCtx.Provider>
  )
}

export function useZebraCtx(): ZebraCtxValue {
  const ctx = useContext(ZebraCtx)
  if (!ctx) throw new Error('useZebraCtx debe usarse dentro de <ZebraProvider>')
  return ctx
}
