import * as XLSX from 'xlsx'

export type FormatoFuenteCruce = 'xlsx' | 'csv' | 'json' | 'sql' | 'texto'

export type TablaExtraidaCruce = {
  formato: FormatoFuenteCruce
  nombreArchivo: string
  columnas: string[]
  filas: Record<string, string>[]
  columnaSugerida: string
  columnaFechaSugerida: string | null
  advertencia?: string
}

export type CodigoExtraido = {
  filaOrigen: number
  valorOriginal: string
  numero: number
  fecha?: string
}

const NOMBRES_COL_CORRELATIVO = [
  'correlativo',
  'etiqueta',
  'codigo_correlativo',
  'cod_correlativo',
  'nro_etiqueta',
  'num_etiqueta',
  'codigo',
  'barcode',
  'inventario',
  'nro',
  'numero',
  'id_etiqueta',
]

const NOMBRES_COL_FECHA = [
  'fecha',
  'fecha_ingreso',
  'fecha_registro',
  'created_at',
  'date',
  'dia',
]

function normalizarNombreCol(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_')
}

export function extraerNumeroCorrelativo(valor: string, prefijo = ''): number | null {
  let limpio = String(valor ?? '').trim()
  if (!limpio) return null

  const pref = prefijo.trim()
  if (pref && limpio.toUpperCase().startsWith(pref.toUpperCase())) {
    limpio = limpio.slice(pref.length).trim()
  }

  // Quitar comillas o caracteres decorativos al inicio/fin
  limpio = limpio.replace(/^['"`#\s]+|['"`\s]+$/g, '')
  if (!limpio) return null

  // Aceptar dígitos puros (ej. "001001" o "1001") o patrones tipo "UNI-001001"
  if (/^\d{1,12}$/.test(limpio)) {
    const n = parseInt(limpio, 10)
    return n >= 1 ? n : null
  }

  const m = limpio.match(/^(?:[A-Za-z]{1,6}[-_\s]?)?(\d{1,12})$/)
  if (m && m[1]) {
    const n = parseInt(m[1], 10)
    return n >= 1 ? n : null
  }

  return null
}

function sugerirColumnas(
  columnas: string[],
  filas: Record<string, string>[],
  prefijo = ''
): { columnaSugerida: string; columnaFechaSugerida: string | null } {
  if (columnas.length === 0) {
    return { columnaSugerida: '', columnaFechaSugerida: null }
  }

  // 1. Buscar por nombre exacto o parcial para correlativo
  let columnaSugerida = ''
  for (const col of columnas) {
    const norm = normalizarNombreCol(col)
    if (NOMBRES_COL_CORRELATIVO.some((k) => norm === k || norm.includes(k))) {
      columnaSugerida = col
      break
    }
  }

  // 2. Si no hubo coincidencia por nombre, elegir la columna con más números válidos en las primeras 50 filas
  if (!columnaSugerida) {
    let mejorCol = columnas[0] ?? ''
    let mejorPuntaje = -1
    const muestra = filas.slice(0, 50)
    for (const col of columnas) {
      let validos = 0
      for (const fila of muestra) {
        if (extraerNumeroCorrelativo(fila[col] ?? '', prefijo) !== null) {
          validos++
        }
      }
      if (validos > mejorPuntaje) {
        mejorPuntaje = validos
        mejorCol = col
      }
    }
    columnaSugerida = mejorCol
  }

  // 3. Buscar columna de fecha opcional
  let columnaFechaSugerida: string | null = null
  for (const col of columnas) {
    const norm = normalizarNombreCol(col)
    if (NOMBRES_COL_FECHA.some((k) => norm === k || norm.includes(k))) {
      columnaFechaSugerida = col
      break
    }
  }

  return { columnaSugerida, columnaFechaSugerida }
}

function parsearCsvLinea(linea: string, sep: string): string[] {
  const res: string[] = []
  let actual = ''
  let enComillas = false
  for (let i = 0; i < linea.length; i++) {
    const ch = linea[i]
    if (ch === '"') {
      if (enComillas && linea[i + 1] === '"') {
        actual += '"'
        i++
      } else {
        enComillas = !enComillas
      }
    } else if (ch === sep && !enComillas) {
      res.push(actual.trim())
      actual = ''
    } else {
      actual += ch
    }
  }
  res.push(actual.trim())
  return res
}

function parsearCsvTexto(texto: string, nombreArchivo: string, prefijo = ''): TablaExtraidaCruce {
  const lineas = texto
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

  if (lineas.length === 0) {
    return {
      formato: 'csv',
      nombreArchivo,
      columnas: [],
      filas: [],
      columnaSugerida: '',
      columnaFechaSugerida: null,
      advertencia: 'El archivo CSV está vacío.',
    }
  }

  const primera = lineas[0] ?? ''
  const sep =
    (primera.match(/;/g)?.length ?? 0) > (primera.match(/,/g)?.length ?? 0)
      ? ';'
      : primera.includes('\t')
        ? '\t'
        : ','

  const primeraCols = parsearCsvLinea(primera, sep)
  // Determinar si la primera fila es cabecera o ya son datos numéricos
  const primeraPareceDato =
    primeraCols.length === 1 && extraerNumeroCorrelativo(primeraCols[0] ?? '', prefijo) !== null

  const columnas = primeraPareceDato
    ? ['correlativo']
    : primeraCols.map((c, idx) => (c ? c : `col_${idx + 1}`))

  const inicio = primeraPareceDato ? 0 : 1
  const filas: Record<string, string>[] = []
  for (let i = inicio; i < lineas.length; i++) {
    const vals = parsearCsvLinea(lineas[i] ?? '', sep)
    const obj: Record<string, string> = {}
    for (let c = 0; c < columnas.length; c++) {
      const colName = columnas[c]
      if (colName) obj[colName] = vals[c] ?? ''
    }
    filas.push(obj)
  }

  const { columnaSugerida, columnaFechaSugerida } = sugerirColumnas(columnas, filas, prefijo)
  return {
    formato: 'csv',
    nombreArchivo,
    columnas,
    filas,
    columnaSugerida,
    columnaFechaSugerida,
  }
}

function parsearJsonTexto(texto: string, nombreArchivo: string, prefijo = ''): TablaExtraidaCruce {
  const parsed: unknown = JSON.parse(texto.replace(/^\uFEFF/, ''))

  let arreglo: unknown[] | null = null
  if (Array.isArray(parsed)) {
    arreglo = parsed
  } else if (parsed && typeof parsed === 'object') {
    // Buscar primera propiedad que sea un array (ej. { data: [...] }, { rows: [...] })
    for (const val of Object.values(parsed as Record<string, unknown>)) {
      if (Array.isArray(val)) {
        arreglo = val
        break
      }
    }
  }

  if (!arreglo || arreglo.length === 0) {
    return {
      formato: 'json',
      nombreArchivo,
      columnas: [],
      filas: [],
      columnaSugerida: '',
      columnaFechaSugerida: null,
      advertencia: 'El archivo JSON no contiene un listado de registros.',
    }
  }

  // Caso A: array de primitivos ["000001", "000002", 1005]
  if (typeof arreglo[0] !== 'object' || arreglo[0] === null) {
    const filas = arreglo.map((v) => ({ correlativo: String(v ?? '') }))
    return {
      formato: 'json',
      nombreArchivo,
      columnas: ['correlativo'],
      filas,
      columnaSugerida: 'correlativo',
      columnaFechaSugerida: null,
    }
  }

  // Caso B: array de objetos
  const setCols = new Set<string>()
  for (const item of arreglo.slice(0, 100)) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      for (const k of Object.keys(item as Record<string, unknown>)) {
        setCols.add(k)
      }
    }
  }
  const columnas = Array.from(setCols)
  const filas: Record<string, string>[] = []
  for (const item of arreglo) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    const obj: Record<string, string> = {}
    for (const col of columnas) {
      const v = rec[col]
      obj[col] = v === null || v === undefined ? '' : String(v)
    }
    filas.push(obj)
  }

  const { columnaSugerida, columnaFechaSugerida } = sugerirColumnas(columnas, filas, prefijo)
  return {
    formato: 'json',
    nombreArchivo,
    columnas,
    filas,
    columnaSugerida,
    columnaFechaSugerida,
  }
}

/** Divide una lista de valores SQL respetando comillas simples escapadas ('a''b', 123, NULL). */
function dividirValoresTuplaSql(contenido: string): string[] {
  const res: string[] = []
  let actual = ''
  let enComilla = false
  for (let i = 0; i < contenido.length; i++) {
    const ch = contenido[i]
    if (ch === "'" && contenido[i - 1] !== '\\') {
      if (enComilla && contenido[i + 1] === "'") {
        actual += "'"
        i++
      } else {
        enComilla = !enComilla
      }
    } else if (ch === ',' && !enComilla) {
      res.push(actual.trim())
      actual = ''
    } else {
      actual += ch
    }
  }
  res.push(actual.trim())
  return res.map((v) => {
    if (v.toUpperCase() === 'NULL') return ''
    return v.replace(/^['"`]|['"`]$/g, '').trim()
  })
}

/**
 * Extrae filas de sentencias `INSERT INTO tabla (col1, col2) VALUES (...), (...);`
 * (compatible con dumps de MySQL, PostgreSQL, SQL Server y SQLite).
 */
function parsearSqlTexto(texto: string, nombreArchivo: string, prefijo = ''): TablaExtraidaCruce {
  // Quitar comentarios SQL de línea (-- ...) y de bloque (/* ... */)
  const sinComentarios = texto
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\r\n]*/g, ' ')

  const regexInsert =
    /INSERT\s+INTO\s+[^\s(]+(?:\s*\(([^)]+)\))?\s*VALUES\s*([\s\S]*?);/gi

  let columnas: string[] = []
  const filas: Record<string, string>[] = []

  let match: RegExpExecArray | null
  while ((match = regexInsert.exec(sinComentarios)) !== null) {
    const colsRaw = match[1]
    const valuesRaw = match[2] ?? ''

    let colsSentencia: string[] = []
    if (colsRaw) {
      colsSentencia = colsRaw
        .split(',')
        .map((c) => c.trim().replace(/^[`"\[]|[`"\]]$/g, ''))
        .filter(Boolean)
    }

    // Extraer cada tupla (...) respetando comillas simples
    const tuplas: string[] = []
    let profundidad = 0
    let enComilla = false
    let inicioTupla = -1
    for (let i = 0; i < valuesRaw.length; i++) {
      const ch = valuesRaw[i]
      if (ch === "'" && valuesRaw[i - 1] !== '\\') {
        if (enComilla && valuesRaw[i + 1] === "'") {
          i++
        } else {
          enComilla = !enComilla
        }
      } else if (!enComilla) {
        if (ch === '(') {
          if (profundidad === 0) inicioTupla = i + 1
          profundidad++
        } else if (ch === ')') {
          profundidad--
          if (profundidad === 0 && inicioTupla >= 0) {
            tuplas.push(valuesRaw.slice(inicioTupla, i))
            inicioTupla = -1
          }
        }
      }
    }

    for (const t of tuplas) {
      const vals = dividirValoresTuplaSql(t)
      if (colsSentencia.length === 0) {
        colsSentencia = vals.map((_, idx) => `col_${idx + 1}`)
      }
      if (columnas.length === 0) {
        columnas = colsSentencia
      }
      const obj: Record<string, string> = {}
      for (let i = 0; i < colsSentencia.length; i++) {
        const colName = colsSentencia[i]
        if (colName) obj[colName] = vals[i] ?? ''
      }
      filas.push(obj)
    }
  }

  if (filas.length === 0) {
    return {
      formato: 'sql',
      nombreArchivo,
      columnas: [],
      filas: [],
      columnaSugerida: '',
      columnaFechaSugerida: null,
      advertencia:
        'No se encontraron sentencias INSERT INTO ... VALUES (...); en el archivo SQL.',
    }
  }

  const { columnaSugerida, columnaFechaSugerida } = sugerirColumnas(columnas, filas, prefijo)
  return {
    formato: 'sql',
    nombreArchivo,
    columnas,
    filas,
    columnaSugerida,
    columnaFechaSugerida,
  }
}

export async function parsearArchivoCruce(
  archivo: File,
  prefijo = ''
): Promise<TablaExtraidaCruce> {
  const nombre = archivo.name
  const ext = nombre.split('.').pop()?.toLowerCase() ?? ''

  if (ext === 'xlsx' || ext === 'xls') {
    const buf = await archivo.arrayBuffer()
    const wb = XLSX.read(buf, { type: 'array' })
    const primeraHoja = wb.SheetNames[0]
    if (!primeraHoja) {
      return {
        formato: 'xlsx',
        nombreArchivo: nombre,
        columnas: [],
        filas: [],
        columnaSugerida: '',
        columnaFechaSugerida: null,
        advertencia: 'El archivo Excel no contiene hojas.',
      }
    }
    const ws = wb.Sheets[primeraHoja]
    if (!ws) {
      return {
        formato: 'xlsx',
        nombreArchivo: nombre,
        columnas: [],
        filas: [],
        columnaSugerida: '',
        columnaFechaSugerida: null,
        advertencia: 'No se pudo leer la primera hoja del Excel.',
      }
    }
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
      defval: '',
      raw: false,
    })

    if (rawRows.length === 0) {
      return {
        formato: 'xlsx',
        nombreArchivo: nombre,
        columnas: [],
        filas: [],
        columnaSugerida: '',
        columnaFechaSugerida: null,
        advertencia: 'La hoja de Excel no tiene filas de datos.',
      }
    }

    const setCols = new Set<string>()
    for (const r of rawRows.slice(0, 50)) {
      for (const k of Object.keys(r)) setCols.add(k)
    }
    const columnas = Array.from(setCols)
    const filas: Record<string, string>[] = rawRows.map((r) => {
      const obj: Record<string, string> = {}
      for (const col of columnas) {
        const v = r[col]
        obj[col] = v === null || v === undefined ? '' : String(v).trim()
      }
      return obj
    })

    const { columnaSugerida, columnaFechaSugerida } = sugerirColumnas(columnas, filas, prefijo)
    return {
      formato: 'xlsx',
      nombreArchivo: nombre,
      columnas,
      filas,
      columnaSugerida,
      columnaFechaSugerida,
    }
  }

  const texto = await archivo.text()
  if (ext === 'json') {
    return parsearJsonTexto(texto, nombre, prefijo)
  }
  if (ext === 'sql') {
    return parsearSqlTexto(texto, nombre, prefijo)
  }
  return parsearCsvTexto(texto, nombre, prefijo)
}

export function parsearTextoPegadoCruce(texto: string, prefijo = ''): TablaExtraidaCruce {
  const limpio = texto.trim()
  if (!limpio) {
    return {
      formato: 'texto',
      nombreArchivo: 'Lista pegada',
      columnas: [],
      filas: [],
      columnaSugerida: '',
      columnaFechaSugerida: null,
    }
  }

  // Detección automática si el usuario pegó JSON o SQL directamente
  if (limpio.startsWith('[') || limpio.startsWith('{')) {
    try {
      return parsearJsonTexto(limpio, 'JSON pegado', prefijo)
    } catch {
      // continuar como texto plano
    }
  }
  if (/INSERT\s+INTO\s+/i.test(limpio)) {
    const resSql = parsearSqlTexto(limpio, 'SQL pegado', prefijo)
    if (resSql.filas.length > 0) return resSql
  }

  // Texto plano: separar por saltos de línea, comas, punto y coma o tabulaciones
  const tokens = limpio
    .split(/[\r\n,;\t\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)

  const filas = tokens.map((t) => ({ correlativo: t }))
  return {
    formato: 'texto',
    nombreArchivo: 'Lista pegada',
    columnas: ['correlativo'],
    filas,
    columnaSugerida: 'correlativo',
    columnaFechaSugerida: null,
  }
}

export function extraerCodigosDeTabla(
  tabla: TablaExtraidaCruce,
  columnaCodigo: string,
  columnaFecha: string | null,
  prefijo = ''
): { codigos: CodigoExtraido[]; ignorados: number } {
  const codigos: CodigoExtraido[] = []
  let ignorados = 0

  tabla.filas.forEach((fila, idx) => {
    const valorOriginal = (fila[columnaCodigo] ?? '').trim()
    if (!valorOriginal) {
      ignorados++
      return
    }
    const numero = extraerNumeroCorrelativo(valorOriginal, prefijo)
    if (numero === null) {
      ignorados++
      return
    }
    const fecha = columnaFecha ? (fila[columnaFecha] ?? '').trim() || undefined : undefined
    codigos.push({
      filaOrigen: idx + 1,
      valorOriginal,
      numero,
      fecha,
    })
  })

  return { codigos, ignorados }
}
