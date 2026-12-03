-- ==============================================================================
-- CORRELATIVO INVENTARIO 2026 — UNI
-- Fase 1: Directorio de personas, Cargos de entrega y Devoluciones / Anulaciones
--
-- Instrucciones:
--   1. Abre tu proyecto en https://supabase.com/dashboard
--   2. Ve a "SQL Editor" -> "New query"
--   3. Pega todo este archivo y haz clic en "Run"
-- ==============================================================================

-- 1. Personas / Inventariadores que reciben etiquetas
create table if not exists public.correlativo_personas (
  id uuid primary key default gen_random_uuid(),
  nombre_completo text not null,
  dni text not null default '',
  area_facultad text not null default '',
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_correlativo_personas_nombre
  on public.correlativo_personas (nombre_completo);

-- 2. Cargos de entrega de etiquetas
create table if not exists public.correlativo_cargos (
  id uuid primary key default gen_random_uuid(),
  numero_cargo text not null unique,
  secuencia integer not null unique,
  persona_id uuid references public.correlativo_personas(id) on delete set null,
  persona_nombre text not null,
  persona_dni text not null default '',
  persona_area text not null default '',
  desde integer not null check (desde >= 1),
  hasta integer not null check (hasta >= desde),
  cantidad integer not null check (cantidad >= 1),
  digitos integer not null default 6,
  prefijo text not null default '',
  desde_formateado text not null,
  hasta_formateado text not null,
  observaciones text,
  entregado_por_email text,
  estado text not null default 'activo' check (estado in ('activo', 'anulado')),
  created_at timestamptz not null default now()
);

create index if not exists idx_correlativo_cargos_rango
  on public.correlativo_cargos (desde, hasta);

create index if not exists idx_correlativo_cargos_created
  on public.correlativo_cargos (created_at desc);

-- 3. Devoluciones y etiquetas anuladas/dañadas asociadas a un cargo
create table if not exists public.correlativo_incidencias (
  id uuid primary key default gen_random_uuid(),
  cargo_id uuid not null references public.correlativo_cargos(id) on delete cascade,
  tipo text not null check (tipo in ('devolucion', 'anulada')),
  desde integer not null check (desde >= 1),
  hasta integer not null check (hasta >= desde),
  cantidad integer not null check (cantidad >= 1),
  motivo text,
  registrado_por_email text,
  created_at timestamptz not null default now()
);

create index if not exists idx_correlativo_incidencias_cargo
  on public.correlativo_incidencias (cargo_id);

-- 4. Seguridad (Row Level Security): solo usuarios autenticados en Supabase
alter table public.correlativo_personas enable row level security;
alter table public.correlativo_cargos enable row level security;
alter table public.correlativo_incidencias enable row level security;

drop policy if exists "Autenticados gestionan personas" on public.correlativo_personas;
create policy "Autenticados gestionan personas"
  on public.correlativo_personas
  for all
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Autenticados gestionan cargos" on public.correlativo_cargos;
create policy "Autenticados gestionan cargos"
  on public.correlativo_cargos
  for all
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Autenticados gestionan incidencias" on public.correlativo_incidencias;
create policy "Autenticados gestionan incidencias"
  on public.correlativo_incidencias
  for all
  to authenticated
  using (true)
  with check (true);

-- 5. Habilitar sincronización en tiempo real (Realtime)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'correlativo_personas'
  ) then
    alter publication supabase_realtime add table public.correlativo_personas;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'correlativo_cargos'
  ) then
    alter publication supabase_realtime add table public.correlativo_cargos;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'correlativo_incidencias'
  ) then
    alter publication supabase_realtime add table public.correlativo_incidencias;
  end if;
end $$;

-- 6. Permisos de la Data API para usuarios autenticados (proyectos nuevos de Supabase)
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.correlativo_personas,
  public.correlativo_cargos,
  public.correlativo_incidencias
to authenticated;
