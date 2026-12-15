import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { crearClienteSupabaseServidor } from '@/lib/supabase/server'
import { leerTodasLasFilas } from '@/lib/supabase/leer-todo'
import {
  CORRELATIVO_BASE_IMPRESO,
  ESTADO_MEMORIA_INICIAL,
  type EstadoMemoriaCorrelativo,
  type RegistroTandaCorrelativo,
} from '@/lib/render/zpl-correlativo'

/**
 * Contador global e historial compartido de Correlativo 2026 respaldado en
 * Supabase Postgres (`correlativo_estado` + `correlativo_historial`).
 *
 * - Requiere sesión autenticada de Supabase Auth (verificada vía cookies SSR).
 * - Sella automáticamente `usuario_email` en cada tanda impresa usando el usuario
 *   autenticado en el servidor.
 * - Si Supabase aún no está configurado en variables de entorno, responde
 *   `{ globalActivo: false }` para que el cliente no se rompa.
 */

type FilaEstadoDb = {
  id: number
  ultimo_impreso: number
  digitos: number
  prefijo: string
  titulo_lateral: string
  anio_lateral: string
  updated_at?: string
  updated_by?: string | null
}

type FilaHistorialDb = {
  id: string
  fecha_iso: string
  desde: number
  hasta: number
  cantidad: number
  digitos: number
  prefijo: string
  desde_formateado: string
  hasta_formateado: string
  titulo_lateral: string
  anio_lateral: string
  impresora: string
  usuario_email?: string | null
  nota?: string | null
}

function filaARegistro(f: FilaHistorialDb): RegistroTandaCorrelativo {
  return {
    id: f.id,
    fechaIso: f.fecha_iso,
    desde: f.desde,
    hasta: f.hasta,
    cantidad: f.cantidad,
    digitos: f.digitos,
    prefijo: f.prefijo ?? '',
    DesdeFormateado: f.desde_formateado,
    HastaFormateado: f.hasta_formateado,
    tituloLateral: f.titulo_lateral || 'INVENTARIO',
    anioLateral: f.anio_lateral || '2026',
    impresora: f.impresora,
    usuarioEmail: f.usuario_email ?? undefined,
    nota: f.nota ?? undefined,
  }
}

function registroAFila(r: RegistroTandaCorrelativo, usuarioEmail?: string | null): FilaHistorialDb {
  return {
    id: r.id,
    fecha_iso: r.fechaIso || new Date().toISOString(),
    desde: Math.floor(r.desde),
    hasta: Math.floor(r.hasta),
    cantidad: Math.floor(r.cantidad),
    digitos: Math.max(1, Math.min(12, Math.floor(r.digitos || 6))),
    prefijo: typeof r.prefijo === 'string' ? r.prefijo : '',
    desde_formateado: r.DesdeFormateado,
    hasta_formateado: r.HastaFormateado,
    titulo_lateral: r.tituloLateral || 'INVENTARIO',
    anio_lateral: r.anioLateral || '2026',
    impresora: r.impresora || 'Zebra ZT411',
    usuario_email: usuarioEmail ?? r.usuarioEmail ?? null,
    nota: r.nota ?? null,
  }
}

async function leerEstadoSupabase(supabase: SupabaseClient): Promise<EstadoMemoriaCorrelativo> {
  const [resEstado, resHistorial] = await Promise.all([
    supabase
      .from('correlativo_estado')
      .select('id, ultimo_impreso, digitos, prefijo, titulo_lateral, anio_lateral, updated_at, updated_by')
      .eq('id', 1)
      .maybeSingle<FilaEstadoDb>(),
    leerTodasLasFilas<FilaHistorialDb>((d, h) =>
      supabase
        .from('correlativo_historial')
        .select(
          'id, fecha_iso, desde, hasta, cantidad, digitos, prefijo, desde_formateado, hasta_formateado, titulo_lateral, anio_lateral, impresora, usuario_email, nota'
        )
        .order('fecha_iso', { ascending: false })
        .order('id', { ascending: true })
        .range(d, h)
        .returns<FilaHistorialDb[]>()
    ),
  ])

  if (resEstado.error) {
    throw new Error(`Error al leer correlativo_estado en Supabase: ${resEstado.error.message}`)
  }
  if (resHistorial.error) {
    throw new Error(`Error al leer correlativo_historial en Supabase: ${resHistorial.error.message}`)
  }

  let filaEstado = resEstado.data
  if (!filaEstado) {
    const inicial: FilaEstadoDb = {
      id: 1,
      ultimo_impreso: CORRELATIVO_BASE_IMPRESO,
      digitos: ESTADO_MEMORIA_INICIAL.digitos,
      prefijo: ESTADO_MEMORIA_INICIAL.prefijo,
      titulo_lateral: ESTADO_MEMORIA_INICIAL.tituloLateral,
      anio_lateral: ESTADO_MEMORIA_INICIAL.anioLateral,
      updated_by: 'sistema',
    }
    const { data: insertado, error: errIns } = await supabase
      .from('correlativo_estado')
      .upsert(inicial, { onConflict: 'id' })
      .select()
      .single<FilaEstadoDb>()
    if (errIns) {
      throw new Error(`Error al inicializar correlativo_estado: ${errIns.message}`)
    }
    filaEstado = insertado
  }

  let historial = (resHistorial.data ?? []).map(filaARegistro)
  const base = ESTADO_MEMORIA_INICIAL.historial[0]
  const tieneBase =
    !base ||
    historial.some((r) => r.id === base.id || (r.desde <= 1 && r.hasta >= CORRELATIVO_BASE_IMPRESO))

  if (!tieneBase && base) {
    await supabase
      .from('correlativo_historial')
      .upsert(registroAFila(base, 'sistema'), { onConflict: 'id' })
    historial = [...historial, { ...base, usuarioEmail: 'sistema' }]
  }

  return {
    ultimoImpreso: Math.max(CORRELATIVO_BASE_IMPRESO, Math.floor(filaEstado.ultimo_impreso ?? CORRELATIVO_BASE_IMPRESO)),
    digitos: Math.max(1, Math.min(12, filaEstado.digitos ?? 6)),
    prefijo: filaEstado.prefijo ?? '',
    tituloLateral: filaEstado.titulo_lateral?.trim() ? filaEstado.titulo_lateral : 'INVENTARIO',
    anioLateral: filaEstado.anio_lateral ?? '2026',
    historial,
  }
}

export async function GET() {
  const supabase = await crearClienteSupabaseServidor()
  if (!supabase) {
    return NextResponse.json({
      globalActivo: false,
      estado: ESTADO_MEMORIA_INICIAL,
    })
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json(
      {
        globalActivo: true,
        error: 'No autenticado. Inicia sesión para consultar el contador global.',
      },
      { status: 401 }
    )
  }

  try {
    const estado = await leerEstadoSupabase(supabase)
    return NextResponse.json({
      globalActivo: true,
      estado,
    })
  } catch (e) {
    return NextResponse.json(
      {
        globalActivo: false,
        error: (e as Error).message,
        estado: ESTADO_MEMORIA_INICIAL,
      },
      { status: 502 }
    )
  }
}

type PostBody =
  | {
      accion: 'registrar-tanda'
      registro: RegistroTandaCorrelativo
      avanzarContador?: boolean
      digitos?: number
      prefijo?: string
      tituloLateral?: string
      anioLateral?: string
    }
  | {
      accion: 'fijar-ultimo'
      ultimoImpreso: number
    }
  | {
      accion: 'restaurar-estado'
      estado: EstadoMemoriaCorrelativo
    }

export async function POST(request: Request) {
  const supabase = await crearClienteSupabaseServidor()
  if (!supabase) {
    return NextResponse.json({
      globalActivo: false,
      ok: false,
      mensaje: 'Supabase aún no está configurado en .env.local o Vercel.',
    })
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json(
      {
        globalActivo: true,
        ok: false,
        mensaje: 'No autenticado. Inicia sesión para actualizar el contador global.',
      },
      { status: 401 }
    )
  }

  try {
    const body = (await request.json()) as PostBody
    const actual = await leerEstadoSupabase(supabase)
    const emailUsuario = user.email ?? null

    if (body.accion === 'registrar-tanda' && body.registro) {
      const reg = body.registro
      const nuevoUltimo =
        body.avanzarContador === false
          ? actual.ultimoImpreso
          : Math.max(actual.ultimoImpreso, Math.floor(reg.hasta || 0))

      const filaHist = registroAFila(reg, emailUsuario)
      const { error: errHist } = await supabase
        .from('correlativo_historial')
        .upsert(filaHist, { onConflict: 'id' })
      if (errHist) {
        throw new Error(`Error al guardar tanda en historial: ${errHist.message}`)
      }

      const { error: errEst } = await supabase.from('correlativo_estado').upsert(
        {
          id: 1,
          ultimo_impreso: Math.max(CORRELATIVO_BASE_IMPRESO, nuevoUltimo),
          digitos: typeof body.digitos === 'number' ? Math.max(1, Math.min(12, body.digitos)) : actual.digitos,
          prefijo: typeof body.prefijo === 'string' ? body.prefijo : actual.prefijo,
          titulo_lateral:
            typeof body.tituloLateral === 'string' && body.tituloLateral.trim() !== ''
              ? body.tituloLateral
              : actual.tituloLateral,
          anio_lateral: typeof body.anioLateral === 'string' ? body.anioLateral : actual.anioLateral,
          updated_at: new Date().toISOString(),
          updated_by: emailUsuario,
        },
        { onConflict: 'id' }
      )
      if (errEst) {
        throw new Error(`Error al actualizar correlativo_estado: ${errEst.message}`)
      }
    } else if (body.accion === 'fijar-ultimo' && typeof body.ultimoImpreso === 'number') {
      const nuevoUltimo = Math.max(CORRELATIVO_BASE_IMPRESO, Math.floor(body.ultimoImpreso))
      const { error: errEst } = await supabase.from('correlativo_estado').upsert(
        {
          id: 1,
          ultimo_impreso: nuevoUltimo,
          digitos: actual.digitos,
          prefijo: actual.prefijo,
          titulo_lateral: actual.tituloLateral,
          anio_lateral: actual.anioLateral,
          updated_at: new Date().toISOString(),
          updated_by: emailUsuario,
        },
        { onConflict: 'id' }
      )
      if (errEst) {
        throw new Error(`Error al fijar último correlativo: ${errEst.message}`)
      }
    } else if (body.accion === 'restaurar-estado' && body.estado) {
      const est = body.estado
      const { error: errEst } = await supabase.from('correlativo_estado').upsert(
        {
          id: 1,
          ultimo_impreso: Math.max(CORRELATIVO_BASE_IMPRESO, Math.floor(est.ultimoImpreso || CORRELATIVO_BASE_IMPRESO)),
          digitos: typeof est.digitos === 'number' ? Math.max(1, Math.min(12, est.digitos)) : 6,
          prefijo: typeof est.prefijo === 'string' ? est.prefijo : '',
          titulo_lateral:
            typeof est.tituloLateral === 'string' && est.tituloLateral.trim() !== ''
              ? est.tituloLateral
              : 'INVENTARIO',
          anio_lateral: typeof est.anioLateral === 'string' ? est.anioLateral : '2026',
          updated_at: new Date().toISOString(),
          updated_by: emailUsuario,
        },
        { onConflict: 'id' }
      )
      if (errEst) {
        throw new Error(`Error al restaurar correlativo_estado: ${errEst.message}`)
      }

      if (Array.isArray(est.historial) && est.historial.length > 0) {
        const filas = est.historial.map((r) => registroAFila(r, r.usuarioEmail ?? emailUsuario))
        const { error: errHist } = await supabase
          .from('correlativo_historial')
          .upsert(filas, { onConflict: 'id' })
        if (errHist) {
          throw new Error(`Error al restaurar historial: ${errHist.message}`)
        }
      }
    } else {
      return NextResponse.json({ ok: false, mensaje: 'Acción no válida.' }, { status: 400 })
    }

    const siguiente = await leerEstadoSupabase(supabase)
    return NextResponse.json({
      globalActivo: true,
      ok: true,
      estado: siguiente,
    })
  } catch (e) {
    return NextResponse.json(
      { ok: false, globalActivo: true, mensaje: (e as Error).message },
      { status: 500 }
    )
  }
}
