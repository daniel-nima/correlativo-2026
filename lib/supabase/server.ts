import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import type { SupabaseClient } from '@supabase/supabase-js'
import { obtenerConfigSupabase } from './config'

export async function crearClienteSupabaseServidor(): Promise<SupabaseClient | null> {
  const cfg = obtenerConfigSupabase()
  if (!cfg) return null

  const cookieStore = await cookies()

  return createServerClient(cfg.url, cfg.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options)
          })
        } catch {
          // En Server Components de solo lectura el middleware refresca la sesión.
        }
      },
    },
  })
}
