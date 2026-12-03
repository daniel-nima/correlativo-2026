'use client'

import { useState } from 'react'
import { PERFIL_ZPL_DEFECTO, type PerfilZpl } from '@/lib/config/perfiles'
import { ZebraProvider, useZebraCtx } from '@/lib/contexts/ZebraContext'
import ApartadoCorrelativo from '@/components/ApartadoCorrelativo'

function CabeceraCorrelativo() {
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
    <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between border-b border-outline-variant bg-surface-container-lowest px-5 sm:px-8">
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

      <div
        className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold shrink-0 ${pill.cls}`}
        title={nombreImpresora ?? 'Estado de la impresora Zebra'}
      >
        <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${pill.dot}`} aria-hidden="true" />
        <span className="hidden sm:inline">{pill.text}</span>
        <span className="sm:hidden">{estado === 'conectada' ? 'Lista' : 'Sin conexión'}</span>
      </div>
    </header>
  )
}

export default function Home() {
  const [perfilZplId, setPerfilZplId] = useState<PerfilZpl['id']>(PERFIL_ZPL_DEFECTO)

  return (
    <ZebraProvider>
      <div className="flex h-screen flex-col overflow-hidden bg-background">
        <CabeceraCorrelativo />
        <ApartadoCorrelativo perfilId={perfilZplId} onCambiarPerfil={setPerfilZplId} />
      </div>
    </ZebraProvider>
  )
}
