/**
 * Configuración de la impresión ZPL nativa (§2, §3 de la spec, ajustada al
 * layout real de 2" × 1").
 *
 * Por qué ZPL y no PDF: con ZPL el texto y el código de barras los dibuja el
 * firmware de la impresora a dots exactos — no hay rasterizado, ni tramado,
 * ni escalado del driver. Eso resuelve de raíz el texto borroso y la etiqueta
 * corrida. Además ^FO usa dots absolutos: la posición no puede desplazarse.
 *
 * TODOS los números ajustables de la etiqueta ZPL viven aquí.
 */

export const ZEBRA_DPI = 203 // 8 dots/mm. Confirmado por ^HH: ANCHO IMPRS 831 = 104mm.

/**
 * Etiqueta física: ancho nominal 2" (406 dots); alto tomado del propio sensor
 * de la impresora, no de una medida nominal.
 *
 * OJO: la spec §3 decía 55 × 26 mm (439 × 208 dots); el layout la asumía
 * 2" × 1" (406 × 203). Pero `^HH` (consulta de solo lectura) reportó
 * LONG. ETIQUETA = 197 dots (24.6 mm) en dos consultas separadas, y el
 * usuario midió con regla ~25.4mm (203 dots, 1 pulgada exacta) — dato en
 * conflicto con el sensor.
 *
 * Se resolvió con `~JC`: recalibración física del sensor de gap (autorizada
 * por el usuario, feed de 2-3 etiquetas), porque el registro salía corrido —
 * el contenido de una etiqueta sangraba sobre la siguiente, síntoma clásico
 * de calibración de sensor desactualizada. Tras recalibrar, el sensor midió
 * 199 dots — muy cerca de la lectura anterior (197), confirmando que el
 * rollo real mide ~24.6-24.9mm, no 25.4mm. Se usa 199 por ser la medición
 * más reciente. Esto también resuelve el pendiente #4 de la spec (el rollo
 * real es más chico que 55 × 26 mm o que 1 pulgada exacta).
 */
export const ETIQUETA_DOTS = { ancho: 420, alto: 207 }


/**
 * Ancho imprimible del cabezal, en dots. ZT411 a 203 dpi = 104 mm = 832 dots
 * (confirmado: `head.resolution.in_dpi = 203` y `^PW832` se acepta sin recortar).
 *
 * NO es un detalle: el rollo mide ~868 dots (108.5 mm) — más ancho que el
 * cabezal — así que los últimos ~36 dots de la columna DERECHA caen fuera de la
 * zona imprimible y no hay comando que los alcance.
 */
export const ANCHO_CABEZAL_DOTS = 832

/**
 * Franja donde puede vivir el contenido, en coordenadas RELATIVAS a su etiqueta.
 * Vale para las dos columnas: la izquierda por estética, la derecha por física.
 *
 *   etiqueta izquierda   0..420       cabezal 0..832
 *   etiqueta derecha   448..868       →  de la derecha solo se alcanza hasta 832,
 *                                        o sea sus primeros 384 dots
 *
 * El rollo (888 dots = 11.1 cm) es más ancho que el cabezal (832 = 10.4 cm), así
 * que los últimos 36 dots de la columna derecha son inalcanzables. No es
 * calibración: `ezpl.print_width` reporta «Choices: 2-832».
 *
 * Labeljoy vive con lo mismo desde siempre — su página es de 11.00 cm y el
 * driver la recorta en 10.4 — solo que su contenido es angosto y no se nota.
 *
 * Para que el contenido quede CENTRADO en la etiqueta (centro en 210) y entero
 * en la derecha, tiene que terminar en 384: de ahí 36..384 = 348 de ancho.
 */
export const CONTENIDO_X = 36
export const CONTENIDO_ANCHO = 348

/** Columnas por página: la ZT411 lleva rollo de 2 columnas (4" × 1"). */
export const COLUMNAS_ZT411 = 2

/**
 * Distancia entre el inicio de una columna y el inicio de la siguiente, en dots.
 *
 * NO es lo mismo que el ancho de la etiqueta: entre las dos columnas del rollo
 * hay una separación física, así que la 2.ª etiqueta empieza en
 * `ancho + separación`. Darlo por igual al ancho era lo que hacía que la
 * etiqueta derecha saliera corrida a la izquierda.
 *
 * MEDIDO con scripts/zebra-regla.ts (marcas en dots exactos sobre el papel; las
 * que caen en la separación no imprimen, porque el soporte siliconado no agarra
 * la cinta, así que el hueco se delata solo) y después CORREGIDO en papel:
 *
 *   1. La regla dio el borde izquierdo de la etiqueta derecha en ~448.
 *   2. Al imprimir con 448, el usuario midió la columna derecha 0.1 cm (8 dots)
 *      demasiado a la derecha → 440.
 *
 * 440 dots = 5.50 cm es EXACTAMENTE el ancho de etiqueta que declara la
 * configuración de Labeljoy (página 11.00 cm, 2 columnas, espacio horizontal 0).
 * Dos caminos independientes al mismo número: es el bueno.
 *
 * Habíamos asumido 406 — 34 dots (4.2 mm) de error, que es lo que se veía
 * corrido. Lección: la regla de mano no resuelve el último milímetro; la
 * config del sistema viejo ya lo tenía.
 */
export const SEPARACION_COLUMNAS_DOTS = 20
export const PASO_COLUMNA_DOTS = ETIQUETA_DOTS.ancho + SEPARACION_COLUMNAS_DOTS

export const IMPRESORA_RED = {
  ip: '172.16.4.245',
  puerto: 9100,
} as const

/**
 * Calidad de impresión. Diagnóstico de la impresora (^HH) al encontrarla:
 * CONTRASTE +15.0 y VELOC IMPRESION 6.0 IPS → demasiado rápida para el calor
 * que entrega, de ahí el texto pálido y borroso.
 *
 *  - oscuridad: ~SD, 0..30. Más alto = cabezal más caliente = más negro.
 *  - velocidadIps: ^PR, pulgadas por segundo. Más lento = mejor transferencia.
 *
 * Historial de calibración física:
 * - SD15/SD20/SD25 en tira de prueba: SD20 con el negro algo borroso en
 *   «Ord. Compra» y el sello; SD25 muy oscuro para el texto.
 * - SD22: el texto quedó bien, pero el sello seguía borroso. El usuario
 *   decidió subir a 25 priorizando el sello (el texto a 2 IPS lo tolera).
 */
export const CALIDAD = {
  oscuridad: 20,
  velocidadIps: 2,
} as const

/**
 * Oscuridad (`~SD`) con la que se encontró la impresora ANTES de tocar nada,
 * leída con `scripts/zebra-diagnostico.ts` (^HH: «CONTRASTE +15.0»). `~SD` es
 * un comando persistente y COMPARTIDO: lo que mandemos queda así para las
 * ~15 personas que usan esta impresora con el sistema viejo, no solo para
 * nuestro trabajo.
 *
 * Se usa para devolver la impresora a como estaba después de imprimir un
 * lote nuestro (ver lib/impresion/lote.ts): nuestras páginas van a 25 (lo que
 * necesitan para salir bien), y al terminar el lote se manda un `~SD15` de
 * cierre para no dejarles la oscuridad cambiada a los demás.
 */
export const OSCURIDAD_ORIGINAL_COMPARTIDA = 15

/**
 * Compensación de registro físico vía ^LT/^LH. EN CERO A PROPÓSITO.
 *
 * Se intentó {derechaDots:12, abajoDots:28} para corregir los ~0.40 cm arriba
 * y ~0.15 cm a la izquierda que midió el usuario. NO FUNCIONA, y no es cosa de
 * afinar el número: no hay espacio físico donde correr el contenido.
 *
 *   contenido = 177 dots de alto   etiqueta = 199 dots   →  holgura total 22
 *
 * ^LT/^LH no mueven el papel: mueven el dibujo DENTRO del búfer de ^LL×^PW, y
 * todo lo que queda fuera se descarta, no se traslada. Con ^LT28 el centro de
 * costo termina en y=219 sobre una etiqueta de 199 y simplemente NO SE IMPRIME
 * (verificado renderizando con Labelary; ver scripts/zebra-margenes.ts). Lo
 * mismo en horizontal: las cajas de ancho completo se pasan 7-8 dots con ^LH12.
 *
 * Conclusión: un corrimiento de 32 dots NO se puede compensar desde nuestro ZPL
 * con solo 22 dots de holgura. O se achica el contenido (el usuario lo quiere
 * más grande, no más chico) o se corrige el registro EN LA IMPRESORA (alineación
 * del sensor / ~JC / ~TA) — ver el árbol de diagnóstico en CLAUDE.md.
 *
 * Con esto en cero, la geometría de CAJAS es lo único que manda: lo que se ve
 * en /calibrar es exactamente lo que se le pide a la impresora.
 */
export const DESPLAZAMIENTO = {
  derechaDots: 0,
  abajoDots: 0,
} as const

/**
 * Ancho medio de un carácter de la fuente escalable ^A0, como fracción de su
 * altura. La Zebra no expone métricas y ^FB NO reduce la fuente cuando el texto
 * no entra (desborda y superpone líneas), así que hace falta este factor para
 * calcular la altura que sí entra.
 *
 * MEDIDO, no estimado: `npx tsx scripts/calibrar-fuente.ts` renderiza texto de
 * alto conocido y mide la tinta. El factor es estable en 12/16/20/30 dots
 * (^A0 escala lineal), y da:
 *
 *   mayúsculas sin espacios (peor caso) 0.554  |  descripción típica  0.496
 *   dígitos                             0.472  |  dependencia típica  0.508
 *
 * 0.56 = apenas por encima del peor caso medido. Antes era 0.6 «a ojo», ~8% de
 * más, y eso achicaba todos los textos sin necesidad. Subirlo = fuentes más
 * chicas; bajarlo de 0.554 = riesgo real de desborde.
 */
export const FACTOR_ANCHO_FUENTE = 0.56

/** Altura mínima legible de fuente, en dots (≈1.2 mm a 203 dpi). */
export const ALTURA_FUENTE_MIN = 10

/** Forma de la geometría — la usa el editor visual (/calibrar) para poder
 * mover bloques y generar una configuración nueva sin tocar este archivo. */
export type CajasEtiqueta = {
  cabecera: { x: number; y: number; ancho: number; altoFuente: number; interlineado: number }
  sello: { x: number; y: number }
  patrimonial: { x: number; y: number; ancho: number; altoFuente: number }
  barcode: { x: number; y: number; ancho: number; alto: number; moduloDots: number }
  ordenCompra: { x: number; y: number; ancho: number; altoFuente: number; interlineado: number }
  descripcion: { x: number; y: number; ancho: number; altoFuente: number }
  centroCosto: { x: number; y: number; ancho: number; altoFuente: number }
}

/**
 * Geometría en dots (origen arriba-izquierda), según layout_etiqueta_uni_2x1_203dpi.png.
 * Orden vertical: cabecera → [sello | patrimonial + barcode | orden rotada] →
 * descripción → centro de costo.
 */
export const CAJAS: CajasEtiqueta = {
  // Centrado vertical en papel físico (~3 mm arriba y ~3.2 mm abajo) con fuentes más grandes
  cabecera: { x: CONTENIDO_X, y: 46, ancho: CONTENIDO_ANCHO, altoFuente: 16, interlineado: 2 },
  // Sello: 62×78 dots (x=38..100, simétrico con ordenCompra en x=349..383)
  sello: { x: 38, y: 80 },
  // Código patrimonial grande (altoFuente 33)
  patrimonial: { x: 107, y: 82, ancho: 235, altoFuente: 33 },
  // Código de barras (alto 38 dots, alineado con patrimonial)
  barcode: { x: 107, y: 117, ancho: 235, alto: 38, moduloDots: 2 },
  // Rotada 90°: Ord. Compra (altoFuente 16, recorrido vertical 99 dots: y=60..159)
  ordenCompra: { x: 349, y: 60, ancho: 99, altoFuente: 16, interlineado: 2 },
  // Descripción: altoFuente 21 centrada (y=161..182)
  descripcion: { x: CONTENIDO_X, y: 161, ancho: CONTENIDO_ANCHO, altoFuente: 21 },
  // Centro de costo / facultad: altoFuente 20 centrada (y=185..205)
  centroCosto: { x: CONTENIDO_X, y: 185, ancho: CONTENIDO_ANCHO, altoFuente: 20 },
}

/**
 * Simbología del código de barras (pendiente #1 de la spec — prueba de escaneo).
 *  - 'code128' → ^BC modo N: Code 128 plano, el dato tal cual (12 dígitos).
 *  - 'gs1-128' → ^BC modo D (UCC/EAN): antepone FNC1; el lector devuelve «]C1».
 *
 * Por defecto 'code128': los datos son 12 dígitos crudos SIN identificadores de
 * aplicación, que es exactamente para lo que sirve Code 128 plano. (bwip-js
 * rechazaba de plano el dato crudo en gs1-128, lo que refuerza esta lectura.)
 * Cambiar aquí, reimprimir y escanear para cerrar el pendiente #1.
 */
export const SIMBOLOGIA_ZPL: 'code128' | 'gs1-128' = 'code128'
