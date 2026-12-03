import type { CargoCorrelativo, PersonaCorrelativo } from '@/lib/correlativo/rangos'

export async function listarPersonasCloud(): Promise<{
  ok: boolean
  tablaPendiente?: boolean
  personas: PersonaCorrelativo[]
  error?: string
}> {
  try {
    const res = await fetch('/api/correlativo/personas', { cache: 'no-store' })
    return (await res.json()) as {
      ok: boolean
      tablaPendiente?: boolean
      personas: PersonaCorrelativo[]
      error?: string
    }
  } catch {
    return { ok: false, personas: [], error: 'Error de red al cargar personas.' }
  }
}

export async function crearPersonaCloud(params: {
  nombreCompleto: string
  dni: string
  areaFacultad: string
}): Promise<{ ok: boolean; persona?: PersonaCorrelativo; error?: string }> {
  try {
    const res = await fetch('/api/correlativo/personas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    })
    return (await res.json()) as { ok: boolean; persona?: PersonaCorrelativo; error?: string }
  } catch {
    return { ok: false, error: 'Error de red al guardar persona.' }
  }
}

export async function listarCargosCloud(): Promise<{
  ok: boolean
  tablaPendiente?: boolean
  cargos: CargoCorrelativo[]
  error?: string
}> {
  try {
    const res = await fetch('/api/correlativo/cargos', { cache: 'no-store' })
    return (await res.json()) as {
      ok: boolean
      tablaPendiente?: boolean
      cargos: CargoCorrelativo[]
      error?: string
    }
  } catch {
    return { ok: false, cargos: [], error: 'Error de red al cargar cargos.' }
  }
}

export async function crearCargoCloud(params: {
  personaId?: string | null
  personaNombre: string
  personaDni: string
  personaArea: string
  desde: number
  hasta: number
  digitos: number
  prefijo: string
  observaciones?: string
}): Promise<{ ok: boolean; cargo?: CargoCorrelativo; cargos?: CargoCorrelativo[]; error?: string }> {
  try {
    const res = await fetch('/api/correlativo/cargos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'crear-cargo', ...params }),
    })
    return (await res.json()) as {
      ok: boolean
      cargo?: CargoCorrelativo
      cargos?: CargoCorrelativo[]
      error?: string
    }
  } catch {
    return { ok: false, error: 'Error de red al generar el cargo.' }
  }
}

export async function registrarIncidenciaCargoCloud(params: {
  cargoId: string
  tipo: 'devolucion' | 'anulada'
  desde: number
  hasta: number
  motivo?: string
}): Promise<{ ok: boolean; cargos?: CargoCorrelativo[]; error?: string }> {
  try {
    const res = await fetch('/api/correlativo/cargos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'registrar-incidencia', ...params }),
    })
    return (await res.json()) as { ok: boolean; cargos?: CargoCorrelativo[]; error?: string }
  } catch {
    return { ok: false, error: 'Error de red al registrar incidencia.' }
  }
}

export async function anularCargoCloud(
  cargoId: string
): Promise<{ ok: boolean; cargos?: CargoCorrelativo[]; error?: string }> {
  try {
    const res = await fetch('/api/correlativo/cargos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'anular-cargo', cargoId }),
    })
    return (await res.json()) as { ok: boolean; cargos?: CargoCorrelativo[]; error?: string }
  } catch {
    return { ok: false, error: 'Error de red al anular el cargo.' }
  }
}
