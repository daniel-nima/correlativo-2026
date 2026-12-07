import { NextResponse } from 'next/server'
import { obtenerConfigSupabase } from '@/lib/supabase/config'

export const dynamic = 'force-dynamic'

/**
 * Endpoint ligero ejecutado por Vercel Cron (lunes y jueves) para mantener
 * activo el proyecto gratuito de Supabase y evitar que se pause tras 7 días
 * de inactividad. No expone datos de las tablas (solo ping de salud).
 */
export async function GET() {
  const cfg = obtenerConfigSupabase()
  if (!cfg) {
    return NextResponse.json({
      ok: false,
      mensaje: 'Supabase no configurado en variables de entorno.',
    })
  }

  const base = cfg.url.replace(/\/+$/, '')
  const headers = {
    apikey: cfg.anonKey,
    Authorization: `Bearer ${cfg.anonKey}`,
  }

  try {
    // 1. Ping a Auth (GoTrue) y 2. Ping a PostgREST (esquema/conexión Postgres)
    const [resAuth, resRest] = await Promise.all([
      fetch(`${base}/auth/v1/health`, { headers, cache: 'no-store' }),
      fetch(`${base}/rest/v1/`, { headers, cache: 'no-store' }),
    ])

    return NextResponse.json({
      ok: resAuth.ok || resRest.ok,
      timestamp: new Date().toISOString(),
      authStatus: resAuth.status,
      restStatus: resRest.status,
    })
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        timestamp: new Date().toISOString(),
        error: (e as Error).message,
      },
      { status: 502 }
    )
  }
}
