'use client'

import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useZebraCtx } from '@/lib/contexts/ZebraContext'
import {
  enviarZpl,
  escribirZplUsb,
  esperarImpresoraLista,
  desatorarImpresora,
  type DispositivoZebra,
} from '@/lib/impresion/browser-print'
import { consultarZebraCloud, enviarZplCloud, type EstadoZebraCloud } from '@/lib/impresion/zebra-cloud'
import {
  obtenerEstadoGlobal,
  registrarTandaGlobal,
  fijarUltimoGlobal,
  restaurarEstadoGlobal,
} from '@/lib/impresion/correlativo-cloud'
import {
  PERFILES_ZPL,
  perfilParaDispositivo,
  type PerfilZpl,
} from '@/lib/config/perfiles'
import { layoutBarcode } from '@/lib/render/zpl'
import { generarBarcodeBitmap } from '@/lib/render/barcode'
import {
  CAJAS_CORRELATIVO_BASE,
  BLOQUES_CORRELATIVO,
  NOMBRES_BLOQUES_CORRELATIVO,
  ESTADO_MEMORIA_INICIAL,
  ESTILO_CORRELATIVO_BASE,
  FUENTES_PERSONALIZADAS,
  dimensionesEscudoCorrelativo,
  fuenteEfectivaBloque,
  formatearNumeroCorrelativo,
  generarListaCorrelativos,
  leerMemoriaCorrelativo,
  guardarMemoriaCorrelativo,
  leerPosicionesCorrelativo,
  guardarPosicionesCorrelativo,
  cajasCorrelativoEfectivas,
  leerEstiloCorrelativo,
  guardarEstiloCorrelativo,
  alturaQueEntraCorrelativo,
  zplLoteCorrelativo,
  zplSeparadorCorrelativo,
  MAX_HISTORIAL_LOCAL,
  AJUSTE_POSICION_DEFECTO,
  AJUSTE_POSICION_MAX_DOTS,
  leerAjustePosicion,
  guardarAjustePosicion,
  minXCajas,
  type AjustePosicion,
  type CajasCorrelativo,
  type BloqueCorrelativo,
  type BloqueTextoCorrelativo,
  type EstiloCorrelativo,
  type FuentePersonalizadaId,
  type GrosorTexto,
  type EstadoMemoriaCorrelativo,
  type RegistroTandaCorrelativo,
  type OrdenImpresionCorrelativo,
} from '@/lib/render/zpl-correlativo'
import SelectorImpresora from './SelectorImpresora'
import ApartadoCargos from './ApartadoCargos'
import ApartadoControl from './ApartadoControl'
import { crearClienteSupabaseBrowser } from '@/lib/supabase/client'
import { formatearUsuarioCorto } from '@/lib/supabase/config'
import { listarCargosCloud } from '@/lib/impresion/cargos-cloud'
import {
  contarEnRangos,
  intersectarRangos,
  rangosImpresosDesdeHistorial,
  rangosVigentesCargo,
  restarRangos,
  esRegistroNoImpreso,
  NOTA_NO_IMPRESA,
  type CargoCorrelativo,
  type RangoNumerico,
} from '@/lib/correlativo/rangos'

/** Etiquetas por envío. Si Zebra Cloud pierde un envío, se pierden como mucho estas. */
const ETIQUETAS_POR_BLOQUE = 100
/**
 * Por USB (ZD230) se manda de a pocas y se pregunta a la impresora antes de cada
 * envío: si se acaba el rollo quedan pocas en su memoria y se sabe dónde quedó.
 */
const ETIQUETAS_POR_BLOQUE_USB = 10
const MAX_EN_COLA_USB = 4
const CLAVE_ULTIMA_TANDA = 'etiquetas-uni:correlativo:ultima-tanda-v1'

/** Resumen de la última tanda enviada, para continuar o reportar faltantes. */
type UltimaTanda = {
  desde: number
  hasta: number
  orden: OrdenImpresionCorrelativo
  /** Rangos de cada envío, en el orden en que salieron. */
  bloques: RangoNumerico[]
  /** Lo que quedó sin enviar o se reportó como no impreso. */
  pendiente: RangoNumerico | null
  fechaIso: string
}

/** Rango numérico de cada bloque de `tam` etiquetas, en el orden físico de salida. */
function partirEnBloques(
  desde: number,
  hasta: number,
  orden: OrdenImpresionCorrelativo,
  tam: number
): RangoNumerico[] {
  const res: RangoNumerico[] = []
  if (orden === 'descendente') {
    for (let fin = hasta; fin >= desde; fin -= tam) {
      res.push({ desde: Math.max(desde, fin - tam + 1), hasta: fin })
    }
  } else {
    for (let ini = desde; ini <= hasta; ini += tam) {
      res.push({ desde: ini, hasta: Math.min(hasta, ini + tam - 1) })
    }
  }
  return res
}

const FUENTE_BASE = "'Liberation Sans Narrow', 'Arial Narrow', Arial, sans-serif"

/** Pestaña "Control y Cruce" habilitada en producción. */
const MOSTRAR_CONTROL_Y_CRUCE = true

type Props = {
  perfilId: PerfilZpl['id']
  onCambiarPerfil: (id: PerfilZpl['id']) => void
  usuarioEmail?: string | null
}

/**
 * Etiqueta SVG interactiva (100% WYSIWYG):
 *  - Si `onPointerDownBloque` está definido, permite seleccionar y arrastrar cada bloque con el mouse.
 *  - Si no, funciona como vista previa limpia para el rollo completo.
 */
function EtiquetaCorrelativoSvg({
  codigo,
  perfil,
  cajas,
  estilo,
  cabeceraTexto,
  tituloLateral,
  anioLateral,
  escala = 1.9,
  bloqueActivo = null,
  onPointerDownBloque,
}: {
  codigo: string
  perfil: PerfilZpl
  cajas: CajasCorrelativo
  estilo: EstiloCorrelativo
  cabeceraTexto: string
  tituloLateral: string
  anioLateral: string
  escala?: number
  bloqueActivo?: BloqueCorrelativo | null
  onPointerDownBloque?: (b: BloqueCorrelativo, e: React.PointerEvent) => void
}) {
  const etiq = perfil.etiquetaDots
  const ox = perfil.origenPapelDots?.x ?? 0
  const oy = perfil.origenPapelDots?.y ?? 0
  const sello = dimensionesEscudoCorrelativo(estilo)
  const fuenteCab = FUENTES_PERSONALIZADAS[fuenteEfectivaBloque(estilo, 'cabecera')].cssFamily
  const fuenteNum = FUENTES_PERSONALIZADAS[fuenteEfectivaBloque(estilo, 'correlativo')].cssFamily
  const fuenteAnio = FUENTES_PERSONALIZADAS[fuenteEfectivaBloque(estilo, 'lateralAnio')].cssFamily
  const fuenteTit = FUENTES_PERSONALIZADAS[fuenteEfectivaBloque(estilo, 'lateralTitulo')].cssFamily
  const espCab = estilo.espaciadoPorBloque?.cabecera ?? 0
  const espNum = estilo.espaciadoPorBloque?.correlativo ?? 0
  const espAnio = estilo.espaciadoPorBloque?.lateralAnio ?? 0
  const espTit = estilo.espaciadoPorBloque?.lateralTitulo ?? 0

  const bc = useMemo(() => layoutBarcode(codigo, cajas.barcode), [codigo, cajas.barcode])
  const barcodeImg = useMemo(() => {
    const cod = codigo.trim()
    if (!cod) return null
    try {
      return generarBarcodeBitmap(cod, {
        anchoCajaMm: cajas.barcode.ancho / 8,
        alturaMm: cajas.barcode.alto / 8,
        dpi: 203,
      })
    } catch {
      return null
    }
  }, [codigo, cajas.barcode.ancho, cajas.barcode.alto])

  const textoCabecera = cabeceraTexto.trim().toUpperCase() || 'UNIVERSIDAD NACIONAL DE INGENIERIA'
  const altCab = alturaQueEntraCorrelativo([textoCabecera], cajas.cabecera.ancho, cajas.cabecera.altoFuente, 1)

  const altCorr = alturaQueEntraCorrelativo(
    [codigo],
    cajas.correlativo.ancho,
    cajas.correlativo.altoFuente,
    estilo.proporcionAnchoNumero / 0.88
  )
  const escalaXNum = Math.max(0.72, Math.min(1.35, estilo.proporcionAnchoNumero / 0.90))

  const anio = anioLateral.trim().toUpperCase()
  const altAnio = anio
    ? alturaQueEntraCorrelativo([anio], cajas.lateralAnio.ancho, cajas.lateralAnio.altoFuente, 1)
    : 0

  const titulo = tituloLateral.trim().toUpperCase()
  const altTitulo = titulo
    ? alturaQueEntraCorrelativo([titulo], cajas.lateralTitulo.ancho, cajas.lateralTitulo.altoFuente, 1)
    : 0

  const editable = Boolean(onPointerDownBloque)
  const horario = estilo.orientacionLateral === 'horario'

  const renderBloqueLateral = (
    bloque: 'lateralAnio' | 'lateralTitulo',
    caja: { x: number; y: number; ancho: number; altoFuente: number },
    texto: string,
    altura: number,
    negrita: boolean,
    fuenteCss: string,
    espaciado: number
  ) => {
    if (!texto || altura <= 0) return null
    const sel = bloqueActivo === bloque
    const transform = horario
      ? `rotate(90 ${caja.x + altura} ${caja.y})`
      : `rotate(-90 ${caja.x} ${caja.y + caja.ancho})`
    const textX = horario ? caja.x + altura + caja.ancho / 2 : caja.x + caja.ancho / 2
    const textY = horario ? caja.y + altura * 0.8 : caja.y + caja.ancho + altura * 0.8

    return (
      <g
        onPointerDown={(e) => onPointerDownBloque?.(bloque, e)}
        className={editable ? 'cursor-move' : undefined}
      >
        <rect
          x={caja.x - 2}
          y={caja.y - 2}
          width={altura + 4}
          height={caja.ancho + 4}
          fill={sel ? 'rgba(37,99,235,0.12)' : 'transparent'}
          stroke={sel ? '#2563eb' : editable ? 'rgba(148,163,184,0.35)' : 'transparent'}
          strokeWidth={sel ? 1.5 : 0.75}
          strokeDasharray={sel ? undefined : '2 2'}
          rx={3}
        />
        <g transform={transform} className="pointer-events-none select-none">
          <text
            x={textX}
            y={textY}
            textAnchor="middle"
            fontFamily={fuenteCss}
            fontSize={altura * 0.94}
            letterSpacing={espaciado}
            fontWeight={negrita ? 800 : 600}
            stroke={negrita ? '#000' : undefined}
            strokeWidth={negrita ? 0.3 : undefined}
            fill="#000"
          >
            {texto}
          </text>
        </g>
      </g>
    )
  }

  return (
    <svg
      viewBox={`${ox} ${oy} ${etiq.ancho} ${etiq.alto}`}
      width={etiq.ancho * escala}
      height={etiq.alto * escala}
      className="block bg-white select-none"
      style={editable ? { touchAction: 'none' } : undefined}
      role="img"
      aria-label={`Etiqueta correlativo ${codigo}`}
    >
      {/* Borde físico del sticker */}
      <rect
        x={ox + 0.5}
        y={oy + 0.5}
        width={etiq.ancho - 1}
        height={etiq.alto - 1}
        fill="#fff"
        stroke="#cbd5e1"
        strokeWidth={1}
        rx={12}
      />

      {/* 1. Cabecera UNI */}
      <g
        onPointerDown={(e) => onPointerDownBloque?.('cabecera', e)}
        className={editable ? 'cursor-move' : undefined}
      >
        <rect
          x={cajas.cabecera.x - 2}
          y={cajas.cabecera.y - 2}
          width={cajas.cabecera.ancho + 4}
          height={altCab + 4}
          fill={bloqueActivo === 'cabecera' ? 'rgba(37,99,235,0.12)' : 'transparent'}
          stroke={bloqueActivo === 'cabecera' ? '#2563eb' : editable ? 'rgba(148,163,184,0.35)' : 'transparent'}
          strokeWidth={bloqueActivo === 'cabecera' ? 1.5 : 0.75}
          strokeDasharray={bloqueActivo === 'cabecera' ? undefined : '2 2'}
          rx={3}
        />
        <text
          x={cajas.cabecera.x + cajas.cabecera.ancho / 2}
          y={cajas.cabecera.y + altCab * 0.8}
          textAnchor="middle"
          fontFamily={fuenteCab}
          fontSize={altCab * 0.94}
          letterSpacing={espCab}
          fontWeight={estilo.grosorCabecera === 'negrita' ? 800 : 600}
          stroke={estilo.grosorCabecera === 'negrita' ? '#000' : undefined}
          strokeWidth={estilo.grosorCabecera === 'negrita' ? 0.25 : undefined}
          fill="#000"
          className="pointer-events-none select-none"
        >
          {textoCabecera}
        </text>
      </g>

      {/* 2. Escudo UNI */}
      <g
        onPointerDown={(e) => onPointerDownBloque?.('sello', e)}
        className={editable ? 'cursor-move' : undefined}
      >
        <rect
          x={cajas.sello.x - 2}
          y={cajas.sello.y - 2}
          width={sello.anchoDots + 4}
          height={sello.altoDots + 4}
          fill={bloqueActivo === 'sello' ? 'rgba(37,99,235,0.12)' : 'transparent'}
          stroke={bloqueActivo === 'sello' ? '#2563eb' : editable ? 'rgba(148,163,184,0.35)' : 'transparent'}
          strokeWidth={bloqueActivo === 'sello' ? 1.5 : 0.75}
          strokeDasharray={bloqueActivo === 'sello' ? undefined : '2 2'}
          rx={3}
        />
        <image
          href="/logo-uni.png"
          x={cajas.sello.x}
          y={cajas.sello.y}
          width={sello.anchoDots}
          height={sello.altoDots}
          className="pointer-events-none"
        />
      </g>

      {/* 3. Número correlativo grande */}
      <g
        onPointerDown={(e) => onPointerDownBloque?.('correlativo', e)}
        className={editable ? 'cursor-move' : undefined}
      >
        <rect
          x={cajas.correlativo.x - 2}
          y={cajas.correlativo.y - 2}
          width={cajas.correlativo.ancho + 4}
          height={altCorr + 4}
          fill={bloqueActivo === 'correlativo' ? 'rgba(37,99,235,0.12)' : 'transparent'}
          stroke={bloqueActivo === 'correlativo' ? '#2563eb' : editable ? 'rgba(148,163,184,0.35)' : 'transparent'}
          strokeWidth={bloqueActivo === 'correlativo' ? 1.5 : 0.75}
          strokeDasharray={bloqueActivo === 'correlativo' ? undefined : '2 2'}
          rx={3}
        />
        <g
          transform={`translate(${cajas.correlativo.x + cajas.correlativo.ancho / 2}, ${
            cajas.correlativo.y + altCorr * 0.8
          }) scale(${escalaXNum}, 1)`}
          className="pointer-events-none select-none"
        >
          <text
            x={0}
            y={0}
            textAnchor="middle"
            fontFamily={fuenteNum}
            fontSize={altCorr * 0.94}
            letterSpacing={espNum}
            fontWeight={
              estilo.grosorNumero === 'extra' ? 900 : estilo.grosorNumero === 'negrita' ? 800 : 600
            }
            stroke={estilo.grosorNumero === 'normal' ? undefined : '#000'}
            strokeWidth={
              estilo.grosorNumero === 'extra' ? 0.85 : estilo.grosorNumero === 'negrita' ? 0.35 : 0
            }
            fill="#000"
          >
            {codigo}
          </text>
        </g>
      </g>

      {/* 4. Código de barras Code 128 */}
      {barcodeImg !== null && bc !== null && (
        <g
          onPointerDown={(e) => onPointerDownBloque?.('barcode', e)}
          className={editable ? 'cursor-move' : undefined}
        >
          <rect
            x={cajas.barcode.x - 2}
            y={cajas.barcode.y - 2}
            width={cajas.barcode.ancho + 4}
            height={cajas.barcode.alto + 4}
            fill={bloqueActivo === 'barcode' ? 'rgba(37,99,235,0.12)' : 'transparent'}
            stroke={bloqueActivo === 'barcode' ? '#2563eb' : editable ? 'rgba(148,163,184,0.35)' : 'transparent'}
            strokeWidth={bloqueActivo === 'barcode' ? 1.5 : 0.75}
            strokeDasharray={bloqueActivo === 'barcode' ? undefined : '2 2'}
            rx={3}
          />
          <image
            href={barcodeImg.dataUrl}
            x={cajas.barcode.x + bc.centradoDots}
            y={cajas.barcode.y}
            width={bc.anchoDots}
            height={cajas.barcode.alto}
            preserveAspectRatio="none"
            className="pointer-events-none"
          />
        </g>
      )}

      {/* 5a. Año (2026) y 5b. Texto (INVENTARIO) */}
      {renderBloqueLateral('lateralAnio', cajas.lateralAnio, anio, altAnio, estilo.grosorAnio === 'negrita', fuenteAnio, espAnio)}
      {renderBloqueLateral('lateralTitulo', cajas.lateralTitulo, titulo, altTitulo, false, fuenteTit, espTit)}
    </svg>
  )
}

export default function ApartadoCorrelativo({ perfilId, onCambiarPerfil, usuarioEmail }: Props) {
  const { zebraInfo, intentarConectar, setNombreImpresora } = useZebraCtx()
  const { agente: agenteCtx } = zebraInfo

  // ── Memoria persistente (global + caché local) ──
  const [memoria, setMemoria] = useState<EstadoMemoriaCorrelativo>(ESTADO_MEMORIA_INICIAL)
  const memoriaRef = useRef<EstadoMemoriaCorrelativo>(memoria)
  memoriaRef.current = memoria

  // ── Tanda por bloques: progreso, detener y "me quedé en…" ──
  const detenerTandaRef = useRef(false)
  const [tandaEnCurso, setTandaEnCurso] = useState(false)
  const [ultimaTanda, setUltimaTanda] = useState<UltimaTanda | null>(null)
  const [reporteModo, setReporteModo] = useState<'corte' | 'tramo' | null>(null)
  const [reporteUltimaBien, setReporteUltimaBien] = useState('')
  const [reporteDesde, setReporteDesde] = useState('')
  const [reporteHasta, setReporteHasta] = useState('')

  useEffect(() => {
    try {
      const raw = localStorage.getItem(CLAVE_ULTIMA_TANDA)
      if (raw) setUltimaTanda(JSON.parse(raw) as UltimaTanda)
    } catch {
      // ignorar
    }
  }, [])

  const guardarUltimaTanda = (t: UltimaTanda | null) => {
    setUltimaTanda(t)
    try {
      if (t) localStorage.setItem(CLAVE_ULTIMA_TANDA, JSON.stringify(t))
      else localStorage.removeItem(CLAVE_ULTIMA_TANDA)
    } catch {
      // ignorar
    }
  }
  const [hidratado, setHidratado] = useState(false)
  const [globalActivo, setGlobalActivo] = useState<boolean | null>(null)
  const [sincronizando, setSincronizando] = useState(false)
  const [errorGlobal, setErrorGlobal] = useState<string | null>(null)
  const [cargosActivos, setCargosActivos] = useState<CargoCorrelativo[]>([])

  // ── Lote actual (por defecto continúa en 1001..1200 → 001001..001200) ──
  const [desde, setDesde] = useState<number>(1001)
  const [cantidad, setCantidad] = useState<number>(200)
  const [desdeTxt, setDesdeTxt] = useState<string>('1001')
  const [hastaTxt, setHastaTxt] = useState<string>('1200')
  const [cantidadTxt, setCantidadTxt] = useState<string>('200')
  /** Orden físico de salida: por defecto descendente (100, 99, 98…) por pedido de jefatura. */
  const [ordenImpresion, setOrdenImpresion] = useState<OrdenImpresionCorrelativo>('descendente')

  const cambiarOrdenImpresion = (nuevoOrden: OrdenImpresionCorrelativo) => {
    setOrdenImpresion(nuevoOrden)
    setPaginaPreview(0)
    try {
      localStorage.setItem('etiquetas-uni:correlativo:orden-v1', nuevoOrden)
    } catch {
      // ignorar
    }
  }
  const [digitos, setDigitos] = useState<number>(6)
  const [prefijo, setPrefijo] = useState<string>('')
  const [cabeceraTexto, setCabeceraTexto] = useState<string>('UNIVERSIDAD NACIONAL DE INGENIERIA')
  const [tituloLateral, setTituloLateral] = useState<string>('INVENTARIO')
  const [anioLateral, setAnioLateral] = useState<string>('2026')
  const [actualizarContadorAlImprimir, setActualizarContadorAlImprimir] = useState<boolean>(true)

  // ── Contador manual ──
  const [editandoContador, setEditandoContador] = useState<boolean>(false)
  const [contadorManualInput, setContadorManualInput] = useState<string>('0')

  // ── Diseño y bloque seleccionado ──
  const [cajas, setCajas] = useState<CajasCorrelativo>(CAJAS_CORRELATIVO_BASE)
  const [estilo, setEstilo] = useState<EstiloCorrelativo>(ESTILO_CORRELATIVO_BASE)
  const [bloqueActivo, setBloqueActivo] = useState<BloqueCorrelativo>('correlativo')
  const [vistaActiva, setVistaActiva] = useState<'rapido' | 'cargos' | 'control' | 'disenar' | 'rollo' | 'bitacora'>('rapido')
  /** El diseño oficial aprobado queda bloqueado; solo se edita tras confirmación explícita. */
  const [disenoDesbloqueado, setDisenoDesbloqueado] = useState(false)

  const desbloquearDiseno = () => {
    const ok = window.confirm(
      '⚠️ El diseño de la etiqueta Correlativo 2026 ya fue APROBADO por jefatura.\n\n' +
        'Si lo modificas, las próximas etiquetas que se impriman en esta PC saldrán con el nuevo diseño.\n\n' +
        '¿Seguro que deseas desbloquear el editor para hacer cambios?'
    )
    if (ok) setDisenoDesbloqueado(true)
  }

  // ── Impresión ──
  const [elegidaUid, setElegidaUid] = useState<string>('')
  const [estadoImp, setEstadoImp] = useState<'listo' | 'imprimiendo' | 'enviado' | 'error'>('listo')
  const [mensajeImp, setMensajeImp] = useState<string>('')
  const [conectando, setConectando] = useState<boolean>(false)
  const [desatorando, setDesatorando] = useState<boolean>(false)
  const [mostrarOpcionesImp, setMostrarOpcionesImp] = useState<boolean>(false)
  const [mostrarAjuste, setMostrarAjuste] = useState<boolean>(false)
  const [ajuste, setAjuste] = useState<AjustePosicion>(AJUSTE_POSICION_DEFECTO[perfilId])
  // Cargar el ajuste guardado en esta PC para la impresora elegida
  useEffect(() => {
    setAjuste(leerAjustePosicion(perfilId))
  }, [perfilId])
  const moverAjuste = (campo: keyof AjustePosicion, deltaDots: number) => {
    setAjuste((prev) => {
      const v = Math.max(
        -AJUSTE_POSICION_MAX_DOTS,
        Math.min(AJUSTE_POSICION_MAX_DOTS, prev[campo] + deltaDots)
      )
      const nuevo = { ...prev, [campo]: v }
      guardarAjustePosicion(perfilId, nuevo)
      return nuevo
    })
  }
  const restablecerAjuste = () => {
    const d = AJUSTE_POSICION_DEFECTO[perfilId]
    guardarAjustePosicion(perfilId, d)
    setAjuste(d)
  }
  const [velocidadIps, setVelocidadIps] = useState<2 | 3 | 4 | 6>(4)
  const [oscuridadZpl, setOscuridadZpl] = useState<number>(18)
  const [calibrandoSensor, setCalibrandoSensor] = useState<boolean>(false)
  const [cloud, setCloud] = useState<EstadoZebraCloud>({ configurado: false, sn: null, faltan: [] })

  useEffect(() => {
    void consultarZebraCloud().then(setCloud)
  }, [])

  const usarCloudDirecto = perfilId === 'zt411' && cloud.configurado

  // ── Paginación del rollo ──
  const [paginaPreview, setPaginaPreview] = useState<number>(0)
  const FILAS_POR_VISTA = 10

  // ── Precarga de /logo-uni.png para rasterizar el escudo a cualquier tamaño en ZPL ──
  const logoImgRef = useRef<HTMLImageElement | null>(null)
  useEffect(() => {
    const img = new Image()
    img.src = '/logo-uni.png'
    img.onload = () => {
      logoImgRef.current = img
    }
  }, [])

  // ── Arrastre directo (drag & drop) en el lienzo ──
  const ESCALA_LIENZO = 1.85
  const dragRef = useRef<{
    activo: boolean
    bloque: BloqueCorrelativo
    startClientX: number
    startClientY: number
    origX: number
    origY: number
  }>({
    activo: false,
    bloque: 'correlativo',
    startClientX: 0,
    startClientY: 0,
    origX: 0,
    origY: 0,
  })

  const sincronizarDesdeNube = useCallback(async () => {
    setSincronizando(true)
    try {
      const r = await obtenerEstadoGlobal()
      setGlobalActivo(r.globalActivo)
      setErrorGlobal(r.error ?? null)
      if (r.globalActivo && r.estado) {
        setMemoria(r.estado)
        guardarMemoriaCorrelativo(r.estado)
        setDigitos(r.estado.digitos)
        setPrefijo(r.estado.prefijo)
        setTituloLateral(r.estado.tituloLateral)
        setAnioLateral(r.estado.anioLateral)
        setDesde(r.estado.ultimoImpreso + 1)
        setContadorManualInput(String(r.estado.ultimoImpreso))
      }
    } finally {
      setSincronizando(false)
    }
  }, [])

  useEffect(() => {
    const mem = leerMemoriaCorrelativo()
    setMemoria(mem)
    setDigitos(mem.digitos)
    setPrefijo(mem.prefijo)
    setTituloLateral(mem.tituloLateral)
    setAnioLateral(mem.anioLateral)
    if (mem.ultimoImpreso > 0) {
      setDesde(mem.ultimoImpreso + 1)
    } else {
      setDesde(1)
      setCantidad(200)
    }
    setContadorManualInput(String(mem.ultimoImpreso))
    setCajas(cajasCorrelativoEfectivas(leerPosicionesCorrelativo()))
    setEstilo(leerEstiloCorrelativo())
    try {
      const ordGuardado = localStorage.getItem('etiquetas-uni:correlativo:orden-v1')
      if (ordGuardado === 'ascendente' || ordGuardado === 'descendente') {
        setOrdenImpresion(ordGuardado)
      }
    } catch {
      // ignorar
    }
    setHidratado(true)
    void sincronizarDesdeNube()
  }, [sincronizarDesdeNube])

  const cargarCargosResumen = useCallback(async () => {
    const r = await listarCargosCloud()
    if (r.ok) {
      setCargosActivos(r.cargos.filter((c) => c.estado === 'activo'))
    }
  }, [])

  useEffect(() => {
    void cargarCargosResumen()
  }, [cargarCargosResumen, vistaActiva])

  // ── Suscripción en tiempo real (Supabase Realtime) ──
  useEffect(() => {
    const supabase = crearClienteSupabaseBrowser()
    if (!supabase) return

    const canal = supabase
      .channel('correlativo-2026-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'correlativo_estado' },
        () => {
          void sincronizarDesdeNube()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'correlativo_historial' },
        () => {
          void sincronizarDesdeNube()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'correlativo_cargos' },
        () => {
          void cargarCargosResumen()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'correlativo_incidencias' },
        () => {
          void cargarCargosResumen()
        }
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(canal)
    }
  }, [sincronizarDesdeNube, cargarCargosResumen])

  useEffect(() => {
    if (!agenteCtx?.hay) {
      setElegidaUid('')
      return
    }
    const delPerfil = agenteCtx.impresoras.find(
      (i) => perfilParaDispositivo(i.name, i.connection) === perfilId
    )
    const disp = delPerfil ?? agenteCtx.porDefecto ?? agenteCtx.impresoras[0]
    setElegidaUid(disp?.uid ?? '')
    if (disp?.name) setNombreImpresora(disp.name)
  }, [agenteCtx, perfilId, setNombreImpresora])

  const perfil = PERFILES_ZPL[perfilId]
  const hasta = Math.max(desde, desde + Math.max(1, cantidad) - 1)

  // Mantener sincronizados los textos editables cuando `desde` o `cantidad` cambian por botones/nube
  useEffect(() => {
    setDesdeTxt(String(desde))
  }, [desde])
  useEffect(() => {
    setCantidadTxt(String(cantidad))
  }, [cantidad])
  useEffect(() => {
    setHastaTxt(String(hasta))
  }, [hasta])

  // Detecta si el rango elegido en Imprimir rápido ya fue impreso y/o entregado en cargo
  const alertaReimpresion = useMemo(() => {
    const rangoActual: RangoNumerico[] = [{ desde, hasta }]
    const rangosImpresos = rangosImpresosDesdeHistorial(memoria.historial)
    const yaImpresos = intersectarRangos(rangoActual, rangosImpresos)
    const cantidadYaImpresa = contarEnRangos(yaImpresos)

    const cargosSolapados: Array<{
      cargo: CargoCorrelativo
      rangos: RangoNumerico[]
      cantidad: number
    }> = []
    for (const c of cargosActivos) {
      const solape = intersectarRangos(rangoActual, rangosVigentesCargo(c))
      if (solape.length > 0) {
        cargosSolapados.push({
          cargo: c,
          rangos: solape,
          cantidad: contarEnRangos(solape),
        })
      }
    }

    return {
      yaImpresos,
      cantidadYaImpresa,
      cargosSolapados,
    }
  }, [desde, hasta, memoria.historial, cargosActivos])

  const codigosLote = useMemo(
    () => generarListaCorrelativos(desde, hasta, digitos, prefijo, ordenImpresion),
    [desde, hasta, digitos, prefijo, ordenImpresion]
  )

  const filasRollo = useMemo(() => {
    const cols = perfil.columnas
    const filas: string[][] = []
    for (let i = 0; i < codigosLote.length; i += cols) {
      filas.push(codigosLote.slice(i, i + cols))
    }
    return filas
  }, [codigosLote, perfil.columnas])

  const totalVistas = Math.max(1, Math.ceil(filasRollo.length / FILAS_POR_VISTA))
  const vistaActual = Math.min(paginaPreview, totalVistas - 1)
  const filasVisibles = filasRollo.slice(
    vistaActual * FILAS_POR_VISTA,
    (vistaActual + 1) * FILAS_POR_VISTA
  )

  const primeroFormateado = codigosLote[0] ?? formatearNumeroCorrelativo(desde, digitos, prefijo)
  const ultimoFormateado =
    codigosLote[codigosLote.length - 1] ?? formatearNumeroCorrelativo(hasta, digitos, prefijo)
  const ultimoRegistradoFormateado =
    memoria.ultimoImpreso > 0
      ? formatearNumeroCorrelativo(memoria.ultimoImpreso, digitos, prefijo)
      : 'Ninguno aún'
  const siguienteSugerido = memoria.ultimoImpreso + 1
  const siguienteSugeridoFormateado = formatearNumeroCorrelativo(siguienteSugerido, digitos, prefijo)

  useEffect(() => {
    if (!hidratado) return
    const nuevo: EstadoMemoriaCorrelativo = {
      ...memoria,
      digitos,
      prefijo,
      tituloLateral,
      anioLateral,
    }
    setMemoria(nuevo)
    guardarMemoriaCorrelativo(nuevo)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digitos, prefijo, tituloLateral, anioLateral, hidratado])

  const actualizarEstilo = (parcial: Partial<EstiloCorrelativo>) => {
    setEstilo((prev) => {
      const next = { ...prev, ...parcial }
      guardarEstiloCorrelativo(next)
      return next
    })
  }

  const fijarCampoBloque = useCallback(
    (bloque: BloqueCorrelativo, campo: string, valor: number) => {
      setCajas((prev) => {
        const actual = prev[bloque] as Record<string, number>
        const minVal = campo === 'moduloDots' ? 1 : campo === 'altoFuente' ? 10 : 0
        const maxVal = campo === 'moduloDots' ? 3 : 420
        const limpio = Math.max(minVal, Math.min(maxVal, Math.round(valor)))
        const next: CajasCorrelativo = {
          ...prev,
          [bloque]: { ...actual, [campo]: limpio },
        }
        guardarPosicionesCorrelativo(next)
        return next
      })
    },
    []
  )

  const moverBloque = useCallback(
    (bloque: BloqueCorrelativo, dx: number, dy: number) => {
      setCajas((prev) => {
        const actual = prev[bloque] as { x: number; y: number; [k: string]: number }
        const next: CajasCorrelativo = {
          ...prev,
          [bloque]: {
            ...actual,
            x: Math.max(0, Math.min(410, actual.x + dx)),
            y: Math.max(0, Math.min(220, actual.y + dy)),
          },
        }
        guardarPosicionesCorrelativo(next)
        return next
      })
    },
    []
  )

  // Mover el bloque activo con las flechas del teclado cuando no se está escribiendo en un input
  useEffect(() => {
    if (vistaActiva !== 'disenar' || !disenoDesbloqueado) return
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
      e.preventDefault()
      const step = e.shiftKey ? 5 : 1
      if (e.key === 'ArrowUp') moverBloque(bloqueActivo, 0, -step)
      if (e.key === 'ArrowDown') moverBloque(bloqueActivo, 0, step)
      if (e.key === 'ArrowLeft') moverBloque(bloqueActivo, -step, 0)
      if (e.key === 'ArrowRight') moverBloque(bloqueActivo, step, 0)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [vistaActiva, bloqueActivo, moverBloque, disenoDesbloqueado])

  const alBajarBloque = (bloque: BloqueCorrelativo, e: React.PointerEvent) => {
    e.stopPropagation()
    setBloqueActivo(bloque)
    if (!disenoDesbloqueado) return
    const datos = cajas[bloque]
    dragRef.current = {
      activo: true,
      bloque,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: datos.x,
      origY: datos.y,
    }
    try {
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    } catch {
      // ignorar
    }
  }

  const alMoverCanvas = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d.activo) return
    const dx = Math.round((e.clientX - d.startClientX) / ESCALA_LIENZO)
    const dy = Math.round((e.clientY - d.startClientY) / ESCALA_LIENZO)
    setCajas((prev) => {
      const actual = prev[d.bloque]
      const nx = Math.max(0, Math.min(410, d.origX + dx))
      const ny = Math.max(0, Math.min(220, d.origY + dy))
      if (actual.x === nx && actual.y === ny) return prev
      return {
        ...prev,
        [d.bloque]: { ...actual, x: nx, y: ny },
      }
    })
  }

  const alSoltarCanvas = () => {
    if (!dragRef.current.activo) return
    dragRef.current.activo = false
    guardarPosicionesCorrelativo(cajas)
  }

  const restaurarDiseno2025 = () => {
    const ok = window.confirm(
      '¿Restaurar el DISEÑO OFICIAL APROBADO?\n\nSe descartarán los cambios hechos en esta PC.'
    )
    if (!ok) return
    setCajas(CAJAS_CORRELATIVO_BASE)
    setEstilo(ESTILO_CORRELATIVO_BASE)
    setCabeceraTexto('UNIVERSIDAD NACIONAL DE INGENIERIA')
    setTituloLateral('INVENTARIO')
    setAnioLateral('2026')
    guardarPosicionesCorrelativo({})
    guardarEstiloCorrelativo(ESTILO_CORRELATIVO_BASE)
    setDisenoDesbloqueado(false)
  }

  const registrarTandaEnMemoria = useCallback(
    (
      rangoDesde: number,
      rangoHasta: number,
      nombreImpresora: string,
      avanzarContador: boolean,
      nota?: string
    ) => {
      // Usar siempre la memoria más reciente: una tanda por bloques tarda minutos
      // y entretanto la nube puede haber actualizado el historial.
      const memoria = memoriaRef.current
      const cant = rangoHasta - rangoDesde + 1
      const registro: RegistroTandaCorrelativo = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        fechaIso: new Date().toISOString(),
        desde: rangoDesde,
        hasta: rangoHasta,
        cantidad: cant,
        digitos,
        prefijo,
        DesdeFormateado: formatearNumeroCorrelativo(rangoDesde, digitos, prefijo),
        HastaFormateado: formatearNumeroCorrelativo(rangoHasta, digitos, prefijo),
        tituloLateral,
        anioLateral,
        impresora: nombreImpresora,
        usuarioEmail: usuarioEmail ?? undefined,
        ...(nota ? { nota } : {}),
      }
      const nuevoUltimo = avanzarContador
        ? Math.max(memoria.ultimoImpreso, rangoHasta)
        : memoria.ultimoImpreso
      const nuevoEstado: EstadoMemoriaCorrelativo = {
        ...memoria,
        ultimoImpreso: nuevoUltimo,
        digitos,
        prefijo,
        tituloLateral,
        anioLateral,
        historial: [registro, ...memoria.historial].slice(0, MAX_HISTORIAL_LOCAL),
      }
      setMemoria(nuevoEstado)
      guardarMemoriaCorrelativo(nuevoEstado)
      if (avanzarContador) {
        setDesde(nuevoUltimo + 1)
        setContadorManualInput(String(nuevoUltimo))
      }
      // Sincronizar con el contador global (Supabase) si está configurado
      void registrarTandaGlobal({
        registro,
        avanzarContador,
        digitos,
        prefijo,
        tituloLateral,
        anioLateral,
      }).then((res) => {
        if (res.globalActivo && res.estado) {
          setGlobalActivo(true)
          setMemoria(res.estado)
          guardarMemoriaCorrelativo(res.estado)
          if (avanzarContador) {
            setDesde(res.estado.ultimoImpreso + 1)
            setContadorManualInput(String(res.estado.ultimoImpreso))
          }
        }
      })
    },
    [digitos, prefijo, tituloLateral, anioLateral, usuarioEmail]
  )

  const conectarImpresora = async () => {
    setConectando(true)
    setMensajeImp('')
    try {
      const r = await intentarConectar()
      if (!r.hay) {
        setEstadoImp('error')
        setMensajeImp(
          r.motivo +
            (r.puedeSerCertificado
              ? ' Abre https://localhost:9101/ssl_support en otra pestaña, acepta el certificado y vuelve a pulsar «Conectar Zebra».'
              : '')
        )
      }
    } finally {
      setConectando(false)
    }
  }

  const enviarImpresion = async (
    codigosAImprimir: string[],
    esPrueba = false,
    rangoOverride?: { desde: number; hasta: number },
    zplSeparador?: string
  ): Promise<boolean> => {
    // Si es impresión normal y el rango ya fue impreso antes, exigir confirmación explícita
    if (!esPrueba && !rangoOverride && alertaReimpresion.cantidadYaImpresa > 0) {
      const fmtNum = (n: number) => formatearNumeroCorrelativo(n, digitos, prefijo)
      const rangosImpTxt = alertaReimpresion.yaImpresos
        .map((r) => `${fmtNum(r.desde)} → ${fmtNum(r.hasta)}`)
        .join(', ')

      let avisoCargos = ''
      if (alertaReimpresion.cargosSolapados.length > 0) {
        const lineas = alertaReimpresion.cargosSolapados.map((s) => {
          const rTxt = s.rangos.map((r) => `${fmtNum(r.desde)} → ${fmtNum(r.hasta)}`).join(', ')
          return `  • ${rTxt}: entregado a ${s.cargo.personaNombre} (${s.cargo.numeroCargo})`
        })
        avisoCargos = `\n\nAdemás, estas etiquetas YA FUERON ENTREGADAS en cargo:\n${lineas.join('\n')}`
      } else {
        avisoCargos = '\n\n(Aún no figuran entregadas en ningún cargo).'
      }

      const ok = window.confirm(
        `⚠️ ADVERTENCIA: REIMPRESIÓN DE ETIQUETAS YA IMPRESAS\n\n` +
          `Hay ${alertaReimpresion.cantidadYaImpresa} etiqueta(s) en este rango que YA se imprimieron antes:\n` +
          `  • Rango ya impreso: ${rangosImpTxt}` +
          avisoCargos +
          `\n\n¿Seguro que deseas VOLVER A IMPRIMIR este rango (por ejemplo, por pérdida o daño)?`
      )
      if (!ok) return false
    }

    setEstadoImp('imprimiendo')
    setMensajeImp(`Preparando ${codigosAImprimir.length} etiqueta(s) en ZPL comprimido…`)

    // ── Destino: Zebra Cloud o Browser Print ──
    let destinoNombre = usarCloudDirecto ? `Zebra Cloud ZT411 (${cloud.sn || 'SN'})` : ''
    let disp: DispositivoZebra | undefined
    if (!usarCloudDirecto) {
      if (!agenteCtx?.hay) {
        setEstadoImp('error')
        setMensajeImp('Zebra Browser Print no está conectado. Pulse «Conectar Zebra».')
        return false
      }
      disp =
        agenteCtx.impresoras.find((i) => i.uid === elegidaUid) ??
        agenteCtx.porDefecto ??
        agenteCtx.impresoras[0]
      if (!disp) {
        setEstadoImp('error')
        setMensajeImp('No se encontró ninguna impresora Zebra.')
        return false
      }
      // No mandar nunca a la ZT411 de red un trabajo preparado para la ZD230.
      if (perfilId === 'zd230' && perfilParaDispositivo(disp.name, disp.connection) !== 'zd230') {
        setEstadoImp('error')
        setMensajeImp(
          'No se encontró la Zebra ZD230 por USB. Revisa que esté encendida y conectada a esta PC, y pulsa F5.'
        )
        return false
      }
      destinoNombre = disp.name
    }
    const baseAgente = agenteCtx?.hay ? agenteCtx.base : ''
    const porUsb = perfilId === 'zd230'

    const armarZpl = (codigos: string[]) =>
      zplLoteCorrelativo({
        codigos,
        perfilId,
        cajas,
        estilo,
        cabeceraTexto,
        tituloLateral,
        anioLateral,
        logoImg: logoImgRef.current,
        velocidadIps: perfilId === 'zt411' ? velocidadIps : undefined,
        oscuridad: perfilId === 'zt411' ? oscuridadZpl : undefined,
      })

    const enviar = async (zpl: string) => {
      if (usarCloudDirecto) {
        const res = await enviarZplCloud(zpl)
        if (res.sn) destinoNombre = `Zebra Cloud ZT411 (${res.sn})`
      } else if (disp && porUsb) {
        await escribirZplUsb(baseAgente, disp, zpl)
      } else if (disp) {
        await enviarZpl(baseAgente, disp, zpl)
      }
    }
    /** ZD230: esperar a que tenga papel y casi nada en cola. false = detener. */
    const esperarUsb = async (maxEnCola: number, texto: string): Promise<boolean> => {
      if (!porUsb || !disp) return true
      return esperarImpresoraLista(baseAgente, disp, maxEnCola, {
        detener: () => detenerTandaRef.current,
        avisar: (problema) =>
          setMensajeImp(problema ? `⚠️ ${problema}. La impresión sigue sola después. ${texto}` : texto),
      })
    }

    // Ceder un frame al navegador para mostrar el estado antes de rasterizar
    await new Promise((r) => setTimeout(r, 15))
    if (typeof document !== 'undefined' && document.fonts) {
      await document.fonts.ready
    }

    if (esPrueba) {
      try {
        detenerTandaRef.current = false
        setTandaEnCurso(porUsb)
        if (!(await esperarUsb(0, 'Esperando a la impresora…'))) {
          setEstadoImp('listo')
          setMensajeImp('Prueba cancelada.')
          return false
        }
        await enviar(armarZpl(codigosAImprimir))
        setEstadoImp('enviado')
        setMensajeImp(
          `Prueba enviada (${codigosAImprimir.join(', ')}) a ${destinoNombre}. El contador no cambió.`
        )
      } catch (e) {
        setEstadoImp('error')
        setMensajeImp((e as Error).message)
      } finally {
        setTandaEnCurso(false)
      }
      return true
    }

    // ── Tanda real: se manda de a ETIQUETAS_POR_BLOQUE y solo se registra lo enviado ──
    const rDesde = rangoOverride ? rangoOverride.desde : desde
    const rHasta = rangoOverride ? rangoOverride.hasta : hasta
    const orden = ordenImpresion
    const total = rHasta - rDesde + 1
    const fmt = (n: number) => formatearNumeroCorrelativo(n, digitos, prefijo)
    const txtRango = (r: RangoNumerico) =>
      orden === 'descendente' ? `${fmt(r.hasta)} → ${fmt(r.desde)}` : `${fmt(r.desde)} → ${fmt(r.hasta)}`
    const bloques = partirEnBloques(
      rDesde,
      rHasta,
      orden,
      porUsb ? ETIQUETAS_POR_BLOQUE_USB : ETIQUETAS_POR_BLOQUE
    )

    // Tiempo aproximado que la impresora tarda en sacar un bloque. Con Zebra Cloud
    // se espera eso antes de mandar el siguiente, para no amontonar trabajos en la
    // impresora (cuando se amontonan, Zebra Cloud puede perder alguno sin avisar).
    const velocidad = perfilId === 'zt411' ? velocidadIps : perfil.calidad?.velocidadIps ?? 2
    const segPorFila = (perfil.etiquetaDots.alto / 203 + 0.125) / velocidad

    const enviados: RangoNumerico[] = []
    let fallo: Error | null = null
    detenerTandaRef.current = false
    setTandaEnCurso(true)
    setReporteModo(null)
    try {
      if (zplSeparador) {
        setMensajeImp(`Enviando separador del tramo ${txtRango({ desde: rDesde, hasta: rHasta })}…`)
        if (await esperarUsb(MAX_EN_COLA_USB, 'Esperando a la impresora…')) await enviar(zplSeparador)
      }
      for (let i = 0; i < bloques.length; i++) {
        if (detenerTandaRef.current) break
        const b = bloques[i]
        if (!b) continue
        const yaEnviadas = contarEnRangos(enviados)
        setMensajeImp(
          `Enviando bloque ${i + 1} de ${bloques.length} (${txtRango(b)})… ${yaEnviadas} de ${total} enviadas.`
        )
        const codigos = generarListaCorrelativos(b.desde, b.hasta, digitos, prefijo, orden)
        const lista = await esperarUsb(MAX_EN_COLA_USB, `Imprimiendo… ${yaEnviadas} de ${total} enviadas.`)
        if (!lista) break
        await enviar(armarZpl(codigos))
        enviados.push(b)

        // Con separador (varios tramos seguidos) también se espera tras el último
        // bloque, porque enseguida viene el tramo siguiente.
        if (usarCloudDirecto && (i < bloques.length - 1 || zplSeparador)) {
          const filas = Math.ceil(codigos.length / perfil.columnas)
          const fin = Date.now() + filas * segPorFila * 900
          while (Date.now() < fin && !detenerTandaRef.current) {
            const seg = Math.max(1, Math.ceil((fin - Date.now()) / 1000))
            setMensajeImp(
              `Bloque ${i + 1} de ${bloques.length} enviado (${txtRango(b)}). ` +
                `Esperando ~${seg} s a que la impresora lo termine… ${contarEnRangos(enviados)} de ${total} enviadas.`
            )
            await new Promise((r) => setTimeout(r, 500))
          }
        }
      }
      // No dar por terminada la tanda hasta que la ZD230 vacíe su cola.
      if (enviados.length === bloques.length) {
        await esperarUsb(0, `Terminando las últimas etiquetas… ${total} de ${total} enviadas.`)
      }
    } catch (e) {
      fallo = e as Error
    } finally {
      setTandaEnCurso(false)
    }

    const enviadas = contarEnRangos(enviados)
    let pendiente: RangoNumerico | null = null
    if (enviadas > 0) {
      const minE = Math.min(...enviados.map((r) => r.desde))
      const maxE = Math.max(...enviados.map((r) => r.hasta))
      registrarTandaEnMemoria(
        minE,
        maxE,
        destinoNombre,
        rangoOverride ? true : actualizarContadorAlImprimir
      )
      if (enviadas < total) {
        pendiente =
          orden === 'descendente'
            ? { desde: rDesde, hasta: minE - 1 }
            : { desde: maxE + 1, hasta: rHasta }
      }
    } else {
      pendiente = { desde: rDesde, hasta: rHasta }
    }

    guardarUltimaTanda({
      desde: rDesde,
      hasta: rHasta,
      orden,
      bloques: enviados,
      pendiente,
      fechaIso: new Date().toISOString(),
    })

    const txtPend = pendiente ? `${fmt(pendiente.desde)} – ${fmt(pendiente.hasta)}` : ''
    if (fallo) {
      setEstadoImp('error')
      setMensajeImp(
        `Error en el bloque ${enviados.length + 1}: ${fallo.message} — Se enviaron ${enviadas} de ${total}. ` +
          `Lo que no se envió (${txtPend}) NO quedó registrado como impreso. ` +
          `Revisa la impresora y pulsa «Continuar».`
      )
    } else if (pendiente) {
      setEstadoImp('error')
      setMensajeImp(
        `Tanda detenida: se enviaron ${enviadas} de ${total}. Falta ${txtPend}; pulsa «Continuar» cuando la impresora esté lista.`
      )
    } else {
      setEstadoImp('enviado')
      setMensajeImp(
        `Tanda ${fmt(rDesde)} – ${fmt(rHasta)} (${total} etiq.) enviada en ${bloques.length} bloque(s) a ${destinoNombre}. ` +
          `Si al revisar el rollo falta algún tramo, repórtalo en «¿Faltaron etiquetas?».`
      )
    }
    return !fallo && !pendiente
  }

  const imprimirRangoFaltante = async (rDesde: number, rHasta: number) => {
    const codigos = generarListaCorrelativos(rDesde, rHasta, digitos, prefijo, ordenImpresion)
    await enviarImpresion(codigos, false, { desde: rDesde, hasta: rHasta })
  }

  /**
   * Reimprime varios tramos faltantes en un solo rollo, con una fila separadora
   * antes de cada tramo que dice entre qué números va, para cortarlo y pegarlo
   * en su lugar sin dejar huecos.
   */
  const imprimirTramosConSeparadores = async (tramos: RangoNumerico[]) => {
    const fmt = (n: number) => formatearNumeroCorrelativo(n, digitos, prefijo)
    const total = contarEnRangos(tramos)
    const ok = window.confirm(
      `Se reimprimirán ${tramos.length} tramo(s) (${total} etiquetas) en un solo rollo.\n\n` +
        'Antes de cada tramo sale una fila SEPARADORA que dice entre qué números va ese tramo. ' +
        'Córtala, descártala y pega el tramo en su lugar.\n\n' +
        tramos.map((t) => `  • ${fmt(t.desde)} – ${fmt(t.hasta)} (${t.hasta - t.desde + 1})`).join('\n') +
        '\n\n¿Continuar?'
    )
    if (!ok) return
    for (let i = 0; i < tramos.length; i++) {
      const t = tramos[i]
      if (!t) continue
      const separador = zplSeparadorCorrelativo(
        perfil.columnas === 1
          ? [[`${fmt(t.desde)} a ${fmt(t.hasta)}`, `Va entre ${fmt(t.desde - 1)} y ${fmt(t.hasta + 1)}`]]
          : [
              [`TRAMO ${i + 1}/${tramos.length}`, `${fmt(t.desde)} a ${fmt(t.hasta)}`],
              [`Va entre ${fmt(t.desde - 1)}`, `y ${fmt(t.hasta + 1)}`],
            ],
        perfilId
      )
      const codigos = generarListaCorrelativos(t.desde, t.hasta, digitos, prefijo, ordenImpresion)
      const completo = await enviarImpresion(codigos, false, { desde: t.desde, hasta: t.hasta }, separador)
      if (!completo) return
    }
    setEstadoImp('enviado')
    setMensajeImp(
      `Listo: ${tramos.length} tramo(s), ${total} etiquetas reimpresas con separadores. Corta cada tramo y pégalo en su lugar.`
    )
  }

  /**
   * Registra en el historial que un rango NO salió de la impresora. Desde ese
   * momento deja de contar como impreso (Cargos lo mostrará como "falta
   * imprimir") hasta que se reimprima.
   */
  const reportarNoImpresas = (rDesde: number, rHasta: number) => {
    const fmt = (n: number) => formatearNumeroCorrelativo(n, digitos, prefijo)
    const cant = rHasta - rDesde + 1
    const ok = window.confirm(
      `¿Marcar ${cant} etiqueta(s) del ${fmt(rDesde)} al ${fmt(rHasta)} como NO IMPRESAS?\n\n` +
        'Dejarán de contar como impresas hasta que las vuelvas a imprimir con «Continuar / imprimir lo que falta».\n' +
        'Si ya figuran en un cargo, el cargo no cambia: solo hay que reimprimirlas y entregarlas.'
    )
    if (!ok) return
    registrarTandaEnMemoria(
      rDesde,
      rHasta,
      'Reporte: no salieron de la impresora',
      false,
      `${NOTA_NO_IMPRESA}: reportadas como no impresas`
    )
    setReporteModo(null)
    setReporteUltimaBien('')
    setReporteDesde('')
    setReporteHasta('')
    setEstadoImp('listo')
    setMensajeImp(
      `Marcadas como no impresas: ${fmt(rDesde)} – ${fmt(rHasta)} (${cant}). Aparecen abajo en «Por reimprimir».`
    )
  }

  /**
   * "Me quedé en n": cuadra el registro con lo que salió de verdad y deja
   * `resto` listo para «Continuar». Si la tanda se había cortado, parte de lo
   * pendiente pudo salir igual (estaba en la memoria de la impresora).
   */
  const marcarCorte = (n: number, resto: RangoNumerico) => {
    const pend = ultimaTanda?.pendiente
    if (!ultimaTanda || !pend) {
      reportarNoImpresas(resto.desde, resto.hasta)
      return
    }
    const fmt = (x: number) => formatearNumeroCorrelativo(x, digitos, prefijo)
    const ok = window.confirm(
      `La última que salió bien fue la ${fmt(n)}.\n\nQuedarán por imprimir ${resto.hasta - resto.desde + 1} etiqueta(s): ${fmt(resto.desde)} – ${fmt(resto.hasta)}. ¿Correcto?`
    )
    if (!ok) return
    for (const r of restarRangos([pend], [resto])) {
      registrarTandaEnMemoria(r.desde, r.hasta, 'Registro manual (salió antes del corte)', true)
    }
    for (const r of restarRangos([resto], [pend])) {
      registrarTandaEnMemoria(
        r.desde,
        r.hasta,
        'Reporte: no salieron de la impresora',
        false,
        `${NOTA_NO_IMPRESA}: reportadas como no impresas`
      )
    }
    guardarUltimaTanda({ ...ultimaTanda, pendiente: resto })
    setReporteModo(null)
    setReporteUltimaBien('')
    setEstadoImp('listo')
    setMensajeImp(`Listo. Pulsa «Continuar» para seguir desde ${fmt(resto.desde)} – ${fmt(resto.hasta)}.`)
  }

  /** Tramos reportados como "no salieron" que todavía no se reimprimieron. */
  const porReimprimir = useMemo(() => {
    const reportados = memoria.historial
      .filter(esRegistroNoImpreso)
      .map((r) => ({ desde: r.desde, hasta: r.hasta }))
    if (reportados.length === 0) return []
    return restarRangos(reportados, rangosImpresosDesdeHistorial(memoria.historial))
  }, [memoria.historial])

  const descargarArchivoZpl = () => {
    const zpl = zplLoteCorrelativo({
      codigos: codigosLote,
      perfilId,
      cajas,
      estilo,
      cabeceraTexto,
      tituloLateral,
      anioLateral,
      logoImg: logoImgRef.current,
      velocidadIps: perfilId === 'zt411' ? velocidadIps : undefined,
      oscuridad: perfilId === 'zt411' ? oscuridadZpl : undefined,
    })
    const blob = new Blob([zpl], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `correlativo-${primeroFormateado}-al-${ultimoFormateado}.zpl`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const calibrarSensorZt411 = async () => {
    const ok = window.confirm(
      `¿Enviar calibración física de sensor (~JC) a la Zebra ${perfilId === 'zd230' ? 'ZD230' : 'ZT411'}?\n\n` +
        'La impresora avanzará 2 o 3 etiquetas en blanco para medir el nuevo rollo y alinear el corte.'
    )
    if (!ok) return
    setCalibrandoSensor(true)
    setMensajeImp('Enviando calibración de sensor (~JC)…')
    try {
      if (usarCloudDirecto) {
        await enviarZplCloud('~JC')
      } else if (agenteCtx?.hay) {
        const disp =
          agenteCtx.impresoras.find((i) => i.uid === elegidaUid) ??
          agenteCtx.porDefecto ??
          agenteCtx.impresoras[0]
        if (!disp) throw new Error('No se encontró impresora Zebra conectada.')
        if (perfilId === 'zd230') {
          if (disp.connection !== 'usb') throw new Error('No se encontró la ZD230 por USB.')
          await escribirZplUsb(agenteCtx.base, disp, '~JC')
        } else {
          await enviarZpl(agenteCtx.base, disp, '~JC')
        }
      } else {
        throw new Error('La impresora no está conectada.')
      }
      setEstadoImp('enviado')
      setMensajeImp(
        'Calibración de sensor (~JC) enviada. Espera a que avance 2-3 etiquetas y luego usa «Probar» para verificar 2 etiquetas.'
      )
    } catch (e) {
      setEstadoImp('error')
      setMensajeImp((e as Error).message)
    } finally {
      setCalibrandoSensor(false)
    }
  }

  const exportarRespaldoMemoria = () => {
    const blob = new Blob([JSON.stringify(memoria, null, 2)], {
      type: 'application/json;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `registro-correlativos-uni-${anioLateral || '2026'}.json`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const importarRespaldoMemoria = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Partial<EstadoMemoriaCorrelativo>
        if (typeof parsed.ultimoImpreso === 'number' && parsed.ultimoImpreso >= 0) {
          const nuevo: EstadoMemoriaCorrelativo = {
            ultimoImpreso: Math.floor(parsed.ultimoImpreso),
            digitos: typeof parsed.digitos === 'number' ? parsed.digitos : digitos,
            prefijo: typeof parsed.prefijo === 'string' ? parsed.prefijo : prefijo,
            tituloLateral:
              typeof parsed.tituloLateral === 'string' ? parsed.tituloLateral : tituloLateral,
            anioLateral: typeof parsed.anioLateral === 'string' ? parsed.anioLateral : anioLateral,
            historial: Array.isArray(parsed.historial) ? parsed.historial : memoria.historial,
          }
          setMemoria(nuevo)
          guardarMemoriaCorrelativo(nuevo)
          setDesde(nuevo.ultimoImpreso + 1)
          setContadorManualInput(String(nuevo.ultimoImpreso))
          void restaurarEstadoGlobal(nuevo)
          setEstadoImp('enviado')
          setMensajeImp(`Registro restaurado (último: ${formatearNumeroCorrelativo(nuevo.ultimoImpreso, nuevo.digitos, nuevo.prefijo)}).`)
        }
      } catch {
        setEstadoImp('error')
        setMensajeImp('Archivo de respaldo no válido.')
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  /**
   * Cancela la impresión de verdad: 1) deja de mandar bloques (si no, la tanda
   * sigue enviando uno nuevo cada pocos segundos) y 2) borra lo que la impresora
   * tiene en memoria (~JA). Antes, con Zebra Cloud, este botón no hacía nada.
   */
  const desatorarCola = async () => {
    const ok = window.confirm(
      '¿Cancelar la impresión?\n\n' +
        '• Se deja de enviar etiquetas.\n' +
        '• Se borra lo que la impresora tiene en memoria.' +
        (perfilId === 'zt411'
          ? '\n\nLa ZT411 es compartida: también se cancela lo que otras personas tengan esperando en ella.'
          : '')
    )
    if (!ok) return
    detenerTandaRef.current = true
    setDesatorando(true)
    const hechos: string[] = []
    const errores: string[] = []
    try {
      if (perfilId === 'zd230') {
        const usb = agenteCtx?.hay ? agenteCtx.impresoras.find((i) => i.connection === 'usb') : undefined
        if (!agenteCtx?.hay || !usb) throw new Error('No se encontró la ZD230 por USB.')
        await desatorarImpresora(agenteCtx.base, usb)
        hechos.push('ZD230')
      } else {
        if (usarCloudDirecto) {
          try {
            await enviarZplCloud('~JA')
            hechos.push('Zebra Cloud')
          } catch (e) {
            errores.push(`Zebra Cloud: ${(e as Error).message}`)
          }
        }
        if (agenteCtx?.hay) {
          try {
            const red = agenteCtx.impresoras.find((i) => i.connection === 'network')
            await desatorarImpresora(agenteCtx.base, red)
            hechos.push('red local')
          } catch (e) {
            errores.push(`Red local: ${(e as Error).message}`)
          }
        }
        if (hechos.length === 0) {
          throw new Error(errores.join(' · ') || 'La impresora no está conectada.')
        }
      }
      setEstadoImp('listo')
      setMensajeImp(
        `✓ Impresión cancelada (${hechos.join(' y ')}): ya no se envían más etiquetas y se borró la memoria de la impresora. ` +
          'Si salieron menos de las registradas, usa «Se cortó: me quedé en…» con la última que salió.'
      )
    } catch (e) {
      setEstadoImp('error')
      setMensajeImp(
        `No se pudo borrar la memoria de la impresora: ${(e as Error).message} ` +
          'Ya no se envían más etiquetas; apaga la impresora y vuelve a encenderla para vaciarla.'
      )
    } finally {
      setDesatorando(false)
    }
  }

  const datosBloqueActivo = cajas[bloqueActivo] as Record<string, number>
  const dimEscudoActual = dimensionesEscudoCorrelativo(estilo)

  const cambiarFuenteBloque = (bloque: BloqueTextoCorrelativo, fid: FuentePersonalizadaId) => {
    actualizarEstilo({
      fuentePorBloque: {
        ...estilo.fuentePorBloque,
        [bloque]: fid,
      },
    })
  }

  const aplicarFuenteATodaLaEtiqueta = (fid: FuentePersonalizadaId) => {
    actualizarEstilo({
      fuentePersonalizada: fid,
      aplicarFuenteATodo: true,
      fuentePorBloque: {
        cabecera: fid,
        correlativo: fid,
        lateralAnio: fid,
        lateralTitulo: fid,
      },
    })
  }

  const cambiarEspaciadoBloque = (bloque: BloqueTextoCorrelativo, val: number) => {
    actualizarEstilo({
      espaciadoPorBloque: {
        ...estilo.espaciadoPorBloque,
        [bloque]: Math.max(-4, Math.min(14, Math.round(val))),
      },
    })
  }

  const renderControlesTipografia = (bloque: BloqueTextoCorrelativo, muestra: string) => {
    const fuenteActual = fuenteEfectivaBloque(estilo, bloque)
    const espActual = estilo.espaciadoPorBloque?.[bloque] ?? 0
    return (
      <div className="space-y-3.5">
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-on-surface-variant">Tipografía:</span>
            <button
              onClick={() => aplicarFuenteATodaLaEtiqueta(fuenteActual)}
              className="text-[11px] font-semibold text-primary underline hover:text-primary-container"
            >
              Aplicar a toda la etiqueta
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(FUENTES_PERSONALIZADAS) as FuentePersonalizadaId[]).map((fid) => {
              const f = FUENTES_PERSONALIZADAS[fid]
              const activa = fuenteActual === fid
              return (
                <button
                  key={fid}
                  onClick={() => cambiarFuenteBloque(bloque, fid)}
                  className={`rounded-xl border px-2.5 py-2 text-left transition-all ${
                    activa
                      ? 'border-primary bg-primary text-on-primary shadow-xs'
                      : 'border-outline-variant bg-surface text-on-surface hover:bg-surface-container'
                  }`}
                >
                  <div
                    className="text-base leading-none truncate"
                    style={{ fontFamily: f.cssFamily }}
                  >
                    {muestra}
                  </div>
                  <div className="text-[11px] font-bold mt-1 truncate">{f.nombre}</div>
                </button>
              )
            })}
          </div>
        </div>

        {/* Separación entre letras (más juntas / más separadas) */}
        <div>
          <div className="flex justify-between text-xs font-semibold mb-1">
            <span>Separación entre letras</span>
            <span className="font-mono text-primary">
              {espActual > 0 ? `+${espActual}` : espActual} dots
            </span>
          </div>
          <input
            type="range"
            min={-4}
            max={14}
            step={1}
            value={espActual}
            onChange={(e) => cambiarEspaciadoBloque(bloque, Number(e.target.value))}
            className="w-full accent-primary cursor-pointer"
          />
          <div className="flex justify-between text-[10px] text-on-surface-variant">
            <span>Más juntas (-4)</span>
            <button
              onClick={() => cambiarEspaciadoBloque(bloque, 0)}
              className="underline hover:text-on-surface"
            >
              Normal (0)
            </button>
            <span>Más separadas (+14)</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <main className="flex-1 overflow-y-auto overflow-x-hidden bg-background p-5 min-w-0">
      {/* ── BARRA SUPERIOR ÚNICA: RANGO, MEMORIA E IMPRESIÓN ── */}
      <div className="mb-4 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Izquierda: Rango rápido Del ... al ... */}
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <h1 className="text-title-md font-bold text-primary leading-tight">
                Correlativo 2026
              </h1>
              <div className="flex items-center gap-2 text-label-xs text-on-surface-variant mt-0.5">
                <span>Último impreso:</span>
                {!editandoContador ? (
                  <>
                    <strong className="font-mono text-primary">{ultimoRegistradoFormateado}</strong>
                    <button
                      onClick={() => {
                        setContadorManualInput(String(memoria.ultimoImpreso))
                        setEditandoContador(true)
                      }}
                      className="text-primary underline"
                    >
                      editar
                    </button>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      value={contadorManualInput}
                      onChange={(e) => setContadorManualInput(e.target.value)}
                      className="w-20 rounded border border-primary bg-surface px-1.5 py-0.5 font-mono text-xs font-bold"
                    />
                    <button
                      onClick={() => {
                        const v = Math.max(0, Math.floor(Number(contadorManualInput) || 0))
                        const nuevo = { ...memoria, ultimoImpreso: v }
                        setMemoria(nuevo)
                        guardarMemoriaCorrelativo(nuevo)
                        setDesde(v + 1)
                        setEditandoContador(false)
                        void fijarUltimoGlobal(v).then((res) => {
                          if (res.globalActivo && res.estado) {
                            setGlobalActivo(true)
                            setMemoria(res.estado)
                            guardarMemoriaCorrelativo(res.estado)
                          }
                        })
                      }}
                      className="rounded bg-primary px-2 py-0.5 text-[11px] font-semibold text-on-primary"
                    >
                      OK
                    </button>
                  </span>
                )}
              </div>
            </div>

            <div className="h-8 w-px bg-outline-variant hidden sm:block" />

            {/* Rango compacto */}
            <div className="flex flex-wrap items-center gap-2 text-body-sm">
              <span className="text-label-xs font-semibold text-on-surface-variant">Del</span>
              <input
                type="text"
                inputMode="numeric"
                value={desdeTxt}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^\d]/g, '')
                  setDesdeTxt(raw)
                  if (raw !== '') {
                    const n = parseInt(raw, 10)
                    if (n >= 1 && n <= 9999999) {
                      setDesde(n)
                      setPaginaPreview(0)
                    }
                  }
                }}
                onBlur={() => setDesdeTxt(String(desde))}
                className="w-24 rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-mono text-sm font-bold text-on-surface focus:ring-2 focus:ring-primary"
              />
              <span className="text-label-xs font-semibold text-on-surface-variant">al</span>
              <input
                type="text"
                inputMode="numeric"
                value={hastaTxt}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^\d]/g, '')
                  setHastaTxt(raw)
                  if (raw !== '') {
                    const nh = parseInt(raw, 10)
                    if (nh >= desde) {
                      setCantidad(Math.min(5000, nh - desde + 1))
                      setPaginaPreview(0)
                    }
                  }
                }}
                onBlur={() => setHastaTxt(String(hasta))}
                className="w-24 rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-mono text-sm font-bold text-primary focus:ring-2 focus:ring-primary"
              />
              <select
                value={digitos}
                onChange={(e) => setDigitos(Number(e.target.value))}
                title="Cantidad de cifras (ceros a la izquierda)"
                className="rounded-lg border border-outline-variant bg-surface px-2 py-1.5 text-xs font-semibold text-on-surface"
              >
                <option value={4}>4 cifras</option>
                <option value={5}>5 cifras</option>
                <option value={6}>6 cifras</option>
                <option value={7}>7 cifras</option>
                <option value={8}>8 cifras</option>
              </select>
              <span className="rounded-md bg-primary/10 px-2 py-1 font-mono text-xs font-bold text-primary">
                {primeroFormateado} → {ultimoFormateado} ({codigosLote.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  cambiarOrdenImpresion(
                    ordenImpresion === 'descendente' ? 'ascendente' : 'descendente'
                  )
                }
                className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                  ordenImpresion === 'descendente'
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100'
                    : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container'
                }`}
                title="Cambiar el orden en que salen las etiquetas de la impresora"
              >
                {ordenImpresion === 'descendente'
                  ? '⬇ Atrás → adelante (100→1)'
                  : '⬆ Normal (1→100)'}
              </button>
            </div>
          </div>

          {/* Derecha: Botones directos de impresión */}
          <div className="flex flex-wrap items-center gap-2">
            <SelectorImpresora
              valor={perfilId}
              onCambiar={(id) => {
                onCambiarPerfil(id)
                // La ZD230 va por USB: buscarla ya (con Zebra Cloud activo no se sondea sola)
                if (id === 'zd230') void conectarImpresora()
              }}
              deshabilitado={estadoImp === 'imprimiendo'}
            />
            {usarCloudDirecto && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Zebra Cloud Directo
              </span>
            )}
            {!usarCloudDirecto && !agenteCtx?.hay ? (
              <button
                onClick={() => void conectarImpresora()}
                disabled={conectando}
                className="rounded-lg border border-amber-400 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100"
              >
                {conectando ? 'Conectando…' : '🔌 Conectar Zebra'}
              </button>
            ) : (
              <>
                <button
                  onClick={() => void enviarImpresion(codigosLote.slice(0, perfil.columnas), true)}
                  disabled={estadoImp === 'imprimiendo'}
                  className="rounded-lg border-2 border-primary bg-primary/5 px-3.5 py-2 text-xs font-bold text-primary hover:bg-primary/10 disabled:opacity-50"
                >
                  Probar ({codigosLote.slice(0, perfil.columnas).join(', ') || primeroFormateado})
                </button>
                <button
                  onClick={() => void enviarImpresion(codigosLote, false)}
                  disabled={estadoImp === 'imprimiendo'}
                  className="rounded-lg bg-primary px-4 py-2 text-xs font-bold uppercase tracking-wide text-on-primary shadow-sm hover:bg-primary-container disabled:opacity-50"
                >
                  {estadoImp === 'imprimiendo'
                    ? 'Enviando…'
                    : `Imprimir ${codigosLote.length} etiquetas`}
                </button>
              </>
            )}

            <button
              onClick={() => setMostrarAjuste((v) => !v)}
              className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                mostrarAjuste
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-outline-variant bg-surface text-on-surface hover:bg-surface-container'
              }`}
              title="Mover la etiqueta en el papel (después de cambiar de rollo)"
            >
              ✥ Ajustar posición
            </button>
            <button
              onClick={() => setMostrarOpcionesImp((v) => !v)}
              className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                mostrarOpcionesImp
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-outline-variant bg-surface text-on-surface hover:bg-surface-container'
              }`}
              title="Impresora, ZPL y respaldo"
            >
              ⚙ Impresora
            </button>
          </div>
        </div>

        {/* Panel para mover la etiqueta en el papel (se guarda por impresora en esta PC) */}
        {mostrarAjuste && (
          <PanelAjustePosicion
            ajuste={ajuste}
            perfilNombre={perfil.nombre}
            dosColumnas={perfil.columnas > 1}
            minX={minXCajas(cajas)}
            base={AJUSTE_POSICION_DEFECTO[perfilId]}
            onMover={moverAjuste}
            onRestablecer={restablecerAjuste}
            onProbar={() => void enviarImpresion(codigosLote.slice(0, perfil.columnas), true)}
            probando={estadoImp === 'imprimiendo'}
          />
        )}

        {/* Barra desplegable de opciones de impresora y respaldo */}
        {mostrarOpcionesImp && (
          <div className="mt-3 pt-3 border-t border-outline-variant flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              {perfilId === 'zt411' && (
                <>
                  <label className="flex items-center gap-1.5 font-semibold text-on-surface-variant">
                    Velocidad:
                    <select
                      value={velocidadIps}
                      onChange={(e) => setVelocidadIps(Number(e.target.value) as 2 | 3 | 4 | 6)}
                      className="rounded-lg border border-outline-variant bg-surface px-2 py-1.5 text-xs font-bold text-on-surface"
                      title="Velocidad física de avance del papel en la ZT411"
                    >
                      <option value={6}>⚡ 6 IPS (~1.5 min / 1000)</option>
                      <option value={4}>✅ 4 IPS (~2.3 min / 1000)</option>
                      <option value={3}>🎯 3 IPS (~3.1 min / 1000)</option>
                      <option value={2}>🐢 2 IPS (~4.8 min / 1000)</option>
                    </select>
                  </label>
                  <label
                    className="flex items-center gap-2 font-semibold text-on-surface-variant"
                    title="Calor real del cabezal (~SD, sin suma extra). Si sale manchado/corrido baja el número; si sale pálido súbelo."
                  >
                    <span>
                      Calor/Tinta: <strong className="font-mono text-primary">{oscuridadZpl}</strong>
                    </span>
                    <input
                      type="range"
                      min={12}
                      max={25}
                      step={1}
                      value={oscuridadZpl}
                      onChange={(e) => setOscuridadZpl(Number(e.target.value))}
                      className="w-24 accent-primary cursor-pointer"
                    />
                  </label>
                </>
              )}
              {agenteCtx?.hay && (
                <select
                  value={elegidaUid}
                  onChange={(e) => setElegidaUid(e.target.value)}
                  className="rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-xs font-semibold"
                >
                  {agenteCtx.impresoras.map((i) => (
                    <option key={i.uid} value={i.uid}>
                      {i.name} ({i.connection})
                    </option>
                  ))}
                </select>
              )}
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={actualizarContadorAlImprimir}
                  onChange={(e) => setActualizarContadorAlImprimir(e.target.checked)}
                  className="rounded text-primary"
                />
                <span>Avanzar contador al imprimir</span>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={descargarArchivoZpl}
                className="rounded-lg border border-outline-variant bg-surface px-3 py-1.5 font-semibold hover:bg-surface-container"
              >
                Descargar .ZPL
              </button>
              <button
                onClick={exportarRespaldoMemoria}
                className="rounded-lg border border-outline-variant bg-surface px-3 py-1.5 font-semibold hover:bg-surface-container"
              >
                Exportar registro
              </button>
              <label className="cursor-pointer rounded-lg border border-outline-variant bg-surface px-3 py-1.5 font-semibold hover:bg-surface-container">
                Importar registro
                <input type="file" accept=".json" onChange={importarRespaldoMemoria} className="hidden" />
              </label>
              {(
                <button
                  type="button"
                  onClick={() => void calibrarSensorZt411()}
                  disabled={calibrandoSensor}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
                  title="Recalibrar sensor de papel (~JC) al cambiar de rollo"
                >
                  {calibrandoSensor ? 'Calibrando…' : '📏 Calibrar sensor (~JC)'}
                </button>
              )}
              <button
                onClick={() => void desatorarCola()}
                disabled={desatorando}
                className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100"
              >
                {desatorando ? 'Cancelando…' : '✖ Cancelar impresión y vaciar cola'}
              </button>
            </div>
          </div>
        )}

        {/* Mensaje de estado de impresión */}
        {mensajeImp && (
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-xs font-medium ${
              estadoImp === 'enviado'
                ? 'border-green-300 bg-[#e6f4ea] text-[#137333]'
                : estadoImp === 'error'
                  ? 'border-red-300 bg-red-50 text-red-900'
                  : 'border-outline-variant bg-surface-container text-on-surface'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{mensajeImp}</span>
              {tandaEnCurso && (
                <button
                  type="button"
                  onClick={() => {
                    detenerTandaRef.current = true
                    setMensajeImp('Deteniendo: se termina el bloque actual y no se manda el siguiente…')
                  }}
                  className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-800"
                >
                  ⏹ Detener (se acabó el rollo / ribbon)
                </button>
              )}
              {tandaEnCurso && (
                <button
                  type="button"
                  disabled={desatorando}
                  onClick={() => void desatorarCola()}
                  className="rounded-lg border border-red-700 bg-white px-3 py-1.5 text-xs font-bold text-red-800 hover:bg-red-50 disabled:opacity-50"
                  title="Deja de enviar y además borra lo que la impresora tiene en memoria"
                >
                  ✖ Cancelar todo
                </button>
              )}
            </div>
          </div>
        )}

        {/* Última tanda: continuar lo que faltó y reportar etiquetas que no salieron */}
        {!tandaEnCurso && (
          <div className="mt-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-xs space-y-2.5">
            {ultimaTanda && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-on-surface-variant">Última tanda:</span>
                <strong className="font-mono">
                  {formatearNumeroCorrelativo(ultimaTanda.desde, digitos, prefijo)} –{' '}
                  {formatearNumeroCorrelativo(ultimaTanda.hasta, digitos, prefijo)}
                </strong>
                {ultimaTanda.pendiente ? (
                  <>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-900">
                      Falta {formatearNumeroCorrelativo(ultimaTanda.pendiente.desde, digitos, prefijo)} –{' '}
                      {formatearNumeroCorrelativo(ultimaTanda.pendiente.hasta, digitos, prefijo)} (
                      {ultimaTanda.pendiente.hasta - ultimaTanda.pendiente.desde + 1})
                    </span>
                    <button
                      type="button"
                      disabled={estadoImp === 'imprimiendo'}
                      onClick={() => {
                        const p = ultimaTanda.pendiente
                        if (p) void imprimirRangoFaltante(p.desde, p.hasta)
                      }}
                      className="rounded-lg bg-primary px-3 py-1.5 font-bold text-on-primary hover:bg-primary-container disabled:opacity-50"
                    >
                      ▶ Continuar / imprimir lo que falta
                    </button>
                  </>
                ) : (
                  <span className="text-on-surface-variant">
                    completa · la última etiqueta del rollo debería ser la{' '}
                    <strong className="font-mono">
                      {formatearNumeroCorrelativo(
                        ultimaTanda.orden === 'descendente' ? ultimaTanda.desde : ultimaTanda.hasta,
                        digitos,
                        prefijo
                      )}
                    </strong>
                  </span>
                )}
              </div>
            )}

            {porReimprimir.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 space-y-1.5">
                <p className="font-extrabold text-amber-950">
                  Por reimprimir ({contarEnRangos(porReimprimir).toLocaleString('es-PE')} etiquetas que no
                  salieron):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {porReimprimir.map((r) => (
                    <button
                      key={`${r.desde}-${r.hasta}`}
                      type="button"
                      disabled={estadoImp === 'imprimiendo'}
                      onClick={() => void imprimirRangoFaltante(r.desde, r.hasta)}
                      className="rounded-lg bg-amber-900 px-2.5 py-1 font-mono font-bold text-white hover:bg-amber-950 disabled:opacity-50"
                      title="Reimprimir este tramo"
                    >
                      🖨 {formatearNumeroCorrelativo(r.desde, digitos, prefijo)}–
                      {formatearNumeroCorrelativo(r.hasta, digitos, prefijo)} ({r.hasta - r.desde + 1})
                    </button>
                  ))}
                </div>
                {porReimprimir.length > 1 && (
                  <button
                    type="button"
                    disabled={estadoImp === 'imprimiendo'}
                    onClick={() => void imprimirTramosConSeparadores(porReimprimir)}
                    className="rounded-lg bg-primary px-3 py-1.5 font-bold text-on-primary hover:bg-primary-container disabled:opacity-50"
                  >
                    🖨 Reimprimir todos juntos, con separador entre tramos
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-on-surface">¿Faltaron etiquetas?</span>
              {ultimaTanda && (
                <button
                  type="button"
                  onClick={() => setReporteModo(reporteModo === 'corte' ? null : 'corte')}
                  className={`rounded-lg border px-2.5 py-1 font-semibold ${
                    reporteModo === 'corte' ? 'border-primary bg-primary/10' : 'border-outline-variant'
                  }`}
                >
                  Se cortó: me quedé en…
                </button>
              )}
              <button
                type="button"
                onClick={() => setReporteModo(reporteModo === 'tramo' ? null : 'tramo')}
                className={`rounded-lg border px-2.5 py-1 font-semibold ${
                  reporteModo === 'tramo' ? 'border-primary bg-primary/10' : 'border-outline-variant'
                }`}
              >
                Falta un tramo (del … al …)
              </button>
            </div>

            {reporteModo === 'corte' && ultimaTanda && (
              <div className="flex flex-wrap items-center gap-2">
                <label>
                  La última etiqueta que <strong>sí</strong> salió bien fue la{' '}
                  <input
                    inputMode="numeric"
                    value={reporteUltimaBien}
                    onChange={(e) => setReporteUltimaBien(e.target.value.replace(/\D/g, ''))}
                    className="w-24 rounded-md border border-outline-variant px-2 py-1 font-mono"
                    placeholder="022144"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const n = Number(reporteUltimaBien)
                    if (!Number.isFinite(n) || n < ultimaTanda.desde || n > ultimaTanda.hasta) {
                      window.alert('Ese número no está dentro de la última tanda.')
                      return
                    }
                    const r =
                      ultimaTanda.orden === 'descendente'
                        ? { desde: ultimaTanda.desde, hasta: n - 1 }
                        : { desde: n + 1, hasta: ultimaTanda.hasta }
                    if (r.hasta < r.desde) {
                      window.alert('Esa fue la última etiqueta de la tanda: no falta nada.')
                      return
                    }
                    marcarCorte(n, r)
                  }}
                  className="rounded-lg bg-amber-800 px-3 py-1.5 font-bold text-white hover:bg-amber-900"
                >
                  Marcar el resto como no impreso
                </button>
              </div>
            )}

            {reporteModo === 'tramo' && (
              <div className="flex flex-wrap items-center gap-2">
                <label>
                  Del{' '}
                  <input
                    inputMode="numeric"
                    value={reporteDesde}
                    onChange={(e) => setReporteDesde(e.target.value.replace(/\D/g, ''))}
                    className="w-24 rounded-md border border-outline-variant px-2 py-1 font-mono"
                    placeholder="022145"
                  />
                </label>
                <label>
                  al{' '}
                  <input
                    inputMode="numeric"
                    value={reporteHasta}
                    onChange={(e) => setReporteHasta(e.target.value.replace(/\D/g, ''))}
                    className="w-24 rounded-md border border-outline-variant px-2 py-1 font-mono"
                    placeholder="022458"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const d = Number(reporteDesde)
                    const h = Number(reporteHasta)
                    if (!reporteDesde || !reporteHasta || !(d >= 1) || h < d) {
                      window.alert('Escribe un rango válido (el primero menor o igual que el segundo).')
                      return
                    }
                    reportarNoImpresas(d, h)
                  }}
                  className="rounded-lg bg-amber-800 px-3 py-1.5 font-bold text-white hover:bg-amber-900"
                >
                  Marcar como no impresas
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── PESTAÑAS LIMPIAS: IMPRIMIR RÁPIDO / PERSONALIZAR DISEÑO / VER ROLLO / BITÁCORA ── */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap rounded-xl border border-outline-variant bg-surface-container-lowest p-1 text-xs font-semibold">
          <button
            onClick={() => setVistaActiva('rapido')}
            className={`rounded-lg px-4 py-2 transition-colors ${
              vistaActiva === 'rapido'
                ? 'bg-primary text-on-primary shadow-xs'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            🖨 Imprimir rápido
          </button>
          <button
            onClick={() => setVistaActiva('cargos')}
            className={`rounded-lg px-4 py-2 transition-colors ${
              vistaActiva === 'cargos'
                ? 'bg-primary text-on-primary shadow-xs'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            📦 Cargos y Conteo
          </button>
          {MOSTRAR_CONTROL_Y_CRUCE && (
            <button
              onClick={() => setVistaActiva('control')}
              className={`rounded-lg px-4 py-2 transition-colors ${
                vistaActiva === 'control'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              🔍 Control y Cruce
            </button>
          )}
          <button
            onClick={() => setVistaActiva('disenar')}
            className={`rounded-lg px-4 py-2 transition-colors ${
              vistaActiva === 'disenar'
                ? 'bg-primary text-on-primary shadow-xs'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            🎨 Personalizar diseño
          </button>
          <button
            onClick={() => setVistaActiva('rollo')}
            className={`rounded-lg px-4 py-2 transition-colors ${
              vistaActiva === 'rollo'
                ? 'bg-primary text-on-primary shadow-xs'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            👁 Ver rollo ({codigosLote.length})
          </button>
          <button
            onClick={() => setVistaActiva('bitacora')}
            className={`rounded-lg px-4 py-2 transition-colors ${
              vistaActiva === 'bitacora'
                ? 'bg-primary text-on-primary shadow-xs'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            📋 Historial ({memoria.historial.length})
          </button>
        </div>

        {desde !== siguienteSugerido && memoria.ultimoImpreso > 0 && (
          <button
            onClick={() => setDesde(siguienteSugerido)}
            className="rounded-xl border border-emerald-600/40 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
          >
            Continuar desde el siguiente libre ({siguienteSugeridoFormateado})
          </button>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════
          VISTA 0: IMPRIMIR RÁPIDO (USO DIARIO SIN DISTRACCIONES)
      ═══════════════════════════════════════════════════════════════════════ */}
      {vistaActiva === 'rapido' && (
        <div className="mx-auto max-w-4xl grid gap-6 lg:grid-cols-[1fr_340px] items-start">
          {/* Izquierda: Vista previa limpia + memoria */}
          <div className="space-y-5">
            {/* Tarjeta de memoria muy clara */}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                    Control automático de numeración
                  </p>
                  {globalActivo === true && (
                    <span className="rounded-full bg-emerald-700/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-900">
                      ☁ Contador global sincronizado (Supabase)
                    </span>
                  )}
                  {globalActivo === false && (
                    <span
                      className="rounded-full bg-amber-200/70 px-2.5 py-0.5 text-[11px] font-bold text-amber-950"
                      title={errorGlobal ?? undefined}
                    >
                      {errorGlobal
                        ? errorGlobal.toLowerCase().includes('permission denied')
                          ? '⚠ Supabase sin permisos en tablas (ejecutar GRANT)'
                          : '⚠ Error al leer Supabase (pasa el mouse para ver)'
                        : '💾 Solo esta PC (falta conectar Supabase)'}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-base text-emerald-950">
                  Último impreso:{' '}
                  <strong className="font-mono text-lg">{ultimoRegistradoFormateado}</strong>
                  {' · '}Siguiente recomendado:{' '}
                  <strong className="font-mono text-lg text-emerald-800">{siguienteSugeridoFormateado}</strong>
                </p>
              </div>
              <div className="flex items-center gap-2">
                {globalActivo && (
                  <button
                    type="button"
                    onClick={() => void sincronizarDesdeNube()}
                    disabled={sincronizando}
                    className="rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-50 disabled:opacity-50"
                    title="Consultar último número en la nube"
                  >
                    {sincronizando ? 'Actualizando…' : '↻ Actualizar'}
                  </button>
                )}
                {desde !== siguienteSugerido && memoria.ultimoImpreso > 0 && (
                  <button
                    onClick={() => setDesde(siguienteSugerido)}
                    className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    Usar {siguienteSugeridoFormateado}
                  </button>
                )}
              </div>
            </div>

            {/* Vista previa grande */}
            <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm font-bold text-on-surface">
                  Así saldrá la primera etiqueta ({primeroFormateado}):
                </span>
                <button
                  onClick={() => setVistaActiva('disenar')}
                  className="text-xs font-bold text-primary underline hover:text-primary-container"
                >
                  Cambiar letras o logo →
                </button>
              </div>
              <div className="flex justify-center overflow-x-auto rounded-xl border border-outline-variant/60 bg-surface-container-low py-5">
                <div className="rounded-xl shadow-sm overflow-hidden">
                  <EtiquetaCorrelativoSvg
                    codigo={primeroFormateado}
                    perfil={perfil}
                    cajas={cajas}
                    estilo={estilo}
                    cabeceraTexto={cabeceraTexto}
                    tituloLateral={tituloLateral}
                    anioLateral={anioLateral}
                    escala={1.45}
                  />
                </div>
              </div>
              <p className="mt-3 text-center text-xs text-on-surface-variant">
                Se imprimirán <strong>{codigosLote.length} etiquetas</strong>, desde la{' '}
                <strong className="font-mono text-on-surface">{primeroFormateado}</strong> hasta la{' '}
                <strong className="font-mono text-on-surface">{ultimoFormateado}</strong>.
              </p>
            </div>
          </div>

          {/* Derecha: Controles grandes y directos */}
          <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 shadow-sm space-y-5">
            <div>
              <label className="block text-sm font-bold text-on-surface mb-1.5">
                1. ¿Desde qué número empezamos?
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={desdeTxt}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^\d]/g, '')
                  setDesdeTxt(raw)
                  if (raw !== '') {
                    const n = parseInt(raw, 10)
                    if (n >= 1 && n <= 9999999) {
                      setDesde(n)
                      setPaginaPreview(0)
                    }
                  }
                }}
                onBlur={() => setDesdeTxt(String(desde))}
                className="w-full rounded-xl border border-outline-variant bg-surface px-4 py-3 font-mono text-xl font-bold text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-on-surface mb-1.5">
                2. ¿Cuántas etiquetas necesitas?
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={cantidadTxt}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^\d]/g, '')
                  setCantidadTxt(raw)
                  if (raw !== '') {
                    const n = parseInt(raw, 10)
                    if (n >= 1) {
                      setCantidad(Math.min(5000, n))
                      setPaginaPreview(0)
                    }
                  }
                }}
                onBlur={() => setCantidadTxt(String(cantidad))}
                className="w-full rounded-xl border border-outline-variant bg-surface px-4 py-3 font-mono text-xl font-bold text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
              <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                {[50, 100, 200, 500, 1000].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setCantidad(n)
                      setPaginaPreview(0)
                    }}
                    className={`rounded-lg border py-2 text-xs font-bold transition-colors ${
                      cantidad === n
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container'
                    }`}
                  >
                    +{n}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-sm font-bold text-on-surface mb-1.5">
                3. Orden de impresión
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => cambiarOrdenImpresion('descendente')}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    ordenImpresion === 'descendente'
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-500/20'
                      : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container'
                  }`}
                >
                  <div className="text-xs font-extrabold">⬇ Atrás → adelante</div>
                  <div className="mt-0.5 font-mono text-[11px] opacity-80">100, 99, 98…</div>
                </button>
                <button
                  type="button"
                  onClick={() => cambiarOrdenImpresion('ascendente')}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    ordenImpresion === 'ascendente'
                      ? 'border-primary bg-primary/10 text-primary ring-2 ring-primary/20'
                      : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container'
                  }`}
                >
                  <div className="text-xs font-extrabold">⬆ Normal</div>
                  <div className="mt-0.5 font-mono text-[11px] opacity-80">1, 2, 3…</div>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-outline-variant bg-surface-container-low px-4 py-3 text-sm">
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Sale primero:</span>
                <strong className="font-mono text-on-surface">{primeroFormateado}</strong>
              </div>
              <div className="flex justify-between mt-1">
                <span className="text-on-surface-variant">Sale última:</span>
                <strong className="font-mono text-primary">{ultimoFormateado}</strong>
              </div>
            </div>

            {alertaReimpresion.cantidadYaImpresa > 0 && (
              <div className="rounded-xl border border-amber-400 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2">
                <p className="font-extrabold">
                  ⚠️ Rango ya impreso ({alertaReimpresion.cantidadYaImpresa} etiq.)
                </p>
                <p>
                  Ya impreso:{' '}
                  <strong className="font-mono">
                    {alertaReimpresion.yaImpresos
                      .map(
                        (r) =>
                          `${formatearNumeroCorrelativo(r.desde, digitos, prefijo)}–${formatearNumeroCorrelativo(r.hasta, digitos, prefijo)}`
                      )
                      .join(', ')}
                  </strong>
                </p>
                {alertaReimpresion.cargosSolapados.length > 0 && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-900 space-y-1">
                    <p className="font-bold">Entregado en cargo a:</p>
                    {alertaReimpresion.cargosSolapados.map((s) => (
                      <p key={s.cargo.id}>
                        • <strong>{s.cargo.personaNombre}</strong> ({s.cargo.numeroCargo}):{' '}
                        <span className="font-mono">
                          {s.rangos
                            .map(
                              (r) =>
                                `${formatearNumeroCorrelativo(r.desde, digitos, prefijo)}–${formatearNumeroCorrelativo(r.hasta, digitos, prefijo)}`
                            )
                            .join(', ')}
                        </span>
                      </p>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setDesde(siguienteSugerido)}
                  className="w-full rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                >
                  Ir al siguiente sin imprimir ({siguienteSugeridoFormateado})
                </button>
              </div>
            )}

            {!usarCloudDirecto && !agenteCtx?.hay ? (
              <button
                onClick={() => void conectarImpresora()}
                disabled={conectando}
                className="w-full rounded-xl border-2 border-amber-400 bg-amber-50 py-3.5 text-base font-bold text-amber-950 hover:bg-amber-100"
              >
                {conectando ? 'Conectando…' : '🔌 Conectar impresora Zebra'}
              </button>
            ) : (
              <div className="space-y-2.5">
                <button
                  onClick={() => void enviarImpresion(codigosLote, false)}
                  disabled={estadoImp === 'imprimiendo'}
                  className="w-full rounded-xl bg-primary py-4 text-base font-bold text-on-primary shadow-sm hover:bg-primary-container transition-colors disabled:opacity-50"
                >
                  {estadoImp === 'imprimiendo'
                    ? 'Enviando a impresora…'
                    : `🖨 Imprimir ${codigosLote.length} etiquetas`}
                </button>
                <button
                  onClick={() => void enviarImpresion(codigosLote.slice(0, perfil.columnas), true)}
                  disabled={estadoImp === 'imprimiendo'}
                  className="w-full rounded-xl border border-outline-variant bg-surface py-2.5 text-sm font-semibold text-on-surface hover:bg-surface-container transition-colors disabled:opacity-50"
                >
                  Imprimir prueba ({codigosLote.slice(0, perfil.columnas).join(' y ') || primeroFormateado})
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          VISTA 1: ESTUDIO VISUAL (LIENZO GRANDE ARRASTRABLE + INSPECTOR ÚNICO)
      ═══════════════════════════════════════════════════════════════════════ */}
      {vistaActiva === 'disenar' && (
        <div className="space-y-4">
        {disenoDesbloqueado ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-3">
            <p className="text-sm text-amber-950">
              <strong>🔓 Editor desbloqueado.</strong> Los cambios se guardan en esta PC y afectan las próximas impresiones.
            </p>
            <button
              type="button"
              onClick={() => setDisenoDesbloqueado(false)}
              className="rounded-xl bg-amber-900 px-4 py-2 text-xs font-bold text-white hover:bg-amber-950"
            >
              🔒 Bloquear de nuevo
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 px-5 py-3">
            <p className="text-sm text-emerald-950">
              <strong>🔒 Diseño oficial aprobado.</strong> Está bloqueado para evitar cambios accidentales. Puedes revisar cada elemento, pero no modificarlo.
            </p>
            <button
              type="button"
              onClick={desbloquearDiseno}
              className="rounded-xl border border-emerald-400 bg-white px-4 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
            >
              🔓 Desbloquear para editar…
            </button>
          </div>
        )}
        <div
          className="grid gap-5 items-start"
          style={{ gridTemplateColumns: 'minmax(0, 1fr) 360px' }}
        >
          {/* IZQUIERDA: LIENZO GRANDE INTERACTIVO */}
          <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 flex flex-col items-center">
            {/* Selector rápido de qué elemento quieres tocar */}
            <div className="mb-4 flex flex-wrap items-center justify-center gap-1.5">
              {BLOQUES_CORRELATIVO.map((b) => (
                <button
                  key={b}
                  onClick={() => setBloqueActivo(b)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-all ${
                    bloqueActivo === b
                      ? 'bg-primary text-on-primary shadow-xs'
                      : 'border border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container'
                  }`}
                >
                  {NOMBRES_BLOQUES_CORRELATIVO[b]}
                </button>
              ))}
            </div>

            {/* Lienzo arrastrable */}
            <div
              className="rounded-2xl bg-surface-container p-6 border border-outline-variant/60 shadow-inner flex items-center justify-center overflow-x-auto max-w-full"
              onPointerMove={alMoverCanvas}
              onPointerUp={alSoltarCanvas}
              onPointerLeave={alSoltarCanvas}
            >
              <div className="rounded-xl shadow-lg overflow-hidden bg-white">
                <EtiquetaCorrelativoSvg
                  codigo={primeroFormateado}
                  perfil={perfil}
                  cajas={cajas}
                  estilo={estilo}
                  cabeceraTexto={cabeceraTexto}
                  tituloLateral={tituloLateral}
                  anioLateral={anioLateral}
                  escala={ESCALA_LIENZO}
                  bloqueActivo={bloqueActivo}
                  onPointerDownBloque={disenoDesbloqueado ? alBajarBloque : undefined}
                />
              </div>
            </div>

            <p className="mt-3 text-xs text-on-surface-variant text-center">
              {disenoDesbloqueado ? (
                <>
              <strong>Haz clic y arrastra</strong> cualquier elemento directamente sobre la etiqueta para moverlo, o usa las flechas del teclado (<kbd className="rounded border px-1">↑</kbd> <kbd className="rounded border px-1">↓</kbd> <kbd className="rounded border px-1">←</kbd> <kbd className="rounded border px-1">→</kbd>).
                </>
              ) : (
                <>Vista de solo lectura del diseño aprobado. Elige un elemento arriba para ver sus valores.</>
              )}
            </p>
          </div>

          {/* DERECHA: INSPECTOR ÚNICO Y SENCILLO DEL ELEMENTO SELECCIONADO */}
          <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 shadow-sm space-y-5">
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <div>
                <span className="text-[11px] uppercase tracking-wider text-on-surface-variant font-semibold block">
                  Editando elemento
                </span>
                <h2 className="text-title-md font-bold text-primary">
                  {NOMBRES_BLOQUES_CORRELATIVO[bloqueActivo]}
                </h2>
              </div>
              <button
                onClick={restaurarDiseno2025}
                className="rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-xs font-semibold text-on-surface-variant hover:text-on-surface"
                title="Volver al diseño oficial aprobado"
              >
                ↺ Restaurar aprobado
              </button>
            </div>

            <fieldset
              disabled={!disenoDesbloqueado}
              className={`space-y-5 min-w-0 ${disenoDesbloqueado ? '' : 'opacity-60 cursor-not-allowed'}`}
            >

            {/* ── CONTROLES SEGÚN EL BLOQUE SELECCIONADO ── */}

            {/* 1. CABECERA */}
            {bloqueActivo === 'cabecera' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant mb-1">
                    Texto superior:
                  </label>
                  <input
                    type="text"
                    value={cabeceraTexto}
                    onChange={(e) => setCabeceraTexto(e.target.value.toUpperCase())}
                    className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm font-semibold focus:ring-2 focus:ring-primary"
                  />
                </div>
                {renderControlesTipografia('cabecera', 'UNI 2026')}
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Tamaño de letra</span>
                    <span className="font-mono text-primary">{cajas.cabecera.altoFuente} dots</span>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={30}
                    value={cajas.cabecera.altoFuente}
                    onChange={(e) => fijarCampoBloque('cabecera', 'altoFuente', Number(e.target.value))}
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={estilo.grosorCabecera === 'negrita'}
                    onChange={(e) =>
                      actualizarEstilo({ grosorCabecera: e.target.checked ? 'negrita' : 'normal' })
                    }
                    className="rounded text-primary"
                  />
                  <span>Texto en negrita</span>
                </label>
              </div>
            )}

            {/* 2. ESCUDO UNI (TAMAÑO LIBRE) */}
            {bloqueActivo === 'sello' && (
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Tamaño del Escudo UNI</span>
                    <span className="font-mono text-primary">
                      {dimEscudoActual.anchoDots} × {dimEscudoActual.altoDots} dots
                    </span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={140}
                    step={2}
                    value={dimEscudoActual.anchoDots}
                    onChange={(e) =>
                      actualizarEstilo({ anchoEscudoDots: Number(e.target.value) })
                    }
                    className="w-full accent-primary cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-on-surface-variant mt-0.5">
                    <span>Muy chico (40)</span>
                    <span>Estándar (96)</span>
                    <span>Muy grande (140)</span>
                  </div>
                </div>
                <div>
                  <span className="block text-xs font-semibold text-on-surface-variant mb-1.5">
                    Atajos rápidos:
                  </span>
                  <div className="grid grid-cols-4 gap-1.5 text-xs">
                    {[
                      { w: 62, label: 'Chico' },
                      { w: 80, label: 'Medio' },
                      { w: 96, label: 'Grande' },
                      { w: 116, label: 'Extra' },
                    ].map((opt) => (
                      <button
                        key={opt.w}
                        onClick={() => actualizarEstilo({ anchoEscudoDots: opt.w })}
                        className={`rounded-lg py-1.5 font-bold transition-colors ${
                          dimEscudoActual.anchoDots === opt.w
                            ? 'bg-primary text-on-primary'
                            : 'border border-outline-variant bg-surface text-on-surface hover:bg-surface-container'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 3. NÚMERO CORRELATIVO */}
            {bloqueActivo === 'correlativo' && (
              <div className="space-y-4">
                {renderControlesTipografia('correlativo', '000001')}

                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Tamaño del número</span>
                    <span className="font-mono text-primary">{cajas.correlativo.altoFuente} dots</span>
                  </div>
                  <input
                    type="range"
                    min={28}
                    max={64}
                    value={cajas.correlativo.altoFuente}
                    onChange={(e) => fijarCampoBloque('correlativo', 'altoFuente', Number(e.target.value))}
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Ancho de los dígitos</span>
                    <span className="font-mono text-primary">
                      {Math.round(estilo.proporcionAnchoNumero * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={70}
                    max={130}
                    step={2}
                    value={Math.round(estilo.proporcionAnchoNumero * 100)}
                    onChange={(e) =>
                      actualizarEstilo({ proporcionAnchoNumero: Number(e.target.value) / 100 })
                    }
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-on-surface-variant mb-1.5">
                    Grosor:
                  </span>
                  <div className="grid grid-cols-3 gap-1.5 text-xs">
                    {(
                      [
                        { id: 'normal', label: 'Normal' },
                        { id: 'negrita', label: 'Negrita' },
                        { id: 'extra', label: 'Extra' },
                      ] as { id: GrosorTexto; label: string }[]
                    ).map((g) => (
                      <button
                        key={g.id}
                        onClick={() => actualizarEstilo({ grosorNumero: g.id })}
                        className={`rounded-lg py-1.5 font-bold transition-colors ${
                          estilo.grosorNumero === g.id
                            ? 'bg-primary text-on-primary'
                            : 'border border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 4. CÓDIGO DE BARRAS */}
            {bloqueActivo === 'barcode' && (
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Alto de las barras</span>
                    <span className="font-mono text-primary">{cajas.barcode.alto} dots</span>
                  </div>
                  <input
                    type="range"
                    min={22}
                    max={64}
                    value={cajas.barcode.alto}
                    onChange={(e) => fijarCampoBloque('barcode', 'alto', Number(e.target.value))}
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-on-surface-variant mb-1.5">
                    Ancho / Grosor de barras (Code 128):
                  </span>
                  <div className="grid grid-cols-3 gap-1.5 text-xs">
                    {[
                      { mod: 1, label: 'Fino (1)' },
                      { mod: 2, label: 'Compacto (2)' },
                      { mod: 3, label: 'Ancho (3)' },
                    ].map((m) => (
                      <button
                        key={m.mod}
                        onClick={() => fijarCampoBloque('barcode', 'moduloDots', m.mod)}
                        className={`rounded-lg py-2 font-bold transition-colors ${
                          cajas.barcode.moduloDots === m.mod
                            ? 'bg-primary text-on-primary'
                            : 'border border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 5. AÑO (2026) Y TEXTO LATERAL (INVENTARIO) */}
            {(bloqueActivo === 'lateralAnio' || bloqueActivo === 'lateralTitulo') && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant mb-1">
                    {bloqueActivo === 'lateralAnio' ? 'Año:' : 'Texto lateral:'}
                  </label>
                  <input
                    type="text"
                    value={bloqueActivo === 'lateralAnio' ? anioLateral : tituloLateral}
                    onChange={(e) =>
                      bloqueActivo === 'lateralAnio'
                        ? setAnioLateral(e.target.value.toUpperCase())
                        : setTituloLateral(e.target.value.toUpperCase())
                    }
                    className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm font-bold focus:ring-2 focus:ring-primary"
                  />
                </div>

                {renderControlesTipografia(
                  bloqueActivo,
                  bloqueActivo === 'lateralAnio' ? '2026' : 'INVENTARIO'
                )}

                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Tamaño de letra</span>
                    <span className="font-mono text-primary">
                      {datosBloqueActivo.altoFuente} dots
                    </span>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={42}
                    value={datosBloqueActivo.altoFuente}
                    onChange={(e) =>
                      fijarCampoBloque(bloqueActivo, 'altoFuente', Number(e.target.value))
                    }
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-on-surface-variant mb-1.5">
                    Dirección del texto:
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 text-xs">
                    <button
                      onClick={() => actualizarEstilo({ orientacionLateral: 'horario' })}
                      className={`rounded-lg py-2 font-bold ${
                        estilo.orientacionLateral === 'horario'
                          ? 'bg-primary text-on-primary'
                          : 'border border-outline-variant bg-surface text-on-surface-variant'
                      }`}
                    >
                      ↓ Arriba a abajo
                    </button>
                    <button
                      onClick={() => actualizarEstilo({ orientacionLateral: 'antihorario' })}
                      className={`rounded-lg py-2 font-bold ${
                        estilo.orientacionLateral === 'antihorario'
                          ? 'bg-primary text-on-primary'
                          : 'border border-outline-variant bg-surface text-on-surface-variant'
                      }`}
                    >
                      ↑ Abajo a arriba
                    </button>
                  </div>
                </div>

                {bloqueActivo === 'lateralAnio' && (
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={estilo.grosorAnio === 'negrita'}
                      onChange={(e) =>
                        actualizarEstilo({ grosorAnio: e.target.checked ? 'negrita' : 'normal' })
                      }
                      className="rounded text-primary"
                    />
                    <span>Año en negrita</span>
                  </label>
                )}
              </div>
            )}

            {/* ── POSICIÓN EXACTA X / Y DEL ELEMENTO ACTIVO ── */}
            <div className="border-t border-outline-variant pt-4">
              <span className="block text-xs font-semibold text-on-surface-variant mb-2">
                Posición exacta (dots):
              </span>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex items-center justify-between rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-xs">
                  <span className="font-semibold text-on-surface-variant">X</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => moverBloque(bloqueActivo, -2, 0)}
                      className="rounded bg-surface-container px-2 py-0.5 font-bold hover:bg-surface-container-high"
                    >
                      −
                    </button>
                    <span className="w-8 text-center font-mono font-bold">{datosBloqueActivo.x}</span>
                    <button
                      onClick={() => moverBloque(bloqueActivo, 2, 0)}
                      className="rounded bg-surface-container px-2 py-0.5 font-bold hover:bg-surface-container-high"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-xs">
                  <span className="font-semibold text-on-surface-variant">Y</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => moverBloque(bloqueActivo, 0, -2)}
                      className="rounded bg-surface-container px-2 py-0.5 font-bold hover:bg-surface-container-high"
                    >
                      −
                    </button>
                    <span className="w-8 text-center font-mono font-bold">{datosBloqueActivo.y}</span>
                    <button
                      onClick={() => moverBloque(bloqueActivo, 0, 2)}
                      className="rounded bg-surface-container px-2 py-0.5 font-bold hover:bg-surface-container-high"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            </div>
            </fieldset>
          </div>
        </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          VISTA 2: ROLLO COMPLETO (2 COLUMNAS ZT411 / 1 COLUMNA ZD230)
      ═══════════════════════════════════════════════════════════════════════ */}
      {vistaActiva === 'rollo' && (
        <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="max-h-[540px] overflow-y-auto rounded-xl border border-outline-variant/60 bg-surface-container p-4">
            <div className="flex flex-col items-center gap-3">
              {filasVisibles.map((fila, idxFila) => {
                const numFilaReal = vistaActual * FILAS_POR_VISTA + idxFila + 1
                return (
                  <div key={numFilaReal} className="flex items-center gap-2.5">
                    <span className="w-8 shrink-0 text-right font-mono text-xs text-on-surface-variant">
                      {numFilaReal}
                    </span>
                    <div className="flex flex-wrap justify-center gap-1.5 rounded-lg bg-white p-1.5 shadow-sm">
                      {fila.map((cod) => (
                        <EtiquetaCorrelativoSvg
                          key={cod}
                          codigo={cod}
                          perfil={perfil}
                          cajas={cajas}
                          estilo={estilo}
                          cabeceraTexto={cabeceraTexto}
                          tituloLateral={tituloLateral}
                          anioLateral={anioLateral}
                          escala={perfil.columnas === 2 ? 1.15 : 1.4}
                        />
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
            <span>
              Filas {vistaActual * FILAS_POR_VISTA + 1}–
              {Math.min(filasRollo.length, (vistaActual + 1) * FILAS_POR_VISTA)} de{' '}
              {filasRollo.length} ({primeroFormateado} → {ultimoFormateado})
            </span>
            {totalVistas > 1 && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPaginaPreview((p) => Math.max(0, p - 1))}
                  disabled={vistaActual === 0}
                  className="rounded border border-outline-variant bg-surface px-3 py-1 font-semibold text-on-surface disabled:opacity-40"
                >
                  ‹ Anterior
                </button>
                <span className="font-mono">
                  {vistaActual + 1} / {totalVistas}
                </span>
                <button
                  onClick={() => setPaginaPreview((p) => Math.min(totalVistas - 1, p + 1))}
                  disabled={vistaActual >= totalVistas - 1}
                  className="rounded border border-outline-variant bg-surface px-3 py-1 font-semibold text-on-surface disabled:opacity-40"
                >
                  Siguiente ›
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          VISTA: CARGOS Y CONTEO DE ETIQUETAS
      ═══════════════════════════════════════════════════════════════════════ */}
      {vistaActiva === 'cargos' && (
        <ApartadoCargos
          historial={memoria.historial}
          digitos={digitos}
          prefijo={prefijo}
          imprimiendoExterno={estadoImp === 'imprimiendo'}
          onImprimirRangoFaltante={imprimirRangoFaltante}
          onMarcarRangoImpreso={(rDesde, rHasta) => {
            registrarTandaEnMemoria(
              rDesde,
              rHasta,
              'Registro manual (ya impreso físicamente)',
              rHasta > memoria.ultimoImpreso
            )
          }}
        />
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          VISTA: CONTROL Y CRUCE CON BASE DE DATOS EXTERNA
      ═══════════════════════════════════════════════════════════════════════ */}
      {MOSTRAR_CONTROL_Y_CRUCE && vistaActiva === 'control' && (
        <ApartadoControl
          historial={memoria.historial}
          digitos={digitos}
          prefijo={prefijo}
        />
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          VISTA 3: BITÁCORA DE TANDAS IMPRESAS
      ═══════════════════════════════════════════════════════════════════════ */}
      {vistaActiva === 'bitacora' && (
        <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
          {memoria.historial.length === 0 ? (
            <div className="rounded-xl border border-dashed border-outline-variant py-10 text-center text-sm text-on-surface-variant">
              Aún no hay tandas impresas registradas. Cuando imprimas del{' '}
              <strong>{primeroFormateado}</strong> al <strong>{ultimoFormateado}</strong> quedará guardado aquí.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-outline-variant text-xs uppercase text-on-surface-variant">
                    <th className="py-2 pr-3">Fecha</th>
                    <th className="py-2 px-3">Rango</th>
                    <th className="py-2 px-3">Cantidad</th>
                    <th className="py-2 px-3">Usuario</th>
                    <th className="py-2 px-3">Impresora</th>
                    <th className="py-2 pl-3 text-right">Reimprimir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/50">
                  {memoria.historial.map((item) => {
                    const f = new Date(item.fechaIso)
                    const noImpresa = esRegistroNoImpreso(item)
                    return (
                      <tr
                        key={item.id}
                        className={noImpresa ? 'bg-amber-50 hover:bg-amber-100' : 'hover:bg-surface-container-low'}
                      >
                        <td className="py-2.5 pr-3 font-mono text-xs text-on-surface-variant">
                          {f.toLocaleDateString('es-PE')} {f.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-primary">
                          {item.DesdeFormateado} → {item.HastaFormateado}
                        </td>
                        <td className="py-2.5 px-3 font-mono">
                          {noImpresa ? (
                            <span className="font-bold text-amber-900">−{item.cantidad} no salieron</span>
                          ) : (
                            item.cantidad
                          )}
                        </td>
                        <td
                          className="py-2.5 px-3 text-xs text-on-surface-variant"
                          title={item.usuarioEmail || undefined}
                        >
                          {formatearUsuarioCorto(item.usuarioEmail)}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-on-surface-variant">{item.impresora}</td>
                        <td className="py-2.5 pl-3 text-right">
                          <button
                            onClick={() => {
                              setDesde(item.desde)
                              setCantidad(item.cantidad)
                              setDigitos(item.digitos)
                              setActualizarContadorAlImprimir(false)
                              setVistaActiva('disenar')
                            }}
                            className="rounded-lg border border-outline-variant bg-surface px-3 py-1 text-xs font-semibold hover:bg-surface-container"
                          >
                            Cargar
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </main>
  )
}

/** 8 dots = 1 mm a 203 dpi. Se muestra en cm (como mide el usuario). */
function cmDeDots(d: number): string {
  return (Math.abs(d) / 80).toFixed(2).replace(/0$/, '')
}

const PASOS_AJUSTE = [
  { dots: 4, texto: '0.05 cm' },
  { dots: 8, texto: '0.1 cm' },
  { dots: 40, texto: '0.5 cm' },
]

function textoHoriz(d: number): string {
  return d === 0 ? 'sin mover' : `${cmDeDots(d)} cm ${d < 0 ? 'izq.' : 'der.'}`
}
function textoVert(d: number): string {
  return d === 0 ? 'sin mover' : `${cmDeDots(d)} cm ${d < 0 ? 'arriba' : 'abajo'}`
}

function BloqueAjuste({
  titulo,
  horiz,
  vert,
  campoH,
  campoV,
  paso,
  onMover,
  aviso,
}: {
  titulo: string
  horiz: number
  vert: number
  campoH: keyof AjustePosicion
  campoV: keyof AjustePosicion
  paso: number
  onMover: (campo: keyof AjustePosicion, deltaDots: number) => void
  aviso?: string
}) {
  const btn =
    'rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-xs font-bold hover:bg-surface-container active:bg-primary/10'
  return (
    <div className="rounded-lg border border-outline-variant bg-surface/60 p-2.5">
      <p className="mb-2 text-xs font-bold text-on-surface">{titulo}</p>
      <div className="flex items-center gap-1.5">
        <button type="button" className={btn} onClick={() => onMover(campoH, -paso)}>◀ Izq.</button>
        <span className="w-24 text-center font-mono text-[11px] font-bold text-primary">{textoHoriz(horiz)}</span>
        <button type="button" className={btn} onClick={() => onMover(campoH, paso)}>Der. ▶</button>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        <button type="button" className={btn} onClick={() => onMover(campoV, -paso)}>▲ Arriba</button>
        <span className="w-24 text-center font-mono text-[11px] font-bold text-primary">{textoVert(vert)}</span>
        <button type="button" className={btn} onClick={() => onMover(campoV, paso)}>Abajo ▼</button>
      </div>
      {aviso && <p className="mt-1.5 text-[11px] font-semibold text-amber-700">{aviso}</p>}
    </div>
  )
}

function PanelAjustePosicion({
  ajuste,
  perfilNombre,
  dosColumnas,
  minX,
  base,
  onMover,
  onRestablecer,
  onProbar,
  probando,
}: {
  ajuste: AjustePosicion
  perfilNombre: string
  dosColumnas: boolean
  minX: number
  /** Posición calibrada: se muestra como «sin mover» y los clics se cuentan desde ahí. */
  base: AjustePosicion
  onMover: (campo: keyof AjustePosicion, deltaDots: number) => void
  onRestablecer: () => void
  onProbar: () => void
  probando: boolean
}) {
  const [paso, setPaso] = useState<number>(8)
  const izqTotal = ajuste.derechaDots + (dosColumnas ? ajuste.derechaColIzqDots : 0)
  const avisoBorde =
    izqTotal < -minX
      ? `La etiqueta izquierda ya llegó al borde del cabezal (${cmDeDots(minX)} cm): más a la izquierda no se mueve.`
      : undefined
  return (
    <div className="mt-3 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-bold text-on-surface">Ajustar posición — {perfilNombre}</p>
          <p className="text-on-surface-variant">
            «Sin mover» es la posición calibrada. Se guarda solo en esta PC y se usa en todas las
            impresiones siguientes. Mueve, imprime una prueba y repite hasta que quede bien.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-on-surface-variant">Cada clic mueve:</span>
          {PASOS_AJUSTE.map((p) => (
            <button
              key={p.dots}
              type="button"
              onClick={() => setPaso(p.dots)}
              className={`rounded-lg border px-2.5 py-1.5 font-bold ${
                paso === p.dots
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-outline-variant bg-surface hover:bg-surface-container'
              }`}
            >
              {p.texto}
            </button>
          ))}
          <button
            type="button"
            onClick={onProbar}
            disabled={probando}
            className="rounded-lg border-2 border-primary bg-surface px-3 py-1.5 font-bold text-primary hover:bg-primary/10 disabled:opacity-50"
          >
            🖨 Imprimir prueba
          </button>
          <button
            type="button"
            onClick={onRestablecer}
            className="rounded-lg border border-outline-variant bg-surface px-3 py-1.5 font-semibold hover:bg-surface-container"
            title="Volver a la posición calibrada original"
          >
            ↺ Restablecer
          </button>
        </div>
      </div>
      <div className={`grid gap-2 ${dosColumnas ? 'md:grid-cols-3' : ''}`}>
        <BloqueAjuste
          titulo={dosColumnas ? 'Mover las dos etiquetas' : 'Mover la etiqueta'}
          horiz={ajuste.derechaDots - base.derechaDots}
          vert={ajuste.abajoDots - base.abajoDots}
          campoH="derechaDots"
          campoV="abajoDots"
          paso={paso}
          onMover={onMover}
          aviso={dosColumnas ? undefined : avisoBorde}
        />
        {dosColumnas && (
          <>
            <BloqueAjuste
              titulo="Solo la etiqueta izquierda"
              horiz={ajuste.derechaColIzqDots - base.derechaColIzqDots}
              vert={ajuste.abajoColIzqDots - base.abajoColIzqDots}
              campoH="derechaColIzqDots"
              campoV="abajoColIzqDots"
              paso={paso}
              onMover={onMover}
              aviso={avisoBorde}
            />
            <BloqueAjuste
              titulo="Solo la etiqueta derecha"
              horiz={ajuste.derechaColDerDots - base.derechaColDerDots}
              vert={ajuste.abajoColDerDots - base.abajoColDerDots}
              campoH="derechaColDerDots"
              campoV="abajoColDerDots"
              paso={paso}
              onMover={onMover}
            />
          </>
        )}
      </div>
    </div>
  )
}
