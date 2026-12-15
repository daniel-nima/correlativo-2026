import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { crearClienteSupabaseServidor } from '@/lib/supabase/server'
import { leerTodasLasFilas } from '@/lib/supabase/leer-todo'
import { formatearNumeroCorrelativo } from '@/lib/render/zpl-correlativo'
import {
  intersectarRangos,
  rangosVigentesCargo,
  type CargoCorrelativo,
  type IncidenciaCargo,
} from '@/lib/correlativo/rangos'

type FilaCargoDb = {
  id: string
  numero_cargo: string
  secuencia: number
  persona_id: string | null
  persona_nombre: string
  persona_dni: string
  persona_area: string
  desde: number
  hasta: number
  cantidad: number
  digitos: number
  prefijo: string
  desde_formateado: string
  hasta_formateado: string
  observaciones: string | null
  entregado_por_email: string | null
  estado: 'activo' | 'anulado'
  created_at: string
}

type FilaIncidenciaDb = {
  id: string
  cargo_id: string
  tipo: 'devolucion' | 'anulada'
  desde: number
  hasta: number
  cantidad: number
  motivo: string | null
  registrado_por_email: string | null
  created_at: string
}

function mapIncidencia(f: FilaIncidenciaDb): IncidenciaCargo {
  return {
    id: f.id,
    cargoId: f.cargo_id,
    tipo: f.tipo,
    desde: f.desde,
    hasta: f.hasta,
    cantidad: f.cantidad,
    motivo: f.motivo ?? undefined,
    registradoPorEmail: f.registrado_por_email ?? undefined,
    createdAt: f.created_at,
  }
}

async function listarCargosSupabase(supabase: SupabaseClient): Promise<CargoCorrelativo[]> {
  const [resCargos, resInc] = await Promise.all([
    leerTodasLasFilas<FilaCargoDb>((d, h) =>
      supabase
        .from('correlativo_cargos')
        .select(
          'id, numero_cargo, secuencia, persona_id, persona_nombre, persona_dni, persona_area, desde, hasta, cantidad, digitos, prefijo, desde_formateado, hasta_formateado, observaciones, entregado_por_email, estado, created_at'
        )
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(d, h)
        .returns<FilaCargoDb[]>()
    ),
    leerTodasLasFilas<FilaIncidenciaDb>((d, h) =>
      supabase
        .from('correlativo_incidencias')
        .select('id, cargo_id, tipo, desde, hasta, cantidad, motivo, registrado_por_email, created_at')
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(d, h)
        .returns<FilaIncidenciaDb[]>()
    ),
  ])

  if (resCargos.error) {
    throw resCargos.error
  }
  if (resInc.error) {
    throw resInc.error
  }

  const incPorCargo = new Map<string, IncidenciaCargo[]>()
  for (const fila of resInc.data ?? []) {
    const lista = incPorCargo.get(fila.cargo_id) ?? []
    lista.push(mapIncidencia(fila))
    incPorCargo.set(fila.cargo_id, lista)
  }

  return (resCargos.data ?? []).map((f) => ({
    id: f.id,
    numeroCargo: f.numero_cargo,
    secuencia: f.secuencia,
    personaId: f.persona_id,
    personaNombre: f.persona_nombre,
    personaDni: f.persona_dni ?? '',
    personaArea: f.persona_area ?? '',
    desde: f.desde,
    hasta: f.hasta,
    cantidad: f.cantidad,
    digitos: f.digitos ?? 6,
    prefijo: f.prefijo ?? '',
    desdeFormateado: f.desde_formateado,
    hastaFormateado: f.hasta_formateado,
    observaciones: f.observaciones ?? undefined,
    entregadoPorEmail: f.entregado_por_email ?? undefined,
    estado: f.estado,
    createdAt: f.created_at,
    incidencias: incPorCargo.get(f.id) ?? [],
  }))
}

export async function GET() {
  const supabase = await crearClienteSupabaseServidor()
  if (!supabase) {
    return NextResponse.json({ ok: false, tablaPendiente: false, cargos: [] })
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ ok: false, error: 'No autenticado.' }, { status: 401 })
  }

  try {
    const cargos = await listarCargosSupabase(supabase)
    return NextResponse.json({ ok: true, cargos })
  } catch (e) {
    const err = e as { code?: string; message?: string }
    const msg = err.message ?? 'Error al leer cargos.'
    const tablaPendiente =
      err.code === '42P01' ||
      msg.toLowerCase().includes('correlativo_cargos') ||
      msg.toLowerCase().includes('correlativo_incidencias')
    return NextResponse.json(
      { ok: false, tablaPendiente, error: msg, cargos: [] },
      { status: tablaPendiente ? 200 : 500 }
    )
  }
}

type PostBody =
  | {
      accion: 'crear-cargo'
      personaId?: string | null
      personaNombre: string
      personaDni?: string
      personaArea?: string
      desde: number
      hasta: number
      digitos?: number
      prefijo?: string
      observaciones?: string
    }
  | {
      accion: 'registrar-incidencia'
      cargoId: string
      tipo: 'devolucion' | 'anulada'
      desde: number
      hasta: number
      motivo?: string
    }
  | {
      accion: 'anular-cargo'
      cargoId: string
    }

export async function POST(req: Request) {
  const supabase = await crearClienteSupabaseServidor()
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Supabase no configurado.' }, { status: 503 })
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ ok: false, error: 'No autenticado.' }, { status: 401 })
  }

  let body: PostBody
  try {
    body = (await req.json()) as PostBody
  } catch {
    return NextResponse.json({ ok: false, error: 'JSON inválido.' }, { status: 400 })
  }

  try {
    if (body.accion === 'crear-cargo') {
      const personaNombre = (body.personaNombre ?? '').trim()
      const personaDni = (body.personaDni ?? '').trim()
      const personaArea = (body.personaArea ?? '').trim()
      const desde = Math.floor(Number(body.desde))
      const hasta = Math.floor(Number(body.hasta))
      const digitos = Math.max(1, Math.min(12, Math.floor(Number(body.digitos ?? 6))))
      const prefijo = typeof body.prefijo === 'string' ? body.prefijo : ''

      if (!personaNombre) {
        return NextResponse.json(
          { ok: false, error: 'Debes indicar la persona que recibe el cargo.' },
          { status: 400 }
        )
      }
      if (!Number.isFinite(desde) || !Number.isFinite(hasta) || desde < 1 || hasta < desde) {
        return NextResponse.json(
          { ok: false, error: 'El rango de etiquetas no es válido.' },
          { status: 400 }
        )
      }

      const existentes = await listarCargosSupabase(supabase)
      for (const c of existentes) {
        if (c.estado !== 'activo') continue
        const solape = intersectarRangos([{ desde, hasta }], rangosVigentesCargo(c))
        const s = solape[0]
        if (s) {
          return NextResponse.json(
            {
              ok: false,
              error: `Conflicto: del ${formatearNumeroCorrelativo(s.desde, digitos, prefijo)} al ${formatearNumeroCorrelativo(s.hasta, digitos, prefijo)} ya fue entregado a ${c.personaNombre} (${c.numeroCargo}).`,
            },
            { status: 409 }
          )
        }
      }

      const maxSec = existentes.reduce((m, c) => Math.max(m, c.secuencia || 0), 0)
      const secuencia = maxSec + 1
      const numeroCargo = `CARGO-2026-${String(secuencia).padStart(3, '0')}`
      const cantidad = hasta - desde + 1

      const { data: insertado, error: errIns } = await supabase
        .from('correlativo_cargos')
        .insert({
          numero_cargo: numeroCargo,
          secuencia,
          persona_id: body.personaId || null,
          persona_nombre: personaNombre,
          persona_dni: personaDni,
          persona_area: personaArea,
          desde,
          hasta,
          cantidad,
          digitos,
          prefijo,
          desde_formateado: formatearNumeroCorrelativo(desde, digitos, prefijo),
          hasta_formateado: formatearNumeroCorrelativo(hasta, digitos, prefijo),
          observaciones: body.observaciones?.trim() || null,
          entregado_por_email: user.email ?? null,
          estado: 'activo',
        })
        .select('id')
        .single<{ id: string }>()

      if (errIns) {
        return NextResponse.json({ ok: false, error: errIns.message }, { status: 500 })
      }

      const cargos = await listarCargosSupabase(supabase)
      const cargo = cargos.find((c) => c.id === insertado.id) ?? cargos[0]
      return NextResponse.json({ ok: true, cargo, cargos })
    }

    if (body.accion === 'registrar-incidencia') {
      const desde = Math.floor(Number(body.desde))
      const hasta = Math.floor(Number(body.hasta))
      if (!body.cargoId || (body.tipo !== 'devolucion' && body.tipo !== 'anulada')) {
        return NextResponse.json({ ok: false, error: 'Datos de incidencia inválidos.' }, { status: 400 })
      }
      if (!Number.isFinite(desde) || !Number.isFinite(hasta) || desde < 1 || hasta < desde) {
        return NextResponse.json({ ok: false, error: 'Rango de incidencia inválido.' }, { status: 400 })
      }

      const { data: cargoRow, error: errCargo } = await supabase
        .from('correlativo_cargos')
        .select('id, desde, hasta, estado')
        .eq('id', body.cargoId)
        .maybeSingle<{ id: string; desde: number; hasta: number; estado: string }>()

      if (errCargo || !cargoRow) {
        return NextResponse.json({ ok: false, error: 'Cargo no encontrado.' }, { status: 404 })
      }
      if (cargoRow.estado !== 'activo') {
        return NextResponse.json({ ok: false, error: 'El cargo está anulado.' }, { status: 400 })
      }
      if (desde < cargoRow.desde || hasta > cargoRow.hasta) {
        return NextResponse.json(
          {
            ok: false,
            error: `El rango debe estar dentro del cargo (${cargoRow.desde} al ${cargoRow.hasta}).`,
          },
          { status: 400 }
        )
      }

      const { error: errInc } = await supabase.from('correlativo_incidencias').insert({
        cargo_id: body.cargoId,
        tipo: body.tipo,
        desde,
        hasta,
        cantidad: hasta - desde + 1,
        motivo: body.motivo?.trim() || null,
        registrado_por_email: user.email ?? null,
      })

      if (errInc) {
        return NextResponse.json({ ok: false, error: errInc.message }, { status: 500 })
      }

      const cargos = await listarCargosSupabase(supabase)
      return NextResponse.json({ ok: true, cargos })
    }

    if (body.accion === 'anular-cargo') {
      if (!body.cargoId) {
        return NextResponse.json({ ok: false, error: 'Falta cargoId.' }, { status: 400 })
      }
      const { error: errUpd } = await supabase
        .from('correlativo_cargos')
        .update({ estado: 'anulado' })
        .eq('id', body.cargoId)

      if (errUpd) {
        return NextResponse.json({ ok: false, error: errUpd.message }, { status: 500 })
      }
      const cargos = await listarCargosSupabase(supabase)
      return NextResponse.json({ ok: true, cargos })
    }

    return NextResponse.json({ ok: false, error: 'Acción no válida.' }, { status: 400 })
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 })
  }
}
