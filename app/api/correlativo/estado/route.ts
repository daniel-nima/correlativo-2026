import { NextResponse } from 'next/server'
import {
  CORRELATIVO_BASE_IMPRESO,
  ESTADO_MEMORIA_INICIAL,
  type EstadoMemoriaCorrelativo,
  type RegistroTandaCorrelativo,
} from '@/lib/render/zpl-correlativo'

/**
 * Contador global de Correlativo 2026 respaldado en Upstash Redis REST API.
 *
 * - Compatible tanto con variables de upstash.com (`UPSTASH_REDIS_REST_URL`,
 *   `UPSTASH_REDIS_REST_TOKEN`) como con Vercel KV (`KV_REST_API_URL`,
 *   `KV_REST_API_TOKEN`).
 * - No requiere librerías externas: usa `fetch` nativo de Node/Next.js.
 * - Si aún no están configuradas las variables, responde `{ globalActivo: false }`
 *   para que el cliente funcione con su memoria local sin romperse.
 */

const REDIS_KEY = 'correlativo-2026:uni:estado-v1'

function obtenerCredencialesRedis(): { url: string; token: string } | null {
  const url = (
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '')
  const token = (
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    ''
  ).trim()

  if (!url || !token) return null
  return { url, token }
}

async function leerEstadoRedis(url: string, token: string): Promise<EstadoMemoriaCorrelativo | null> {
  const res = await fetch(`${url}/get/${encodeURIComponent(REDIS_KEY)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  if (!res.ok) {
    throw new Error(`Error al leer Upstash Redis (HTTP ${res.status})`)
  }
  const data = (await res.json()) as { result?: string | null }
  if (!data.result) return null
  try {
    const parsed = JSON.parse(data.result) as Partial<EstadoMemoriaCorrelativo>
    return normalizarEstado(parsed)
  } catch {
    return null
  }
}

async function guardarEstadoRedis(
  url: string,
  token: string,
  estado: EstadoMemoriaCorrelativo
): Promise<void> {
  const res = await fetch(`${url}/set/${encodeURIComponent(REDIS_KEY)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(estado),
    cache: 'no-store',
  })
  if (!res.ok) {
    throw new Error(`Error al guardar en Upstash Redis (HTTP ${res.status})`)
  }
}

function normalizarEstado(parsed?: Partial<EstadoMemoriaCorrelativo> | null): EstadoMemoriaCorrelativo {
  if (!parsed) return ESTADO_MEMORIA_INICIAL
  const ultimo =
    typeof parsed.ultimoImpreso === 'number' && parsed.ultimoImpreso >= 0
      ? Math.max(CORRELATIVO_BASE_IMPRESO, Math.floor(parsed.ultimoImpreso))
      : CORRELATIVO_BASE_IMPRESO
  const historial = Array.isArray(parsed.historial) ? parsed.historial.slice(0, 300) : []
  const base = ESTADO_MEMORIA_INICIAL.historial[0]
  const tieneBase =
    !base ||
    historial.some((r) => r.id === base.id || (r.desde <= 1 && r.hasta >= CORRELATIVO_BASE_IMPRESO))

  return {
    ultimoImpreso: ultimo,
    digitos: typeof parsed.digitos === 'number' ? Math.max(1, Math.min(12, parsed.digitos)) : 6,
    prefijo: typeof parsed.prefijo === 'string' ? parsed.prefijo : '',
    tituloLateral:
      typeof parsed.tituloLateral === 'string' && parsed.tituloLateral.trim() !== ''
        ? parsed.tituloLateral
        : 'INVENTARIO',
    anioLateral: typeof parsed.anioLateral === 'string' ? parsed.anioLateral : '2026',
    historial: tieneBase ? historial : [...historial, base].slice(0, 300),
  }
}

export async function GET() {
  const creds = obtenerCredencialesRedis()
  if (!creds) {
    return NextResponse.json({
      globalActivo: false,
      estado: ESTADO_MEMORIA_INICIAL,
    })
  }
  try {
    const guardado = await leerEstadoRedis(creds.url, creds.token)
    const estado = guardado ?? ESTADO_MEMORIA_INICIAL
    if (!guardado) {
      // Sembrar la base 1..1000 en la primera lectura
      await guardarEstadoRedis(creds.url, creds.token, estado)
    }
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
  const creds = obtenerCredencialesRedis()
  if (!creds) {
    return NextResponse.json({
      globalActivo: false,
      ok: false,
      mensaje: 'Base de datos global (Upstash Redis) aún no configurada en Vercel.',
    })
  }

  try {
    const body = (await request.json()) as PostBody
    const actual = (await leerEstadoRedis(creds.url, creds.token)) ?? ESTADO_MEMORIA_INICIAL
    let siguiente: EstadoMemoriaCorrelativo = actual

    if (body.accion === 'registrar-tanda' && body.registro) {
      const reg = body.registro
      const yaExiste = actual.historial.some((r) => r.id === reg.id)
      const nuevoHistorial = yaExiste ? actual.historial : [reg, ...actual.historial].slice(0, 300)
      const nuevoUltimo =
        body.avanzarContador === false
          ? actual.ultimoImpreso
          : Math.max(actual.ultimoImpreso, Math.floor(reg.hasta || 0))
      siguiente = normalizarEstado({
        ...actual,
        ultimoImpreso: nuevoUltimo,
        digitos: typeof body.digitos === 'number' ? body.digitos : actual.digitos,
        prefijo: typeof body.prefijo === 'string' ? body.prefijo : actual.prefijo,
        tituloLateral: typeof body.tituloLateral === 'string' ? body.tituloLateral : actual.tituloLateral,
        anioLateral: typeof body.anioLateral === 'string' ? body.anioLateral : actual.anioLateral,
        historial: nuevoHistorial,
      })
    } else if (body.accion === 'fijar-ultimo' && typeof body.ultimoImpreso === 'number') {
      siguiente = normalizarEstado({
        ...actual,
        ultimoImpreso: Math.max(0, Math.floor(body.ultimoImpreso)),
      })
    } else if (body.accion === 'restaurar-estado' && body.estado) {
      siguiente = normalizarEstado(body.estado)
    } else {
      return NextResponse.json({ ok: false, mensaje: 'Acción no válida.' }, { status: 400 })
    }

    await guardarEstadoRedis(creds.url, creds.token, siguiente)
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
