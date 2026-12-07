/**
 * Cliente ligero para el endpoint interno `/api/zebra/cloud-print`
 * (puente seguro hacia Zebra SendFileToPrinter API para la ZT411).
 *
 * Divide automáticamente lotes grandes de ZPL (p. ej. 1,000 etiquetas con
 * tipografía rasterizada ^GFA) en bloques <= 2.5 MB para respetar siempre el
 * límite de 4.5 MB por solicitud de Vercel Serverless Functions.
 */

export type EstadoZebraCloud = {
  configurado: boolean
  sn: string | null
  faltan: string[]
}

/** Tope seguro por solicitud HTTP a Vercel (límite real: 4.5 MB). */
const MAX_BYTES_BLOQUE = 2_400_000

export async function consultarZebraCloud(): Promise<EstadoZebraCloud> {
  try {
    const r = await fetch('/api/zebra/cloud-print', { cache: 'no-store' })
    if (!r.ok) return { configurado: false, sn: null, faltan: [] }
    return (await r.json()) as EstadoZebraCloud
  } catch {
    return { configurado: false, sn: null, faltan: [] }
  }
}

/**
 * Parte un ZPL multilínea en bloques completos (sin cortar nunca un ^XA...^XZ)
 * de tamaño máximo `maxBytes`.
 */
function dividirZplEnBloques(zpl: string, maxBytes = MAX_BYTES_BLOQUE): string[] {
  if (zpl.length <= maxBytes) return [zpl]

  const lineas = zpl.split('\n')
  const bloques: string[] = []
  let actual: string[] = []
  let bytesActual = 0

  for (const linea of lineas) {
    const tamLinea = linea.length + 1
    const esTrailerCorto = !linea.includes('^XA') && tamLinea < 200

    if (actual.length > 0 && bytesActual + tamLinea > maxBytes && !esTrailerCorto) {
      bloques.push(actual.join('\n'))
      actual = [linea]
      bytesActual = tamLinea
    } else {
      actual.push(linea)
      bytesActual += tamLinea
    }
  }

  if (actual.length > 0) {
    bloques.push(actual.join('\n'))
  }

  return bloques
}

async function enviarBloqueCloud(
  zplBloque: string,
  sn?: string
): Promise<{ sn: string; bytes: number }> {
  const r = await fetch('/api/zebra/cloud-print', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ zpl: zplBloque, sn }),
  })

  const texto = await r.text()
  let datos: { ok?: boolean; error?: string; sn?: string; bytes?: number } = {}
  try {
    datos = JSON.parse(texto) as typeof datos
  } catch {
    if (r.status === 413 || texto.toLowerCase().includes('request entity too large')) {
      throw new Error(
        'El bloque de impresión superó el límite de tamaño del servidor (413). Intenta enviar menos etiquetas por tanda.'
      )
    }
    throw new Error(
      `Respuesta inesperada del servidor (HTTP ${r.status}): ${texto.slice(0, 140)}`
    )
  }

  if (!r.ok || !datos.ok) {
    throw new Error(datos.error || `Error al enviar a Zebra Cloud (${r.status})`)
  }
  return { sn: datos.sn ?? '', bytes: datos.bytes ?? zplBloque.length }
}

export async function enviarZplCloud(
  zpl: string,
  sn?: string,
  onProgreso?: (bloqueActual: number, totalBloques: number) => void
): Promise<{ sn: string; bytes: number; bloques: number }> {
  const bloques = dividirZplEnBloques(zpl)
  let snFinal = sn ?? ''
  let bytesTotales = 0

  for (let i = 0; i < bloques.length; i++) {
    const bloque = bloques[i]
    if (!bloque) continue
    onProgreso?.(i + 1, bloques.length)
    const res = await enviarBloqueCloud(bloque, sn)
    if (res.sn) snFinal = res.sn
    bytesTotales += res.bytes
  }

  return { sn: snFinal, bytes: bytesTotales, bloques: bloques.length }
}
