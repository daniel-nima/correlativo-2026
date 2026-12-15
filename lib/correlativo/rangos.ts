import type { RegistroTandaCorrelativo } from '@/lib/render/zpl-correlativo'

export type RangoNumerico = {
  desde: number
  hasta: number
}

export type PersonaCorrelativo = {
  id: string
  nombreCompleto: string
  dni: string
  areaFacultad: string
  activo: boolean
  createdAt: string
}

export type IncidenciaCargo = {
  id: string
  cargoId: string
  tipo: 'devolucion' | 'anulada'
  desde: number
  hasta: number
  cantidad: number
  motivo?: string
  registradoPorEmail?: string
  createdAt: string
}

export type CargoCorrelativo = {
  id: string
  numeroCargo: string
  secuencia: number
  personaId?: string | null
  personaNombre: string
  personaDni: string
  personaArea: string
  desde: number
  hasta: number
  cantidad: number
  digitos: number
  prefijo: string
  desdeFormateado: string
  hastaFormateado: string
  observaciones?: string
  entregadoPorEmail?: string
  estado: 'activo' | 'anulado'
  createdAt: string
  incidencias: IncidenciaCargo[]
}

export function fusionarRangos(rangos: RangoNumerico[]): RangoNumerico[] {
  const validos = rangos
    .filter((r) => Number.isFinite(r.desde) && Number.isFinite(r.hasta) && r.hasta >= r.desde)
    .map((r) => ({ desde: Math.floor(r.desde), hasta: Math.floor(r.hasta) }))
    .sort((a, b) => a.desde - b.desde || a.hasta - b.hasta)

  const primero = validos[0]
  if (!primero) return []

  const res: RangoNumerico[] = [{ ...primero }]
  for (let i = 1; i < validos.length; i++) {
    const actual = validos[i]
    const ultimo = res[res.length - 1]
    if (!actual || !ultimo) continue
    if (actual.desde <= ultimo.hasta + 1) {
      ultimo.hasta = Math.max(ultimo.hasta, actual.hasta)
    } else {
      res.push({ ...actual })
    }
  }
  return res
}

export function contarEnRangos(rangos: RangoNumerico[]): number {
  return fusionarRangos(rangos).reduce((acc, r) => acc + (r.hasta - r.desde + 1), 0)
}

export function restarRangos(base: RangoNumerico[], quitar: RangoNumerico[]): RangoNumerico[] {
  const b = fusionarRangos(base)
  const q = fusionarRangos(quitar)
  if (b.length === 0 || q.length === 0) return b

  const resultado: RangoNumerico[] = []
  for (const seg of b) {
    let cursor = seg.desde
    for (const cut of q) {
      if (cut.hasta < cursor) continue
      if (cut.desde > seg.hasta) break
      if (cut.desde > cursor) {
        resultado.push({ desde: cursor, hasta: cut.desde - 1 })
      }
      cursor = Math.max(cursor, cut.hasta + 1)
      if (cursor > seg.hasta) break
    }
    if (cursor <= seg.hasta) {
      resultado.push({ desde: cursor, hasta: seg.hasta })
    }
  }
  return resultado
}

export function intersectarRangos(a: RangoNumerico[], b: RangoNumerico[]): RangoNumerico[] {
  const fa = fusionarRangos(a)
  const fb = fusionarRangos(b)
  const res: RangoNumerico[] = []
  let i = 0
  let j = 0
  while (i < fa.length && j < fb.length) {
    const segA = fa[i]
    const segB = fb[j]
    if (!segA || !segB) break
    const inicio = Math.max(segA.desde, segB.desde)
    const fin = Math.min(segA.hasta, segB.hasta)
    if (inicio <= fin) {
      res.push({ desde: inicio, hasta: fin })
    }
    if (segA.hasta < segB.hasta) {
      i++
    } else {
      j++
    }
  }
  return res
}

/**
 * Marca (en `nota`) de un registro del historial que NO es una impresión sino
 * un reporte de etiquetas que no salieron de la impresora (bloque perdido en
 * Zebra Cloud, se acabó el rollo/ribbon, etc.). Ese rango deja de contar como
 * impreso hasta que se vuelva a imprimir.
 */
export const NOTA_NO_IMPRESA = 'NO_IMPRESA'

export function esRegistroNoImpreso(h: Pick<RegistroTandaCorrelativo, 'nota'>): boolean {
  return typeof h.nota === 'string' && h.nota.startsWith(NOTA_NO_IMPRESA)
}

/**
 * Rangos realmente impresos. Se recorre el historial en orden cronológico:
 * cada tanda suma su rango y cada reporte "no impresa" lo resta, de modo que
 * una reimpresión posterior al reporte vuelve a contar como impresa.
 */
export function rangosImpresosDesdeHistorial(
  historial: RegistroTandaCorrelativo[]
): RangoNumerico[] {
  const validos = historial.filter((h) => h.desde >= 1 && h.hasta >= h.desde)
  if (!validos.some(esRegistroNoImpreso)) {
    return fusionarRangos(validos.map((h) => ({ desde: h.desde, hasta: h.hasta })))
  }

  const cronologico = [...validos].sort(
    (a, b) => new Date(a.fechaIso).getTime() - new Date(b.fechaIso).getTime()
  )
  let actual: RangoNumerico[] = []
  let pendientes: RangoNumerico[] = []
  for (const h of cronologico) {
    const r = { desde: h.desde, hasta: h.hasta }
    if (esRegistroNoImpreso(h)) {
      actual = restarRangos(fusionarRangos([...actual, ...pendientes]), [r])
      pendientes = []
    } else {
      pendientes.push(r)
    }
  }
  return fusionarRangos([...actual, ...pendientes])
}

/**
 * Rangos que siguen asignados a este cargo (excluye devoluciones, ya que
 * las etiquetas devueltas vuelven al stock disponible para otro cargo).
 * Las etiquetas anuladas/dañadas siguen bloqueadas para no reasignarse.
 */
export function rangosVigentesCargo(cargo: CargoCorrelativo): RangoNumerico[] {
  if (cargo.estado !== 'activo') return []
  const devoluciones = (cargo.incidencias ?? [])
    .filter((i) => i.tipo === 'devolucion')
    .map((i) => ({ desde: i.desde, hasta: i.hasta }))
  return restarRangos([{ desde: cargo.desde, hasta: cargo.hasta }], devoluciones)
}

export type ConflictoCargo = {
  cargo: CargoCorrelativo
  rangosSolapados: RangoNumerico[]
  cantidadSolapada: number
}

export type ValidacionRangoCargo = {
  impresos: RangoNumerico[]
  faltantesImprimir: RangoNumerico[]
  cantidadSolicitada: number
  cantidadImpresa: number
  cantidadFaltanteImprimir: number
  conflictos: ConflictoCargo[]
  puedeEntregar: boolean
}

export function verificarRangoParaCargo(
  rango: RangoNumerico,
  historial: RegistroTandaCorrelativo[],
  cargos: CargoCorrelativo[]
): ValidacionRangoCargo {
  const solicitado = rango.hasta >= rango.desde ? [rango] : []
  const cantidadSolicitada = contarEnRangos(solicitado)
  const impresosTotales = rangosImpresosDesdeHistorial(historial)

  const impresos = intersectarRangos(solicitado, impresosTotales)
  const faltantesImprimir = restarRangos(solicitado, impresosTotales)

  const conflictos: ConflictoCargo[] = []
  for (const cargo of cargos) {
    if (cargo.estado !== 'activo') continue
    const vigentes = rangosVigentesCargo(cargo)
    const solape = intersectarRangos(solicitado, vigentes)
    if (solape.length > 0) {
      conflictos.push({
        cargo,
        rangosSolapados: solape,
        cantidadSolapada: contarEnRangos(solape),
      })
    }
  }

  return {
    impresos,
    faltantesImprimir,
    cantidadSolicitada,
    cantidadImpresa: contarEnRangos(impresos),
    cantidadFaltanteImprimir: contarEnRangos(faltantesImprimir),
    conflictos,
    puedeEntregar:
      cantidadSolicitada > 0 && faltantesImprimir.length === 0 && conflictos.length === 0,
  }
}

export type ResumenConteoCorrelativo = {
  totalImpresas: number
  totalEntregadasNetas: number
  totalDisponiblesImpresas: number
  totalDevueltas: number
  totalAnuladas: number
  rangosImpresos: RangoNumerico[]
  rangosEntregados: RangoNumerico[]
  rangosDisponiblesImpresos: RangoNumerico[]
  siguienteDisponibleDesde: number
}

export function calcularResumenConteo(
  historial: RegistroTandaCorrelativo[],
  cargos: CargoCorrelativo[]
): ResumenConteoCorrelativo {
  const rangosImpresos = rangosImpresosDesdeHistorial(historial)

  const vigentesTodos: RangoNumerico[] = []
  let totalDevueltas = 0
  let totalAnuladas = 0

  for (const cargo of cargos) {
    if (cargo.estado !== 'activo') continue
    vigentesTodos.push(...rangosVigentesCargo(cargo))
    for (const inc of cargo.incidencias ?? []) {
      if (inc.tipo === 'devolucion') {
        totalDevueltas += inc.cantidad
      } else if (inc.tipo === 'anulada') {
        totalAnuladas += inc.cantidad
      }
    }
  }

  const rangosEntregados = fusionarRangos(vigentesTodos)
  const rangosDisponiblesImpresos = restarRangos(rangosImpresos, rangosEntregados)

  const ultimoImpresoSeg = rangosImpresos[rangosImpresos.length - 1]
  const ultimoEntregadoSeg = rangosEntregados[rangosEntregados.length - 1]
  const primerDisponibleSeg = rangosDisponiblesImpresos[0]

  const maxImpreso = ultimoImpresoSeg ? ultimoImpresoSeg.hasta : 0
  const maxEntregado = ultimoEntregadoSeg ? ultimoEntregadoSeg.hasta : 0

  const siguienteDisponibleDesde = primerDisponibleSeg
    ? primerDisponibleSeg.desde
    : Math.max(maxImpreso, maxEntregado) + 1

  return {
    totalImpresas: contarEnRangos(rangosImpresos),
    totalEntregadasNetas: contarEnRangos(rangosEntregados),
    totalDisponiblesImpresas: contarEnRangos(rangosDisponiblesImpresos),
    totalDevueltas,
    totalAnuladas,
    rangosImpresos,
    rangosEntregados,
    rangosDisponiblesImpresos,
    siguienteDisponibleDesde,
  }
}
