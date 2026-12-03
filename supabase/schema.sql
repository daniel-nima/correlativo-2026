-- ==============================================================================
-- CORRELATIVO INVENTARIO 2026 — UNI
-- Esquema de base de datos para Supabase Postgres
--
-- Instrucciones:
--   1. Abre tu proyecto en https://supabase.com/dashboard
--   2. Ve a "SQL Editor" -> "New query"
--   3. Pega todo este archivo y haz clic en "Run"
-- ==============================================================================

-- 1. Tabla de estado global del contador (una sola fila con id = 1)
create table if not exists public.correlativo_estado (
  id integer primary key default 1 check (id = 1),
  ultimo_impreso integer not null default 1000 check (ultimo_impreso >= 0),
  digitos integer not null default 6 check (digitos between 1 and 12),
  prefijo text not null default '',
  titulo_lateral text not null default 'INVENTARIO',
  anio_lateral text not null default '2026',
  updated_at timestamptz not null default now(),
  updated_by text
);

-- 2. Tabla de historial de tandas impresas
create table if not exists public.correlativo_historial (
  id text primary key,
  fecha_iso timestamptz not null default now(),
  desde integer not null,
  hasta integer not null,
  cantidad integer not null,
  digitos integer not null default 6,
  prefijo text not null default '',
  desde_formateado text not null,
  hasta_formateado text not null,
  titulo_lateral text not null default 'INVENTARIO',
  anio_lateral text not null default '2026',
  impresora text not null,
  usuario_email text,
  nota text,
  created_at timestamptz not null default now()
);

create index if not exists idx_correlativo_historial_fecha
  on public.correlativo_historial (fecha_iso desc);

-- 3. Sembrar estado inicial (lote base ya impreso: 000001 al 001000)
insert into public.correlativo_estado (
  id, ultimo_impreso, digitos, prefijo, titulo_lateral, anio_lateral, updated_by
) values (
  1, 1000, 6, '', 'INVENTARIO', '2026', 'sistema'
)
on conflict (id) do nothing;

insert into public.correlativo_historial (
  id, fecha_iso, desde, hasta, cantidad, digitos, prefijo,
  desde_formateado, hasta_formateado, titulo_lateral, anio_lateral,
  impresora, usuario_email, nota
) values (
  'base-inicial-1-1000',
  '2026-11-27T10:00:00.000Z',
  1,
  1000,
  1000,
  6,
  '',
  '000001',
  '001000',
  'INVENTARIO',
  '2026',
  'Zebra ZT411 (lote inicial)',
  'sistema',
  'Lote inicial ya impreso del 1 al 1000'
)
on conflict (id) do nothing;

-- 4. Seguridad (Row Level Security): solo usuarios autenticados en Supabase
alter table public.correlativo_estado enable row level security;
alter table public.correlativo_historial enable row level security;

drop policy if exists "Usuarios autenticados leen estado" on public.correlativo_estado;
create policy "Usuarios autenticados leen estado"
  on public.correlativo_estado
  for select
  to authenticated
  using (true);

drop policy if exists "Usuarios autenticados actualizan estado" on public.correlativo_estado;
create policy "Usuarios autenticados actualizan estado"
  on public.correlativo_estado
  for all
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Usuarios autenticados leen historial" on public.correlativo_historial;
create policy "Usuarios autenticados leen historial"
  on public.correlativo_historial
  for select
  to authenticated
  using (true);

drop policy if exists "Usuarios autenticados escriben historial" on public.correlativo_historial;
create policy "Usuarios autenticados escriben historial"
  on public.correlativo_historial
  for all
  to authenticated
  using (true)
  with check (true);

-- 5. Habilitar sincronización en tiempo real (Realtime) para ambas tablas
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'correlativo_estado'
  ) then
    alter publication supabase_realtime add table public.correlativo_estado;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'correlativo_historial'
  ) then
    alter publication supabase_realtime add table public.correlativo_historial;
  end if;
end $$;

-- 6. Permisos de la Data API para usuarios autenticados (proyectos nuevos de Supabase)
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.correlativo_estado,
  public.correlativo_historial
to authenticated;
