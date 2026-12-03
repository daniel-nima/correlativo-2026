export const DOMINIO_USUARIO_DEFECTO = '@uni.pe'

export function normalizarEmailUsuario(entrada: string): string {
  const limpio = entrada.trim()
  if (!limpio) return ''
  return limpio.includes('@') ? limpio : `${limpio}${DOMINIO_USUARIO_DEFECTO}`
}

export function formatearUsuarioCorto(email?: string | null): string {
  if (!email) return '—'
  return email.replace(/@uni\.pe$/i, '')
}

export function obtenerConfigSupabase(): { url: string; anonKey: string } | null {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim()
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '').trim()
  if (!url || !anonKey) return null
  return { url, anonKey }
}

export function supabaseConfigurado(): boolean {
  return obtenerConfigSupabase() !== null
}
