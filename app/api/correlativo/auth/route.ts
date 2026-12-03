import { NextResponse } from 'next/server'
import crypto from 'crypto'

/**
 * Validación de clave en servidor para el apartado Correlativo 2026.
 *
 * - Si está definida la variable de entorno `CORRELATIVO_CLAVE` en Vercel (o .env.local),
 *   se usa esa clave.
 * - Si aún no se configuró en Vercel, usa la clave inicial por defecto `UNI2026`.
 * - Nunca expone la clave real al navegador.
 */

const CLAVE_POR_DEFECTO = 'UNI2026'

function compararSeguro(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

export async function GET() {
  const personalizada = Boolean(process.env.CORRELATIVO_CLAVE?.trim())
  return NextResponse.json({
    protegido: true,
    personalizada,
  })
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { clave?: unknown }
    const ingresada = typeof body.clave === 'string' ? body.clave.trim() : ''
    if (!ingresada) {
      return NextResponse.json(
        { ok: false, mensaje: 'Ingresa la clave para continuar.' },
        { status: 400 }
      )
    }

    const claveEsperada = process.env.CORRELATIVO_CLAVE?.trim() || CLAVE_POR_DEFECTO
    const valida = compararSeguro(ingresada, claveEsperada)

    if (!valida) {
      return NextResponse.json(
        { ok: false, mensaje: 'Clave incorrecta. Intenta nuevamente.' },
        { status: 401 }
      )
    }

    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json(
      { ok: false, mensaje: 'No se pudo verificar la clave.' },
      { status: 400 }
    )
  }
}
