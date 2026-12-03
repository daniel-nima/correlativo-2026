import {
  ETIQUETA_DOTS,
  ANCHO_CABEZAL_DOTS,
  PASO_COLUMNA_DOTS,
  CAJAS,
  CALIDAD,
  DESPLAZAMIENTO,
  OSCURIDAD_ORIGINAL_COMPARTIDA,
  type CajasEtiqueta,
} from './zebra'

/**
 * Un PERFIL junta TODO lo que cambia de una impresora a otra: cuántas columnas
 * tiene el rollo, el tamaño físico de la etiqueta, el ancho del cabezal, la
 * calidad y la geometría del contenido. Antes esto vivía como constantes
 * sueltas pensadas solo para la ZT411; al sumar la ZD230 (USB, 1 columna) hacía
 * falta un lugar donde cada impresora traiga sus propios números.
 *
 * La ZT411 está CALIBRADA contra el papel (ver zebra.ts, se gastó rollo en
 * medirla). La ZD230 arranca reusando esa misma geometría por etiqueta —el
 * diseño del contenido es el mismo— pero en 1 columna, y queda marcada como NO
 * calibrada: hay que confirmarla con una impresión física, igual que se hizo
 * con la ZT411.
 */

export type DesplazamientoZpl = {
  derechaDots: number
  abajoDots: number
}

export type CalidadZpl = {
  /** ~SD, 0..30. */
  oscuridad: number
  /** ^PR, pulgadas por segundo. */
  velocidadIps: number
  /**
   * Si está, al terminar el lote se devuelve la oscuridad a este valor, para no
   * dejar cambiada una impresora COMPARTIDA. Si falta, no se restaura nada.
   */
  oscuridadOriginalRestaurar?: number
}

export type PerfilZpl = {
  id: 'zt411' | 'zd230'
  nombre: string
  conexion: 'red' | 'usb'
  columnas: 1 | 2
  /** Tamaño de UNA etiqueta física, en dots. */
  etiquetaDots: { ancho: number; alto: number }
  /**
   * Coordenada ZPL donde comienza el borde superior-izquierdo del sticker físico.
   * En la ZT411 el gap/registro ubica la cara adhesiva en y = 22..229, por lo que
   * el contenido en y = 46..205 sale centrado en papel; esto alinea la vista previa
   * SVG con lo que realmente se imprime.
   */
  origenPapelDots?: { x: number; y: number }
  /** Inicio-a-inicio entre columnas. En 1 columna es igual al ancho. */
  pasoColumnaDots: number
  /** Ancho imprimible del cabezal. Topa el ^PW: pedir más no alcanza más papel. */
  anchoCabezalDots: number
  cajas: CajasEtiqueta
  desplazamiento: DesplazamientoZpl
  /**
   * Si falta, NO se emiten ~SD ni ^PR y la impresora usa sus propios valores.
   * Se deja así para la ZD230 a propósito: es USB y no se puede leer ni
   * restaurar su oscuridad desde acá, así que es más seguro no tocarla que
   * dejarla cambiada a un valor adivinado. Ver README/CLAUDE.md.
   */
  calidad?: CalidadZpl
  /** true solo si se confirmó en papel. false = geometría heredada sin verificar. */
  calibrada: boolean
  /**
   * Reconoce el dispositivo que devuelve Browser Print, para preseleccionar el
   * perfil correcto según lo que esté conectado.
   */
  coincideDispositivo: (nombre: string, conexion: string) => boolean
}

export const PERFILES_ZPL: Record<PerfilZpl['id'], PerfilZpl> = {
  zt411: {
    id: 'zt411',
    nombre: 'Zebra ZT411 (red, 2 columnas)',
    conexion: 'red',
    columnas: 2,
    etiquetaDots: ETIQUETA_DOTS,
    origenPapelDots: { x: 0, y: 22 },
    pasoColumnaDots: PASO_COLUMNA_DOTS,
    anchoCabezalDots: ANCHO_CABEZAL_DOTS,
    cajas: CAJAS,
    desplazamiento: DESPLAZAMIENTO,
    calidad: {
      oscuridad: CALIDAD.oscuridad,
      velocidadIps: CALIDAD.velocidadIps,
      oscuridadOriginalRestaurar: OSCURIDAD_ORIGINAL_COMPARTIDA,
    },
    calibrada: true,
    coincideDispositivo: (nombre, conexion) =>
      /zt411/i.test(nombre) || conexion.toLowerCase() === 'network',
  },
  zd230: {
    id: 'zd230',
    nombre: 'Zebra ZD230 (USB, 1 columna)',
    conexion: 'usb',
    columnas: 1,
    // Rollo real de la ZD230 MEDIDO por el usuario: 5.5 × 3.0 cm = 440 × 240 dots
    // (203 dpi). Es más grande que la etiqueta de la ZT411 (420 × 199). El diseño
    // de contenido (CAJAS) sigue siendo el mismo por ahora; queda algo de espacio
    // libre a la derecha/abajo hasta confirmar las posiciones en papel.
    etiquetaDots: { ancho: 440, alto: 240 },
    origenPapelDots: { x: -8, y: -8 },
    pasoColumnaDots: 440, // 1 sola columna: el paso es igual al ancho
    anchoCabezalDots: ANCHO_CABEZAL_DOTS,
    cajas: CAJAS,
    // +8 dots (1mm) a la derecha y abajo, ajuste medido por el usuario en papel.
    // Acá SÍ funciona (a diferencia de la ZT411): la etiqueta 440×240 tiene holgura
    // de sobra frente al contenido de 420×199, así que ^LH no recorta nada.
    desplazamiento: { derechaDots: 8, abajoDots: 8 },
    // Calidad de la ZD230, ya medida vía Browser Print (getvar): venía a oscuridad
    // 30 (el MÁXIMO) pero a 6 IPS, demasiado rápido → el sello y la «Ord. Compra»
    // salían pálidos, igual que la ZT411 antes de calibrarla. Se baja a 2 IPS para
    // que transfiera mejor la tinta. La oscuridad se re-asienta en 30 (su propio
    // valor de fábrica leído), así que no hay nada que restaurar; y es USB de una
    // sola PC, no la compartida de red, por eso no lleva oscuridadOriginalRestaurar.
    calidad: { oscuridad: 30, velocidadIps: 2 },
    // Confirmada en papel el 2026-07-24: tamaño 440×240, contenido +8/+8, e
    // intensidad OK a 2 IPS. Impresa vía Browser Print por USB (scripts/zd230-*).
    calibrada: true,
    coincideDispositivo: (nombre, conexion) =>
      /zd230|zd2\d\d/i.test(nombre) || conexion.toLowerCase() === 'usb',
  },
}

export const PERFIL_ZPL_DEFECTO: PerfilZpl['id'] = 'zt411'

/** Elige el perfil que mejor coincide con un dispositivo de Browser Print. */
export function perfilParaDispositivo(nombre: string, conexion: string): PerfilZpl['id'] | null {
  for (const p of Object.values(PERFILES_ZPL)) {
    if (p.coincideDispositivo(nombre, conexion)) return p.id
  }
  return null
}
