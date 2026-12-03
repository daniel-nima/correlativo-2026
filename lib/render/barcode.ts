import bwipjs from 'bwip-js/browser'
import { SIMBOLOGIA_BARCODE } from '@/lib/config/plantilla'
import { mmADots, dotsAMm } from '@/lib/utils/unidades'

/**
 * Generación del código de barras (§3, §7 de la spec). A 203 dpi el ancho de
 * módulo debe ser un múltiplo ENTERO de dots o las barras salen irregulares y
 * se degrada la lectura. Se calcula el módulo en dots enteros y se centra el
 * resultado en la caja en vez de estirar la imagen.
 */

type OpcionesBwip = {
  bcid: string
  text: string
  parsefnc?: boolean
}

/**
 * Traduce la constante de simbología a opciones concretas de bwip-js.
 * 'gs1-128' se implementa como Code 128 + FNC1 al inicio (EAN-128 real),
 * porque el `bcid:'gs1-128'` nativo exige AIs entre paréntesis y rechaza el
 * dígito crudo. Ver nota en lib/config/plantilla.ts.
 */
export function opcionesSimbologia(codigo: string): OpcionesBwip {
  if (SIMBOLOGIA_BARCODE === 'gs1-128') {
    return { bcid: 'code128', text: `^FNC1${codigo}`, parsefnc: true }
  }
  return { bcid: 'code128', text: codigo }
}

/** Cuenta los módulos (unidades de barra angosta) del símbolo, sin renderizar. */
export function contarModulos(opts: OpcionesBwip): number {
  const res = bwipjs.raw(opts as Parameters<typeof bwipjs.raw>[0]) as Array<{ sbs?: number[] }>
  const sbs = res[0]?.sbs ?? []
  return sbs.reduce((a, b) => a + b, 0)
}

export type EscalaBarcode = {
  /** dots por módulo (entero). */
  scale: number
  /** ancho total del símbolo en dots. */
  anchoDots: number
  /** ancho total del símbolo en mm (para centrar en la caja). */
  anchoMm: number
}

/** Elige el mayor entero de dots-por-módulo que entra en la caja sin estirar. */
export function calcularEscalaEntera(modulos: number, anchoCajaMm: number, dpi: number): EscalaBarcode {
  const anchoCajaDots = Math.floor(mmADots(anchoCajaMm, dpi))
  const scale = Math.max(1, Math.floor(anchoCajaDots / modulos))
  const anchoDots = modulos * scale
  return { scale, anchoDots, anchoMm: dotsAMm(anchoDots, dpi) }
}

export type BarcodeBitmap = {
  dataUrl: string
  anchoDots: number
  altoDots: number
  /** ancho físico real del símbolo en mm (≤ anchoCajaMm). */
  anchoMm: number
  /** desplazamiento horizontal para centrar el símbolo dentro de la caja, en mm. */
  offsetXmm: number
  scale: number
}

/**
 * Renderiza el código de barras a un bitmap PNG monocromo a dots enteros
 * (solo navegador — usa <canvas>). El bitmap se inserta sin reescalar en el
 * eje horizontal (1 dot = 1 px); el alto se ajusta a la caja al dibujar.
 */
export function generarBarcodeBitmap(
  codigo: string,
  opciones: { anchoCajaMm: number; alturaMm: number; dpi: number }
): BarcodeBitmap {
  const { anchoCajaMm, alturaMm, dpi } = opciones
  const opts = opcionesSimbologia(codigo)
  const modulos = contarModulos(opts)
  const { scale, anchoDots, anchoMm } = calcularEscalaEntera(modulos, anchoCajaMm, dpi)

  const canvas = document.createElement('canvas')
  bwipjs.toCanvas(canvas, {
    ...opts,
    scale,
    scaleX: scale,
    height: alturaMm,
    includetext: false,
    monochrome: true,
    paddingwidth: 0,
    paddingheight: 0,
  })

  return {
    dataUrl: canvas.toDataURL('image/png'),
    anchoDots: canvas.width,
    altoDots: canvas.height,
    anchoMm,
    offsetXmm: Math.max(0, (anchoCajaMm - anchoMm) / 2),
    scale,
  }
}
