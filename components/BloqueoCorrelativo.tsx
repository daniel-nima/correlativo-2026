'use client'

import { useState } from 'react'

type Props = {
  onDesbloqueado: () => void
}

/**
 * Pantalla de bloqueo simple y amigable para proteger el apartado Correlativo 2026.
 * Valida la clave contra /api/correlativo/auth en el servidor.
 */
export default function BloqueoCorrelativo({ onDesbloqueado }: Props) {
  const [clave, setClave] = useState('')
  const [mostrar, setMostrar] = useState(false)
  const [verificando, setVerificando] = useState(false)
  const [error, setError] = useState('')

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!clave.trim()) {
      setError('Escribe la clave para ingresar.')
      return
    }
    setVerificando(true)
    setError('')
    try {
      const res = await fetch('/api/correlativo/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clave: clave.trim() }),
      })
      const data = (await res.json()) as { ok?: boolean; mensaje?: string }
      if (res.ok && data.ok) {
        onDesbloqueado()
      } else {
        setError(data.mensaje || 'Clave incorrecta.')
      }
    } catch {
      setError('No se pudo verificar la clave. Revisa tu conexión.')
    } finally {
      setVerificando(false)
    }
  }

  return (
    <main className="flex flex-1 items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-outline-variant bg-surface-container-lowest p-7 shadow-sm space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>
          <h1 className="text-xl font-extrabold text-primary">Correlativo 2026 protegido</h1>
          <p className="mt-1.5 text-sm text-on-surface-variant">
            Ingresa la clave de Control Patrimonial para imprimir etiquetas correlativas y evitar números repetidos.
          </p>
        </div>

        <form onSubmit={enviar} className="space-y-4">
          <div>
            <label htmlFor="clave-correlativo" className="block text-sm font-bold text-on-surface mb-1.5">
              Clave de acceso
            </label>
            <div className="relative">
              <input
                id="clave-correlativo"
                type={mostrar ? 'text' : 'password'}
                value={clave}
                onChange={(e) => {
                  setClave(e.target.value)
                  if (error) setError('')
                }}
                placeholder="Escribe la clave…"
                autoFocus
                autoComplete="off"
                className="w-full rounded-xl border border-outline-variant bg-surface px-4 py-3 pr-16 text-base font-semibold text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
              <button
                type="button"
                onClick={() => setMostrar((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-bold text-on-surface-variant hover:text-primary"
              >
                {mostrar ? 'Ocultar' : 'Ver'}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800">
              ⚠ {error}
            </div>
          )}

          <button
            type="submit"
            disabled={verificando}
            className="w-full rounded-xl bg-primary py-3.5 text-base font-bold text-on-primary shadow-sm hover:bg-primary-container transition-colors disabled:opacity-50"
          >
            {verificando ? 'Verificando…' : 'Desbloquear Correlativo 2026'}
          </button>
        </form>

        <p className="text-center text-xs text-on-surface-variant">
          El acceso se cierra automáticamente cuando cierras esta pestaña.
        </p>
      </div>
    </main>
  )
}
