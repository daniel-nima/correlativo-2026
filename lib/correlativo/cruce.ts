import {
  formatearNumeroCorrelativo,
  type RegistroTandaCorrelativo,
} from '@/lib/render/zpl-correlativo'
import {
  rangosImpresosDesdeHistorial,
  rangosVigentesCargo,
  type CargoCorrelativo,
  type RangoNumerico,
} from '@/lib/correlativo/rangos'
import type { CodigoExtraido } from '@/lib/correlativo/parser-cruce'

export type EstadoCruceEtiqueta =
  | 'valido'
  | 'impresa_sin_cargo'
  | 'no_impresa'
  | 'anulada'
  | 'duplicada'

export type IngresoGuardado = {
  numero: number
  codigoFormateado: string
  cruceId?: string | null
  fechaIngreso: string
  estado: 'valido' | 'impresa_sin_cargo' | 'no_impresa' | 'anulada'
  cargoNumero?: string | null
  personaNombre?: string | null
  createdAt?: string
}

export type CruceGuardado = {
  id: string
  fechaCruce: string
  nombreArchivo: string
  formato: string
  totalRegistros: number
  validos: number
  sinCargo: number
  noImpresas: number
  anuladas: number
  duplicadas: number
  subidoPorEmail?: string
  createdAt: string
}

export type FilaResultadoCruce = {
  filaOrigen: number
  numero: number
  codigoFormateado: string
  valorOriginal: string
  fecha?: string
  estado: EstadoCruceEtiqueta
  detalle: string
  cargoNumero?: string
  personaNombre?: string
  personaDni?: string
  personaArea?: string
}

export type AvancePersonaCruce = {
  personaNombre: string
  personaDni: string
  personaArea: string
  cargosNumeros: string[]
  entregadasNetas: number
  ingresadasPrevias: number
  ingresadasHoy: number
  ingresadasTotal: number
  pendientes: number
  porcentaje: number
}

export type ResultadoCruceCompleto = {
  filas: FilaResultadoCruce[]
  totales: {
    total: number
    validos: number
    sinCargo: number
    noImpresas: number
    anuladas: number
    duplicadas: number
  }
  avancePersonas: AvancePersonaCruce[]
}

function numeroEnRangos(n: number, rangosOrdenados: RangoNumerico[]): boolean {
  let lo = 0
  let hi = rangosOrdenados.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const seg = rangosOrdenados[mid]
    if (!seg) break
    if (n < seg.desde) {
      hi = mid - 1
    } else if (n > seg.hasta) {
      lo = mid + 1
    } else {
      return true
    }
  }
  return false
}

export function ejecutarCruceAuditoria(params: {
  codigos: CodigoExtraido[]
  historial: RegistroTandaCorrelativo[]
  cargos: CargoCorrelativo[]
  ingresosPrevios: IngresoGuardado[]
  digitos: number
  prefijo: string
}): ResultadoCruceCompleto {
  const { codigos, historial, cargos, ingresosPrevios, digitos, prefijo } = params

  const rangosImpresos = rangosImpresosDesdeHistorial(historial)
  const cargosActivos = cargos.filter((c) => c.estado === 'activo')

  // Precalcular rangos vigentes y anulados por cargo activo
  const infoCargos = cargosActivos.map((cargo) => ({
    cargo,
    vigentes: rangosVigentesCargo(cargo),
    anuladas: (cargo.incidencias ?? [])
      .filter((i) => i.tipo === 'anulada')
      .map((i) => ({ desde: i.desde, hasta: i.hasta })),
  }))

  const previosPorNumero = new Map<number, IngresoGuardado>()
  for (const ing of ingresosPrevios) {
    previosPorNumero.set(ing.numero, ing)
  }

  const vistosEnArchivo = new Set<number>()
  const filas: FilaResultadoCruce[] = []
  const totales = {
    total: codigos.length,
    validos: 0,
    sinCargo: 0,
    noImpresas: 0,
    anuladas: 0,
    duplicadas: 0,
  }

  // Números válidos nuevos de hoy por cargo (para calcular avance)
  const nuevosPorCargoId = new Map<string, Set<number>>()

  for (const item of codigos) {
    const n = item.numero
    const codigoFormateado = formatearNumeroCorrelativo(n, digitos, prefijo)

    // 1. Verificar duplicado dentro del mismo archivo
    if (vistosEnArchivo.has(n)) {
      totales.duplicadas++
      filas.push({
        filaOrigen: item.filaOrigen,
        numero: n,
        codigoFormateado,
        valorOriginal: item.valorOriginal,
        fecha: item.fecha,
        estado: 'duplicada',
        detalle: 'Código repetido dentro de este mismo archivo.',
      })
      continue
    }
    vistosEnArchivo.add(n)

    // 2. Verificar duplicado contra días anteriores ya guardados en Supabase
    const previo = previosPorNumero.get(n)
    if (previo) {
      totales.duplicadas++
      filas.push({
        filaOrigen: item.filaOrigen,
        numero: n,
        codigoFormateado,
        valorOriginal: item.valorOriginal,
        fecha: item.fecha,
        estado: 'duplicada',
        detalle: `Ya ingresada anteriormente el ${previo.fechaIngreso}.`,
        cargoNumero: previo.cargoNumero ?? undefined,
        personaNombre: previo.personaNombre ?? undefined,
      })
      continue
    }

    // 3. Verificar si fue impresa en la ZT411
    const estaImpresa = numeroEnRangos(n, rangosImpresos)
    if (!estaImpresa) {
      totales.noImpresas++
      filas.push({
        filaOrigen: item.filaOrigen,
        numero: n,
        codigoFormateado,
        valorOriginal: item.valorOriginal,
        fecha: item.fecha,
        estado: 'no_impresa',
        detalle: 'IMPOSIBLE: esta etiqueta nunca ha sido impresa por Control Patrimonial.',
      })
      continue
    }

    // 4. Buscar si pertenece a algún cargo activo (y si estaba anulada/dañada)
    let cargoAsignado: CargoCorrelativo | null = null
    let estaAnulada = false
    for (const ic of infoCargos) {
      if (numeroEnRangos(n, ic.anuladas)) {
        cargoAsignado = ic.cargo
        estaAnulada = true
        break
      }
      if (numeroEnRangos(n, ic.vigentes)) {
        cargoAsignado = ic.cargo
        break
      }
    }

    if (estaAnulada && cargoAsignado) {
      totales.anuladas++
      filas.push({
        filaOrigen: item.filaOrigen,
        numero: n,
        codigoFormateado,
        valorOriginal: item.valorOriginal,
        fecha: item.fecha,
        estado: 'anulada',
        detalle: `Etiqueta reportada como DAÑADA / ANULADA en ${cargoAsignado.numeroCargo}.`,
        cargoNumero: cargoAsignado.numeroCargo,
        personaNombre: cargoAsignado.personaNombre,
        personaDni: cargoAsignado.personaDni,
        personaArea: cargoAsignado.personaArea,
      })
      continue
    }

    if (!cargoAsignado) {
      totales.sinCargo++
      filas.push({
        filaOrigen: item.filaOrigen,
        numero: n,
        codigoFormateado,
        valorOriginal: item.valorOriginal,
        fecha: item.fecha,
        estado: 'impresa_sin_cargo',
        detalle: 'Impresa en ZT411, pero NO figura entregada en ningún cargo vigente.',
      })
      continue
    }

    // 5. Válida: impresa + asignada a un cargo activo
    totales.validos++
    let setCargo = nuevosPorCargoId.get(cargoAsignado.id)
    if (!setCargo) {
      setCargo = new Set<number>()
      nuevosPorCargoId.set(cargoAsignado.id, setCargo)
    }
    setCargo.add(n)

    filas.push({
      filaOrigen: item.filaOrigen,
      numero: n,
      codigoFormateado,
      valorOriginal: item.valorOriginal,
      fecha: item.fecha,
      estado: 'valido',
      detalle: `Asignada a ${cargoAsignado.personaNombre} (${cargoAsignado.numeroCargo}).`,
      cargoNumero: cargoAsignado.numeroCargo,
      personaNombre: cargoAsignado.personaNombre,
      personaDni: cargoAsignado.personaDni,
      personaArea: cargoAsignado.personaArea,
    })
  }

  // Calcular avance por persona (agrupando por nombre + DNI)
  const porPersona = new Map<
    string,
    {
      personaNombre: string
      personaDni: string
      personaArea: string
      cargosNumeros: string[]
      entregadasNetas: number
      ingresadasPrevias: number
      ingresadasHoy: number
    }
  >()

  for (const ic of infoCargos) {
    const c = ic.cargo
    const key = `${c.personaNombre.trim().toLowerCase()}|${c.personaDni.trim()}`
    let acc = porPersona.get(key)
    if (!acc) {
      acc = {
        personaNombre: c.personaNombre,
        personaDni: c.personaDni,
        personaArea: c.personaArea,
        cargosNumeros: [],
        entregadasNetas: 0,
        ingresadasPrevias: 0,
        ingresadasHoy: 0,
      }
      porPersona.set(key, acc)
    }
    acc.cargosNumeros.push(c.numeroCargo)
    const netasCargo = ic.vigentes.reduce((s, r) => s + (r.hasta - r.desde + 1), 0)
    acc.entregadasNetas += netasCargo

    // Contar previas que caen dentro de los rangos vigentes de este cargo
    let previasCargo = 0
    for (const ing of ingresosPrevios) {
      if (numeroEnRangos(ing.numero, ic.vigentes)) {
        previasCargo++
      }
    }
    acc.ingresadasPrevias += previasCargo
    acc.ingresadasHoy += nuevosPorCargoId.get(c.id)?.size ?? 0
  }

  const avancePersonas: AvancePersonaCruce[] = Array.from(porPersona.values())
    .map((p) => {
      const ingresadasTotal = Math.min(p.entregadasNetas, p.ingresadasPrevias + p.ingresadasHoy)
      const pendientes = Math.max(0, p.entregadasNetas - ingresadasTotal)
      const porcentaje =
        p.entregadasNetas > 0 ? Math.round((ingresadasTotal / p.entregadasNetas) * 100) : 0
      return {
        ...p,
        ingresadasTotal,
        pendientes,
        porcentaje,
      }
    })
    .sort((a, b) => b.porcentaje - a.porcentaje || a.personaNombre.localeCompare(b.personaNombre))

  return {
    filas,
    totales,
    avancePersonas,
  }
}

export function generarCsvReporteCruce(filas: FilaResultadoCruce[]): string {
  const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const cabecera = [
    'Fila',
    'Correlativo',
    'Valor original',
    'Estado',
    'Cargo',
    'Responsable',
    'DNI',
    'Area/Facultad',
    'Fecha archivo',
    'Detalle',
  ]
  const lineas = [cabecera.map(esc).join(',')]
  for (const f of filas) {
    lineas.push(
      [
        String(f.filaOrigen),
        f.codigoFormateado,
        f.valorOriginal,
        f.estado,
        f.cargoNumero ?? '',
        f.personaNombre ?? '',
        f.personaDni ?? '',
        f.personaArea ?? '',
        f.fecha ?? '',
        f.detalle,
      ]
        .map(esc)
        .join(',')
    )
  }
  return '\uFEFF' + lineas.join('\r\n')
}
