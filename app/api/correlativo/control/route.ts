import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { crearClienteSupabaseServidor } from '@/lib/supabase/server'
import type { CruceGuardado, IngresoGuardado } from '@/lib/correlativo/cruce'

type FilaCruceDb = {
  id: string
  fecha_cruce: string
  nombre_archivo: string
  formato: string
  total_registros: number
  validos: number
  sin_cargo: number
  no_impresas: number
  anuladas: number
  duplicadas: number
  subido_por_email: string | null
  created_at: string
}

type FilaIngresoDb = {
  numero: number
  codigo_formateado: string
  cruce_id: string | null
  fecha_ingreso: string
  estado: 'valido' | 'impresa_sin_cargo' | 'no_impresa' | 'anulada'
  cargo_numero: string | null
  persona_nombre: string | null
  created_at: string
}

async function leerControlSupabase(supabase: SupabaseClient): Promise<{
  cruces: CruceGuardado[]
  ingresos: IngresoGuardado[]
}> {
  const resCruces = await supabase
    .from('correlativo_cruces')
    .select(
      'id, fecha_cruce, nombre_archivo, formato, total_registros, validos, sin_cargo, no_impresas, anuladas, duplicadas, subido_por_email, created_at'
    )
    .order('fecha_cruce', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(100)
    .returns<FilaCruceDb[]>()

  if (resCruces.error) throw resCruces.error

  // Leer ingresos paginados en bloques de 1000 para soportar inventarios grandes
  const ingresos: IngresoGuardado[] = []
  const TAM_BLOQUE = 1000
  for (let offset = 0; offset < 50000; offset += TAM_BLOQUE) {
    const resIng = await supabase
      .from('correlativo_ingresos')
      .select(
        'numero, codigo_formateado, cruce_id, fecha_ingreso, estado, cargo_numero, persona_nombre, created_at'
      )
      .order('numero', { ascending: true })
      .range(offset, offset + TAM_BLOQUE - 1)
      .returns<FilaIngresoDb[]>()

    if (resIng.error) throw resIng.error
    const filas = resIng.data ?? []
    for (const f of filas) {
      ingresos.push({
        numero: f.numero,
        codigoFormateado: f.codigo_formateado,
        cruceId: f.cruce_id,
        fechaIngreso: f.fecha_ingreso,
        estado: f.estado,
        cargoNumero: f.cargo_numero,
        personaNombre: f.persona_nombre,
        createdAt: f.created_at,
      })
    }
    if (filas.length < TAM_BLOQUE) break
  }

  const cruces: CruceGuardado[] = (resCruces.data ?? []).map((f) => ({
    id: f.id,
    fechaCruce: f.fecha_cruce,
    nombreArchivo: f.nombre_archivo,
    formato: f.formato,
    totalRegistros: f.total_registros,
    validos: f.validos,
    sinCargo: f.sin_cargo,
    noImpresas: f.no_impresas,
    anuladas: f.anuladas,
    duplicadas: f.duplicadas,
    subidoPorEmail: f.subido_por_email ?? undefined,
    createdAt: f.created_at,
  }))

  return { cruces, ingresos }
}

export async function GET() {
  const supabase = await crearClienteSupabaseServidor()
  if (!supabase) {
    return NextResponse.json({ ok: false, tablaPendiente: false, cruces: [], ingresos: [] })
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ ok: false, error: 'No autenticado.' }, { status: 401 })
  }

  try {
    const data = await leerControlSupabase(supabase)
    return NextResponse.json({ ok: true, ...data })
  } catch (e) {
    const err = e as { code?: string; message?: string }
    const msg = err.message ?? 'Error al leer control.'
    const tablaPendiente =
      err.code === '42P01' ||
      msg.toLowerCase().includes('correlativo_cruces') ||
      msg.toLowerCase().includes('correlativo_ingresos')
    return NextResponse.json(
      { ok: false, tablaPendiente, error: msg, cruces: [], ingresos: [] },
      { status: tablaPendiente ? 200 : 500 }
    )
  }
}

type PostBody =
  | {
      accion: 'guardar-cruce'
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
    }
  | {
      accion: 'eliminar-cruce'
      cruceId: string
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
    if (body.accion === 'guardar-cruce') {
      const fecha = (body.fechaCruce || '').trim() || new Date().toISOString().slice(0, 10)
      const { data: cruceIns, error: errCruce } = await supabase
        .from('correlativo_cruces')
        .insert({
          fecha_cruce: fecha,
          nombre_archivo: (body.nombreArchivo || 'Archivo').slice(0, 200),
          formato: (body.formato || 'csv').slice(0, 20),
          total_registros: body.totales.total,
          validos: body.totales.validos,
          sin_cargo: body.totales.sinCargo,
          no_impresas: body.totales.noImpresas,
          anuladas: body.totales.anuladas,
          duplicadas: body.totales.duplicadas,
          subido_por_email: user.email ?? null,
        })
        .select('id')
        .single<{ id: string }>()

      if (errCruce) {
        return NextResponse.json({ ok: false, error: errCruce.message }, { status: 500 })
      }

      // Insertar ingresos únicos en bloques de 500
      const nuevos = Array.isArray(body.ingresosNuevos) ? body.ingresosNuevos : []
      const CHUNK = 500
      for (let i = 0; i < nuevos.length; i += CHUNK) {
        const lote = nuevos.slice(i, i + CHUNK).map((item) => ({
          numero: Math.floor(item.numero),
          codigo_formateado: item.codigoFormateado,
          cruce_id: cruceIns.id,
          fecha_ingreso: fecha,
          estado: item.estado,
          cargo_numero: item.cargoNumero ?? null,
          persona_nombre: item.personaNombre ?? null,
        }))
        const { error: errIng } = await supabase
          .from('correlativo_ingresos')
          .upsert(lote, { onConflict: 'numero', ignoreDuplicates: true })
        if (errIng) {
          return NextResponse.json({ ok: false, error: errIng.message }, { status: 500 })
        }
      }

      const data = await leerControlSupabase(supabase)
      return NextResponse.json({ ok: true, cruceId: cruceIns.id, ...data })
    }

    if (body.accion === 'eliminar-cruce') {
      if (!body.cruceId) {
        return NextResponse.json({ ok: false, error: 'Falta cruceId.' }, { status: 400 })
      }
      const { error: errDel } = await supabase
        .from('correlativo_cruces')
        .delete()
        .eq('id', body.cruceId)
      if (errDel) {
        return NextResponse.json({ ok: false, error: errDel.message }, { status: 500 })
      }
      const data = await leerControlSupabase(supabase)
      return NextResponse.json({ ok: true, ...data })
    }

    return NextResponse.json({ ok: false, error: 'Acción no válida.' }, { status: 400 })
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 })
  }
}
