'use client'

import { useState, useEffect, useMemo, useCallback, type FormEvent } from 'react'
import { crearClienteSupabaseBrowser } from '@/lib/supabase/client'
import { formatearUsuarioCorto } from '@/lib/supabase/config'
import {
  formatearNumeroCorrelativo,
  type RegistroTandaCorrelativo,
} from '@/lib/render/zpl-correlativo'
import {
  calcularResumenConteo,
  verificarRangoParaCargo,
  type CargoCorrelativo,
  type PersonaCorrelativo,
} from '@/lib/correlativo/rangos'
import {
  listarPersonasCloud,
  crearPersonaCloud,
  listarCargosCloud,
  crearCargoCloud,
  registrarIncidenciaCargoCloud,
  anularCargoCloud,
} from '@/lib/impresion/cargos-cloud'
import { abrirCargoImprimible } from '@/lib/impresion/cargo-imprimible'

type Props = {
  historial: RegistroTandaCorrelativo[]
  digitos: number
  prefijo: string
  imprimiendoExterno: boolean
  onImprimirRangoFaltante: (desde: number, hasta: number) => Promise<void>
  onMarcarRangoImpreso?: (desde: number, hasta: number) => void
}

export default function ApartadoCargos({
  historial,
  digitos,
  prefijo,
  imprimiendoExterno,
  onImprimirRangoFaltante,
  onMarcarRangoImpreso,
}: Props) {
  const [personas, setPersonas] = useState<PersonaCorrelativo[]>([])
  const [cargos, setCargos] = useState<CargoCorrelativo[]>([])
  const [cargando, setCargando] = useState(true)
  const [tablaPendiente, setTablaPendiente] = useState(false)
  const [errorGlobal, setErrorGlobal] = useState<string | null>(null)

  // ── Formulario Nuevo Cargo ──
  const [personaIdSel, setPersonaIdSel] = useState<string>('')
  const [mostrarNuevaPersona, setMostrarNuevaPersona] = useState(false)
  const [nuevaNombre, setNuevaNombre] = useState('')
  const [nuevaDni, setNuevaDni] = useState('')
  const [nuevaArea, setNuevaArea] = useState('')
  const [guardandoPersona, setGuardandoPersona] = useState(false)

  const [desdeCargo, setDesdeCargo] = useState<number>(1)
  const [cantidadCargo, setCantidadCargo] = useState<number>(200)
  const [desdeCargoTxt, setDesdeCargoTxt] = useState<string>('1')
  const [hastaCargoTxt, setHastaCargoTxt] = useState<string>('200')
  const [cantidadCargoTxt, setCantidadCargoTxt] = useState<string>('200')
  const [observaciones, setObservaciones] = useState('')
  const [guardandoCargo, setGuardandoCargo] = useState(false)
  const [mensajeForm, setMensajeForm] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null)
  const [rangoInicialAplicado, setRangoInicialAplicado] = useState(false)

  // ── Filtro de cargos ──
  const [busqueda, setBusqueda] = useState('')

  // ── Modal de devolución / anulada ──
  const [cargoIncidencia, setCargoIncidencia] = useState<CargoCorrelativo | null>(null)
  const [tipoInc, setTipoInc] = useState<'devolucion' | 'anulada'>('devolucion')
  const [incDesde, setIncDesde] = useState<number>(1)
  const [incHasta, setIncHasta] = useState<number>(1)
  const [incMotivo, setIncMotivo] = useState('')
  const [guardandoInc, setGuardandoInc] = useState(false)

  const cargarTodo = useCallback(async () => {
    setCargando(true)
    setErrorGlobal(null)
    try {
      const [rPers, rCargos] = await Promise.all([listarPersonasCloud(), listarCargosCloud()])
      if (rPers.tablaPendiente || rCargos.tablaPendiente) {
        setTablaPendiente(true)
        return
      }
      setTablaPendiente(false)
      if (rPers.ok) setPersonas(rPers.personas)
      if (rCargos.ok) setCargos(rCargos.cargos)
      if (!rCargos.ok && rCargos.error) setErrorGlobal(rCargos.error)
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void cargarTodo()
  }, [cargarTodo])

  // Realtime para personas, cargos e incidencias
  useEffect(() => {
    const supabase = crearClienteSupabaseBrowser()
    if (!supabase) return

    const canal = supabase
      .channel('correlativo-cargos-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'correlativo_cargos' }, () => {
        void cargarTodo()
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'correlativo_incidencias' },
        () => {
          void cargarTodo()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'correlativo_personas' },
        () => {
          void cargarTodo()
        }
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(canal)
    }
  }, [cargarTodo])

  const resumen = useMemo(() => calcularResumenConteo(historial, cargos), [historial, cargos])

  useEffect(() => {
    if (!cargando && !rangoInicialAplicado) {
      setDesdeCargo(resumen.siguienteDisponibleDesde)
      setRangoInicialAplicado(true)
    }
  }, [cargando, rangoInicialAplicado, resumen.siguienteDisponibleDesde])

  const hastaCargo = Math.max(desdeCargo, desdeCargo + Math.max(1, cantidadCargo) - 1)

  // Mantener sincronizados los campos de texto cuando el rango cambia por botones o al guardar
  useEffect(() => {
    setDesdeCargoTxt(String(desdeCargo))
  }, [desdeCargo])
  useEffect(() => {
    setCantidadCargoTxt(String(cantidadCargo))
  }, [cantidadCargo])
  useEffect(() => {
    setHastaCargoTxt(String(hastaCargo))
  }, [hastaCargo])

  const validacion = useMemo(
    () => verificarRangoParaCargo({ desde: desdeCargo, hasta: hastaCargo }, historial, cargos),
    [desdeCargo, hastaCargo, historial, cargos]
  )

  const personaSeleccionada = useMemo(
    () => personas.find((p) => p.id === personaIdSel) ?? null,
    [personas, personaIdSel]
  )

  const fmt = useCallback(
    (n: number) => formatearNumeroCorrelativo(n, digitos, prefijo),
    [digitos, prefijo]
  )

  const handleCrearPersona = async (e: FormEvent) => {
    e.preventDefault()
    if (!nuevaNombre.trim()) return
    setGuardandoPersona(true)
    setMensajeForm(null)
    try {
      const r = await crearPersonaCloud({
        nombreCompleto: nuevaNombre.trim(),
        dni: nuevaDni.trim(),
        areaFacultad: nuevaArea.trim(),
      })
      if (!r.ok || !r.persona) {
        setMensajeForm({ tipo: 'err', texto: r.error || 'No se pudo guardar la persona.' })
        return
      }
      setPersonas((prev) =>
        [...prev, r.persona!].sort((a, b) => a.nombreCompleto.localeCompare(b.nombreCompleto))
      )
      setPersonaIdSel(r.persona.id)
      setNuevaNombre('')
      setNuevaDni('')
      setNuevaArea('')
      setMostrarNuevaPersona(false)
      setMensajeForm({
        tipo: 'ok',
        texto: `Persona registrada: ${r.persona.nombreCompleto}`,
      })
    } finally {
      setGuardandoPersona(false)
    }
  }

  const handleGenerarCargo = async (e: FormEvent) => {
    e.preventDefault()
    if (!personaSeleccionada) {
      setMensajeForm({ tipo: 'err', texto: 'Selecciona o registra primero a la persona.' })
      return
    }
    if (!validacion.puedeEntregar) {
      setMensajeForm({
        tipo: 'err',
        texto: 'El rango tiene etiquetas sin imprimir o ya asignadas a otro cargo.',
      })
      return
    }

    setGuardandoCargo(true)
    setMensajeForm(null)
    try {
      const r = await crearCargoCloud({
        personaId: personaSeleccionada.id,
        personaNombre: personaSeleccionada.nombreCompleto,
        personaDni: personaSeleccionada.dni,
        personaArea: personaSeleccionada.areaFacultad,
        desde: desdeCargo,
        hasta: hastaCargo,
        digitos,
        prefijo,
        observaciones: observaciones.trim() || undefined,
      })

      if (!r.ok || !r.cargo) {
        setMensajeForm({ tipo: 'err', texto: r.error || 'No se pudo generar el cargo.' })
        return
      }

      const listaActualizada = r.cargos ?? cargos
      if (r.cargos) setCargos(r.cargos)
      const nuevoResumen = calcularResumenConteo(historial, listaActualizada)
      setObservaciones('')
      setDesdeCargo(nuevoResumen.siguienteDisponibleDesde)
      setMensajeForm({
        tipo: 'ok',
        texto: `Cargo ${r.cargo.numeroCargo} registrado (${r.cargo.desdeFormateado} → ${r.cargo.hastaFormateado}) para ${r.cargo.personaNombre}. Siguiente libre: ${fmt(nuevoResumen.siguienteDisponibleDesde)}.`,
      })
      abrirCargoImprimible(r.cargo)
    } finally {
      setGuardandoCargo(false)
    }
  }

  const handleImprimirFaltante = async (rDesde: number, rHasta: number) => {
    const cant = rHasta - rDesde + 1
    const ok = window.confirm(
      `¿Confirmas enviar a imprimir en la impresora Zebra ZT411 el rango faltante?\n\n` +
        `• Desde: ${fmt(rDesde)}\n` +
        `• Hasta: ${fmt(rHasta)}\n` +
        `• Cantidad: ${cant} etiqueta${cant === 1 ? '' : 's'}\n\n` +
        `Al terminar la impresión podrás generar el cargo de inmediato.`
    )
    if (!ok) return
    await onImprimirRangoFaltante(rDesde, rHasta)
  }

  const handleMarcarImpreso = (rDesde: number, rHasta: number) => {
    if (!onMarcarRangoImpreso) return
    const cant = rHasta - rDesde + 1
    const ok = window.confirm(
      `¿Confirmas que el rango ${fmt(rDesde)} → ${fmt(rHasta)} (${cant} etiquetas) YA FUE IMPRESO físicamente?\n\n` +
        `Se registrará en el historial de Supabase sin enviar nada a la impresora y podrás generar el cargo de inmediato.`
    )
    if (!ok) return
    onMarcarRangoImpreso(rDesde, rHasta)
  }

  const abrirModalIncidencia = (cargo: CargoCorrelativo) => {
    setCargoIncidencia(cargo)
    setTipoInc('devolucion')
    setIncDesde(cargo.hasta)
    setIncHasta(cargo.hasta)
    setIncMotivo('')
  }

  const handleGuardarIncidencia = async (e: FormEvent) => {
    e.preventDefault()
    if (!cargoIncidencia) return
    setGuardandoInc(true)
    try {
      const r = await registrarIncidenciaCargoCloud({
        cargoId: cargoIncidencia.id,
        tipo: tipoInc,
        desde: incDesde,
        hasta: incHasta,
        motivo: incMotivo.trim() || undefined,
      })
      if (!r.ok) {
        alert(r.error || 'No se pudo registrar la incidencia.')
        return
      }
      if (r.cargos) setCargos(r.cargos)
      setCargoIncidencia(null)
    } finally {
      setGuardandoInc(false)
    }
  }

  const handleAnularCargo = async (cargo: CargoCorrelativo) => {
    const ok = window.confirm(
      `¿Anular el cargo ${cargo.numeroCargo} de ${cargo.personaNombre} (${cargo.desdeFormateado} → ${cargo.hastaFormateado})?\n\n` +
        `El rango quedará liberado nuevamente para asignarlo a otra persona.`
    )
    if (!ok) return
    const r = await anularCargoCloud(cargo.id)
    if (!r.ok) {
      alert(r.error || 'No se pudo anular el cargo.')
      return
    }
    if (r.cargos) setCargos(r.cargos)
  }

  const cargosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    if (!q) return cargos
    const numBuscado = /^\d+$/.test(q) ? parseInt(q, 10) : null
    return cargos.filter((c) => {
      if (numBuscado !== null && numBuscado >= c.desde && numBuscado <= c.hasta) return true
      return (
        c.numeroCargo.toLowerCase().includes(q) ||
        c.personaNombre.toLowerCase().includes(q) ||
        c.personaDni.toLowerCase().includes(q) ||
        c.personaArea.toLowerCase().includes(q) ||
        c.desdeFormateado.toLowerCase().includes(q) ||
        c.hastaFormateado.toLowerCase().includes(q)
      )
    })
  }, [cargos, busqueda])

  if (tablaPendiente) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-amber-300 bg-amber-50 p-6 text-sm text-amber-950 space-y-3">
        <h2 className="text-base font-extrabold">Falta crear las tablas de Cargos en Supabase</h2>
        <p>
          Para activar el módulo de <strong>Cargos y Conteo</strong>, abre tu proyecto de Supabase
          (<strong>SQL Editor → New query</strong>), pega el contenido del archivo{' '}
          <code className="rounded bg-amber-200/70 px-1.5 py-0.5 font-mono text-xs">
            supabase/schema_cargos.sql
          </code>{' '}
          y haz clic en <strong>Run</strong>.
        </p>
        <button
          type="button"
          onClick={() => void cargarTodo()}
          className="rounded-xl bg-amber-900 px-4 py-2 text-xs font-bold text-white hover:bg-amber-950"
        >
          ↻ Ya ejecuté el SQL, reintentar
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* ═══════════════════════════════════════════════════════════════════════
          1. PANEL DE CONTEO GLOBAL
      ═══════════════════════════════════════════════════════════════════════ */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">
            Total impresas
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-primary">
            {resumen.totalImpresas.toLocaleString('es-PE')}
          </p>
          <p className="mt-1 text-[11px] text-on-surface-variant truncate">
            {resumen.rangosImpresos.length > 0
              ? resumen.rangosImpresos.map((r) => `${fmt(r.desde)}–${fmt(r.hasta)}`).join(', ')
              : 'Sin tandas impresas'}
          </p>
        </div>

        <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-blue-900">
            Entregadas en cargos
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-blue-950">
            {resumen.totalEntregadasNetas.toLocaleString('es-PE')}
          </p>
          <p className="mt-1 text-[11px] text-blue-900/80">
            {cargos.filter((c) => c.estado === 'activo').length} cargo(s) vigente(s)
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-900">
            Impresas sin entregar
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-950">
            {resumen.totalDisponiblesImpresas.toLocaleString('es-PE')}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {resumen.rangosDisponiblesImpresos.length === 0 ? (
              <span className="text-[11px] text-emerald-900/70">Todo lo impreso ya tiene cargo</span>
            ) : (
              resumen.rangosDisponiblesImpresos.slice(0, 3).map((r, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setDesdeCargo(r.desde)
                    setCantidadCargo(r.hasta - r.desde + 1)
                  }}
                  className="rounded-md bg-emerald-700/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-950 hover:bg-emerald-700/25"
                  title="Usar este rango disponible en el formulario de cargo"
                >
                  {fmt(r.desde)}–{fmt(r.hasta)}
                </button>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">
            Devoluciones / Anuladas
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-on-surface">
            {resumen.totalDevueltas}{' '}
            <span className="text-sm font-semibold text-on-surface-variant">dev.</span> ·{' '}
            {resumen.totalAnuladas}{' '}
            <span className="text-sm font-semibold text-on-surface-variant">anul.</span>
          </p>
          <p className="mt-1 text-[11px] text-on-surface-variant">
            Las devueltas regresan al stock disponible
          </p>
        </div>
      </div>

      {errorGlobal && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {errorGlobal}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          2. FORMULARIO: NUEVO CARGO DE ENTREGA
      ═══════════════════════════════════════════════════════════════════════ */}
      <div className="grid gap-6 lg:grid-cols-[420px_1fr] items-start">
        <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-on-surface">Nuevo Cargo de Entrega</h2>
              <p className="text-xs text-on-surface-variant">
                Asigna un rango de etiquetas a un responsable y genera la hoja para firma.
              </p>
            </div>
          </div>

          {/* Selector de persona + alta rápida */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-on-surface-variant">
                Persona que recibe
              </label>
              <button
                type="button"
                onClick={() => setMostrarNuevaPersona((v) => !v)}
                className="text-xs font-bold text-primary hover:underline"
              >
                {mostrarNuevaPersona ? 'Cancelar' : '+ Registrar nueva persona'}
              </button>
            </div>

            {mostrarNuevaPersona ? (
              <form
                onSubmit={handleCrearPersona}
                className="rounded-xl border border-primary/25 bg-primary/5 p-3 space-y-2.5"
              >
                <input
                  type="text"
                  required
                  value={nuevaNombre}
                  onChange={(e) => setNuevaNombre(e.target.value)}
                  placeholder="Nombre completo (ej. Juan Pérez Quispe)"
                  className="w-full rounded-lg border border-outline-variant bg-white px-3 py-2 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={nuevaDni}
                    onChange={(e) => setNuevaDni(e.target.value)}
                    placeholder="DNI"
                    maxLength={12}
                    className="w-full rounded-lg border border-outline-variant bg-white px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={nuevaArea}
                    onChange={(e) => setNuevaArea(e.target.value)}
                    placeholder="Área / Facultad"
                    className="w-full rounded-lg border border-outline-variant bg-white px-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={guardandoPersona}
                  className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white hover:opacity-95 disabled:opacity-60"
                >
                  {guardandoPersona ? 'Guardando…' : 'Guardar persona'}
                </button>
              </form>
            ) : (
              <select
                value={personaIdSel}
                onChange={(e) => setPersonaIdSel(e.target.value)}
                className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2.5 text-sm text-on-surface"
              >
                <option value="">— Selecciona una persona —</option>
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombreCompleto}
                    {p.dni ? ` · DNI ${p.dni}` : ''}
                    {p.areaFacultad ? ` (${p.areaFacultad})` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          <form onSubmit={handleGenerarCargo} className="space-y-4">
            {/* Rango: Desde / Hasta / Cantidad (escritura libre) */}
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-on-surface-variant mb-1">
                  Desde el Nº
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={desdeCargoTxt}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^\d]/g, '')
                    setDesdeCargoTxt(raw)
                    if (raw !== '') {
                      const n = parseInt(raw, 10)
                      if (n >= 1 && n <= 9999999) {
                        setDesdeCargo(n)
                      }
                    }
                  }}
                  onBlur={() => setDesdeCargoTxt(String(desdeCargo))}
                  className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-mono text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-on-surface-variant mb-1">
                  Hasta el Nº
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={hastaCargoTxt}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^\d]/g, '')
                    setHastaCargoTxt(raw)
                    if (raw !== '') {
                      const nh = parseInt(raw, 10)
                      if (nh >= desdeCargo) {
                        setCantidadCargo(Math.min(50000, nh - desdeCargo + 1))
                      }
                    }
                  }}
                  onBlur={() => setHastaCargoTxt(String(hastaCargo))}
                  className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-mono text-sm font-bold text-primary"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-on-surface-variant mb-1">
                  Cantidad
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={cantidadCargoTxt}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^\d]/g, '')
                    setCantidadCargoTxt(raw)
                    if (raw !== '') {
                      const n = parseInt(raw, 10)
                      if (n >= 1) {
                        setCantidadCargo(Math.min(50000, n))
                      }
                    }
                  }}
                  onBlur={() => setCantidadCargoTxt(String(cantidadCargo))}
                  className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-mono text-sm font-bold"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-on-surface-variant">
                  Rango:{' '}
                  <strong className="font-mono text-primary">
                    {fmt(desdeCargo)} → {fmt(hastaCargo)}
                  </strong>
                </span>
                {desdeCargo !== resumen.siguienteDisponibleDesde && (
                  <button
                    type="button"
                    onClick={() => setDesdeCargo(resumen.siguienteDisponibleDesde)}
                    className="rounded-md bg-emerald-700/15 px-2 py-0.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-700/25"
                  >
                    Continuar en {fmt(resumen.siguienteDisponibleDesde)}
                  </button>
                )}
              </div>
              <div className="flex gap-1">
                {[200, 500, 1000, 2000].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCantidadCargo(n)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                      cantidadCargo === n
                        ? 'border-primary bg-primary text-white'
                        : 'border-outline-variant bg-surface hover:bg-surface-container'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* SEMÁFORO DE VALIDACIÓN EN VIVO */}
            {validacion.conflictos.length > 0 && (
              <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-900 space-y-1.5">
                <p className="font-extrabold">🚫 Rango ya asignado en otro cargo</p>
                {validacion.conflictos.map((c) => (
                  <p key={c.cargo.id}>
                    •{' '}
                    <span className="font-mono font-bold">
                      {c.rangosSolapados.map((r) => `${fmt(r.desde)}–${fmt(r.hasta)}`).join(', ')}
                    </span>{' '}
                    ya pertenece a <strong>{c.cargo.personaNombre}</strong> ({c.cargo.numeroCargo}).
                  </p>
                ))}
              </div>
            )}

            {validacion.faltantesImprimir.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2.5">
                <div>
                  <p className="font-extrabold">
                    ⚠️ Hay {validacion.cantidadFaltanteImprimir.toLocaleString('es-PE')} etiqueta(s)
                    sin imprimir en este rango
                  </p>
                  <p className="mt-1">
                    Falta imprimir:{' '}
                    <strong className="font-mono">
                      {validacion.faltantesImprimir
                        .map((r) => `${fmt(r.desde)} → ${fmt(r.hasta)}`)
                        .join(', ')}
                    </strong>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {validacion.faltantesImprimir.map((r, idx) => (
                    <div key={idx} className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={imprimiendoExterno}
                        onClick={() => void handleImprimirFaltante(r.desde, r.hasta)}
                        className="rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-950 disabled:opacity-60"
                      >
                        {imprimiendoExterno
                          ? 'Enviando a ZT411…'
                          : `🖨 Imprimir ${fmt(r.desde)}–${fmt(r.hasta)}`}
                      </button>
                      {onMarcarRangoImpreso && (
                        <button
                          type="button"
                          onClick={() => handleMarcarImpreso(r.desde, r.hasta)}
                          className="rounded-lg border border-amber-700 bg-white px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
                          title="Si ya imprimiste físicamente estas etiquetas antes, márcalas como impresas sin gastar papel"
                        >
                          ✓ Ya las tengo impresas
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {validacion.puedeEntregar && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
                ✅ Todo el rango ({fmt(desdeCargo)} → {fmt(hastaCargo)}) está impreso y disponible
                para entregar.
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-on-surface-variant mb-1">
                Observaciones (opcional)
              </label>
              <input
                type="text"
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
                placeholder="Ej. Pabellón A / Inventario FIA"
                className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 text-xs"
              />
            </div>

            {mensajeForm && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold ${
                  mensajeForm.tipo === 'ok'
                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border border-red-200 bg-red-50 text-red-800'
                }`}
              >
                {mensajeForm.texto}
              </div>
            )}

            <button
              type="submit"
              disabled={guardandoCargo || !validacion.puedeEntregar || !personaSeleccionada}
              className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-45 transition"
            >
              {guardandoCargo ? 'Registrando cargo…' : '📄 Generar Cargo y Abrir Hoja para Firma'}
            </button>
          </form>
        </div>

        {/* ═══════════════════════════════════════════════════════════════════════
            3. HISTORIAL DE CARGOS EMITIDOS
        ═══════════════════════════════════════════════════════════════════════ */}
        <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-on-surface">
                Cargos Registrados ({cargos.length})
              </h2>
              <p className="text-xs text-on-surface-variant">
                Busca por nombre, DNI, número de cargo o cualquier número de etiqueta (ej. 1500).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar persona, DNI o Nº etiqueta…"
                className="w-60 rounded-xl border border-outline-variant bg-surface px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => void cargarTodo()}
                className="rounded-xl border border-outline-variant bg-surface px-3 py-1.5 text-xs font-bold hover:bg-surface-container"
              >
                ↻
              </button>
            </div>
          </div>

          {cargando ? (
            <div className="py-10 text-center text-xs text-on-surface-variant">
              Cargando cargos desde Supabase…
            </div>
          ) : cargosFiltrados.length === 0 ? (
            <div className="rounded-xl border border-dashed border-outline-variant py-10 text-center text-sm text-on-surface-variant">
              {cargos.length === 0
                ? 'Aún no hay cargos emitidos. Genera el primero en el panel de la izquierda.'
                : 'No hay cargos que coincidan con tu búsqueda.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-outline-variant uppercase text-[11px] text-on-surface-variant">
                    <th className="py-2 pr-3">Cargo / Fecha</th>
                    <th className="py-2 px-3">Receptor</th>
                    <th className="py-2 px-3">Rango</th>
                    <th className="py-2 px-3">Cant. / Incidencias</th>
                    <th className="py-2 px-3">Emitió</th>
                    <th className="py-2 pl-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/50">
                  {cargosFiltrados.map((c) => {
                    const dev = c.incidencias
                      .filter((i) => i.tipo === 'devolucion')
                      .reduce((a, i) => a + i.cantidad, 0)
                    const anul = c.incidencias
                      .filter((i) => i.tipo === 'anulada')
                      .reduce((a, i) => a + i.cantidad, 0)
                    const f = new Date(c.createdAt)
                    return (
                      <tr
                        key={c.id}
                        className={`hover:bg-surface-container-low ${
                          c.estado === 'anulado' ? 'opacity-55' : ''
                        }`}
                      >
                        <td className="py-2.5 pr-3">
                          <div className="font-mono font-extrabold text-primary">
                            {c.numeroCargo}
                          </div>
                          <div className="text-[11px] text-on-surface-variant">
                            {f.toLocaleDateString('es-PE')}{' '}
                            {f.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-on-surface">{c.personaNombre}</div>
                          <div className="text-[11px] text-on-surface-variant">
                            {c.personaDni ? `DNI ${c.personaDni}` : ''}
                            {c.personaDni && c.personaArea ? ' · ' : ''}
                            {c.personaArea}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-on-surface whitespace-nowrap">
                          {c.desdeFormateado} → {c.hastaFormateado}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-mono font-bold">
                            {c.cantidad - dev} / {c.cantidad}
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {c.estado === 'anulado' && (
                              <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800">
                                ANULADO
                              </span>
                            )}
                            {dev > 0 && (
                              <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-900">
                                ↩ {dev} dev.
                              </span>
                            )}
                            {anul > 0 && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                ⚠ {anul} dañ.
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-on-surface-variant">
                          {formatearUsuarioCorto(c.entregadoPorEmail)}
                        </td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => abrirCargoImprimible(c)}
                            className="rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-[11px] font-bold hover:bg-surface-container"
                            title="Abrir hoja A4 del cargo para imprimir o guardar PDF"
                          >
                            🖨 Cargo A4
                          </button>
                          {c.estado === 'activo' && (
                            <>
                              <button
                                type="button"
                                onClick={() => abrirModalIncidencia(c)}
                                className="rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-[11px] font-semibold hover:bg-surface-container"
                                title="Registrar devolución de sobrantes o etiquetas dañadas"
                              >
                                ↩ Incidencia
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleAnularCargo(c)}
                                className="rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                title="Anular cargo completo y liberar rango"
                              >
                                ✕
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════
          MODAL: REGISTRAR DEVOLUCIÓN O ETIQUETA ANULADA/DAÑADA
      ═══════════════════════════════════════════════════════════════════════ */}
      {cargoIncidencia && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-extrabold text-on-surface">
                  Registrar devolución o etiqueta dañada
                </h3>
                <p className="text-xs text-on-surface-variant">
                  {cargoIncidencia.numeroCargo} · {cargoIncidencia.personaNombre} (
                  {cargoIncidencia.desdeFormateado} → {cargoIncidencia.hastaFormateado})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCargoIncidencia(null)}
                className="rounded-lg px-2 py-1 text-xs font-bold text-on-surface-variant hover:bg-surface-container"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleGuardarIncidencia} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTipoInc('devolucion')}
                  className={`rounded-xl border p-2.5 text-left text-xs font-bold ${
                    tipoInc === 'devolucion'
                      ? 'border-blue-500 bg-blue-50 text-blue-950'
                      : 'border-outline-variant bg-surface'
                  }`}
                >
                  ↩ Devolución (sobrantes)
                  <span className="block font-normal text-[11px] text-on-surface-variant">
                    Vuelven al stock disponible
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setTipoInc('anulada')}
                  className={`rounded-xl border p-2.5 text-left text-xs font-bold ${
                    tipoInc === 'anulada'
                      ? 'border-amber-500 bg-amber-50 text-amber-950'
                      : 'border-outline-variant bg-surface'
                  }`}
                >
                  ⚠ Dañada / Anulada
                  <span className="block font-normal text-[11px] text-on-surface-variant">
                    Queda registrada como baja
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-on-surface-variant mb-1">
                    Desde Nº
                  </label>
                  <input
                    type="number"
                    min={cargoIncidencia.desde}
                    max={cargoIncidencia.hasta}
                    value={incDesde}
                    onChange={(e) => setIncDesde(parseInt(e.target.value || '0', 10))}
                    className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-mono text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-on-surface-variant mb-1">
                    Hasta Nº
                  </label>
                  <input
                    type="number"
                    min={cargoIncidencia.desde}
                    max={cargoIncidencia.hasta}
                    value={incHasta}
                    onChange={(e) => setIncHasta(parseInt(e.target.value || '0', 10))}
                    className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-mono text-sm font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-on-surface-variant mb-1">
                  Motivo / detalle
                </label>
                <input
                  type="text"
                  value={incMotivo}
                  onChange={(e) => setIncMotivo(e.target.value)}
                  placeholder={
                    tipoInc === 'devolucion'
                      ? 'Ej. Sobrantes al finalizar pabellón'
                      : 'Ej. Etiqueta rasgada al pegar'
                  }
                  className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCargoIncidencia(null)}
                  className="rounded-xl border border-outline-variant px-4 py-2 text-xs font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoInc}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-60"
                >
                  {guardandoInc ? 'Guardando…' : 'Guardar incidencia'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
