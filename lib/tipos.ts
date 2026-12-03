export type Bien = {
  id: string // uuid generado al importar
  codigoPatrimonial: string
  descripcion: string
  nombreDepend: string
  nroOrden: string // ya formateado como entero: "5", no "5.0"
  ano: string // extraído de fecha_compra: "2021"
  cantidad: number // copias a imprimir, default 1
  seleccionado: boolean // default true
  problemas: Problema[]
  /**
   * Nombre del archivo del que salió esta fila. Se pueden cargar varios Excel
   * en un mismo lote, así que hace falta para poder quitar uno después y para
   * decirle al usuario en cuál está el código repetido.
   */
  archivoOrigen: string
}

export type Problema = {
  campo: keyof Bien
  severidad: 'error' | 'advertencia' | 'info'
  mensaje: string
}

export type Impresora = {
  id: 'zd230' | 'zt411'
  nombre: string
  columnas: 1 | 2
  paginaAnchoMm: number
  paginaAltoMm: number
}

export type CajaElemento = {
  leftMm: number
  topMm: number
  anchoMm: number
  altoMm: number
  rotacion: 0 | 90
  fuentePt: number
  fuenteMinPt: number
  alineacion: 'left' | 'center' | 'right'
}
