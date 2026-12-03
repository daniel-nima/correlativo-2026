-- ==============================================================================
-- CORRELATIVO INVENTARIO 2026 — UNI
-- Fase 2: Apartado de Control y Cruce diario de etiquetas ingresadas
--
-- Instrucciones:
--   1. Abre tu proyecto en https://supabase.com/dashboard
--   2. Ve a "SQL Editor" -> "New query"
--   3. Pega todo este archivo y haz clic en "Run"
-- ==============================================================================

-- 1. Registro de cada cruce / carga diaria realizada
create table if not exists public.correlativo_cruces (
  id uuid primary key default gen_random_uuid(),
  fecha_cruce date not null default current_date,
  nombre_archivo text not null,
  formato text not null default 'csv',
  total_registros integer not null default 0,
  validos integer not null default 0,
  sin_cargo integer not null default 0,
  no_impresas integer not null default 0,
  anuladas integer not null default 0,
  duplicadas integer not null default 0,
  subido_por_email text,
  created_at timestamptz not null default now()
);

create index if not exists idx_correlativo_cruces_fecha
  on public.correlativo_cruces (fecha_cruce desc, created_at desc);

-- 2. Etiquetas únicas ya ingresadas en la BD externa (acumulado histórico)
create table if not exists public.correlativo_ingresos (
  numero integer primary key check (numero >= 1),
  codigo_formateado text not null,
  cruce_id uuid references public.correlativo_cruces(id) on delete cascade,
  fecha_ingreso date not null default current_date,
  estado text not null check (estado in ('valido', 'impresa_sin_cargo', 'no_impresa', 'anulada')),
  cargo_numero text,
  persona_nombre text,
  created_at timestamptz not null default now()
);

create index if not exists idx_correlativo_ingresos_cruce
  on public.correlativo_ingresos (cruce_id);

create index if not exists idx_correlativo_ingresos_fecha
  on public.correlativo_ingresos (fecha_ingreso desc);

-- 3. Seguridad (Row Level Security): solo usuarios autenticados
alter table public.correlativo_cruces enable row level security;
alter table public.correlativo_ingresos enable row level security;

drop policy if exists "Autenticados gestionan cruces" on public.correlativo_cruces;
create policy "Autenticados gestionan cruces"
  on public.correlativo_cruces
  for all
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Autenticados gestionan ingresos" on public.correlativo_ingresos;
create policy "Autenticados gestionan ingresos"
  on public.correlativo_ingresos
  for all
  to authenticated
  using (true)
  with check (true);

-- 4. Permisos explícitos para la Data API (proyectos nuevos de Supabase)
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.correlativo_cruces,
  public.correlativo_ingresos
to authenticated;

-- 5. Habilitar sincronización en tiempo real (Realtime)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'correlativo_cruces'
  ) then
    alter publication supabase_realtime add table public.correlativo_cruces;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'correlativo_ingresos'
  ) then
    alter publication supabase_realtime add table public.correlativo_ingresos;
  end if;
end $$;
