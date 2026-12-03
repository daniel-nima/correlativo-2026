import { NextResponse } from 'next/server'
import { crearClienteSupabaseServidor } from '@/lib/supabase/server'

/**
 * Proxy seguro hacia Zebra Data Services — SendFileToPrinter API.
 *
 * Mantiene `ZEBRA_API_KEY` y `ZEBRA_TENANT` exclusivamente en el servidor
 * (nunca salen al navegador) y permite imprimir directo en la Zebra ZT411
 * desde cualquier PC sin Zebra Browser Print ni certificados locales.
 */

const DEFAULT_BASE = 'https://api.zebra.com/v2/devices/printers'

function leerConfigCloud() {
  const apiKey = (process.env.ZEBRA_API_KEY ?? '').trim()
  const tenant = (process.env.ZEBRA_TENANT ?? '').trim()
  const sn = (process.env.ZEBRA_ZT411_SN ?? '').trim()
  const base = (process.env.ZEBRA_API_BASE ?? DEFAULT_BASE).trim().replace(/\/+$/, '')
  return { apiKey, tenant, sn, base }
}

/** Informa al cliente si Zebra Cloud está listo (sin exponer secretos). */
export async function GET() {
  const { apiKey, tenant, sn } = leerConfigCloud()
  const faltan: string[] = []
  if (!apiKey) faltan.push('ZEBRA_API_KEY')
  if (!tenant) faltan.push('ZEBRA_TENANT')
  if (!sn) faltan.push('ZEBRA_ZT411_SN')

  return NextResponse.json({
    configurado: faltan.length === 0,
    sn: sn || null,
    faltan,
  })
}

/** Envía un lote ZPL crudo a la Zebra ZT411 vía Zebra SendFileToPrinter API. */
export async function POST(req: Request) {
  const supabase = await crearClienteSupabaseServidor()
  if (supabase) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json(
        { ok: false, error: 'Sesión requerida. Inicia sesión para enviar trabajos a la impresora.' },
        { status: 401 }
      )
    }
  }

  const { apiKey, tenant, sn: defaultSn, base } = leerConfigCloud()
  if (!apiKey || !tenant) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'Faltan variables de entorno ZEBRA_API_KEY o ZEBRA_TENANT en el servidor (.env.local / Vercel).',
      },
      { status: 503 }
    )
  }

  let body: { zpl?: string; sn?: string }
  try {
    body = (await req.json()) as { zpl?: string; sn?: string }
  } catch {
    return NextResponse.json({ ok: false, error: 'Solicitud JSON inválida.' }, { status: 400 })
  }

  const zpl = typeof body.zpl === 'string' ? body.zpl : ''
  const sn = (typeof body.sn === 'string' && body.sn.trim() ? body.sn.trim() : defaultSn).trim()

  if (!zpl.trim()) {
    return NextResponse.json({ ok: false, error: 'El contenido ZPL está vacío.' }, { status: 400 })
  }
  if (!sn) {
    return NextResponse.json(
      { ok: false, error: 'Falta el número de serie (ZEBRA_ZT411_SN) de la impresora.' },
      { status: 400 }
    )
  }

  // Límite oficial de SendFileToPrinter: 10 MB por archivo
  const bytes = Buffer.byteLength(zpl, 'utf8')
  if (bytes > 10 * 1024 * 1024) {
    return NextResponse.json(
      { ok: false, error: 'El lote ZPL supera el límite de 10 MB de Zebra Cloud.' },
      { status: 413 }
    )
  }

  const form = new FormData()
  form.append('sn', sn)
  form.append('zpl_file', new Blob([zpl], { type: 'text/plain' }), 'etiquetas.zpl')

  try {
    const res = await fetch(`${base}/send`, {
      method: 'POST',
      headers: {
        apikey: apiKey,
        tenant,
      },
      body: form,
    })

    const texto = await res.text()
    if (!res.ok) {
      let detalle = texto
      try {
        const j = JSON.parse(texto) as { message?: string; error?: string; fault?: { faultstring?: string } }
        detalle = j.message || j.error || j.fault?.faultstring || texto
      } catch {
        // texto plano
      }
      return NextResponse.json(
        {
          ok: false,
          status: res.status,
          error: `Zebra Cloud rechazó el envío (${res.status}): ${detalle}`,
        },
        { status: res.status >= 400 && res.status < 600 ? res.status : 502 }
      )
    }

    return NextResponse.json({
      ok: true,
      sn,
      bytes,
      respuesta: texto || 'Enviado',
    })
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error: `No se pudo contactar a api.zebra.com: ${(e as Error).message}`,
      },
      { status: 502 }
    )
  }
}
