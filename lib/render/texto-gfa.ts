/**
 * Convierte texto con tipografía personalizada (Coolvetica, Matcha Squishy, Medio,
 * etc. — incluyendo espaciado entre letras) o el Escudo UNI a cualquier tamaño en
 * comandos gráficos ZPL 1-bit (^GFA) nítidos a 203 dpi.
 */

export type OpcionesTextoGfa = {
  texto: string
  /** Ancho lógico del texto (en dots). En rotación 90°/270° es el alto vertical de la caja. */
  ancho: number
  /** Alto lógico de la línea (en dots). En rotación 90°/270° es el grosor horizontal de la caja. */
  alto: number
  fontFamily: string
  fontSize: number
  escalaX?: number
  /** Espaciado adicional entre letras en dots (negativo = más juntas, positivo = más separadas). */
  espaciado?: number
  fontWeight?: number
  /** 0 = normal horizontal, 90 = horario (arriba→abajo), 270 = antihorario (abajo→arriba). */
  rotacion?: 0 | 90 | 270
  umbral?: number
}

function medirConEspaciado(ctx: CanvasRenderingContext2D, texto: string, espaciado: number): number {
  if (espaciado === 0 || texto.length <= 1) return ctx.measureText(texto).width
  let total = 0
  for (let i = 0; i < texto.length; i++) {
    total += ctx.measureText(texto[i]!).width
    if (i < texto.length - 1) total += espaciado
  }
  return total
}

function dibujarConEspaciado(
  ctx: CanvasRenderingContext2D,
  texto: string,
  yOffset: number,
  espaciado: number
): void {
  if (espaciado === 0 || texto.length <= 1) {
    ctx.textAlign = 'center'
    ctx.fillText(texto, 0, yOffset)
    return
  }
  const anchoTotal = medirConEspaciado(ctx, texto, espaciado)
  ctx.textAlign = 'left'
  let cursorX = -anchoTotal / 2
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i]!
    ctx.fillText(ch, cursorX, yOffset)
    cursorX += ctx.measureText(ch).width + espaciado
  }
}

function empaquetarCanvasAGfa(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  umbral: number,
  reforzarContrasteImg = false
): string {
  const w = canvas.width
  const h = canvas.height
  const { data } = ctx.getImageData(0, 0, w, h)
  const n = w * h
  const lum = new Float32Array(n)

  for (let p = 0; p < n; p++) {
    const i = p * 4
    const alfa = data[i + 3]!
    const l = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!
    lum[p] = alfa > 128 ? l : 255
  }

  if (reforzarContrasteImg) {
    for (let i = 0; i < n; i++) {
      const norm = lum[i]! / 255 - 0.5
      const curva = 0.5 * Math.sign(norm) * Math.pow(Math.abs(2 * norm), 1.5)
      lum[i] = Math.max(0, Math.min(255, (curva + 0.5) * 255))
    }
  }

  const bytesPorFila = Math.ceil(w / 8)
  const hexParts: string[] = []
  for (let y = 0; y < h; y++) {
    for (let bx = 0; bx < bytesPorFila; bx++) {
      let byte = 0
      for (let bit = 0; bit < 8; bit++) {
        const x = bx * 8 + bit
        const bit1 = x < w && lum[y * w + x]! < umbral ? 1 : 0
        byte = (byte << 1) | bit1
      }
      hexParts.push(byte.toString(16).padStart(2, '0').toUpperCase())
    }
  }

  const totalBytes = bytesPorFila * h
  return `^GFA,${totalBytes},${totalBytes},${bytesPorFila},${hexParts.join('')}`
}

/**
 * Genera el comando `^GFA,...` (sin `^FO` ni `^FS`) para un texto con fuente y
 * espaciado personalizados. Devuelve `null` fuera del navegador (SSR/Node).
 */
export function textoAGfaZpl(opts: OpcionesTextoGfa): string | null {
  if (typeof document === 'undefined') return null
  const texto = opts.texto.trim()
  if (!texto) return null

  const rot = opts.rotacion ?? 0
  const vertical = rot === 90 || rot === 270
  const anchoLogico = Math.max(8, Math.round(opts.ancho))
  const altoLogico = Math.max(8, Math.round(opts.alto))

  const canvasW = vertical ? altoLogico : anchoLogico
  const canvasH = vertical ? anchoLogico : altoLogico

  const canvas = document.createElement('canvas')
  canvas.width = canvasW
  canvas.height = canvasH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvasW, canvasH)

  const weight = opts.fontWeight ?? 700
  const escalaX = Math.max(0.65, Math.min(1.4, opts.escalaX ?? 1))
  const espaciado = opts.espaciado ?? 0
  let size = Math.max(8, Math.round(opts.fontSize))

  ctx.font = `${weight} ${size}px ${opts.fontFamily}`
  const medido = medirConEspaciado(ctx, texto, espaciado) * escalaX
  const maxAncho = Math.max(8, anchoLogico - 4)
  if (medido > maxAncho && medido > 0) {
    const ratio = maxAncho / medido
    size = Math.max(8, Math.floor(size * ratio))
    ctx.font = `${weight} ${size}px ${opts.fontFamily}`
  }

  ctx.fillStyle = '#000000'
  ctx.textBaseline = 'middle'

  ctx.save()
  ctx.translate(canvasW / 2, canvasH / 2)
  if (rot === 90) ctx.rotate(Math.PI / 2)
  else if (rot === 270) ctx.rotate(-Math.PI / 2)
  ctx.scale(escalaX, 1)
  dibujarConEspaciado(ctx, texto, size * 0.04, espaciado)
  ctx.restore()

  return empaquetarCanvasAGfa(canvas, ctx, opts.umbral ?? 170, false)
}

/**
 * Convierte una imagen cargada (ej. `/logo-uni.png`) a un gráfico ZPL `^GFA`
 * monocromo a cualquier ancho y alto en dots, con refuerzo de contraste térmico.
 */
export function imagenAGfaZpl(
  img: HTMLImageElement,
  anchoDots: number,
  altoDots: number,
  umbral = 148
): string | null {
  if (typeof document === 'undefined' || !img.complete || img.naturalWidth === 0) return null
  const w = Math.max(16, Math.round(anchoDots))
  const h = Math.max(16, Math.round(altoDots))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)

  return empaquetarCanvasAGfa(canvas, ctx, umbral, true)
}
