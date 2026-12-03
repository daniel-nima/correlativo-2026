'use client'

import { useState, useEffect, useMemo, useCallback, type ChangeEvent } from 'react'
import type { RegistroTandaCorrelativo } from '@/lib/render/zpl-correlativo'
import type { CargoCorrelativo } from '@/lib/correlativo/rangos'
import { listarCargosCloud } from '@/lib/impresion/cargos-cloud'
import {
  listarControlCloud,
  guardarCruceCloud,
  eliminarCruceCloud,
} from '@/lib/impresion/control-cloud'
import {
  parsearArchivoCruce,
  parsearTextoPegadoCruce,
  extraerCodigosDeTabla,
  type TablaExtraidaCruce,
} from '@/lib/correlativo/parser-cruce'
import {
  ejecutarCruceAuditoria,
  generarCsvReporteCruce,
  type CruceGuardado,
  type EstadoCruceEtiqueta,
  type IngresoGuardado,
} from '@/lib/correlativo/cruce'
import { formatearUsuarioCorto } from '@/lib/supabase/config'

type Props = {
  historial: RegistroTandaCorrelativo[]
  digitos: number
  prefijo: string
}

const ETIQUETA_ESTADO: Record<
  EstadoCruceEtiqueta,
  { texto: string; cls: string }
> = {
  valido: {
    texto: '✅ Válida',
    cls: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  },
  impresa_sin_cargo: {
    texto: '⚠️ Sin cargo',
    cls: 'bg-amber-100 text-amber-950 border-amber-300',
  },
  no_impresa: {
    texto: '🚨 No impresa',
    cls: 'bg-red-100 text-red-900 border-red-300',
  },
  anulada: {
    texto: '🟠 Anulada',
    cls: 'bg-orange-100 text-orange-950 border-orange-300',
  },
  duplicada: {
    texto: '🔁 Duplicada',
    cls: 'bg-purple-100 text-purple-950 border-purple-200',
  },
}

export default function ApartadoControl({ historial, digitos, prefijo }: Props) {
  const [cargos, setCargos] = useState<CargoCorrelativo[]>([])
  const [crucesGuardados, setCrucesGuardados] = useState<CruceGuardado[]>([])
  const [ingresosPrevios, setIngresosPrevios] = useState<IngresoGuardado[]>([])
  const [tablaControlPendiente, setTablaControlPendiente] = useState(false)
  const [cargandoBase, setCargandoBase] = useState(true)

  // ── Fuente cargada para cruzar ──
  const [tabla, setTabla] = useState<TablaExtraidaCruce | null>(null)
  const [columnaCodigo, setColumnaCodigo] = useState<string>('')
  const [columnaFecha, setColumnaFecha] = useState<string>('')
  const [fechaCruce, setFechaCruce] = useState<string>(() => new Date().toISOString().slice(0, 10))
  const [mostrarPegar, setMostrarPegar] = useState(false)
  const [textoPegado, setTextoPegado] = useState('')
  const [leyendoArchivo, setLeyendoArchivo] = useState(false)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)

  // ── Filtros del resultado ──
  const [filtroEstado, setFiltroEstado] = useState<'todos' | EstadoCruceEtiqueta>('todos')
  const [busquedaResultado, setBusquedaResultado] = useState('')
  const [limiteFilas, setLimiteFilas] = useState(200)

  // ── Guardado en Supabase ──
  const [guardandoCruce, setGuardandoCruce] = useState(false)
  const [mensajeGuardado, setMensajeGuardado] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null)

  const cargarDatosBase = useCallback(async () => {
    setCargandoBase(true)
    try {
      const [rCargos, rControl] = await Promise.all([listarCargosCloud(), listarControlCloud()])
      if (rCargos.ok) setCargos(rCargos.cargos)
      if (rControl.tablaPendiente) {
        setTablaControlPendiente(true)
      } else {
        setTablaControlPendiente(false)
        if (rControl.ok) {
          setCrucesGuardados(rControl.cruces)
          setIngresosPrevios(rControl.ingresos)
        }
      }
    } finally {
      setCargandoBase(false)
    }
  }, [])

  useEffect(() => {
    void cargarDatosBase()
  }, [cargarDatosBase])

  const aplicarTabla = (t: TablaExtraidaCruce) => {
    setTabla(t)
    setColumnaCodigo(t.columnaSugerida)
    setColumnaFecha(t.columnaFechaSugerida ?? '')
    setFiltroEstado('todos')
    setBusquedaResultado('')
    setLimiteFilas(200)
    setMensajeGuardado(null)
    setErrorCarga(t.advertencia ?? null)
  }

  const handleArchivo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLeyendoArchivo(true)
    setErrorCarga(null)
    try {
      const t = await parsearArchivoCruce(file, prefijo)
      aplicarTabla(t)
    } catch (err) {
      setErrorCarga(`No se pudo leer el archivo: ${(err as Error).message}`)
    } finally {
      setLeyendoArchivo(false)
    }
  }

  const handleAnalizarPegado = () => {
    if (!textoPegado.trim()) return
    const t = parsearTextoPegadoCruce(textoPegado, prefijo)
    aplicarTabla(t)
  }

  const extraccion = useMemo(() => {
    if (!tabla || !columnaCodigo) return { codigos: [], ignorados: 0 }
    return extraerCodigosDeTabla(tabla, columnaCodigo, columnaFecha || null, prefijo)
  }, [tabla, columnaCodigo, columnaFecha, prefijo])

  const resultado = useMemo(
    () =>
      ejecutarCruceAuditoria({
        codigos: extraccion.codigos,
        historial,
        cargos,
        ingresosPrevios,
        digitos,
        prefijo,
      }),
    [extraccion.codigos, historial, cargos, ingresosPrevios, digitos, prefijo]
  )

  const filasFiltradas = useMemo(() => {
    const q = busquedaResultado.trim().toLowerCase()
    return resultado.filas.filter((f) => {
      if (filtroEstado !== 'todos' && f.estado !== filtroEstado) return false
      if (!q) return true
      return (
        f.codigoFormateado.toLowerCase().includes(q) ||
        String(f.numero).includes(q) ||
        (f.personaNombre ?? '').toLowerCase().includes(q) ||
        (f.cargoNumero ?? '').toLowerCase().includes(q) ||
        f.detalle.toLowerCase().includes(q)
      )
    })
  }, [resultado.filas, filtroEstado, busquedaResultado])

  const handleGuardarCruce = async () => {
    if (!tabla || resultado.totales.total === 0) return
    setGuardandoCruce(true)
    setMensajeGuardado(null)
    try {
      const ingresosNuevos = resultado.filas
        .filter(
          (f): f is typeof f & { estado: 'valido' | 'impresa_sin_cargo' | 'no_impresa' | 'anulada' } =>
            f.estado !== 'duplicada'
        )
        .map((f) => ({
          numero: f.numero,
          codigoFormateado: f.codigoFormateado,
          estado: f.estado,
          cargoNumero: f.cargoNumero,
          personaNombre: f.personaNombre,
        }))

      const r = await guardarCruceCloud({
        fechaCruce,
        nombreArchivo: tabla.nombreArchivo,
        formato: tabla.formato,
        totales: resultado.totales,
        ingresosNuevos,
      })

      if (!r.ok) {
        setMensajeGuardado({
          tipo: 'err',
          texto: r.error || 'No se pudo guardar el cruce en Supabase.',
        })
        return
      }

      setCrucesGuardados(r.cruces)
      setIngresosPrevios(r.ingresos)
      setMensajeGuardado({
        tipo: 'ok',
        texto: `Cruce del ${fechaCruce} guardado en Supabase (${ingresosNuevos.length} códigos únicos registrados).`,
      })
    } finally {
      setGuardandoCruce(false)
    }
  }

  const handleEliminarCruce = async (c: CruceGuardado) => {
    const ok = window.confirm(
      `¿Eliminar el cruce guardado "${c.nombreArchivo}" (${c.fechaCruce})?\n\n` +
        `También se revertirán los códigos ingresados en ese cruce para que puedas volver a subirlo.`
    )
    if (!ok) return
    const r = await eliminarCruceCloud(c.id)
    if (!r.ok) {
      alert(r.error || 'No se pudo eliminar el cruce.')
      return
    }
    setCrucesGuardados(r.cruces)
    setIngresosPrevios(r.ingresos)
  }

  const handleExportarCsv = () => {
    if (filasFiltradas.length === 0) return
    const csv = generarCsvReporteCruce(filasFiltradas)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `cruce-correlativo-${fechaCruce}-${filtroEstado}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      {tablaControlPendiente && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-extrabold">
              Puedes hacer cruces ahora mismo, pero falta activar el guardado diario en Supabase
            </p>
            <p className="mt-0.5">
              Ejecuta{' '}
              <code className="rounded bg-amber-200/70 px-1.5 py-0.5 font-mono">
                supabase/schema_control.sql
              </code>{' '}
              en <strong>Supabase → SQL Editor</strong> para guardar el historial diario y detectar
              duplicados entre días.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void cargarDatosBase()}
            className="rounded-xl bg-amber-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-950"
          >
            ↻ Ya ejecuté el SQL
          </button>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          1. ZONA DE CARGA (EXCEL / CSV / JSON / SQL / TEXTO PEGADO)
      ═══════════════════════════════════════════════════════════════════════ */}
      <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-on-surface">
              🔍 Control y Cruce de Etiquetas Ingresadas
            </h2>
            <p className="text-xs text-on-surface-variant">
              Sube la base de datos diaria en <strong>Excel (.xlsx/.xls), CSV, JSON o SQL</strong>{' '}
              para verificar qué etiquetas fueron impresas, a qué persona pertenecen y detectar
              códigos imposibles o duplicados.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1.5">
              Fecha:
              <input
                type="date"
                value={fechaCruce}
                onChange={(e) => setFechaCruce(e.target.value)}
                className="rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-xs font-mono font-bold"
              />
            </label>
            <button
              type="button"
              onClick={() => setMostrarPegar((v) => !v)}
              className="rounded-xl border border-outline-variant bg-surface px-3 py-1.5 text-xs font-bold hover:bg-surface-container"
            >
              {mostrarPegar ? 'Subir archivo' : '📋 Pegar lista / JSON / SQL'}
            </button>
          </div>
        </div>

        {!mostrarPegar ? (
          <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-primary/35 bg-primary/5 px-6 py-7 text-center cursor-pointer hover:bg-primary/10 transition">
            <span className="text-2xl mb-1">📂</span>
            <span className="text-sm font-bold text-primary">
              {leyendoArchivo
                ? 'Leyendo archivo…'
                : 'Haz clic para seleccionar archivo (.xlsx, .xls, .csv, .json, .sql)'}
            </span>
            <span className="mt-1 text-xs text-on-surface-variant">
              Se procesa directo en tu navegador — detecta automáticamente la columna del
              correlativo.
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv,.tsv,.json,.sql,.txt"
              onChange={(e) => void handleArchivo(e)}
              className="hidden"
            />
          </label>
        ) : (
          <div className="space-y-2.5">
            <textarea
              rows={5}
              value={textoPegado}
              onChange={(e) => setTextoPegado(e.target.value)}
              placeholder={`Pega aquí una lista de códigos (uno por línea o separados por coma), un arreglo JSON o sentencias SQL INSERT INTO...\nEjemplo:\n000001\n000002\n003000`}
              className="w-full rounded-xl border border-outline-variant bg-surface p-3 font-mono text-xs"
            />
            <button
              type="button"
              onClick={handleAnalizarPegado}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white hover:opacity-95"
            >
              🔍 Analizar y cruzar
            </button>
          </div>
        )}

        {errorCarga && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
            {errorCarga}
          </div>
        )}

        {/* Selector de columnas cuando hay archivo cargado */}
        {tabla && tabla.columnas.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold text-on-surface">
                📄 {tabla.nombreArchivo}{' '}
                <span className="uppercase text-[10px] rounded bg-primary/10 text-primary px-1.5 py-0.5 font-mono">
                  {tabla.formato}
                </span>
              </span>

              <label className="flex items-center gap-1.5 font-semibold text-on-surface-variant">
                Columna correlativo:
                <select
                  value={columnaCodigo}
                  onChange={(e) => setColumnaCodigo(e.target.value)}
                  className="rounded-lg border border-outline-variant bg-white px-2.5 py-1 text-xs font-bold text-on-surface"
                >
                  {tabla.columnas.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              {tabla.columnas.length > 1 && (
                <label className="flex items-center gap-1.5 font-semibold text-on-surface-variant">
                  Columna fecha (opc.):
                  <select
                    value={columnaFecha}
                    onChange={(e) => setColumnaFecha(e.target.value)}
                    className="rounded-lg border border-outline-variant bg-white px-2.5 py-1 text-xs text-on-surface"
                  >
                    <option value="">— Ninguna —</option>
                    {tabla.columnas.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <div className="flex items-center gap-3">
              <span className="text-on-surface-variant">
                <strong>{extraccion.codigos.length.toLocaleString('es-PE')}</strong> códigos
                detectados
                {extraccion.ignorados > 0 ? ` (${extraccion.ignorados} filas vacías/no numéricas)` : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  setTabla(null)
                  setMensajeGuardado(null)
                }}
                className="rounded-lg border border-outline-variant bg-white px-2.5 py-1 text-xs font-bold hover:bg-surface-container"
              >
                ✕ Limpiar
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════
          2. RESULTADOS DEL CRUCE ACTUAL
      ═══════════════════════════════════════════════════════════════════════ */}
      {tabla && extraccion.codigos.length > 0 && (
        <div className="space-y-4">
          {/* 5 tarjetas filtrables */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <button
              type="button"
              onClick={() => setFiltroEstado('todos')}
              className={`rounded-2xl border p-4 text-left transition ${
                filtroEstado === 'todos'
                  ? 'border-primary ring-2 ring-primary/20 bg-surface-container-lowest'
                  : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'
              }`}
            >
              <p className="text-[11px] font-bold uppercase text-on-surface-variant">Analizados</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-on-surface">
                {resultado.totales.total.toLocaleString('es-PE')}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setFiltroEstado('valido')}
              className={`rounded-2xl border p-4 text-left transition ${
                filtroEstado === 'valido'
                  ? 'border-emerald-500 ring-2 ring-emerald-300 bg-emerald-50'
                  : 'border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50'
              }`}
            >
              <p className="text-[11px] font-bold uppercase text-emerald-900">✅ Válidas</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-950">
                {resultado.totales.validos.toLocaleString('es-PE')}
              </p>
              <p className="text-[10px] text-emerald-900/80">Impresas y con cargo</p>
            </button>

            <button
              type="button"
              onClick={() => setFiltroEstado('no_impresa')}
              className={`rounded-2xl border p-4 text-left transition ${
                filtroEstado === 'no_impresa'
                  ? 'border-red-600 ring-2 ring-red-300 bg-red-50'
                  : 'border-red-200 bg-red-50/70 hover:bg-red-50'
              }`}
            >
              <p className="text-[11px] font-bold uppercase text-red-900">🚨 No impresas</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-red-950">
                {resultado.totales.noImpresas.toLocaleString('es-PE')}
              </p>
              <p className="text-[10px] text-red-900/80">Imposibles / no emitidas</p>
            </button>

            <button
              type="button"
              onClick={() => setFiltroEstado('impresa_sin_cargo')}
              className={`rounded-2xl border p-4 text-left transition ${
                filtroEstado === 'impresa_sin_cargo'
                  ? 'border-amber-500 ring-2 ring-amber-300 bg-amber-50'
                  : 'border-amber-200 bg-amber-50/70 hover:bg-amber-50'
              }`}
            >
              <p className="text-[11px] font-bold uppercase text-amber-950">⚠️ Sin cargo</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-amber-950">
                {resultado.totales.sinCargo.toLocaleString('es-PE')}
              </p>
              <p className="text-[10px] text-amber-950/80">Impresas pero sin entrega</p>
            </button>

            <button
              type="button"
              onClick={() =>
                setFiltroEstado(resultado.totales.anuladas > 0 && resultado.totales.duplicadas === 0 ? 'anulada' : 'duplicada')
              }
              className={`rounded-2xl border p-4 text-left transition ${
                filtroEstado === 'duplicada' || filtroEstado === 'anulada'
                  ? 'border-purple-500 ring-2 ring-purple-300 bg-purple-50'
                  : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'
              }`}
            >
              <p className="text-[11px] font-bold uppercase text-purple-950">
                🔁 Dupl. / 🟠 Anul.
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-purple-950">
                {resultado.totales.duplicadas}{' '}
                <span className="text-sm font-semibold text-orange-800">
                  / {resultado.totales.anuladas}
                </span>
              </p>
              <p className="text-[10px] text-on-surface-variant">Repetidas o dañadas</p>
            </button>
          </div>

          {/* Barra de acciones + tabla de detalle */}
          <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={busquedaResultado}
                  onChange={(e) => setBusquedaResultado(e.target.value)}
                  placeholder="Filtrar por código, persona o cargo…"
                  className="w-64 rounded-xl border border-outline-variant bg-surface px-3 py-1.5 text-xs"
                />
                {resultado.totales.anuladas > 0 && (
                  <button
                    type="button"
                    onClick={() => setFiltroEstado('anulada')}
                    className="rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1 text-xs font-bold text-orange-900"
                  >
                    Ver {resultado.totales.anuladas} anulada(s)
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportarCsv}
                  className="rounded-xl border border-outline-variant bg-surface px-3.5 py-2 text-xs font-bold hover:bg-surface-container"
                >
                  ⬇ Exportar CSV ({filasFiltradas.length})
                </button>
                <button
                  type="button"
                  disabled={guardandoCruce || tablaControlPendiente}
                  onClick={() => void handleGuardarCruce()}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
                >
                  {guardandoCruce ? 'Guardando en Supabase…' : '💾 Guardar cruce del día'}
                </button>
              </div>
            </div>

            {mensajeGuardado && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold ${
                  mensajeGuardado.tipo === 'ok'
                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border border-red-200 bg-red-50 text-red-800'
                }`}
              >
                {mensajeGuardado.texto}
              </div>
            )}

            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-surface-container-lowest">
                  <tr className="border-b border-outline-variant uppercase text-[11px] text-on-surface-variant">
                    <th className="py-2 pr-3">Fila</th>
                    <th className="py-2 px-3">Correlativo</th>
                    <th className="py-2 px-3">Estado</th>
                    <th className="py-2 px-3">Responsable / Cargo</th>
                    <th className="py-2 pl-3">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/50">
                  {filasFiltradas.slice(0, limiteFilas).map((f, idx) => {
                    const badge = ETIQUETA_ESTADO[f.estado]
                    return (
                      <tr key={`${f.filaOrigen}-${f.numero}-${idx}`} className="hover:bg-surface-container-low">
                        <td className="py-2 pr-3 font-mono text-on-surface-variant">
                          #{f.filaOrigen}
                        </td>
                        <td className="py-2 px-3 font-mono font-extrabold text-primary">
                          {f.codigoFormateado}
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                          >
                            {badge.texto}
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          {f.personaNombre ? (
                            <div>
                              <span className="font-bold text-on-surface">{f.personaNombre}</span>
                              {f.cargoNumero && (
                                <span className="ml-1.5 font-mono text-[10px] text-on-surface-variant">
                                  ({f.cargoNumero})
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-on-surface-variant">—</span>
                          )}
                        </td>
                        <td className="py-2 pl-3 text-on-surface-variant">{f.detalle}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {filasFiltradas.length > limiteFilas && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setLimiteFilas((v) => v + 300)}
                  className="rounded-xl border border-outline-variant bg-surface px-4 py-1.5 text-xs font-bold hover:bg-surface-container"
                >
                  Mostrar más ({filasFiltradas.length - limiteFilas} restantes)
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          3. AVANCE POR PERSONA + HISTORIAL DE CRUCES DIARIOS
      ═══════════════════════════════════════════════════════════════════════ */}
      <div className="grid gap-6 lg:grid-cols-2 items-start">
        {/* Avance por inventariador */}
        <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 shadow-sm space-y-3">
          <div>
            <h3 className="text-sm font-extrabold text-on-surface">
              📊 Avance de Rendición por Persona
            </h3>
            <p className="text-xs text-on-surface-variant">
              Compara las etiquetas entregadas en cargos contra las ya ingresadas (acumulado
              guardado + archivo actual).
            </p>
          </div>

          {cargandoBase ? (
            <p className="py-6 text-center text-xs text-on-surface-variant">Cargando cargos…</p>
          ) : resultado.avancePersonas.length === 0 ? (
            <div className="rounded-xl border border-dashed border-outline-variant py-8 text-center text-xs text-on-surface-variant">
              Aún no hay cargos activos registrados en <strong>📦 Cargos y Conteo</strong>.
            </div>
          ) : (
            <div className="space-y-3">
              {resultado.avancePersonas.map((p) => (
                <div
                  key={`${p.personaNombre}-${p.personaDni}`}
                  className="rounded-xl border border-outline-variant bg-surface p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-bold text-on-surface">{p.personaNombre}</span>
                      {p.personaArea && (
                        <span className="ml-1.5 text-on-surface-variant">· {p.personaArea}</span>
                      )}
                    </div>
                    <span className="font-mono font-extrabold text-primary">{p.porcentaje}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface-container">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all"
                      style={{ width: `${Math.min(100, p.porcentaje)}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-on-surface-variant">
                    <span>
                      Ingresadas:{' '}
                      <strong className="font-mono text-on-surface">{p.ingresadasTotal}</strong> /{' '}
                      <strong className="font-mono">{p.entregadasNetas}</strong>
                      {p.ingresadasHoy > 0 && (
                        <span className="ml-1 text-emerald-700 font-bold">
                          (+{p.ingresadasHoy} hoy)
                        </span>
                      )}
                    </span>
                    <span>
                      Pendientes: <strong className="font-mono">{p.pendientes}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Historial de cruces diarios guardados */}
        <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-on-surface">
                🗓 Cruces Diarios Guardados ({crucesGuardados.length})
              </h3>
              <p className="text-xs text-on-surface-variant">
                Total acumulado en Supabase:{' '}
                <strong className="font-mono">{ingresosPrevios.length.toLocaleString('es-PE')}</strong>{' '}
                etiquetas únicas ingresadas.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void cargarDatosBase()}
              className="rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-xs font-bold hover:bg-surface-container"
            >
              ↻
            </button>
          </div>

          {crucesGuardados.length === 0 ? (
            <div className="rounded-xl border border-dashed border-outline-variant py-8 text-center text-xs text-on-surface-variant">
              Aún no hay cruces diarios guardados. Sube un archivo arriba y pulsa{' '}
              <strong>💾 Guardar cruce del día</strong>.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-outline-variant uppercase text-[10px] text-on-surface-variant">
                    <th className="py-2 pr-2">Fecha</th>
                    <th className="py-2 px-2">Archivo</th>
                    <th className="py-2 px-2">Resumen</th>
                    <th className="py-2 px-2">Usuario</th>
                    <th className="py-2 pl-2 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/50">
                  {crucesGuardados.map((c) => (
                    <tr key={c.id} className="hover:bg-surface-container-low">
                      <td className="py-2 pr-2 font-mono font-bold whitespace-nowrap">
                        {c.fechaCruce}
                      </td>
                      <td className="py-2 px-2">
                        <div className="font-semibold text-on-surface truncate max-w-[160px]" title={c.nombreArchivo}>
                          {c.nombreArchivo}
                        </div>
                        <span className="text-[10px] uppercase text-on-surface-variant">
                          {c.formato} · {c.totalRegistros} filas
                        </span>
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] space-x-1.5 whitespace-nowrap">
                        <span className="text-emerald-800 font-bold">✅{c.validos}</span>
                        {c.noImpresas > 0 && (
                          <span className="text-red-700 font-bold">🚨{c.noImpresas}</span>
                        )}
                        {c.sinCargo > 0 && (
                          <span className="text-amber-800 font-bold">⚠{c.sinCargo}</span>
                        )}
                        {c.duplicadas > 0 && (
                          <span className="text-purple-800">🔁{c.duplicadas}</span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-on-surface-variant">
                        {formatearUsuarioCorto(c.subidoPorEmail)}
                      </td>
                      <td className="py-2 pl-2 text-right">
                        <button
                          type="button"
                          onClick={() => void handleEliminarCruce(c)}
                          className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700 hover:bg-red-100"
                          title="Eliminar este cruce y revertir sus ingresos"
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
