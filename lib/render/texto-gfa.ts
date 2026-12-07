/**
 * Convierte texto con tipografía personalizada (Coolvetica, Matcha Squishy, Medio,
 * etc. — incluyendo espaciado entre letras) o el Escudo UNI a cualquier tamaño en
 * comandos gráficos ZPL 1-bit (^GFA) nítidos a 203 dpi.
 *
 * Optimizado para tandas grandes (1,000+ etiquetas):
 *  - Reutiliza un único <canvas> (evita crear miles de nodos DOM).
 *  - Usa tabla precalculada de hex (sin padStart/toUpperCase por byte).
 *  - Aplica compresión ZPL II ASCII RLE estándar (`,`, `!`, `:`, G..Y, g..z),
 *    reduciendo el tamaño del ZPL entre 70 % y 85 % de forma 100 % sin pérdida.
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

const HEX_BYTE: string[] = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, '0').toUpperCase()
)

const UNIDADES_ZPL = 'GHIJKLMNOPQRSTUVWXY' // 1..19
const VEINTENAS_ZPL = 'ghijklmnopqrstuvwxyz' // 20..400 (paso 20)

function codificarRepeticionZpl(ch: string, cantidad: number): string {
  if (cantidad <= 0) return ''
  if (cantidad === 1) return ch
  if (cantidad === 2) return ch + ch
  let restante = cantidad
  let out = ''
  while (restante > 0) {
    if (restante >= 400) {
      out += 'z'
      restante -= 400
    } else if (restante >= 20) {
      const bloques20 = Math.floor(restante / 20)
      out += VEINTENAS_ZPL[bloques20 - 1]!
      restante -= bloques20 * 20
    } else {
      out += UNIDADES_ZPL[restante - 1]!
      restante = 0
    }
  }
  return out + ch
}

/**
 * Comprime una fila de nibbles hex (longitud = bytesPorFila * 2) usando
 * compresión estándar ZPL II ASCII (`,`, `!`, G..Y, g..z).
 */
function comprimirFilaHexZpl(fila: string): string {
  const len = fila.length
  if (len === 0) return ''

  // Detectar si toda la fila termina en '0's o 'F's
  let fin = len
  const ultimo = fila[len - 1]
  if (ultimo === '0' || ultimo === 'F') {
    while (fin > 0 && fila[fin - 1] === ultimo) {
      fin--
    }
    // Solo conviene usar ',' / '!' si ahorra al menos 2 caracteres
    if (len - fin < 2) {
      fin = len
    }
  }

  let out = ''
  let i = 0
  while (i < fin) {
    const ch = fila[i]!
    let j = i + 1
    while (j < fin && fila[j] === ch) j++
    out += codificarRepeticionZpl(ch, j - i)
    i = j
  }

  if (fin < len) {
    out += ultimo === '0' ? ',' : '!'
  }

  return out
}

/**
 * Comprime una matriz de filas hexadecimales al formato ASCII RLE de ZPL II.
 * `:` indica fila idéntica a la anterior.
 */
export function comprimirFilasHexZpl(filas: string[]): string {
  const partes: string[] = []
  let anterior = ''
  for (let y = 0; y < filas.length; y++) {
    const fila = filas[y]!
    if (y > 0 && fila === anterior) {
      partes.push(':')
    } else {
      partes.push(comprimirFilaHexZpl(fila))
      anterior = fila
    }
  }
  return partes.join('')
}

/**
 * Comprime un comando `^GFA,total,total,bytesPorFila,HEX...` sin pérdida.
 * Si el formato no coincide o ya está comprimido, lo devuelve tal cual.
 */
export function comprimirComandoGfaZpl(comandoGfa: string): string {
  const m = comandoGfa.match(/^\^GFA,(\d+),(\d+),(\d+),([0-9A-Fa-f]+)$/)
  if (!m) return comandoGfa
  const totalBytes = Number(m[1])
  const bytesPorFila = Number(m[3])
  const hex = m[4]!.toUpperCase()
  const charsPorFila = bytesPorFila * 2
  if (charsPorFila <= 0 || hex.length % charsPorFila !== 0) return comandoGfa

  const filas: string[] = []
  for (let off = 0; off < hex.length; off += charsPorFila) {
    filas.push(hex.slice(off, off + charsPorFila))
  }
  const comprimido = comprimirFilasHexZpl(filas)
  return `^GFA,${totalBytes},${totalBytes},${bytesPorFila},${comprimido}`
}

let canvasReutilizable: HTMLCanvasElement | null = null
let ctxReutilizable: CanvasRenderingContext2D | null = null

function obtenerCanvas(w: number, h: number): {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
} | null {
  if (typeof document === 'undefined') return null
  if (!canvasReutilizable) {
    canvasReutilizable = document.createElement('canvas')
    ctxReutilizable = canvasReutilizable.getContext('2d', { willReadFrequently: true })
  }
  if (!ctxReutilizable) return null
  if (canvasReutilizable.width !== w) canvasReutilizable.width = w
  if (canvasReutilizable.height !== h) canvasReutilizable.height = h
  return { canvas: canvasReutilizable, ctx: ctxReutilizable }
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
  const bytesPorFila = Math.ceil(w / 8)
  const filasHex: string[] = new Array(h)

  for (let y = 0; y < h; y++) {
    const rowOff = y * w
    let filaStr = ''
    for (let bx = 0; bx < bytesPorFila; bx++) {
      let byte = 0
      const baseX = bx * 8
      for (let bit = 0; bit < 8; bit++) {
        const x = baseX + bit
        let bit1 = 0
        if (x < w) {
          const i = (rowOff + x) * 4
          const alfa = data[i + 3]!
          if (alfa > 128) {
            let l = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!
            if (reforzarContrasteImg) {
              const norm = l / 255 - 0.5
              const curva = 0.5 * Math.sign(norm) * Math.pow(Math.abs(2 * norm), 1.5)
              l = Math.max(0, Math.min(255, (curva + 0.5) * 255))
            }
            if (l < umbral) bit1 = 1
          }
        }
        byte = (byte << 1) | bit1
      }
      filaStr += HEX_BYTE[byte]!
    }
    filasHex[y] = filaStr
  }

  const totalBytes = bytesPorFila * h
  const datosComprimidos = comprimirFilasHexZpl(filasHex)
  return `^GFA,${totalBytes},${totalBytes},${bytesPorFila},${datosComprimidos}`
}

/**
 * Genera el comando `^GFA,...` (sin `^FO` ni `^FS`) para un texto con fuente y
 * espaciado personalizados. Devuelve `null` fuera del navegador (SSR/Node).
 */
export function textoAGfaZpl(opts: OpcionesTextoGfa): string | null {
  const texto = opts.texto.trim()
  if (!texto) return null

  const rot = opts.rotacion ?? 0
  const vertical = rot === 90 || rot === 270
  const anchoLogico = Math.max(8, Math.round(opts.ancho))
  const altoLogico = Math.max(8, Math.round(opts.alto))

  const canvasW = vertical ? altoLogico : anchoLogico
  const canvasH = vertical ? anchoLogico : altoLogico

  const par = obtenerCanvas(canvasW, canvasH)
  if (!par) return null
  const { canvas, ctx } = par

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
  if (!img.complete || img.naturalWidth === 0) return null
  const w = Math.max(16, Math.round(anchoDots))
  const h = Math.max(16, Math.round(altoDots))
  const par = obtenerCanvas(w, h)
  if (!par) return null
  const { canvas, ctx } = par

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)

  return empaquetarCanvasAGfa(canvas, ctx, umbral, true)
}
