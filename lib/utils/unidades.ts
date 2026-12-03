/**
 * Conversiones de unidad en un solo lugar (el número mágico 72/25.4 no debe
 * repetirse en ajustar-texto, barcode ni pdf). Usadas por toda la capa de render.
 *
 * - pt  = punto PDF/tipográfico = 1/72 pulgada (unidad nativa de pdf-lib).
 * - px96 = píxel CSS a 96 dpi (para medir en <canvas> del navegador si hiciera falta).
 * - dots = puntos de impresora a `dpi` dados (203 en las Zebra).
 */

export const PT_POR_PULGADA = 72
export const MM_POR_PULGADA = 25.4
export const PX96_POR_PULGADA = 96

export const mmAPt = (mm: number): number => (mm / MM_POR_PULGADA) * PT_POR_PULGADA
export const ptAMm = (pt: number): number => (pt / PT_POR_PULGADA) * MM_POR_PULGADA
export const ptAPx96 = (pt: number): number => (pt / PT_POR_PULGADA) * PX96_POR_PULGADA
export const mmAPx96 = (mm: number): number => (mm / MM_POR_PULGADA) * PX96_POR_PULGADA
export const mmADots = (mm: number, dpi: number): number => (mm / MM_POR_PULGADA) * dpi
export const dotsAMm = (dots: number, dpi: number): number => (dots / dpi) * MM_POR_PULGADA
