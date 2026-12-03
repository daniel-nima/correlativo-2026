import { createBrowserClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'
import { obtenerConfigSupabase } from './config'

let clienteSingleton: SupabaseClient | null = null

export function crearClienteSupabaseBrowser(): SupabaseClient | null {
  const cfg = obtenerConfigSupabase()
  if (!cfg) return null
  if (!clienteSingleton) {
    clienteSingleton = createBrowserClient(cfg.url, cfg.anonKey)
  }
  return clienteSingleton
}
