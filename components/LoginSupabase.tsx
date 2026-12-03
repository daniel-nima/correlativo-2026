'use client'

import { useState, type FormEvent } from 'react'
import { crearClienteSupabaseBrowser } from '@/lib/supabase/client'
import { DOMINIO_USUARIO_DEFECTO, normalizarEmailUsuario } from '@/lib/supabase/config'

type Props = {
  onLoginExitoso: (email: string) => void
}

function traducirErrorAuth(mensaje: string): string {
  const m = mensaje.toLowerCase()
  if (m.includes('invalid login credentials')) {
    return 'Usuario o contraseña incorrectos.'
  }
  if (m.includes('email not confirmed')) {
    return 'Tu cuenta aún no está confirmada. Actívala en el panel de Supabase.'
  }
  if (m.includes('too many requests')) {
    return 'Demasiados intentos. Espera un momento antes de volver a intentar.'
  }
  return mensaje || 'No se pudo iniciar sesión. Intenta nuevamente.'
}

export default function LoginSupabase({ onLoginExitoso }: Props) {
  const supabase = crearClienteSupabaseBrowser()
  const [usuario, setUsuario] = useState('')
  const [password, setPassword] = useState('')
  const [mostrarClave, setMostrarClave] = useState(false)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const tieneArroba = usuario.includes('@')

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!supabase) return
    const emailFinal = normalizarEmailUsuario(usuario)
    if (!emailFinal) return

    setError(null)
    setCargando(true)
    try {
      const { data, error: err } = await supabase.auth.signInWithPassword({
        email: emailFinal,
        password,
      })
      if (err) {
        setError(traducirErrorAuth(err.message))
        return
      }
      if (data.user?.email) {
        onLoginExitoso(data.user.email)
      }
    } catch {
      setError('Error de conexión con Supabase. Verifica tu red.')
    } finally {
      setCargando(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-outline-variant bg-surface-container-lowest p-7 shadow-sm">
        <div className="flex flex-col items-center text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-uni.png" alt="Escudo UNI" className="h-16 w-16 object-contain" />
          <h1 className="mt-4 text-xl font-extrabold text-primary">
            Correlativo Inventario 2026 — UNI
          </h1>
          <p className="mt-1 text-xs text-on-surface-variant">
            Oficina de Control Patrimonial · Acceso restringido
          </p>
        </div>

        {!supabase ? (
          <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-2">
            <p className="font-bold">Falta configurar Supabase en el entorno</p>
            <p>
              Agrega <code className="font-mono font-semibold">NEXT_PUBLIC_SUPABASE_URL</code> y{' '}
              <code className="font-mono font-semibold">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> en{' '}
              <code className="font-mono">.env.local</code> (local) o en Vercel Environment
              Variables, y reinicia el servidor.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="login-usuario"
                className="block text-xs font-semibold text-on-surface-variant mb-1.5"
              >
                Usuario autorizado
              </label>
              <div className="relative">
                <input
                  id="login-usuario"
                  type="text"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={usuario}
                  onChange={(e) => setUsuario(e.target.value)}
                  placeholder="SuperAdmin"
                  disabled={cargando}
                  className={`w-full rounded-xl border border-outline-variant bg-surface px-3.5 py-2.5 text-sm text-on-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60 ${
                    tieneArroba ? '' : 'pr-20'
                  }`}
                />
                {!tieneArroba && (
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-on-surface-variant/70">
                    {DOMINIO_USUARIO_DEFECTO}
                  </span>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-on-surface-variant mb-1.5"
              >
                Contraseña
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={mostrarClave ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  disabled={cargando}
                  className="w-full rounded-xl border border-outline-variant bg-surface px-3.5 py-2.5 pr-16 text-sm text-on-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setMostrarClave((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-xs font-semibold text-on-surface-variant hover:bg-surface-container"
                >
                  {mostrarClave ? 'Ocultar' : 'Ver'}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={cargando}
              className="w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 transition"
            >
              {cargando ? 'Verificando acceso…' : 'Iniciar sesión'}
            </button>

            <p className="text-center text-[11px] text-on-surface-variant">
              Solo escribe tu nombre de usuario (no necesitas agregar{' '}
              <span className="font-mono">{DOMINIO_USUARIO_DEFECTO}</span>).
            </p>
          </form>
        )}
      </div>
    </div>
  )
}
