/**
 * Lee TODAS las filas de una consulta de Supabase, por bloques.
 *
 * PostgREST devuelve como máximo 1000 filas por pedido; antes se usaban
 * `.limit(300)` / `.limit(500)` y los registros antiguos dejaban de contarse
 * (tandas impresas que salían como "falta imprimir", cargos olvidados, etc.).
 *
 * `consulta(desde, hasta)` debe devolver la consulta con `.range(desde, hasta)`
 * aplicado y un orden estable.
 */
export async function leerTodasLasFilas<T>(
  consulta: (
    desde: number,
    hasta: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  tamBloque = 1000
): Promise<{ data: T[]; error: { message: string } | null }> {
  const todas: T[] = []
  for (let offset = 0; ; offset += tamBloque) {
    const { data, error } = await consulta(offset, offset + tamBloque - 1)
    if (error) return { data: todas, error }
    const filas = data ?? []
    todas.push(...filas)
    if (filas.length < tamBloque) break
  }
  return { data: todas, error: null }
}
