/**
 * Cliente de Zebra Browser Print.
 *
 * POR QUÉ HACE FALTA: el navegador no abre conexiones TCP, así que no puede
 * mandarle ZPL a la impresora por su IP. Y aunque las Zebra Link-OS aceptan ZPL
 * por HTTP, Chrome PROHÍBE que una página HTTPS le hable a una dirección HTTP
 * de la red local. Browser Print es un servicio en la PC del usuario que recibe
 * por localhost y reenvía a la impresora.
 *
 * ESTADO REAL, medido contra el agente andando (Chrome 150):
 *
 *   localhost:3000 (http) ──✓── localhost:9100 y 9101      anda sin tocar nada
 *   Vercel (https)        ──✗── localhost:9101             lo frena el navegador
 *
 * Lo de Vercel NO es CORS ni el certificado: con `--disable-features=
 * LocalNetworkAccessChecks` el mismo pedido devuelve 200. Es **Local Network
 * Access**, la protección de Chrome que exige permiso para que un sitio público
 * hable con la red local o loopback:
 *
 *   «blocked by CORS policy: Permission was denied for this request to access
 *    the `loopback` address space»
 *
 * O sea que `localhost` YA NO es un pase libre desde un sitio público: Chrome lo
 * puso detrás de un permiso. En headless se auto-deniega; falta confirmar con un
 * usuario real si aparece un cartel de «permitir» que se pueda aceptar.
 *
 * Además Browser Print trae un certificado AUTOFIRMADO en 9101: hay que
 * aceptarlo una vez visitando https://localhost:9101 (necesario pero NO
 * suficiente — lo de arriba sigue aplicando).
 *
 * Se le habla a la API HTTP directamente en vez de incluir la librería JS de
 * Zebra: evita meter un blob minificado sin auditar en el repo, y así el código
 * queda tipado.
 */

/** Un dispositivo tal como lo describe Browser Print. Se reenvía tal cual. */
export type DispositivoZebra = {
  name: string
  uid: string
  connection: string
  deviceType: string
  provider: string
  manufacturer?: string
  version?: number
}

/**
 * Bases posibles del agente local.
 *
 * Browser Print escucha en 9100 (http) y 9101 (https). Desde una página HTTPS
 * SOLO sirve la de 9101: pedirle a http:// sería contenido mixto y el navegador
 * lo bloquea. Desde http (por ejemplo el servidor de la oficina) sirven las dos.
 */
export function basesPosibles(): string[] {
  const esHttps = typeof location !== 'undefined' && location.protocol === 'https:'
  return esHttps
    ? ['https://localhost:9101']
    : ['http://localhost:9100', 'https://localhost:9101']
}

/**
 * Corta la espera: si Browser Print no está, no tiene sentido colgarse.
 *
 * Los 10 s de `/available` no son de más: el agente es un servicio Java que hace
 * descubrimiento de dispositivos, y en frío tarda. Medido: 1.6 s ya caliente,
 * pero la primera llamada tras arrancar se pasó de 5 s.
 */
async function pedir(url: string, init?: RequestInit, msEspera = 10000): Promise<Response> {
  const control = new AbortController()
  const reloj = setTimeout(() => control.abort(), msEspera)
  try {
    return await fetch(url, { ...init, signal: control.signal })
  } finally {
    clearTimeout(reloj)
  }
}

export class ErrorBrowserPrint extends Error {
  /** true si el agente ni siquiera responde (probablemente no está instalado). */
  readonly agenteAusente: boolean
  constructor(mensaje: string, agenteAusente = false) {
    super(mensaje)
    this.name = 'ErrorBrowserPrint'
    this.agenteAusente = agenteAusente
  }
}

/**
 * Encuentra el agente local. Devuelve la base que responde, o null.
 * Se prueban las bases en orden y gana la primera que contesta.
 */
export async function buscarAgente(): Promise<string | null> {
  for (const base of basesPosibles()) {
    try {
      // Sin recortar el tiempo: si el agente NO está, el navegador rechaza la
      // conexión al instante y no se espera nada. Pero si está, `/available`
      // hace descubrimiento de dispositivos y tarda — 1.5 s medido en caliente
      // y más de 5 s en frío. Con un tope corto se lo daba por ausente estando
      // ahí, que es exactamente el error que tenía esto (3 s no alcanzaban).
      const r = await pedir(`${base}/available`, { method: 'GET' })
      if (r.ok) return base
    } catch {
      // Sin agente en esa base: se prueba la siguiente.
    }
  }
  return null
}

type RespuestaDisponibles = { printer?: DispositivoZebra[]; other?: DispositivoZebra[] }

/** Impresoras que ve Browser Print en esta PC. */
export async function listarImpresoras(base: string): Promise<DispositivoZebra[]> {
  const r = await pedir(`${base}/available`)
  if (!r.ok) throw new ErrorBrowserPrint(`Browser Print respondió ${r.status}`)
  const datos = (await r.json()) as RespuestaDisponibles
  return datos.printer ?? []
}

/**
 * La impresora marcada como predeterminada en Browser Print, si hay.
 *
 * OJO: cuando no hay ninguna elegida, el agente NO devuelve vacío ni 404 —
 * devuelve 200 con `{}`. Sin mirar el `uid` eso pasaba por una impresora válida
 * y dejaba el selector apuntando a la nada (comprobado contra el agente real).
 */
export async function impresoraPorDefecto(base: string): Promise<DispositivoZebra | null> {
  try {
    const r = await pedir(`${base}/default?type=printer`)
    if (!r.ok) return null
    const texto = (await r.text()).trim()
    if (texto === '') return null
    const d = JSON.parse(texto) as Partial<DispositivoZebra>
    return typeof d.uid === 'string' && d.uid !== '' ? (d as DispositivoZebra) : null
  } catch {
    return null
  }
}

/**
 * Traduce los errores técnicos de Browser Print a mensajes accionables en
 * español. La persona que lee esto es personal administrativo, no técnico.
 */
function mensajeDeError(status: number, cuerpo: string): string {
  const cl = cuerpo.toLowerCase()
  if (cl.includes('connection closed') || cl.includes('writing to port')) {
    return (
      `La impresora cerró la conexión USB (${status}). ` +
      'Pruebe lo siguiente:\n' +
      '1. Desconecte y reconecte el cable USB.\n' +
      '2. Si la ZD230 aparece en «Dispositivos e impresoras» de Windows, ' +
      'clic derecho → «Ver qué se está imprimiendo» y cancele todo.\n' +
      '3. Reinicie Zebra Browser Print (bandeja del sistema → cerrar → abrir).\n' +
      '4. Si nada funciona, apague y encienda la impresora.'
    )
  }
  if (cl.includes('unable to establish connection') || cl.includes('failed to write to device')) {
    return (
      `No se pudo conectar a la impresora de red (${status}). ` +
      'Pasos para solucionarlo:\n' +
      '1. Verifique en la pantalla táctil de la Zebra ZT411 si la IP sigue siendo 172.16.4.245 o si cambió.\n' +
      '2. Compruebe si la impresora está en estado "PAUSE", con luz roja/ámbar o tapa abierta.\n' +
      '3. Apague la impresora Zebra, espere 5 segundos y vuelva a encenderla para liberar el puerto 9100.\n' +
      '4. En la bandeja del sistema de Windows, haga clic derecho en Zebra Browser Print → Salir y vuelva a abrirlo.'
    )
  }
  return `Browser Print rechazó el trabajo (${status}: ${cuerpo})`
}

/**
 * Manda ZPL crudo a la impresora.
 *
 * FLUJO ROBUSTO (v2):
 *
 * 1. PRE-VUELO: envía ^XA^XZ (formato vacío, no gasta etiqueta) para confirmar
 *    que la impresora REALMENTE responde ahora mismo. Si falla, se reintenta
 *    hasta 3 veces con pausa de 2 s — la ZT411 de red a menudo necesita un
 *    segundo intento para despertarse del estado idle.
 *
 * 2. ENVÍO: manda el ZPL real. Si falla por corte de conexión (USB o red),
 *    reintenta hasta 4 veces.
 *
 * Errores recuperables (se reintentan):
 *  - "connection closed" (USB: el driver de Windows le ganó al agente)
 *  - "unable to establish connection" (red: el puerto 9100 está ocupado/idle)
 *  - "failed to write to device" (red: la impresora no aceptó la conexión TCP)
 *
 * Errores definitivos (NO se reintentan):
 *  - "not found" / "device not" (la impresora no existe)
 *  - Cualquier otro error desconocido
 */
export async function enviarZpl(
  base: string,
  dispositivo: DispositivoZebra,
  zpl: string
): Promise<void> {
  const hacerWrite = async (data: string, timeout = 15000): Promise<Response> =>
    pedir(
      `${base}/write`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device: dispositivo, data }),
      },
      timeout
    )

  const esErrorTransitorio = (texto: string): boolean => {
    const cl = texto.toLowerCase()
    return (
      cl.includes('connection closed') ||
      cl.includes('unable to establish connection') ||
      cl.includes('failed to write to device') ||
      cl.includes('writing to port')
    )
  }

  // ── PASO 1: PRE-VUELO — confirmar que la impresora responde ──
  const MAX_PREVUELO = 3
  let prevueloOk = false
  let ultimoStatus = 0
  let ultimoCuerpo = ''
  for (let i = 0; i < MAX_PREVUELO; i++) {
    try {
      const r = await hacerWrite('^XA^XZ', 8000)
      if (r.ok) { prevueloOk = true; break }
      ultimoStatus = r.status
      ultimoCuerpo = await r.text()
      if (!esErrorTransitorio(ultimoCuerpo)) break // Error definitivo
    } catch {
      ultimoStatus = 0
      ultimoCuerpo = 'Sin respuesta del agente'
    }
    if (i < MAX_PREVUELO - 1) await new Promise((ok) => setTimeout(ok, 2000))
  }

  if (!prevueloOk) {
    throw new ErrorBrowserPrint(mensajeDeError(ultimoStatus, ultimoCuerpo))
  }

  // ── PASO 2: ENVÍO REAL del ZPL del lote (en bloques para evitar cortes en lotes grandes) ──
  const dividirEnBloques = (raw: string, maxPaginasPorBloque = 12): string[] => {
    const paginas = raw.match(/[\s\S]*?\^XZ/g)
    if (!paginas || paginas.length <= maxPaginasPorBloque) return [raw]
    const resto = raw.slice(paginas.join('').length)
    const bloques: string[] = []
    for (let i = 0; i < paginas.length; i += maxPaginasPorBloque) {
      bloques.push(paginas.slice(i, i + maxPaginasPorBloque).join('\n'))
    }
    if (resto.trim() !== '') {
      bloques[bloques.length - 1] += `\n${resto.trim()}`
    }
    return bloques
  }

  const bloques = dividirEnBloques(zpl, 12)
  const MAX_INTENTOS = 4
  for (const bloque of bloques) {
    let enviado = false
    for (let i = 0; i < MAX_INTENTOS; i++) {
      const r = await hacerWrite(bloque, 25000)
      if (r.ok) {
        enviado = true
        break
      }
      ultimoStatus = r.status
      ultimoCuerpo = await r.text()
      if (!esErrorTransitorio(ultimoCuerpo)) break
      if (i < MAX_INTENTOS - 1) await new Promise((ok) => setTimeout(ok, 1500))
    }
    if (!enviado) {
      throw new ErrorBrowserPrint(mensajeDeError(ultimoStatus, ultimoCuerpo))
    }
  }
}

/**
 * Prueba que se puede escribir a la impresora sin gastar etiqueta.
 * Envía `^XA^XZ` (formato vacío): la impresora lo acepta y no avanza papel.
 * Devuelve `true` si fue aceptado, o lanza con mensaje descriptivo.
 */
export async function probarConexion(
  base: string,
  dispositivo: DispositivoZebra
): Promise<boolean> {
  await enviarZpl(base, dispositivo, '^XA^XZ')
  return true
}

/**
 * Manda el comando de calibración de papel/etiqueta (~JC) a la impresora.
 * Fuerza a la Zebra a medir el largo de la etiqueta actual.
 */
export async function calibrarImpresora(
  base: string,
  dispositivo: DispositivoZebra
): Promise<boolean> {
  await enviarZpl(base, dispositivo, '~JC')
  return true
}

// ── Impresión por USB controlada (ZD230) ─────────────────────────────────────

/** Lo que dice la impresora con ~HS (no imprime ni avanza papel). */
export type EstadoFisicoZebra = {
  sinPapel: boolean
  enPausa: boolean
  tapaAbierta: boolean
  sinRibbon: boolean
  /** Etiquetas recibidas que todavía no empezó a imprimir. */
  enCola: number
}

/** Interpreta la respuesta de ~HS; null si llegó vacía o incompleta. */
export function interpretarEstadoHs(texto: string): EstadoFisicoZebra | null {
  const lineas = texto
    .replace(/[\x02\x03]/g, '')
    .split(/[\r\n]+/)
    .map((l) => l.trim().split(','))
  // Línea 1: 12 campos; línea 2: 11 campos. Se toma la respuesta más reciente.
  let i = -1
  for (let k = 0; k + 1 < lineas.length; k++) {
    if (lineas[k]?.length === 12 && lineas[k + 1]?.length === 11) i = k
  }
  const l1 = lineas[i]
  const l2 = lineas[i + 1]
  if (i < 0 || !l1 || !l2) return null
  const enCola = Number(l1[4])
  if (!Number.isFinite(enCola)) return null
  return {
    sinPapel: l1[1] === '1',
    enPausa: l1[2] === '1',
    tapaAbierta: l2[2] === '1',
    sinRibbon: l2[3] === '1',
    enCola,
  }
}

const MENSAJE_TRABADA =
  'La impresora no responde. Apágala, espera 5 segundos, enciéndela con el rollo bien puesto y vuelve a intentar.'

async function escribirUna(base: string, dispositivo: DispositivoZebra, data: string, ms: number) {
  let r: Response
  try {
    r = await pedir(
      `${base}/write`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device: dispositivo, data }),
      },
      ms
    )
  } catch {
    throw new ErrorBrowserPrint(MENSAJE_TRABADA)
  }
  if (!r.ok) throw new ErrorBrowserPrint(mensajeDeError(r.status, await r.text()))
}

export async function leerEstadoFisico(
  base: string,
  dispositivo: DispositivoZebra
): Promise<EstadoFisicoZebra> {
  for (let intento = 0; intento < 3; intento++) {
    await escribirUna(base, dispositivo, '~HS', 10000)
    let acumulado = ''
    for (let k = 0; k < 4; k++) {
      await new Promise((ok) => setTimeout(ok, 200))
      try {
        const r = await pedir(
          `${base}/read`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ device: dispositivo }),
          },
          5000
        )
        if (r.ok) acumulado += await r.text()
      } catch {
        break
      }
      const estado = interpretarEstadoHs(acumulado)
      if (estado) return estado
    }
  }
  throw new ErrorBrowserPrint(MENSAJE_TRABADA)
}

/**
 * Espera a que la impresora esté lista y con como mucho `maxEnCola` etiquetas
 * por imprimir. Si falta papel/ribbon, avisa y sigue esperando a que lo cambien.
 * Devuelve false si el usuario pidió detener.
 */
export async function esperarImpresoraLista(
  base: string,
  dispositivo: DispositivoZebra,
  maxEnCola: number,
  opciones: { detener: () => boolean; avisar: (problema: string | null) => void }
): Promise<boolean> {
  for (;;) {
    if (opciones.detener()) return false
    const e = await leerEstadoFisico(base, dispositivo)
    const problema = e.sinPapel
      ? 'Se acabó el papel. Cambia el rollo, cierra la tapa y pulsa el botón de la impresora'
      : e.tapaAbierta
        ? 'La tapa está abierta. Ciérrala'
        : e.sinRibbon
          ? 'Se acabó el ribbon. Cámbialo'
          : e.enPausa
            ? 'La impresora está en pausa. Pulsa su botón para reanudar'
            : null
    if (!problema && e.enCola <= maxEnCola) return true
    opciones.avisar(problema)
    await new Promise((ok) => setTimeout(ok, problema ? 1500 : 400))
  }
}

/**
 * Escribe ZPL por USB SIN el pre-vuelo ^XA^XZ de enviarZpl (en la ZD230 ese
 * formato vacío puede sacar una etiqueta en blanco) y sin reintentos, que
 * podrían duplicar etiquetas.
 */
export async function escribirZplUsb(
  base: string,
  dispositivo: DispositivoZebra,
  zpl: string
): Promise<void> {
  await escribirUna(base, dispositivo, zpl, 25000)
}

/**
 * Desatora la impresora: ~JA cancela todo lo pendiente (incluido un formato a
 * medio recibir que deja la Zebra en «RECIBIENDO DATA») y ~PS la despausa.
 *
 * Va por Browser Print (no por el servidor) para que funcione también desde la
 * versión publicada en Vercel, que no puede ver la red interna 172.16.x.
 * Sin pre-vuelo: si la impresora está trabada, un ^XA^XZ previo podría quedar
 * esperando detrás del formato colgado.
 */
export async function desatorarImpresora(
  base: string,
  dispositivo: DispositivoZebra = DISPOSITIVO_RED_ZT411
): Promise<void> {
  const r = await pedir(
    `${base}/write`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device: dispositivo, data: '~JA\n~PS\n' }),
    },
    8000
  )
  if (!r.ok) throw new ErrorBrowserPrint(mensajeDeError(r.status, await r.text()))
}

/** Dónde vive el instalador de Browser Print (verificado: responde 200). */
export const URL_DESCARGA_BROWSER_PRINT =
  'https://www.zebra.com/us/en/support-downloads/software/printer-software/browser-print.html'

/** Guía de instalación de Zebra para Windows (verificado: responde 200). */
export const URL_GUIA_ZEBRA_WINDOWS = 'https://support.zebra.com/article/000019120'

export type ResultadoPrueba = 'ok' | 'falla' | 'sin-probar'

/**
 * Diagnóstico detallado, para la página de ayuda. A diferencia de
 * `inspeccionarAgente` (que solo necesita saber si se puede imprimir), acá
 * interesa QUÉ falla: no es lo mismo «no está instalado» que «está pero falta
 * aceptar el certificado». Desde una página HTTPS los dos síntomas son
 * idénticos (un «Failed to fetch» pelado), así que se prueban los dos puertos
 * por separado y se deduce del par de resultados.
 */
export type Diagnostico = {
  /** La página desde la que se diagnostica: cambia qué puertos son utilizables. */
  esHttps: boolean
  /** Puerto 9100, sin cifrar. Inútil desde HTTPS, pero delata si el agente vive. */
  http: ResultadoPrueba
  /** Puerto 9101, con TLS. Es el único que sirve desde HTTPS. */
  https: ResultadoPrueba
  impresoras: DispositivoZebra[]
  /** Qué hacer, ya masticado para mostrar. */
  veredicto:
    | 'todo-ok'
    | 'sin-agente'
    | 'falta-certificado'
    | 'sin-impresoras'
    | 'falta-permiso-o-agente'
}

async function pruebaBase(base: string): Promise<{ r: ResultadoPrueba; impresoras: DispositivoZebra[] }> {
  try {
    const res = await pedir(`${base}/available`, { method: 'GET' })
    if (!res.ok) return { r: 'falla', impresoras: [] }
    const datos = (await res.json()) as RespuestaDisponibles
    return { r: 'ok', impresoras: datos.printer ?? [] }
  } catch {
    return { r: 'falla', impresoras: [] }
  }
}

export async function diagnosticar(): Promise<Diagnostico> {
  const esHttps = typeof location !== 'undefined' && location.protocol === 'https:'

  // Desde HTTPS no se puede ni intentar el 9100: sería contenido mixto y el
  // navegador lo corta antes de salir. Se marca «sin-probar» en vez de mentir
  // diciendo que falló.
  const http = esHttps ? { r: 'sin-probar' as const, impresoras: [] } : await pruebaBase('http://localhost:9100')
  const https = await pruebaBase('https://localhost:9101')

  const impresoras = https.r === 'ok' ? https.impresoras : http.impresoras
  const alguno = https.r === 'ok' || http.r === 'ok'

  let veredicto: Diagnostico['veredicto']
  if (alguno && impresoras.length === 0) veredicto = 'sin-impresoras'
  else if (esHttps && https.r === 'ok') veredicto = 'todo-ok'
  else if (!esHttps && alguno) veredicto = 'todo-ok'
  // El agente vive (contesta por 9100) pero el 9101 no: es el certificado.
  else if (http.r === 'ok' && https.r === 'falla') veredicto = 'falta-certificado'
  // Desde HTTPS no se puede distinguir «no instalado» de «falta el permiso de
  // red local», porque el navegador da el mismo error para los dos.
  else if (esHttps) veredicto = 'falta-permiso-o-agente'
  else veredicto = 'sin-agente'

  return { esHttps, http: http.r, https: https.r, impresoras, veredicto }
}

export type EstadoAgente =
  | { hay: false; motivo: string; puedeSerCertificado: boolean }
  | { hay: true; base: string; impresoras: DispositivoZebra[]; porDefecto: DispositivoZebra | null }

/** Sobre HTTPS solo se puede llegar al agente por su puerto 9101, que va con TLS. */
function paginaHttps(): boolean {
  return typeof location !== 'undefined' && location.protocol === 'https:'
}

/**
 * Dispositivo de red construido manualmente para la ZT411.
 *
 * Browser Print acepta en `/write` un objeto device arbitrario — no hace falta
 * que esté "registrado" en la configuración del agente. Basta con que los
 * campos `uid` y `connection` identifiquen correctamente a dónde mandar el
 * dato. Verificado: si el agente puede alcanzar la IP:puerto, el write pasa.
 *
 * Esto permite que la app FUNCIONE SIN que el usuario haya ido a Settings →
 * Manage → Add. El agente actúa de proxy TCP transparente.
 */
const DISPOSITIVO_RED_ZT411: DispositivoZebra = {
  name: 'ZT411-203dpi (172.16.4.245)',
  uid: '172.16.4.245',
  connection: 'network',
  deviceType: 'printer',
  provider: 'com.zebra.ds.webdriver.desktop.provider.NetworkPrinterProvider',
  manufacturer: 'Zebra Technologies',
  version: 2,
}

/**
 * Intenta usar la impresora de red directamente, sin que esté registrada.
 *
 * Envía un formato vacío (^XA^XZ) — no gasta etiqueta, no avanza papel.
 * Si el write devuelve 200, la impresora existe y el agente la alcanza.
 */
async function intentarDispositivoRedDirecto(base: string): Promise<DispositivoZebra | null> {
  try {
    const r = await pedir(
      `${base}/write`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device: DISPOSITIVO_RED_ZT411, data: '^XA^XZ' }),
      },
      8000
    )
    if (r.ok) return DISPOSITIVO_RED_ZT411
    // Si el write falla con 500 pero menciona la IP, el agente SÍ intentó
    // llegar a la impresora pero esta no respondió (apagada / IP cambió).
    return null
  } catch {
    return null
  }
}

/** Todo lo que la UI necesita saber del agente, en una sola llamada. */
export async function inspeccionarAgente(): Promise<EstadoAgente> {
  const base = await buscarAgente()
  if (base === null) {
    return {
      hay: false,
      puedeSerCertificado: paginaHttps(),
      motivo: paginaHttps()
        ? 'No se pudo hablar con Zebra Browser Print. O no está instalado en esta computadora, o está andando pero falta aceptar su certificado de seguridad.'
        : 'No se encontró Zebra Browser Print en esta computadora. Hay que instalarlo para poder imprimir desde el navegador.',
    }
  }
  try {
    const registradas = await listarImpresoras(base)

    // ── CAMINO NORMAL: Browser Print ya tiene impresoras registradas ──
    if (registradas.length > 0) {
      // Entradas de red viejas (p. ej. «IMPRESORA» en 172.16.4.8, la IP que la
      // ZT411 tenía antes) quedan guardadas en Browser Print y, si eran la
      // predeterminada, la app mandaba ahí y no imprimía nada. Por eso: la ZT411
      // con su IP actual va SIEMPRE primera, y una impresora de red con otra IP
      // nunca puede quedar como predeterminada. Las USB (ZD230) no se tocan.
      const ipActual = DISPOSITIVO_RED_ZT411.uid
      const esZt411Actual = (d: DispositivoZebra) => d.uid.split(':')[0] === ipActual
      const esRedVieja = (d: DispositivoZebra) => d.connection === 'network' && !esZt411Actual(d)
      const zt411 = registradas.find(esZt411Actual) ?? DISPOSITIVO_RED_ZT411
      const impresoras = [zt411, ...registradas.filter((d) => d !== zt411 && !esRedVieja(d))]
      const def = await impresoraPorDefecto(base)
      const porDefecto = def === null || esRedVieja(def) ? zt411 : def
      return { hay: true, base, impresoras, porDefecto }
    }

    // ── AUTO-CONEXIÓN: no hay impresoras registradas → intentar directa ──
    // Esto ocurre cuando Browser Print está recién instalado o cuando el
    // usuario nunca fue a Settings → Manage → Add. En vez de pedirle que lo
    // haga a mano, intentamos mandar un ^XA^XZ directamente a la IP de la
    // ZT411. Si el agente puede alcanzarla, la usamos como si estuviera
    // registrada. Así funciona en CUALQUIER PC de la oficina sin configurar
    // nada más que instalar Browser Print.
    const directo = await intentarDispositivoRedDirecto(base)
    if (directo !== null) {
      return {
        hay: true,
        base,
        impresoras: [directo],
        porDefecto: directo,
      }
    }

    return {
      hay: false,
      puedeSerCertificado: false,
      motivo:
        'Zebra Browser Print está andando, pero no puede alcanzar la impresora ZT411 (172.16.4.245). ' +
        'Verifique que la impresora esté encendida y conectada a la red.',
    }
  } catch (e) {
    return {
      hay: false,
      puedeSerCertificado: false,
      motivo: `Zebra Browser Print respondió mal: ${(e as Error).message}`,
    }
  }
}

