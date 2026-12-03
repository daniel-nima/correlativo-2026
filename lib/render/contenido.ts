import type { Bien } from '@/lib/tipos'
import type { ElementoPlantilla } from '@/lib/config/plantilla'

/**
 * Construye el string final de cada elemento ANTES del auto-ajuste,
 * centralizando la lógica condicional del elemento #7 «Ord. Compra» para que
 * la previsualización y el PDF produzcan exactamente el mismo texto.
 */

const RE_SOLO_DIGITOS = /^\d+$/
const RE_ANO = /^\d{4}$/

/**
 * Tope de caracteres de la descripción en la etiqueta ZPL.
 *
 * La fuente se achica por ANCHO, y con 394 dots útiles el tamaño no baja de a
 * poco: hay un escalón. Con altoFuente 20, todo lo que mida <= 35 caracteres
 * sale al máximo (20 dots) y recién a partir de ahí empieza a encogerse. O sea
 * que cortar en 26 o 30 perdería información SIN ganar un solo dot.
 *
 * 38 = un punto de equilibrio medido.
 */
export const TOPE_DESCRIPCION = 38

/**
 * Recorta por PALABRA COMPLETA hasta el tope.
 *
 * FASE 3 — SIN ELLIPSIS:
 * El texto se corta en la última palabra completa que entra, sin agregar «…».
 * La Zebra imprimirá exactamente los caracteres que quepan.
 * Preview y ZPL usan la MISMA función — lo que se ve es lo que se imprime.
 *
 * Requiere confirmación física en Zebra: la etiqueta mostrará texto cortado
 * sin indicar que hay más contenido.
 */
export function recortarDescripcion(texto: string, tope = TOPE_DESCRIPCION): string {
  const limpio = texto.trim()
  if (limpio.length <= tope) return limpio
  const cortado = limpio.slice(0, tope)
  const ultimoEspacio = cortado.lastIndexOf(' ')
  // Si la primera palabra ya es más larga que el tope, cortar a lo bruto.
  const base = ultimoEspacio > 0 ? cortado.slice(0, ultimoEspacio) : cortado
  return base.replace(/[\s,;.]+$/, '')
}

/**
 * Elemento #7. Tres casos (§6 reglas 6 y 7):
 *  - orden válida y año válido → «Ord. Compra\n{nro} - {año}»
 *  - orden válida y año inválido/ausente → «Ord. Compra\n{nro}»
 *  - orden inválida/ausente → «» (el bloque completo se omite)
 */
export function textoOrdenCompra(bien: Bien): string {
  const orden = bien.nroOrden.trim()
  if (!RE_SOLO_DIGITOS.test(orden)) return ''
  const ano = bien.ano.trim()
  const segundaLinea = RE_ANO.test(ano) ? `${orden} - ${ano}` : orden
  return `Ord. Compra\n${segundaLinea}`
}

/** Devuelve el contenido de texto de un elemento para un bien dado. */
export function contenidoTexto(elemento: ElementoPlantilla, bien: Bien): string {
  switch (elemento.campo) {
    case 'descripcion':
      return bien.descripcion
    case 'codigoPatrimonial':
      return bien.codigoPatrimonial
    case 'nombreDepend':
      return bien.nombreDepend
    case 'orden-compra':
      return textoOrdenCompra(bien)
    default:
      return elemento.contenidoFijo ?? ''
  }
}

/** ¿Se debe dibujar este elemento para este bien? (el bloque Ord. Compra se omite si va vacío). */
export function elementoVisible(elemento: ElementoPlantilla, bien: Bien): boolean {
  if (elemento.tipo === 'texto-variable' && elemento.campo === 'orden-compra') {
    return textoOrdenCompra(bien) !== ''
  }
  return true
}

/**
 * Tope de caracteres para la dependencia / centro de costo en 1 sola línea.
 *
 * No se usan abreviaciones ni siglas: se imprime el nombre completo tal cual
 * viene del SIGA hasta donde alcance por palabra completa (con 348 dots de
 * ancho útil, 47 caracteres mantienen al menos 13 dots de altura en ^A0).
 */
export const TOPE_DEPENDENCIA = 47

const RE_CONECTOR_SUELTO = /\s+(?:Y|E|O|U|DE|DEL|LA|LAS|EL|LOS|AL|EN|A|CON|PARA|POR)$/i

/**
 * Recorta el nombre de la dependencia por palabra completa hasta `tope`,
 * sin abreviar palabras y evitando conectores sueltos al final («… Y», «… DE»).
 */
export function recortarDependencia(texto: string, tope = TOPE_DEPENDENCIA): string {
  const limpio = (texto ?? '').replace(/\s+/g, ' ').trim()
  if (!limpio) return ''
  if (limpio.length <= tope) return limpio

  const ventana = limpio.slice(0, tope + 1)
  const ultimoEspacio = ventana.lastIndexOf(' ')
  const base = (ultimoEspacio > 0 ? ventana.slice(0, ultimoEspacio) : limpio.slice(0, tope)).replace(
    /[\s,;.:\-–—]+$/,
    ''
  )

  let resultado = base
  while (RE_CONECTOR_SUELTO.test(resultado)) {
    resultado = resultado.replace(RE_CONECTOR_SUELTO, '').replace(/[\s,;.:\-–—]+$/, '')
  }
  return resultado || base
}

/**
 * Formatea el nombre de la dependencia / centro de costo en 1 línea sin
 * abreviaciones, recortando limpiamente por palabra hasta donde alcance.
 */
export function formatearDependencia(texto: string, tope = TOPE_DEPENDENCIA): string[] {
  const recortado = recortarDependencia(texto, tope)
  return recortado ? [recortado] : []
}

