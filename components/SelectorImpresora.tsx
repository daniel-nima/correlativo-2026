'use client'

import { PERFILES_ZPL, type PerfilZpl } from '@/lib/config/perfiles'

/**
 * Elige para qué impresora se prepara el trabajo. Cambia el formato (la ZT411
 * imprime 2 etiquetas por página; la ZD230, 1), así que afecta tanto la vista
 * previa como la impresión — por eso el estado vive en la página y se comparte
 * entre los dos pasos.
 */

type Props = {
  valor: PerfilZpl['id']
  onCambiar: (id: PerfilZpl['id']) => void
  deshabilitado?: boolean
}

export default function SelectorImpresora({ valor, onCambiar, deshabilitado }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor="perfil" className="text-sm font-medium text-gray-900">
        Impresora:
      </label>
      <select
        id="perfil"
        value={valor}
        disabled={deshabilitado}
        onChange={(e) => onCambiar(e.target.value as PerfilZpl['id'])}
        className="rounded border border-gray-300 bg-white px-2 py-1 text-sm"
      >
        {Object.values(PERFILES_ZPL).map((p) => (
          <option key={p.id} value={p.id}>
            {p.nombre}
          </option>
        ))}
      </select>
      {!PERFILES_ZPL[valor].calibrada && (
        <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
          sin calibrar en papel
        </span>
      )}
    </div>
  )
}
