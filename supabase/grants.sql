-- ==============================================================================
-- CORRELATIVO INVENTARIO 2026 — UNI
-- Permisos de la Data API para usuarios autenticados
--
-- Necesario en proyectos nuevos de Supabase donde las tablas creadas por SQL
-- NO reciben permisos automáticos (error 42501 "permission denied for table").
-- Los visitantes anónimos (anon) siguen SIN acceso; RLS sigue activo.
--
-- Ejecutar en: Supabase -> SQL Editor -> New query -> Run
-- ==============================================================================

grant usage on schema public to authenticated;

grant select, insert, update, delete on
  public.correlativo_estado,
  public.correlativo_historial,
  public.correlativo_personas,
  public.correlativo_cargos,
  public.correlativo_incidencias
to authenticated;
