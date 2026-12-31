import { SELLO_ZPL } from '@/lib/config/sello-zpl'
import { SELLO_CORRELATIVO_ZPL } from '@/lib/config/sello-correlativo-zpl'
import { PERFILES_ZPL, PERFIL_ZPL_DEFECTO, type PerfilZpl } from '@/lib/config/perfiles'
import { FACTOR_ANCHO_FUENTE, ALTURA_FUENTE_MIN, SIMBOLOGIA_ZPL } from '@/lib/config/zebra'
import { layoutBarcode } from '@/lib/render/zpl'
import { textoAGfaZpl, imagenAGfaZpl, comprimirComandoGfaZpl } from '@/lib/render/texto-gfa'

/**
 * Etiqueta de Correlativo de Inventario 2026 — Diseño inspirado en el modelo
 * físico UNI 2025 (sin "ACP - UA"):
 *
 *  1. Cabecera superior en 1 sola línea de extremo a extremo:
 *     "UNIVERSIDAD NACIONAL DE INGENIERIA"
 *  2. Escudo UNI grande a la izquierda (88 × 110 dots dedicados)
 *  3. Número correlativo grande y destacado (ej. "000001" .. "000200")
 *  4. Código de barras Code 128 compacto centrado debajo del número
 *  5. Lateral derecho jerarquizado rotado 90° horario (^A0R, arriba → abajo):
 *     - "2026" grande y en negrita (columna interna)
 *     - "INVENTARIO" más fino al borde derecho externo
 */

export type CajasCorrelativo = {
  cabecera:      { x: number; y: number; ancho: number; altoFuente: number }
  sello:         { x: number; y: number }
  correlativo:   { x: number; y: number; ancho: number; altoFuente: number }
  barcode:       { x: number; y: number; ancho: number; alto: number; moduloDots: number }
  lateralAnio:   { x: number; y: number; ancho: number; altoFuente: number }
  lateralTitulo: { x: number; y: number; ancho: number; altoFuente: number }
}

/**
 * Geometría base calibrada contra el sticker físico de la ZT411 (420 × 207 dots,
 * cara adhesiva en y = 22..229, cabezal derecho hasta x = 392, límite ^LL207).
 */
/**
 * DISEÑO OFICIAL APROBADO (Oficina de Control Patrimonial — UNI, dic. 2026).
 * Valores tomados del estudio visual aprobado por jefatura. Se usa como base
 * en todas las PCs y el editor lo mantiene BLOQUEADO hasta que el usuario
 * confirme explícitamente que desea modificarlo.
 */
export const CAJAS_CORRELATIVO_BASE: CajasCorrelativo = {
  cabecera:      { x: 30,  y: 45,  ancho: 366, altoFuente: 23 },
  sello:         { x: 23,  y: 71 },
  correlativo:   { x: 112, y: 79,  ancho: 206, altoFuente: 60 },
  barcode:       { x: 115, y: 141, ancho: 206, alto: 36, moduloDots: 2 },
  lateralAnio:   { x: 324, y: 68,  ancho: 118, altoFuente: 42 },
  lateralTitulo: { x: 368, y: 68,  ancho: 118, altoFuente: 22 },
}

export const BLOQUES_CORRELATIVO = [
  'cabecera',
  'sello',
  'correlativo',
  'barcode',
  'lateralAnio',
  'lateralTitulo',
] as const

export type BloqueCorrelativo = (typeof BLOQUES_CORRELATIVO)[number]

export const NOMBRES_BLOQUES_CORRELATIVO: Record<BloqueCorrelativo, string> = {
  cabecera: 'Cabecera UNI',
  sello: 'Escudo UNI',
  correlativo: 'Nº Correlativo',
  barcode: 'Código de barras',
  lateralAnio: 'Año (2026)',
  lateralTitulo: 'Texto (INVENTARIO)',
}

// ── Tipografía y estilo personalizable ──────────────────────────────────────

export type PresetTipografiaId =
  | 'moderna-2025'
  | 'ancha-2024'
  | 'clasica-alta'
  | 'tecnica-mono'

export type FuentePersonalizadaId =
  | 'zebra-nativa'
  | 'coolvetica'
  | 'coolvetica-cond'
  | 'coolvetica-heavy'
  | 'matcha-squishy'
  | 'medio'

export type BloqueTextoCorrelativo = 'cabecera' | 'correlativo' | 'lateralAnio' | 'lateralTitulo'

export const FUENTES_PERSONALIZADAS: Record<
  FuentePersonalizadaId,
  {
    nombre: string
    subtitulo: string
    cssFamily: string
    esCustom: boolean
  }
> = {
  'zebra-nativa': {
    nombre: 'Zebra Nativa',
    subtitulo: 'Fuente interna ^A0',
    cssFamily: "'Liberation Sans Narrow', 'Arial Narrow', Arial, sans-serif",
    esCustom: false,
  },
  coolvetica: {
    nombre: 'Coolvetica',
    subtitulo: 'Moderna y limpia',
    cssFamily: "'Coolvetica', 'Arial', sans-serif",
    esCustom: true,
  },
  'coolvetica-cond': {
    nombre: 'Coolvetica Cond.',
    subtitulo: 'Moderna compacta',
    cssFamily: "'Coolvetica Condensed', 'Arial Narrow', sans-serif",
    esCustom: true,
  },
  'coolvetica-heavy': {
    nombre: 'Coolvetica Heavy',
    subtitulo: 'Súper gruesa',
    cssFamily: "'Coolvetica Heavy', 'Arial Black', sans-serif",
    esCustom: true,
  },
  'matcha-squishy': {
    nombre: 'Matcha Squishy',
    subtitulo: 'Redondeada única',
    cssFamily: "'Matcha Squishy', 'Comic Sans MS', sans-serif",
    esCustom: true,
  },
  medio: {
    nombre: 'Medio',
    subtitulo: 'Elegante con serifa',
    cssFamily: "'Medio', Georgia, serif",
    esCustom: true,
  },
}

export type GrosorTexto = 'normal' | 'negrita' | 'extra'

export type EstiloCorrelativo = {
  preset: PresetTipografiaId
  /** Fuente principal por defecto (Zebra nativa ^A0 o fuentes de tipografia/). */
  fuentePersonalizada: FuentePersonalizadaId
  /** Si es true, aplica la fuente principal a todos los textos sin override propio. */
  aplicarFuenteATodo: boolean
  /** Fuente individual opcional para cada bloque de texto. */
  fuentePorBloque: Partial<Record<BloqueTextoCorrelativo, FuentePersonalizadaId>>
  /** Espaciado entre letras en dots (-4 = más juntas, 0 = normal, +12 = más separadas). */
  espaciadoPorBloque: Record<BloqueTextoCorrelativo, number>
  /** Relación ancho/alto de los dígitos del correlativo (0.70 .. 1.30). */
  proporcionAnchoNumero: number
  /** Grosor / sobreimpresión térmica del número correlativo. */
  grosorNumero: GrosorTexto
  /** Grosor de la cabecera "UNIVERSIDAD NACIONAL DE INGENIERIA". */
  grosorCabecera: 'normal' | 'negrita'
  /** Grosor del año lateral "2026". */
  grosorAnio: 'normal' | 'negrita'
  /** Orientación del bloque lateral: horario (^A0R, arriba→abajo) o antihorario (^A0B). */
  orientacionLateral: 'horario' | 'antihorario'
  /** Tamaño legacy ('grande' | 'chico'), reemplazado por anchoEscudoDots libre. */
  tamanoEscudo: 'grande' | 'chico'
  /** Ancho libre del Escudo UNI en dots (40 .. 140). Alto proporcional (× 1.23). */
  anchoEscudoDots: number
}

export const PRESETS_TIPOGRAFIA: Record<
  PresetTipografiaId,
  {
    nombre: string
    descripcion: string
    fuenteCss: string
    estilo: Partial<EstiloCorrelativo>
  }
> = {
  'moderna-2025': {
    nombre: 'Moderna 2025',
    descripcion: 'Semicondensada firme, inspirada en la etiqueta 2025 (119752)',
    fuenteCss: "'Liberation Sans Narrow', 'Bahnschrift', 'Arial Narrow', Arial, sans-serif",
    estilo: {
      preset: 'moderna-2025',
      proporcionAnchoNumero: 0.92,
      grosorNumero: 'negrita',
      grosorCabecera: 'negrita',
      grosorAnio: 'negrita',
      orientacionLateral: 'horario',
      tamanoEscudo: 'grande',
    },
  },
  'ancha-2024': {
    nombre: 'Ancha 2024',
    descripcion: 'Dígitos anchos y pesados, estilo etiqueta 2024 (013139)',
    fuenteCss: "'Arial Black', 'Segoe UI Black', 'Liberation Sans Narrow', sans-serif",
    estilo: {
      preset: 'ancha-2024',
      proporcionAnchoNumero: 1.18,
      grosorNumero: 'extra',
      grosorCabecera: 'negrita',
      grosorAnio: 'negrita',
      orientacionLateral: 'horario',
      tamanoEscudo: 'grande',
    },
  },
  'clasica-alta': {
    nombre: 'Estilizada Alta',
    descripcion: 'Números altos y esbeltos con máximo contraste',
    fuenteCss: "'Liberation Sans Narrow', 'Arial Narrow', sans-serif",
    estilo: {
      preset: 'clasica-alta',
      proporcionAnchoNumero: 0.76,
      grosorNumero: 'negrita',
      grosorCabecera: 'normal',
      grosorAnio: 'negrita',
      orientacionLateral: 'horario',
      tamanoEscudo: 'grande',
    },
  },
  'tecnica-mono': {
    nombre: 'Técnica Uniforme',
    descripcion: 'Trazo técnico parejo de alta legibilidad para escaneo',
    fuenteCss: "'Bahnschrift', 'Segoe UI', 'Liberation Sans Narrow', sans-serif",
    estilo: {
      preset: 'tecnica-mono',
      proporcionAnchoNumero: 1.04,
      grosorNumero: 'normal',
      grosorCabecera: 'negrita',
      grosorAnio: 'negrita',
      orientacionLateral: 'horario',
      tamanoEscudo: 'grande',
    },
  },
}

export const ESTILO_CORRELATIVO_BASE: EstiloCorrelativo = {
  preset: 'moderna-2025',
  fuentePersonalizada: 'coolvetica',
  aplicarFuenteATodo: true,
  fuentePorBloque: {
    cabecera: 'coolvetica',
    correlativo: 'coolvetica',
    lateralAnio: 'coolvetica',
    lateralTitulo: 'coolvetica',
  },
  espaciadoPorBloque: {
    cabecera: 0,
    correlativo: 4,
    lateralAnio: 0,
    lateralTitulo: 0,
  },
  proporcionAnchoNumero: 0.88,
  grosorNumero: 'extra',
  grosorCabecera: 'normal',
  grosorAnio: 'negrita',
  orientacionLateral: 'horario',
  tamanoEscudo: 'grande',
  anchoEscudoDots: 96,
}

export function dimensionesEscudoCorrelativo(estilo: EstiloCorrelativo): {
  anchoDots: number
  altoDots: number
} {
  const ancho = Math.max(40, Math.min(140, Math.round(estilo.anchoEscudoDots || 96)))
  const alto = Math.round(ancho * (118 / 96))
  return { anchoDots: ancho, altoDots: alto }
}

export function fuenteEfectivaBloque(
  estilo: EstiloCorrelativo,
  bloque: BloqueTextoCorrelativo
): FuentePersonalizadaId {
  const directa = estilo.fuentePorBloque?.[bloque]
  if (directa && FUENTES_PERSONALIZADAS[directa]) return directa
  if (bloque === 'correlativo' || estilo.aplicarFuenteATodo) {
    return FUENTES_PERSONALIZADAS[estilo.fuentePersonalizada]
      ? estilo.fuentePersonalizada
      : 'zebra-nativa'
  }
  return 'zebra-nativa'
}

export function selloCorrelativoActivo(tamano: EstiloCorrelativo['tamanoEscudo']) {
  return tamano === 'chico' ? SELLO_ZPL : SELLO_CORRELATIVO_ZPL
}

// ── Formateo de números correlativos ────────────────────────────────────────

export function formatearNumeroCorrelativo(
  numero: number,
  digitos = 6,
  prefijo = ''
): string {
  const n = Math.max(0, Math.floor(numero))
  const limpioPrefijo = prefijo.trim()
  return `${limpioPrefijo}${String(n).padStart(Math.max(1, Math.min(12, digitos)), '0')}`
}

export type OrdenImpresionCorrelativo = 'descendente' | 'ascendente'

export function generarListaCorrelativos(
  desde: number,
  hasta: number,
  digitos = 6,
  prefijo = '',
  orden: OrdenImpresionCorrelativo = 'ascendente'
): string[] {
  const inicio = Math.max(1, Math.floor(desde))
  const fin = Math.max(inicio, Math.floor(hasta))
  const maxItems = Math.min(fin - inicio + 1, 5000)
  const lista: string[] = []
  if (orden === 'descendente') {
    for (let i = maxItems - 1; i >= 0; i--) {
      lista.push(formatearNumeroCorrelativo(inicio + i, digitos, prefijo))
    }
  } else {
    for (let i = 0; i < maxItems; i++) {
      lista.push(formatearNumeroCorrelativo(inicio + i, digitos, prefijo))
    }
  }
  return lista
}

// ── Memoria persistente en localStorage (sin base de datos) ─────────────────

export type RegistroTandaCorrelativo = {
  id: string
  fechaIso: string
  desde: number
  hasta: number
  cantidad: number
  digitos: number
  prefijo: string
  DesdeFormateado: string
  HastaFormateado: string
  tituloLateral: string
  anioLateral: string
  impresora: string
  usuarioEmail?: string
  nota?: string
}

export type EstadoMemoriaCorrelativo = {
  ultimoImpreso: number
  digitos: number
  prefijo: string
  tituloLateral: string
  anioLateral: string
  historial: RegistroTandaCorrelativo[]
}

const LS_KEY_MEMORIA = 'etiquetas-uni:correlativo:memoria-v1'
// v4: diseño oficial aprobado — se descartan ajustes locales antiguos (v3)
const LS_KEY_POSICIONES = 'etiquetas-uni:correlativo:posiciones-v4-aprobado'
const LS_KEY_ESTILO = 'etiquetas-uni:correlativo:estilo-v4-aprobado'

/** Lote base ya impreso físicamente (000001 al 001000) registrado de forma permanente. */
export const CORRELATIVO_BASE_IMPRESO = 1000

const REGISTRO_BASE_1_A_1000: RegistroTandaCorrelativo = {
  id: 'base-inicial-1-1000',
  fechaIso: '2026-11-27T10:00:00.000Z',
  desde: 1,
  hasta: 1000,
  cantidad: 1000,
  digitos: 6,
  prefijo: '',
  DesdeFormateado: '000001',
  HastaFormateado: '001000',
  tituloLateral: 'INVENTARIO',
  anioLateral: '2026',
  impresora: 'Zebra ZT411 (lote inicial)',
  nota: 'Lote inicial ya impreso del 1 al 1000',
}

/**
 * Tope del historial guardado en esta PC. Antes era 200 y las tandas antiguas
 * se olvidaban (salían como "falta imprimir" aunque sí se imprimieron).
 */
export const MAX_HISTORIAL_LOCAL = 20000

/**
 * Ajuste fino de posición en el papel, por impresora, en dots (203 dpi: 8 dots = 1 mm).
 * Positivo = derecha / abajo. Se cambia desde el panel «Ajustar posición» y se guarda
 * en esta PC, para no tener que tocar el código cada vez que se cambia de rollo.
 * Los campos …ColIzq / …ColDer se suman solo a esa etiqueta (ZT411, 2 columnas).
 */
export type AjustePosicion = {
  derechaDots: number
  abajoDots: number
  derechaColIzqDots: number
  abajoColIzqDots: number
  derechaColDerDots: number
  abajoColDerDots: number
}

export const CAMPOS_AJUSTE_POSICION: Array<keyof AjustePosicion> = [
  'derechaDots',
  'abajoDots',
  'derechaColIzqDots',
  'abajoColIzqDots',
  'derechaColDerDots',
  'abajoColDerDots',
]

/**
 * Valores de arranque = lo calibrado a mano hasta el 29/12/2026 en la ZT411:
 * 2.5 mm a la izquierda, 1 mm abajo y la columna derecha 1.5 mm más a la izquierda.
 */
export const AJUSTE_POSICION_DEFECTO: Record<PerfilZpl['id'], AjustePosicion> = {
  zt411: {
    derechaDots: -20,
    abajoDots: 8,
    derechaColIzqDots: 0,
    abajoColIzqDots: 0,
    derechaColDerDots: -12,
    abajoColDerDots: 0,
  },
  zd230: {
    derechaDots: 0,
    abajoDots: 0,
    derechaColIzqDots: 0,
    abajoColIzqDots: 0,
    derechaColDerDots: 0,
    abajoColDerDots: 0,
  },
}

/** Tope del ajuste en cada sentido: 1 cm (80 dots). */
export const AJUSTE_POSICION_MAX_DOTS = 80

const LS_KEY_AJUSTE_POSICION = 'etiquetas-uni:correlativo:ajuste-posicion-v1'

function limitarAjuste(n: unknown): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : 0
  return Math.max(-AJUSTE_POSICION_MAX_DOTS, Math.min(AJUSTE_POSICION_MAX_DOTS, v))
}

export function leerAjustePosicion(perfilId: PerfilZpl['id']): AjustePosicion {
  const defecto = AJUSTE_POSICION_DEFECTO[perfilId] ?? AJUSTE_POSICION_DEFECTO.zd230
  if (typeof window === 'undefined') return defecto
  try {
    const raw = localStorage.getItem(LS_KEY_AJUSTE_POSICION)
    const todo = raw ? (JSON.parse(raw) as Partial<Record<string, Partial<AjustePosicion>>>) : {}
    const g = todo[perfilId]
    if (!g) return defecto
    const r = { ...defecto }
    for (const k of CAMPOS_AJUSTE_POSICION) r[k] = limitarAjuste(g[k] ?? defecto[k])
    return r
  } catch {
    return defecto
  }
}

export function guardarAjustePosicion(perfilId: PerfilZpl['id'], ajuste: AjustePosicion): void {
  if (typeof window === 'undefined') return
  try {
    const raw = localStorage.getItem(LS_KEY_AJUSTE_POSICION)
    const todo = raw ? JSON.parse(raw) : {}
    const r: Partial<AjustePosicion> = {}
    for (const k of CAMPOS_AJUSTE_POSICION) r[k] = limitarAjuste(ajuste[k])
    todo[perfilId] = r
    localStorage.setItem(LS_KEY_AJUSTE_POSICION, JSON.stringify(todo))
  } catch {
    // modo privado
  }
}

export const ESTADO_MEMORIA_INICIAL: EstadoMemoriaCorrelativo = {
  ultimoImpreso: CORRELATIVO_BASE_IMPRESO,
  digitos: 6,
  prefijo: '',
  tituloLateral: 'INVENTARIO',
  anioLateral: '2026',
  historial: [REGISTRO_BASE_1_A_1000],
}

export function leerMemoriaCorrelativo(): EstadoMemoriaCorrelativo {
  if (typeof window === 'undefined') return ESTADO_MEMORIA_INICIAL
  try {
    const raw = localStorage.getItem(LS_KEY_MEMORIA)
    if (!raw) return ESTADO_MEMORIA_INICIAL
    const parsed = JSON.parse(raw) as Partial<EstadoMemoriaCorrelativo>
    const ultimoGuardado =
      typeof parsed.ultimoImpreso === 'number' && parsed.ultimoImpreso >= 0
        ? Math.floor(parsed.ultimoImpreso)
        : 0
    const historialGuardado = Array.isArray(parsed.historial) ? parsed.historial.slice(0, MAX_HISTORIAL_LOCAL) : []
    const tieneBase = historialGuardado.some(
      (r) => r.id === REGISTRO_BASE_1_A_1000.id || (r.desde <= 1 && r.hasta >= CORRELATIVO_BASE_IMPRESO)
    )
    const historial = tieneBase
      ? historialGuardado
      : [...historialGuardado, REGISTRO_BASE_1_A_1000].slice(0, MAX_HISTORIAL_LOCAL)

    return {
      ultimoImpreso: Math.max(CORRELATIVO_BASE_IMPRESO, ultimoGuardado),
      digitos: typeof parsed.digitos === 'number' ? Math.max(1, Math.min(12, parsed.digitos)) : 6,
      prefijo: typeof parsed.prefijo === 'string' ? parsed.prefijo : '',
      tituloLateral:
        typeof parsed.tituloLateral === 'string' && parsed.tituloLateral.trim() !== ''
          ? parsed.tituloLateral
          : 'INVENTARIO',
      anioLateral: typeof parsed.anioLateral === 'string' ? parsed.anioLateral : '2026',
      historial,
    }
  } catch {
    return ESTADO_MEMORIA_INICIAL
  }
}

export function guardarMemoriaCorrelativo(estado: EstadoMemoriaCorrelativo): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(
      LS_KEY_MEMORIA,
      JSON.stringify({
        ...estado,
        historial: estado.historial.slice(0, MAX_HISTORIAL_LOCAL),
      })
    )
  } catch {
    // modo incógnito o cuota llena
  }
}

export function leerPosicionesCorrelativo(): Partial<CajasCorrelativo> | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(LS_KEY_POSICIONES)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function guardarPosicionesCorrelativo(overrides: Partial<CajasCorrelativo>): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(LS_KEY_POSICIONES, JSON.stringify(overrides))
  } catch {
    // modo privado
  }
}

export function cajasCorrelativoEfectivas(
  overrides?: Partial<CajasCorrelativo> | null
): CajasCorrelativo {
  if (!overrides) return CAJAS_CORRELATIVO_BASE
  return {
    cabecera:      { ...CAJAS_CORRELATIVO_BASE.cabecera,      ...overrides.cabecera },
    sello:         { ...CAJAS_CORRELATIVO_BASE.sello,         ...overrides.sello },
    correlativo:   { ...CAJAS_CORRELATIVO_BASE.correlativo,   ...overrides.correlativo },
    barcode:       { ...CAJAS_CORRELATIVO_BASE.barcode,       ...overrides.barcode },
    lateralAnio:   { ...CAJAS_CORRELATIVO_BASE.lateralAnio,   ...overrides.lateralAnio },
    lateralTitulo: { ...CAJAS_CORRELATIVO_BASE.lateralTitulo, ...overrides.lateralTitulo },
  }
}

export function leerEstiloCorrelativo(): EstiloCorrelativo {
  if (typeof window === 'undefined') return ESTILO_CORRELATIVO_BASE
  try {
    const raw = localStorage.getItem(LS_KEY_ESTILO)
    if (!raw) return ESTILO_CORRELATIVO_BASE
    const parsed = JSON.parse(raw) as Partial<EstiloCorrelativo>
    return {
      ...ESTILO_CORRELATIVO_BASE,
      ...parsed,
      fuentePorBloque: {
        ...ESTILO_CORRELATIVO_BASE.fuentePorBloque,
        ...(parsed.fuentePorBloque ?? {}),
      },
      espaciadoPorBloque: {
        ...ESTILO_CORRELATIVO_BASE.espaciadoPorBloque,
        ...(parsed.espaciadoPorBloque ?? {}),
      },
      anchoEscudoDots:
        typeof parsed.anchoEscudoDots === 'number'
          ? Math.max(40, Math.min(140, Math.round(parsed.anchoEscudoDots)))
          : parsed.tamanoEscudo === 'chico'
            ? 62
            : 96,
    }
  } catch {
    return ESTILO_CORRELATIVO_BASE
  }
}

export function guardarEstiloCorrelativo(estilo: EstiloCorrelativo): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(LS_KEY_ESTILO, JSON.stringify(estilo))
  } catch {
    // modo privado
  }
}

// ── Generación ZPL nativa ───────────────────────────────────────────────────

function escaparFD(texto: string): string {
  return texto.replace(/[\\^~]/g, ' ')
}

export function alturaQueEntraCorrelativo(
  lineas: string[],
  ancho: number,
  alturaMax: number,
  factorAnchoExtra = 1
): number {
  const masLarga = lineas.reduce((a, l) => Math.max(a, l.length), 0)
  if (masLarga === 0) return alturaMax
  const factor = FACTOR_ANCHO_FUENTE * Math.max(0.75, factorAnchoExtra)
  const cabe = Math.floor(ancho / (masLarga * factor))
  return Math.max(ALTURA_FUENTE_MIN, Math.min(alturaMax, cabe))
}

function textoCentradoZpl(
  x: number,
  y: number,
  ancho: number,
  altoFuente: number,
  texto: string,
  proporcionAncho = 0.88
): string {
  const limpio = texto.trim()
  if (!limpio) return ''
  const altura = alturaQueEntraCorrelativo([limpio], ancho, altoFuente, proporcionAncho / 0.88)
  const anchoFuente = Math.max(10, Math.round(altura * proporcionAncho))
  return (
    `^FO${x},${y}` +
    `^A0N,${altura},${anchoFuente}` +
    `^FB${ancho},1,0,C,0` +
    `^FD${escaparFD(limpio)}^FS`
  )
}

function textoRotadoZpl(
  x: number,
  y: number,
  ancho: number,
  altoFuente: number,
  texto: string,
  orientacion: 'horario' | 'antihorario',
  proporcionAncho = 0.92
): string {
  const limpio = texto.trim()
  if (!limpio) return ''
  const altura = alturaQueEntraCorrelativo([limpio], ancho, altoFuente, proporcionAncho / 0.92)
  const anchoFuente = Math.max(10, Math.round(altura * proporcionAncho))
  const rotCmd = orientacion === 'horario' ? 'R' : 'B'
  return (
    `^FO${x},${y}` +
    `^A0${rotCmd},${altura},${anchoFuente}` +
    `^FB${ancho},1,0,C,0` +
    `^FD${escaparFD(limpio)}^FS`
  )
}

/** Cuerpo ZPL de UNA etiqueta de correlativo en la columna `offsetX`. */
export function etiquetaCorrelativoZpl(
  codigoFormateado: string,
  offsetX = 0,
  cajas: CajasCorrelativo = CAJAS_CORRELATIVO_BASE,
  tituloLateral = 'INVENTARIO',
  anioLateral = '2026',
  estilo: EstiloCorrelativo = ESTILO_CORRELATIVO_BASE,
  cabeceraTexto = 'UNIVERSIDAD NACIONAL DE INGENIERIA',
  cacheGfa?: Map<string, string | null>,
  logoImg?: HTMLImageElement | null
): string {
  const c = cajas
  const partes: string[] = []
  const rotGfa: 90 | 270 = estilo.orientacionLateral === 'horario' ? 90 : 270

  const obtenerGfa = (clave: string, generar: () => string | null): string | null => {
    if (cacheGfa?.has(clave)) return cacheGfa.get(clave) ?? null
    const res = generar()
    cacheGfa?.set(clave, res)
    return res
  }

  // 1. Cabecera fija/editable en 1 sola línea
  const cabLimpia = cabeceraTexto.trim().toUpperCase() || 'UNIVERSIDAD NACIONAL DE INGENIERIA'
  const cabX = c.cabecera.x + offsetX
  const fuenteCab = FUENTES_PERSONALIZADAS[fuenteEfectivaBloque(estilo, 'cabecera')]
  const espCab = estilo.espaciadoPorBloque?.cabecera ?? 0
  const gfaCab =
    fuenteCab.esCustom || espCab !== 0
      ? obtenerGfa(
          `cab:${cabLimpia}:${c.cabecera.ancho}:${c.cabecera.altoFuente}:${fuenteCab.cssFamily}:${estilo.grosorCabecera}:${espCab}`,
          () =>
            textoAGfaZpl({
              texto: cabLimpia,
              ancho: c.cabecera.ancho,
              alto: c.cabecera.altoFuente + 4,
              fontFamily: fuenteCab.cssFamily,
              fontSize: c.cabecera.altoFuente,
              espaciado: espCab,
              fontWeight: estilo.grosorCabecera === 'negrita' ? 800 : 500,
              rotacion: 0,
            })
        )
      : null

  if (gfaCab) {
    partes.push(`^FO${cabX},${c.cabecera.y}${gfaCab}^FS`)
  } else {
    const cabBase = textoCentradoZpl(
      cabX,
      c.cabecera.y,
      c.cabecera.ancho,
      c.cabecera.altoFuente,
      cabLimpia,
      0.88
    )
    partes.push(
      estilo.grosorCabecera === 'negrita'
        ? cabBase +
            textoCentradoZpl(
              cabX + 1,
              c.cabecera.y,
              c.cabecera.ancho,
              c.cabecera.altoFuente,
              cabLimpia,
              0.88
            )
        : cabBase
    )
  }

  // 2. Escudo UNI a cualquier tamaño (40..140 dots de ancho)
  const dimEscudo = dimensionesEscudoCorrelativo(estilo)
  const sx = c.sello.x + offsetX
  const sy = c.sello.y
  const gfaLogo =
    logoImg && (dimEscudo.anchoDots !== SELLO_CORRELATIVO_ZPL.anchoDots || dimEscudo.altoDots !== SELLO_CORRELATIVO_ZPL.altoDots)
      ? obtenerGfa(`logo:${dimEscudo.anchoDots}x${dimEscudo.altoDots}`, () =>
          imagenAGfaZpl(logoImg, dimEscudo.anchoDots, dimEscudo.altoDots, 148)
        )
      : null
  if (gfaLogo) {
    partes.push(`^FO${sx},${sy}${gfaLogo}^FS`)
  } else {
    const selloFallback = dimEscudo.anchoDots <= 70 ? SELLO_ZPL : SELLO_CORRELATIVO_ZPL
    const selloComp =
      obtenerGfa(`sello-comp:${selloFallback.anchoDots}x${selloFallback.altoDots}`, () =>
        comprimirComandoGfaZpl(selloFallback.comando)
      ) ?? selloFallback.comando
    partes.push(`^FO${sx},${sy}${selloComp}^FS`)
  }

  // 3. Número correlativo grande con fuente + espaciado + proporción personalizables
  const cx = c.correlativo.x + offsetX
  const cy = c.correlativo.y
  const fuenteNum = FUENTES_PERSONALIZADAS[fuenteEfectivaBloque(estilo, 'correlativo')]
  const espNum = estilo.espaciadoPorBloque?.correlativo ?? 0
  const escalaXCustom = Math.max(0.75, Math.min(1.32, estilo.proporcionAnchoNumero / 0.92))
  const gfaNum =
    fuenteNum.esCustom || espNum !== 0
      ? textoAGfaZpl({
          texto: codigoFormateado,
          ancho: c.correlativo.ancho,
          alto: c.correlativo.altoFuente + 6,
          fontFamily: fuenteNum.cssFamily,
          fontSize: c.correlativo.altoFuente,
          escalaX: escalaXCustom,
          espaciado: espNum,
          fontWeight: estilo.grosorNumero === 'extra' ? 900 : estilo.grosorNumero === 'negrita' ? 700 : 500,
          rotacion: 0,
          umbral: estilo.grosorNumero === 'extra' ? 195 : 170,
        })
      : null

  if (gfaNum) {
    partes.push(`^FO${cx},${cy}${gfaNum}^FS`)
  } else {
    const numBase = textoCentradoZpl(
      cx,
      cy,
      c.correlativo.ancho,
      c.correlativo.altoFuente,
      codigoFormateado,
      estilo.proporcionAnchoNumero
    )
    if (estilo.grosorNumero === 'extra') {
      partes.push(
        numBase +
          textoCentradoZpl(
            cx + 1,
            cy,
            c.correlativo.ancho,
            c.correlativo.altoFuente,
            codigoFormateado,
            estilo.proporcionAnchoNumero
          ) +
          textoCentradoZpl(
            cx,
            cy + 1,
            c.correlativo.ancho,
            c.correlativo.altoFuente,
            codigoFormateado,
            estilo.proporcionAnchoNumero
          )
      )
    } else if (estilo.grosorNumero === 'negrita') {
      partes.push(
        numBase +
          textoCentradoZpl(
            cx + 1,
            cy,
            c.correlativo.ancho,
            c.correlativo.altoFuente,
            codigoFormateado,
            estilo.proporcionAnchoNumero
          )
      )
    } else {
      partes.push(numBase)
    }
  }

  // 4. Código de barras Code 128 compacto centrado debajo del número
  const cod = codigoFormateado.trim()
  const bc = layoutBarcode(cod, c.barcode)
  if (bc !== null) {
    const b = c.barcode
    const modo = SIMBOLOGIA_ZPL === 'gs1-128' ? 'D' : 'A'
    partes.push(
      `^FO${b.x + offsetX + bc.centradoDots},${b.y}` +
      `^BY${bc.moduloDots},3,${b.alto}` +
      `^BCN,${b.alto},N,N,N,${modo}` +
      `^FD${escaparFD(cod)}^FS`
    )
  }

  // 5a. Año lateral grande ("2026")
  const anio = anioLateral.trim().toUpperCase()
  if (anio !== '') {
    const ax = c.lateralAnio.x + offsetX
    const fuenteAnio = FUENTES_PERSONALIZADAS[fuenteEfectivaBloque(estilo, 'lateralAnio')]
    const espAnio = estilo.espaciadoPorBloque?.lateralAnio ?? 0
    const gfaAnio =
      fuenteAnio.esCustom || espAnio !== 0
        ? obtenerGfa(
            `anio:${anio}:${c.lateralAnio.ancho}:${c.lateralAnio.altoFuente}:${rotGfa}:${fuenteAnio.cssFamily}:${estilo.grosorAnio}:${espAnio}`,
            () =>
              textoAGfaZpl({
                texto: anio,
                ancho: c.lateralAnio.ancho,
                alto: c.lateralAnio.altoFuente + 4,
                fontFamily: fuenteAnio.cssFamily,
                fontSize: c.lateralAnio.altoFuente,
                espaciado: espAnio,
                fontWeight: estilo.grosorAnio === 'negrita' ? 800 : 500,
                rotacion: rotGfa,
              })
          )
        : null

    if (gfaAnio) {
      partes.push(`^FO${ax},${c.lateralAnio.y}${gfaAnio}^FS`)
    } else {
      const anioBase = textoRotadoZpl(
        ax,
        c.lateralAnio.y,
        c.lateralAnio.ancho,
        c.lateralAnio.altoFuente,
        anio,
        estilo.orientacionLateral,
        0.95
      )
      partes.push(
        estilo.grosorAnio === 'negrita'
          ? anioBase +
              textoRotadoZpl(
                ax,
                c.lateralAnio.y + 1,
                c.lateralAnio.ancho,
                c.lateralAnio.altoFuente,
                anio,
                estilo.orientacionLateral,
                0.95
              )
          : anioBase
      )
    }
  }

  // 5b. Título lateral pequeño al borde externo ("INVENTARIO")
  const titulo = tituloLateral.trim().toUpperCase()
  if (titulo !== '') {
    const tx = c.lateralTitulo.x + offsetX
    const fuenteTit = FUENTES_PERSONALIZADAS[fuenteEfectivaBloque(estilo, 'lateralTitulo')]
    const espTit = estilo.espaciadoPorBloque?.lateralTitulo ?? 0
    const gfaTit =
      fuenteTit.esCustom || espTit !== 0
        ? obtenerGfa(
            `tit:${titulo}:${c.lateralTitulo.ancho}:${c.lateralTitulo.altoFuente}:${rotGfa}:${fuenteTit.cssFamily}:${espTit}`,
            () =>
              textoAGfaZpl({
                texto: titulo,
                ancho: c.lateralTitulo.ancho,
                alto: c.lateralTitulo.altoFuente + 4,
                fontFamily: fuenteTit.cssFamily,
                fontSize: c.lateralTitulo.altoFuente,
                espaciado: espTit,
                fontWeight: 600,
                rotacion: rotGfa,
              })
          )
        : null

    if (gfaTit) {
      partes.push(`^FO${tx},${c.lateralTitulo.y}${gfaTit}^FS`)
    } else {
      partes.push(
        textoRotadoZpl(
          tx,
          c.lateralTitulo.y,
          c.lateralTitulo.ancho,
          c.lateralTitulo.altoFuente,
          titulo,
          estilo.orientacionLateral,
          0.90
        )
      )
    }
  }

  return partes.join('')
}

export type OpcionesLoteCorrelativo = {
  codigos: string[]
  perfilId?: PerfilZpl['id']
  cajas?: CajasCorrelativo
  estilo?: EstiloCorrelativo
  cabeceraTexto?: string
  tituloLateral?: string
  anioLateral?: string
  logoImg?: HTMLImageElement | null
  /** Velocidad de impresión en pulgadas/seg (2, 4 o 6 IPS). Por defecto 4 IPS en ZT411. */
  velocidadIps?: number
  /** Oscuridad térmica ~SD (0..30). Si no se pasa, se ajusta automáticamente a la velocidad. */
  oscuridad?: number
  /** Ajuste fino de posición. Si falta, se lee el guardado para la impresora. */
  ajuste?: AjustePosicion
}

/**
 * Pasa las cajas del diseño a coordenadas del papel restando `origenPapelDots`
 * (ZD230: etiqueta de 5 × 2.5 cm, más chica que el lienzo del diseño).
 */
export function cajasSobrePapel(cajas: CajasCorrelativo, perfil: PerfilZpl): CajasCorrelativo {
  const dx = perfil.origenPapelDots?.x ?? 0
  const dy = perfil.origenPapelDots?.y ?? 0
  const mover = <T extends { x: number; y: number }>(c: T): T => ({
    ...c,
    x: Math.max(0, c.x - dx),
    y: Math.max(0, c.y - dy),
  })
  return {
    cabecera: mover(cajas.cabecera),
    sello: mover(cajas.sello),
    correlativo: mover(cajas.correlativo),
    barcode: mover(cajas.barcode),
    lateralAnio: mover(cajas.lateralAnio),
    lateralTitulo: mover(cajas.lateralTitulo),
  }
}

/** x más chico del diseño: hasta ahí se puede correr a la izquierda (borde del cabezal). */
export function minXCajas(cajas: CajasCorrelativo): number {
  return Math.min(
    cajas.cabecera.x,
    cajas.sello.x,
    cajas.correlativo.x,
    cajas.barcode.x,
    cajas.lateralAnio.x,
    cajas.lateralTitulo.x
  )
}

function bajarCajas(cajas: CajasCorrelativo, dy: number): CajasCorrelativo {
  if (!dy) return cajas
  const m = <T extends { y: number }>(c: T): T => ({ ...c, y: Math.max(0, c.y + dy) })
  return {
    cabecera: m(cajas.cabecera),
    sello: m(cajas.sello),
    correlativo: m(cajas.correlativo),
    barcode: m(cajas.barcode),
    lateralAnio: m(cajas.lateralAnio),
    lateralTitulo: m(cajas.lateralTitulo),
  }
}

/** Genera el ZPL paginado (1 o 2 columnas según perfil) para toda la tanda de correlativos. */
export function zplLoteCorrelativo(opciones: OpcionesLoteCorrelativo): string {
  const perfil = PERFILES_ZPL[opciones.perfilId ?? PERFIL_ZPL_DEFECTO]
  const cajasDiseno = opciones.cajas ?? cajasCorrelativoEfectivas(leerPosicionesCorrelativo())
  const cajas = perfil.id === 'zd230' ? cajasSobrePapel(cajasDiseno, perfil) : cajasDiseno
  const estilo = opciones.estilo ?? leerEstiloCorrelativo()
  const columnas = perfil.columnas
  const despl = perfil.desplazamiento
  const cabeceraTexto = opciones.cabeceraTexto ?? 'UNIVERSIDAD NACIONAL DE INGENIERIA'
  const tituloLat = opciones.tituloLateral ?? 'INVENTARIO'
  const anioLat = opciones.anioLateral ?? '2026'

  const anchoPagina = Math.min(
    perfil.anchoCabezalDots,
    perfil.pasoColumnaDots * (columnas - 1) + perfil.etiquetaDots.ancho
  )
  const ajuste = opciones.ajuste ?? leerAjustePosicion(perfil.id)
  const abajo = Math.max(-120, Math.min(120, Math.round(despl.abajoDots) + ajuste.abajoDots))
  const derecha = Math.max(0, Math.round(despl.derechaDots))

  const velocidad = Math.max(
    2,
    Math.min(10, Math.round(opciones.velocidadIps ?? (perfil.id === 'zt411' ? 4 : perfil.calidad?.velocidadIps ?? 2)))
  )
  // IMPORTANTE: En ZPL II, ^MD se SUMA encima de ~SD (antes ~SD22 + ^MD6 daba 28/30
  // y derretía el ribbon produciendo tinta corrida/manchada). Por eso enviamos ^MD0
  // para que ~SD sea la oscuridad real exacta sin sobrecalentar el cabezal.
  const oscuridadDefecto = perfil.id === 'zt411' ? 18 : perfil.calidad?.oscuridad ?? 20
  const oscuridad = Math.max(10, Math.min(28, Math.round(opciones.oscuridad ?? oscuridadDefecto)))
  const sd = `~SD${oscuridad}`
  const pr = `^PR${velocidad},${velocidad},${velocidad}`
  const md = '^MD0'

  // Corrimiento horizontal. ^LH no admite negativos, así que se suma al origen de
  // cada campo, sin dejar ningún campo en x < 0.
  const minX = minXCajas(cajas)
  const dosCol = columnas > 1
  // Por columna: corrimiento horizontal total (sin pasar el borde izquierdo) y cajas bajadas.
  const xCol = [0, 1].map((col) => {
    const extra = !dosCol ? 0 : col === 0 ? ajuste.derechaColIzqDots : ajuste.derechaColDerDots
    return Math.max(-(minX + col * perfil.pasoColumnaDots), ajuste.derechaDots + extra)
  })
  const cajasCol = [0, 1].map((col) =>
    bajarCajas(cajas, !dosCol ? 0 : col === 0 ? ajuste.abajoColIzqDots : ajuste.abajoColDerDots)
  )

  const cacheGfa = new Map<string, string | null>()
  const paginas: string[] = []
  for (let i = 0; i < opciones.codigos.length; i += columnas) {
    const fila = opciones.codigos.slice(i, i + columnas)
    const cuerpo = fila
      .map((cod, col) =>
        etiquetaCorrelativoZpl(
          cod,
          col * perfil.pasoColumnaDots + (xCol[col] ?? 0),
          cajasCol[col] ?? cajas,
          tituloLat,
          anioLat,
          estilo,
          cabeceraTexto,
          cacheGfa,
          opciones.logoImg
        )
      )
      .join('')

    // ~SD, ^MTT y ^PR solo se envían en la primera fila para que la ZT411
    // imprima de corrido sin pausarse entre pares de etiquetas.
    const esPrimera = i === 0
    paginas.push(
      (esPrimera ? sd : '') +
      '^XA' +
      (esPrimera ? '^MTT' + md + pr : '') +
      '^CI28' +
      `^PW${anchoPagina}` +
      `^LL${perfil.etiquetaDots.alto}` +
      `^LH${derecha},0` +
      `^LT${abajo}` +
      cuerpo +
      '^XZ'
    )
  }

  const restaurar = perfil.calidad?.oscuridadOriginalRestaurar
  const lote = paginas.join('\n')
  return restaurar !== undefined && paginas.length > 0 ? `${lote}\n~SD${restaurar}` : lote
}

/**
 * Una fila separadora (sin correlativo ni código de barras) para reimprimir
 * varios tramos en un mismo rollo: indica dónde va cada tramo para poder
 * cortarlo y pegarlo en su lugar. Se descarta al armar el rollo.
 */
export function zplSeparadorCorrelativo(
  lineasPorColumna: Array<[string, string]>,
  perfilId?: PerfilZpl['id']
): string {
  const perfil = PERFILES_ZPL[perfilId ?? PERFIL_ZPL_DEFECTO]
  const columnas = perfil.columnas
  const anchoPagina = Math.min(
    perfil.anchoCabezalDots,
    perfil.pasoColumnaDots * (columnas - 1) + perfil.etiquetaDots.ancho
  )
  const despl = perfil.desplazamiento
  const ajuste = leerAjustePosicion(perfil.id)
  const abajo = Math.max(-120, Math.min(120, Math.round(despl.abajoDots) + ajuste.abajoDots))
  const derecha = Math.max(0, Math.round(despl.derechaDots))
  const y0 = perfil.origenPapelDots?.y ?? 0
  const limpiar = (t: string) => t.replace(/[\^~]/g, '')

  let cuerpo = ''
  for (let col = 0; col < columnas; col++) {
    const [l1, l2] = lineasPorColumna[col] ?? lineasPorColumna[0] ?? ['', '']
    const x = col * perfil.pasoColumnaDots + 30
    cuerpo +=
      `^FO${x},${y0 + 45}^A0N,34,34^FD${limpiar(l1)}^FS` +
      `^FO${x},${y0 + 105}^A0N,28,28^FD${limpiar(l2)}^FS`
  }
  return (
    '^XA^CI28' +
    `^PW${anchoPagina}` +
    `^LL${perfil.etiquetaDots.alto}` +
    `^LH${derecha},0` +
    `^LT${abajo}` +
    cuerpo +
    '^XZ'
  )
}
