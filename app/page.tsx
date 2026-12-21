'use client'

import { useEffect, useState } from 'react'
import { PERFIL_ZPL_DEFECTO, type PerfilZpl } from '@/lib/config/perfiles'
import { ZebraProvider, useZebraCtx } from '@/lib/contexts/ZebraContext'
import { crearClienteSupabaseBrowser } from '@/lib/supabase/client'
import { formatearUsuarioCorto } from '@/lib/supabase/config'
import ApartadoCorrelativo from '@/components/ApartadoCorrelativo'
import LoginSupabase from '@/components/LoginSupabase'

function CabeceraCorrelativo({
  usuarioEmail,
  onCerrarSesion,
  cerrandoSesion,
}: {
  usuarioEmail: string
  onCerrarSesion: () => void
  cerrandoSesion: boolean
}) {
  const { zebraInfo } = useZebraCtx()
  const { estado, nombreImpresora } = zebraInfo

  const nombreAmigable =
    !nombreImpresora || nombreImpresora.toLowerCase().includes('cloud') || nombreImpresora.toLowerCase().includes('zt411')
      ? 'Impresora de oficina lista (ZT411)'
      : `Impresora lista (${nombreImpresora})`

  const pill =
    estado === 'conectada'
      ? { dot: 'bg-emerald-500', cls: 'border-emerald-200 bg-emerald-50 text-emerald-900', text: nombreAmigable }
      : estado === 'mirando'
        ? { dot: 'bg-amber-400 animate-pulse', cls: 'border-amber-200 bg-amber-50 text-amber-900', text: 'Buscando impresora…' }
        : { dot: 'bg-red-500', cls: 'border-red-200 bg-red-50 text-red-900', text: 'Impresora no conectada' }

  return (
    <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between gap-3 border-b border-outline-variant bg-surface-container-lowest px-4 sm:px-8">
      <div className="flex items-center gap-3 min-w-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-uni.png" alt="Escudo UNI" className="h-10 w-10 object-contain shrink-0" />
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-extrabold text-primary leading-tight truncate">
            Correlativo Inventario 2026 — UNI
          </h1>
          <p className="text-xs text-on-surface-variant truncate">
            Oficina de Control Patrimonial · Sistema independiente
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <div
          className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${pill.cls}`}
          title={nombreImpresora ?? 'Estado de la impresora Zebra'}
        >
          <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${pill.dot}`} aria-hidden="true" />
          <span className="hidden lg:inline">{pill.text}</span>
          <span className="lg:hidden">{estado === 'conectada' ? 'ZT411' : 'Sin conexión'}</span>
        </div>

        <div className="hidden md:flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface px-3 py-1.5 text-xs text-on-surface-variant">
          <span className="h-2 w-2 rounded-full bg-primary shrink-0" aria-hidden="true" />
          <span className="max-w-[180px] truncate font-medium text-on-surface" title={usuarioEmail}>
            {formatearUsuarioCorto(usuarioEmail)}
          </span>
        </div>

        <button
          type="button"
          onClick={onCerrarSesion}
          disabled={cerrandoSesion}
          className="rounded-xl border border-outline-variant bg-surface px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container disabled:opacity-60 transition"
          title={`Cerrar sesión (${usuarioEmail})`}
        >
          {cerrandoSesion ? 'Saliendo…' : 'Cerrar sesión'}
        </button>
      </div>
    </header>
  )
}

const CLAVE_IMPRESORA = 'etiquetas-uni:correlativo:impresora-v1'

export default function Home() {
  const [perfilZplId, setPerfilZplId] = useState<PerfilZpl['id']>(PERFIL_ZPL_DEFECTO)

  // Recordar en esta PC la última impresora elegida
  useEffect(() => {
    try {
      const guardado = localStorage.getItem(CLAVE_IMPRESORA)
      if (guardado === 'zt411' || guardado === 'zd230') setPerfilZplId(guardado)
    } catch {
      // ignorar
    }
  }, [])
  const cambiarPerfil = (id: PerfilZpl['id']) => {
    setPerfilZplId(id)
    try {
      localStorage.setItem(CLAVE_IMPRESORA, id)
    } catch {
      // ignorar
    }
  }
  const [usuarioEmail, setUsuarioEmail] = useState<string | null>(null)
  const [cargandoSesion, setCargandoSesion] = useState(true)
  const [cerrandoSesion, setCerrandoSesion] = useState(false)

  useEffect(() => {
    const supabase = crearClienteSupabaseBrowser()
    if (!supabase) {
      setCargandoSesion(false)
      return
    }

    let activo = true
    void supabase.auth.getUser().then(({ data }) => {
      if (!activo) return
      setUsuarioEmail(data.user?.email ?? null)
      setCargandoSesion(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!activo) return
      setUsuarioEmail(session?.user?.email ?? null)
      setCargandoSesion(false)
    })

    return () => {
      activo = false
      subscription.unsubscribe()
    }
  }, [])

  const cerrarSesion = async () => {
    const supabase = crearClienteSupabaseBrowser()
    if (!supabase) return
    setCerrandoSesion(true)
    try {
      await supabase.auth.signOut()
      setUsuarioEmail(null)
    } finally {
      setCerrandoSesion(false)
    }
  }

  if (cargandoSesion) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface">
        <div className="flex flex-col items-center gap-3 text-sm text-on-surface-variant">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span>Verificando sesión…</span>
        </div>
      </div>
    )
  }

  if (!usuarioEmail) {
    return <LoginSupabase onLoginExitoso={(email) => setUsuarioEmail(email)} />
  }

  return (
    <ZebraProvider>
      <div className="flex h-screen flex-col overflow-hidden bg-background">
        <CabeceraCorrelativo
          usuarioEmail={usuarioEmail}
          onCerrarSesion={cerrarSesion}
          cerrandoSesion={cerrandoSesion}
        />
        <ApartadoCorrelativo
          perfilId={perfilZplId}
          onCambiarPerfil={cambiarPerfil}
          usuarioEmail={usuarioEmail}
        />
      </div>
    </ZebraProvider>
  )
}
