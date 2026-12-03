import bwipjs from 'bwip-js/browser'
import type { Bien } from '@/lib/tipos'
import {
  SIMBOLOGIA_ZPL,
  FACTOR_ANCHO_FUENTE,
  ALTURA_FUENTE_MIN,
  type CajasEtiqueta,
} from '@/lib/config/zebra'
import {
  PERFILES_ZPL,
  PERFIL_ZPL_DEFECTO,
  type PerfilZpl,
  type DesplazamientoZpl,
} from '@/lib/config/perfiles'
import { SELLO_ZPL } from '@/lib/config/sello-zpl'
import { textoOrdenCompra, recortarDescripcion, formatearDependencia } from './contenido'


/**
 * Generación de ZPL nativo. El firmware de la Zebra dibuja texto y códigos de
 * barras a dots exactos: sin rasterizar, sin tramado, sin escalado. Es lo que
 * hace que la etiqueta salga 100% negra y perfectamente posicionada.
 *
 * No depende del navegador ni de canvas: es solo texto. Se puede generar en el
 * cliente y enviar tal cual a la impresora.
 */

/**
 * Neutraliza los caracteres que ZPL interpreta como control dentro de ^FD.
 *
 * OJO: se aplica SOLO al texto de cada línea, nunca al resultado ya unido con
 * el separador «\&» de ZPL — si no, esta misma función se comería esa barra
 * invertida y el salto de línea se convertiría en un «&» suelto impreso.
 */
function escaparFD(texto: string): string {
  // ^ y ~ son los prefijos de comando; \ es el escape de ZPL.
  return texto.replace(/[\\^~]/g, ' ')
}

/** Une varias líneas con el separador de salto de ZPL, escapando cada una. */
function unirLineas(lineas: string[]): string {
  return lineas.map(escaparFD).join('\\&')
}

/**
 * Altura de fuente que hace que la línea más larga entre en `ancho` dots.
 *
 * Hace falta porque ^FB NO reduce la fuente cuando el texto no cabe: reparte lo
 * que sobra en otra línea y, si no quedan líneas disponibles, la imprime ENCIMA
 * de la anterior. Sin esto, las descripciones largas salen superpuestas.
 */
export function alturaQueEntra(lineas: string[], ancho: number, alturaMax: number): number {
  const masLarga = lineas.reduce((a, l) => Math.max(a, l.length), 0)
  if (masLarga === 0) return alturaMax
  const cabe = Math.floor(ancho / (masLarga * FACTOR_ANCHO_FUENTE))
  return Math.max(ALTURA_FUENTE_MIN, Math.min(alturaMax, cabe))
}

/**
 * Cantidad de módulos (barras angostas) del símbolo Code 128, sin conocer aún
 * el ancho de cada módulo — separado de `anchoBarcodeDots` para poder elegir
 * un ancho de módulo que sí entre en la caja (ver `etiquetaZpl`).
 *
 * Se calcula con bwip-js (misma librería que usa lib/render/barcode.ts para la
 * vía PDF) en vez de a mano: el modo automático de Code 128 no es «todo
 * subconjunto C o todo subconjunto B» — mezcla los dos, codificando en pares
 * las corridas de dígitos aunque el código tenga letras (p. ej. el SIGA trae
 * códigos con dígitos y unas pocas letras al final). Antes se asumía el peor
 * caso (subconjunto B completo), lo que sobreestimaba el ancho necesario y
 * forzaba un módulo más angosto del que realmente hacía falta.
 */
export function modulosCodigo128(codigo: string): number {
  const opts =
    SIMBOLOGIA_ZPL === 'gs1-128'
      ? { bcid: 'code128', text: `^FNC1${codigo}`, parsefnc: true }
      : { bcid: 'code128', text: codigo }
  const res = bwipjs.raw(opts as Parameters<typeof bwipjs.raw>[0]) as Array<{ sbs?: number[] }>
  const sbs = res[0]?.sbs ?? []
  return sbs.reduce((a, b) => a + b, 0)
}

/** Ancho en dots del símbolo Code 128 a un ancho de módulo dado. */
export function anchoBarcodeDots(codigo: string, moduloDots: number): number {
  return modulosCodigo128(codigo) * moduloDots
}

export type LayoutBarcode = {
  /** Ancho de cada módulo en dots (^BY). Se reduce si el símbolo no entra. */
  moduloDots: number
  /** Ancho total del símbolo en dots. */
  anchoDots: number
  /** Desplazamiento horizontal para centrar el símbolo en su caja, en dots. */
  centradoDots: number
}

/**
 * Calcula cómo dibujar el barcode dentro de su caja. ÚNICA fuente de este
 * cálculo: la usan el generador de ZPL (`etiquetaZpl`) y la vista previa
 * (`PreviewEtiquetaZpl`) para que NO puedan divergir — que es exactamente lo
 * que pasó cuando el print se arregló pero la vista previa seguía mostrando el
 * código saliéndose de la etiqueta.
 *
 * El ancho de módulo de CAJAS alcanza para códigos numéricos, pero con letras
 * (los del SIGA pueden traerlas) el símbolo necesita más módulos de los que
 * entran a ese ancho. Se reduce el ancho de módulo —nunca por debajo de 1 dot,
 * el mínimo de ^BY— hasta que el símbolo entre en `caja.ancho`.
 *
 * Devuelve null para código vacío (no hay barcode que dibujar).
 */
export function layoutBarcode(
  codigo: string,
  caja: { ancho: number; moduloDots: number }
): LayoutBarcode | null {
  const cod = codigo.trim()
  if (cod === '') return null
  const modulos = modulosCodigo128(cod)
  const moduloDots = Math.max(1, Math.min(caja.moduloDots, Math.floor(caja.ancho / modulos)))
  const anchoDots = modulos * moduloDots
  const centradoDots = Math.max(0, Math.round((caja.ancho - anchoDots) / 2))
  return { moduloDots, anchoDots, centradoDots }
}

/**
 * Texto centrado en un ancho dado con ^FB, reduciendo la fuente si hace falta.
 * ^A0N,alto,ancho = fuente escalable; con ancho 0 la relaciona al alto.
 */
function textoCentrado(
  x: number,
  y: number,
  ancho: number,
  altoFuente: number,
  lineas: string[],
  interlineado = 0
): string {
  const utiles = lineas.filter((l) => l.trim() !== '')
  if (utiles.length === 0) return ''
  const altura = alturaQueEntra(utiles, ancho, altoFuente)
  const anchoFuente = Math.max(10, Math.round(altura * 0.88))
  return (
    `^FO${x},${y}` +
    `^A0N,${altura},${anchoFuente}` +
    `^FB${ancho},${utiles.length},${interlineado},C,0` +
    `^FD${unirLineas(utiles)}^FS`
  )
}

/**
 * Cuerpo de UNA etiqueta, desplazada horizontalmente `offsetX` dots.
 * `cajas` permite al editor visual (/calibrar) probar posiciones sin tocar
 * la configuración; en producción se usan las cajas del perfil elegido.
 */
export function etiquetaZpl(
  bien: Bien,
  offsetX = 0,
  cajas: CajasEtiqueta = PERFILES_ZPL[PERFIL_ZPL_DEFECTO].cajas,
  realce?: Partial<Record<keyof CajasEtiqueta, 'normal' | 'fuerte' | 'maximo'>>
): string {
  const c = cajas
  const partes: string[] = []

  // Helper para aplicar realce térmico (sobreimpresión con micro-offset en ZPL)
  const renderConRealce = (
    key: keyof CajasEtiqueta,
    baseX: number,
    baseY: number,
    generar: (x: number, y: number) => string
  ) => {
    const nivel = realce?.[key] ?? 'normal'
    let res = generar(baseX, baseY)
    if (nivel === 'fuerte') {
      res += generar(baseX + 1, baseY)
    } else if (nivel === 'maximo') {
      res += generar(baseX + 1, baseY) + generar(baseX, baseY + 1)
    }
    return res
  }

  // 1. Cabecera fija (2 líneas centradas).
  partes.push(
    renderConRealce('cabecera', c.cabecera.x + offsetX, c.cabecera.y, (x, y) =>
      textoCentrado(
        x,
        y,
        c.cabecera.ancho,
        c.cabecera.altoFuente,
        ['UNIVERSIDAD NACIONAL DE', 'INGENIERIA'],
        c.cabecera.interlineado
      )
    )
  )

  // 2. Sello.
  partes.push(
    renderConRealce('sello', c.sello.x + offsetX, c.sello.y, (x, y) =>
      `^FO${x},${y}${SELLO_ZPL.comando}^FS`
    )
  )

  // 3. Código patrimonial (número grande).
  partes.push(
    renderConRealce('patrimonial', c.patrimonial.x + offsetX, c.patrimonial.y, (x, y) =>
      textoCentrado(
        x,
        y,
        c.patrimonial.ancho,
        c.patrimonial.altoFuente,
        [bien.codigoPatrimonial]
      )
    )
  )

  // 4. Código de barras. El ancho/centrado sale de layoutBarcode, la MISMA
  // función que usa la vista previa: así lo que se ve en pantalla y lo que se
  // imprime no pueden diferir.
  const cod = bien.codigoPatrimonial.trim()
  const bc = layoutBarcode(cod, c.barcode)
  if (bc !== null) {
    const b = c.barcode
    const modo = SIMBOLOGIA_ZPL === 'gs1-128' ? 'D' : 'A'
    partes.push(
      renderConRealce('barcode', b.x + offsetX + bc.centradoDots, b.y, (x, y) =>
        `^FO${x},${y}` +
          `^BY${bc.moduloDots},3,${b.alto}` +
          `^BCN,${b.alto},N,N,N,${modo}` +
          `^FD${escaparFD(cod)}^FS`
      )
    )
  }

  // 5. Ord. Compra rotada 90°. Se omite entera si no hay orden válida.
    const orden = textoOrdenCompra(bien)
    if (orden !== '') {
      const o = c.ordenCompra
      const lineas = orden.split('\n')
      const altura = alturaQueEntra(lineas, o.ancho, o.altoFuente)
      const anchoFuente = Math.max(10, Math.round(altura * 0.92))
      partes.push(
        renderConRealce('ordenCompra', o.x + offsetX, o.y, (x, y) =>
          `^FO${x},${y}` +
            `^A0B,${altura},${anchoFuente}` +
            `^FB${o.ancho},${lineas.length},${o.interlineado},C,0` +
            `^FD${unirLineas(lineas)}^FS`
        )
      )
    }

  // 6. Descripción.
  partes.push(
    renderConRealce('descripcion', c.descripcion.x + offsetX, c.descripcion.y, (x, y) =>
      textoCentrado(
        x,
        y,
        c.descripcion.ancho,
        c.descripcion.altoFuente,
        [recortarDescripcion(bien.descripcion)]
      )
    )
  )

  // 7. Centro de costo (dependencia sin abreviar, hasta donde alcance en 1 línea).
  const lineasDep = formatearDependencia(bien.nombreDepend)
  if (lineasDep.length > 0) {
    const interlineado = lineasDep.length > 1 ? 1 : 0
    const altoMaxDep = lineasDep.length > 1 ? Math.min(c.centroCosto.altoFuente, 10) : c.centroCosto.altoFuente
    partes.push(
      renderConRealce('centroCosto', c.centroCosto.x + offsetX, c.centroCosto.y, (x, y) =>
        textoCentrado(
          x,
          y,
          c.centroCosto.ancho,
          altoMaxDep,
          lineasDep,
          interlineado
        )
      )
    )
  }

  return partes.filter(Boolean).join('')
}

export type { DesplazamientoZpl } from '@/lib/config/perfiles'

export type OpcionesZpl = {
  /**
   * Perfil de impresora: trae columnas, tamaño de etiqueta, paso, cabezal,
   * calidad y cajas. Por defecto la ZT411. Todo lo de abajo puede sobrescribirlo
   * puntualmente (lo usa el editor /calibrar y la vista previa).
   */
  perfil?: PerfilZpl
  /** Fuerza el número de columnas por encima del perfil (raro). */
  columnas?: number
  oscuridad?: number
  velocidadIps?: number
  /** Geometría alternativa (editor /calibrar). Por defecto las cajas del perfil. */
  cajas?: CajasEtiqueta
  /** Compensación de registro. Por defecto la del perfil. */
  desplazamiento?: DesplazamientoZpl
  /** Realce térmico por bloque */
  realcePorBloque?: Partial<Record<keyof CajasEtiqueta, 'normal' | 'fuerte' | 'maximo'>>
}

/** Formato ZPL de UNA página (1 o 2 etiquetas lado a lado). */
export function paginaZpl(bienes: Bien[], opciones: OpcionesZpl): string {
  const perfil = opciones.perfil ?? PERFILES_ZPL[PERFIL_ZPL_DEFECTO]
  const columnas = opciones.columnas ?? perfil.columnas
  const cajas = opciones.cajas ?? perfil.cajas
  const despl = opciones.desplazamiento ?? perfil.desplazamiento
  const realce = {
    sello: 'fuerte' as const,
    ...opciones.realcePorBloque,
  }

  const anchoPagina = Math.min(
    perfil.anchoCabezalDots,
    perfil.pasoColumnaDots * (columnas - 1) + perfil.etiquetaDots.ancho
  )

  const abajo = Math.max(-120, Math.min(120, Math.round(despl.abajoDots)))
  const derecha = Math.max(0, Math.round(despl.derechaDots))

  const cuerpos = bienes
    .slice(0, columnas)
    .map((b, i) => etiquetaZpl(b, i * perfil.pasoColumnaDots, cajas, realce))
    .join('')

  const oscuridad = Math.min(30, Math.max(10, opciones.oscuridad ?? perfil.calidad?.oscuridad ?? 26))
  const velocidad = Math.min(6, Math.max(2, opciones.velocidadIps ?? perfil.calidad?.velocidadIps ?? 2))
  const sd = `~SD${oscuridad}`
  const pr = `^PR${velocidad},${velocidad},${velocidad}`
  const md = `^MD${Math.min(30, Math.max(0, oscuridad - 16))}`

  const altoBuffer = perfil.etiquetaDots.alto

  return (
    sd +
    '^XA' +
    '^MTT' + 
    md + 
    '^CI28' + 
    pr + 
    `^PW${anchoPagina}` +
    `^LL${altoBuffer}` +
    `^LH${derecha},0` +
    `^LT${abajo}` +
    cuerpos +
    '^XZ'
  )
}

/** ZPL de todo el lote, ya paginado. */
export function loteZpl(paginas: Bien[][], opciones: OpcionesZpl): string {
  return paginas.map((p) => paginaZpl(p, opciones)).join('\n')
}

/**
 * Comando suelto para dejar la oscuridad de la impresora en un valor dado.
 *
 * `~SD` es un comando «inmediato»: no necesita ir dentro de `^XA`/`^XZ`, se
 * aplica en cuanto la impresora lo recibe. Por eso alcanza con esta línea sola
 * al final de un lote para devolver la impresora a como estaba (ver
 * lib/impresion/lote.ts, que la agrega después de la última página).
 */
export function restaurarOscuridadZpl(oscuridad: number): string {
  return `~SD${oscuridad}`
}
