import type { Bien, CajaElemento } from '@/lib/tipos'

/**
 * Fuente de verdad de todos los números ajustables de la etiqueta (§3, §7 de
 * ESPECIFICACION_ETIQUETAS_UNI.md). Calibrar aquí después de comparar una
 * impresión real contra Labeljoy (pendiente #3 de la spec) — no dispersar
 * valores mágicos en otros archivos.
 */

export const DPI_IMPRESION = 203

/** Único diseño de etiqueta (§2 de la spec): 55×26mm en ambas impresoras. */
export const ETIQUETA_MM = { ancho: 55, alto: 26 }

export const FUENTE = {
  archivo: '/fonts/LiberationSansNarrow-Regular.ttf',
  familiaCss: 'Liberation Sans Narrow',
} as const

export const AJUSTE_TEXTO = {
  pasoReduccionPt: 0.25,
  fuenteMinPt: 5,
  /** Interlineado usado al partir un texto en 2 líneas dentro de la caja. */
  factorInterlineado: 1.2,
} as const

/**
 * Sentido de giro del elemento #7 al dibujarlo en el PDF. La spec solo dice
 * "90°" sin indicar sentido (horario/antihorario) — se decide comparando
 * visualmente contra una etiqueta impresa real (checkpoint del Hito 5/6).
 */
export const ROTACION_ELEMENTO_7_GRADOS: 90 | -90 = -90

/**
 * Simbología del código de barras (§3, riesgo abierto — pendiente #1 de la spec).
 * Cambiar aquí y re-imprimir para la prueba de escaneo de la oficina.
 *
 *  - 'code128'  → Code 128 plano. El lector devuelve el número limpio.
 *  - 'gs1-128'  → EAN-128 real = Code 128 con FNC1 al inicio (lo que un lector
 *                 devuelve con prefijo «]C1»). OJO: el `bcid:'gs1-128'` nativo de
 *                 bwip-js exige Application Identifiers entre paréntesis y RECHAZA
 *                 el dígito crudo de 12 posiciones; por eso se implementa como
 *                 Code 128 + FNC1 (ver lib/render/barcode.ts, opcionesSimbologia).
 *
 * Default 'gs1-128' por lo indicado en la spec, pero es muy probable que la
 * prueba de escaneo termine eligiendo 'code128' (los datos son 12 dígitos crudos
 * sin AIs). Cambiarlo aquí es un cambio de una línea.
 */
export const SIMBOLOGIA_BARCODE: 'gs1-128' | 'code128' = 'gs1-128'

export type TipoElemento = 'texto-fijo' | 'imagen' | 'texto-variable' | 'barcode'

export type ElementoPlantilla = CajaElemento & {
  id: number
  tipo: TipoElemento
  /** Campo de Bien que alimenta el contenido; 'orden-compra' combina nroOrden + ano (ver lib/render/contenido.ts). */
  campo?: keyof Bien | 'orden-compra'
  /** Solo para tipo 'texto-fijo' o 'imagen'. */
  contenidoFijo?: string
}

/**
 * Geometría exacta de la tabla §3 (mm, origen arriba-izquierda). Los
 * fuentePt son valores base de partida — se recalibrarán con impresión real.
 */
export const ELEMENTOS: ElementoPlantilla[] = [
  {
    id: 1,
    tipo: 'texto-fijo',
    // 2 líneas centradas (§3). El punto de corte se ajusta aquí si tras la
    // impresión de calibración se ve desbalanceado.
    contenidoFijo: 'UNIVERSIDAD NACIONAL\nDE INGENIERIA',
    leftMm: 3.38,
    topMm: 2.35,
    anchoMm: 39.41,
    altoMm: 5.5,
    rotacion: 0,
    fuentePt: 6,
    fuenteMinPt: 5,
    alineacion: 'center',
  },
  {
    id: 2,
    tipo: 'imagen',
    contenidoFijo: '/logo-uni.png',
    leftMm: -0.03,
    topMm: 6.91,
    anchoMm: 12.18,
    altoMm: 14.2,
    rotacion: 0,
    fuentePt: 0,
    fuenteMinPt: 0,
    alineacion: 'left',
  },
  {
    id: 3,
    tipo: 'texto-variable',
    campo: 'descripcion',
    leftMm: 10.35,
    topMm: 7.89,
    anchoMm: 32.4,
    altoMm: 4.6,
    rotacion: 0,
    fuentePt: 6,
    fuenteMinPt: AJUSTE_TEXTO.fuenteMinPt,
    alineacion: 'left',
  },
  {
    id: 4,
    tipo: 'texto-variable',
    campo: 'codigoPatrimonial',
    leftMm: 10.97,
    topMm: 11.38,
    anchoMm: 29.83,
    altoMm: 4.6,
    rotacion: 0,
    fuentePt: 11,
    fuenteMinPt: AJUSTE_TEXTO.fuenteMinPt,
    alineacion: 'left',
  },
  {
    id: 5,
    tipo: 'barcode',
    campo: 'codigoPatrimonial',
    leftMm: 10.97,
    topMm: 16.26,
    anchoMm: 29.83,
    altoMm: 5.4,
    rotacion: 0,
    fuentePt: 0,
    fuenteMinPt: 0,
    alineacion: 'left',
  },
  {
    id: 6,
    tipo: 'texto-variable',
    campo: 'nombreDepend',
    leftMm: 1.8,
    topMm: 21.46,
    anchoMm: 49.5,
    altoMm: 4.1,
    rotacion: 0,
    fuentePt: 6,
    fuenteMinPt: AJUSTE_TEXTO.fuenteMinPt,
    alineacion: 'left',
  },
  {
    id: 7,
    tipo: 'texto-variable',
    campo: 'orden-compra',
    leftMm: 41.35,
    topMm: 12.15,
    anchoMm: 12.7,
    altoMm: 5.8,
    rotacion: 90,
    fuentePt: 5.5,
    fuenteMinPt: AJUSTE_TEXTO.fuenteMinPt,
    alineacion: 'left',
  },
]

/**
 * Umbral barato (cantidad de caracteres) para marcar en la grilla un aviso
 * temprano de "puede no entrar en la caja" (regla 8, severidad info). El
 * ajuste real siempre se recalcula con el medidor de fuente verdadero al
 * renderizar — esto es solo una heurística de UI, no la fuente de verdad.
 */
export const LARGO_APROX_ANTES_DE_AUTOAJUSTAR: Partial<Record<keyof Bien, number>> = {
  descripcion: 19,
  nombreDepend: 28,
}
