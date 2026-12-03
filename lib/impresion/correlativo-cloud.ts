import type { EstadoMemoriaCorrelativo, RegistroTandaCorrelativo } from '@/lib/render/zpl-correlativo'

export type RespuestaEstadoGlobal = {
  globalActivo: boolean
  estado?: EstadoMemoriaCorrelativo
  error?: string
}

export async function obtenerEstadoGlobal(): Promise<RespuestaEstadoGlobal> {
  try {
    const res = await fetch('/api/correlativo/estado', { cache: 'no-store' })
    const data = (await res.json()) as RespuestaEstadoGlobal
    return data
  } catch {
    return { globalActivo: false }
  }
}

export async function registrarTandaGlobal(params: {
  registro: RegistroTandaCorrelativo
  avanzarContador: boolean
  digitos: number
  prefijo: string
  tituloLateral: string
  anioLateral: string
}): Promise<RespuestaEstadoGlobal> {
  try {
    const res = await fetch('/api/correlativo/estado', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'registrar-tanda', ...params }),
    })
    return (await res.json()) as RespuestaEstadoGlobal
  } catch {
    return { globalActivo: false }
  }
}

export async function fijarUltimoGlobal(ultimoImpreso: number): Promise<RespuestaEstadoGlobal> {
  try {
    const res = await fetch('/api/correlativo/estado', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'fijar-ultimo', ultimoImpreso }),
    })
    return (await res.json()) as RespuestaEstadoGlobal
  } catch {
    return { globalActivo: false }
  }
}

export async function restaurarEstadoGlobal(
  estado: EstadoMemoriaCorrelativo
): Promise<RespuestaEstadoGlobal> {
  try {
    const res = await fetch('/api/correlativo/estado', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'restaurar-estado', estado }),
    })
    return (await res.json()) as RespuestaEstadoGlobal
  } catch {
    return { globalActivo: false }
  }
}
