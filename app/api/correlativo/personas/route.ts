import { NextResponse } from 'next/server'
import { crearClienteSupabaseServidor } from '@/lib/supabase/server'
import type { PersonaCorrelativo } from '@/lib/correlativo/rangos'

type FilaPersonaDb = {
  id: string
  nombre_completo: string
  dni: string
  area_facultad: string
  activo: boolean
  created_at: string
}

function mapPersona(f: FilaPersonaDb): PersonaCorrelativo {
  return {
    id: f.id,
    nombreCompleto: f.nombre_completo,
    dni: f.dni ?? '',
    areaFacultad: f.area_facultad ?? '',
    activo: f.activo ?? true,
    createdAt: f.created_at,
  }
}

export async function GET() {
  const supabase = await crearClienteSupabaseServidor()
  if (!supabase) {
    return NextResponse.json({ ok: false, tablaPendiente: false, personas: [] })
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ ok: false, error: 'No autenticado.' }, { status: 401 })
  }

  const { data, error } = await supabase
    .from('correlativo_personas')
    .select('id, nombre_completo, dni, area_facultad, activo, created_at')
    .eq('activo', true)
    .order('nombre_completo', { ascending: true })
    .returns<FilaPersonaDb[]>()

  if (error) {
    const tablaPendiente =
      error.code === '42P01' || error.message.toLowerCase().includes('correlativo_personas')
    return NextResponse.json(
      { ok: false, tablaPendiente, error: error.message, personas: [] },
      { status: tablaPendiente ? 200 : 500 }
    )
  }

  return NextResponse.json({
    ok: true,
    personas: (data ?? []).map(mapPersona),
  })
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

  let body: { nombreCompleto?: string; dni?: string; areaFacultad?: string }
  try {
    body = (await req.json()) as { nombreCompleto?: string; dni?: string; areaFacultad?: string }
  } catch {
    return NextResponse.json({ ok: false, error: 'JSON inválido.' }, { status: 400 })
  }

  const nombreCompleto = (body.nombreCompleto ?? '').trim()
  const dni = (body.dni ?? '').trim()
  const areaFacultad = (body.areaFacultad ?? '').trim()

  if (!nombreCompleto) {
    return NextResponse.json(
      { ok: false, error: 'El nombre completo es obligatorio.' },
      { status: 400 }
    )
  }

  const { data, error } = await supabase
    .from('correlativo_personas')
    .insert({
      nombre_completo: nombreCompleto,
      dni,
      area_facultad: areaFacultad,
      activo: true,
    })
    .select('id, nombre_completo, dni, area_facultad, activo, created_at')
    .single<FilaPersonaDb>()

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  }

  return NextResponse.json({
    ok: true,
    persona: mapPersona(data),
  })
}
