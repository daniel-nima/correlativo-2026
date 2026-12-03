import type { CruceGuardado, IngresoGuardado } from '@/lib/correlativo/cruce'

export type RespuestaControlCloud = {
  ok: boolean
  tablaPendiente?: boolean
  cruces: CruceGuardado[]
  ingresos: IngresoGuardado[]
  error?: string
}

export async function listarControlCloud(): Promise<RespuestaControlCloud> {
  try {
    const res = await fetch('/api/correlativo/control', { cache: 'no-store' })
    return (await res.json()) as RespuestaControlCloud
  } catch {
    return { ok: false, cruces: [], ingresos: [], error: 'Error de red al cargar control.' }
  }
}

export async function guardarCruceCloud(params: {
  fechaCruce: string
  nombreArchivo: string
  formato: string
  totales: {
    total: number
    validos: number
    sinCargo: number
    noImpresas: number
    anuladas: number
    duplicadas: number
  }
  ingresosNuevos: Array<{
    numero: number
    codigoFormateado: string
    estado: 'valido' | 'impresa_sin_cargo' | 'no_impresa' | 'anulada'
    cargoNumero?: string
    personaNombre?: string
  }>
}): Promise<RespuestaControlCloud> {
  try {
    const res = await fetch('/api/correlativo/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'guardar-cruce', ...params }),
    })
    return (await res.json()) as RespuestaControlCloud
  } catch {
    return { ok: false, cruces: [], ingresos: [], error: 'Error de red al guardar el cruce.' }
  }
}

export async function eliminarCruceCloud(cruceId: string): Promise<RespuestaControlCloud> {
  try {
    const res = await fetch('/api/correlativo/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'eliminar-cruce', cruceId }),
    })
    return (await res.json()) as RespuestaControlCloud
  } catch {
    return { ok: false, cruces: [], ingresos: [], error: 'Error de red al eliminar el cruce.' }
  }
}
