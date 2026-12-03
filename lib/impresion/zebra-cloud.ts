/**
 * Cliente ligero para el endpoint interno `/api/zebra/cloud-print`
 * (puente seguro hacia Zebra SendFileToPrinter API para la ZT411).
 */

export type EstadoZebraCloud = {
  configurado: boolean
  sn: string | null
  faltan: string[]
}

export async function consultarZebraCloud(): Promise<EstadoZebraCloud> {
  try {
    const r = await fetch('/api/zebra/cloud-print', { cache: 'no-store' })
    if (!r.ok) return { configurado: false, sn: null, faltan: [] }
    return (await r.json()) as EstadoZebraCloud
  } catch {
    return { configurado: false, sn: null, faltan: [] }
  }
}

export async function enviarZplCloud(zpl: string, sn?: string): Promise<{ sn: string; bytes: number }> {
  const r = await fetch('/api/zebra/cloud-print', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ zpl, sn }),
  })
  const datos = (await r.json()) as { ok?: boolean; error?: string; sn?: string; bytes?: number }
  if (!r.ok || !datos.ok) {
    throw new Error(datos.error || `Error al enviar a Zebra Cloud (${r.status})`)
  }
  return { sn: datos.sn ?? '', bytes: datos.bytes ?? zpl.length }
}
