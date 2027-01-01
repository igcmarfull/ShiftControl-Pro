-- Vista para un socio, solo para mirar: un link privado (token secreto de 64 caracteres) que abre socio.html sin
-- cuenta y muestra un resumen que publica la administración (resultado del mes, 12 meses, equipo del día).
-- El socio no entra a la app ni ve datos sueltos: solo el resumen ya armado. No puede cambiar nada.
--
-- Cambio aditivo:
--   1. public.partner_links: los links (uno por socio). Se anulan (revoked_at); no se borran.
--   2. public.partner_snapshots: el último resumen publicado por empresa (uno solo, se reemplaza).
--   3. partner_link_create / partner_link_revoke / partner_snapshot_publish: solo administración.
--   4. partner_view(p_token): la usa la página pública socio.html (anon). Solo con el token; anota la última visita.
--
-- No modifica tablas, policies ni funciones existentes. Se puede correr dos veces.
-- Reversión: supabase/rollback/20270201120000_vista_socio.rollback.sql

create table if not exists public.partner_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  label text check (label is null or length(label) <= 120),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  views integer not null default 0
);
create index if not exists partner_links_company_idx on public.partner_links (company_id, created_at desc);

create table if not exists public.partner_snapshots (
  company_id uuid primary key references public.companies (id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 200000),
  published_at timestamptz not null default now(),
  published_by uuid references auth.users (id) on delete set null
);

alter table public.partner_links enable row level security;
alter table public.partner_snapshots enable row level security;
revoke all on table public.partner_links, public.partner_snapshots from anon, authenticated;
grant select on table public.partner_links, public.partner_snapshots to authenticated;

drop policy if exists "partner_links_select_admin" on public.partner_links;
create policy "partner_links_select_admin"
  on public.partner_links for select to authenticated
using (public.is_company_admin(company_id));

drop policy if exists "partner_snapshots_select_admin" on public.partner_snapshots;
create policy "partner_snapshots_select_admin"
  on public.partner_snapshots for select to authenticated
using (public.is_company_admin(company_id));

-- Crea un link. Devuelve el token (va en la dirección: socio.html?t=<token>).
create or replace function public.partner_link_create(p_company_id uuid, p_label text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_row public.partner_links;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo administración.' using errcode = '42501';
  end if;
  if (select count(*) from public.partner_links l where l.company_id = p_company_id and l.revoked_at is null) >= 10 then
    raise exception 'Hay demasiados links activos. Anula alguno antes de crear otro.' using errcode = '22023';
  end if;
  insert into public.partner_links (company_id, token, label, created_by)
  values (p_company_id, v_token, left(nullif(trim(coalesce(p_label, '')), ''), 120), (select auth.uid()))
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'token', v_row.token, 'created_at', v_row.created_at);
end;
$$;

create or replace function public.partner_link_revoke(p_company_id uuid, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo administración.' using errcode = '42501';
  end if;
  update public.partner_links set revoked_at = now()
  where company_id = p_company_id and id = p_id and revoked_at is null;
  return found;
end;
$$;

-- Publica (reemplaza) el resumen que ven los socios.
create or replace function public.partner_snapshot_publish(p_company_id uuid, p_data jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_at timestamptz := now();
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo administración.' using errcode = '42501';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or pg_column_size(p_data) > 200000 then
    raise exception 'Resumen no válido.' using errcode = '22023';
  end if;
  insert into public.partner_snapshots (company_id, data, published_at, published_by)
  values (p_company_id, p_data, v_at, (select auth.uid()))
  on conflict (company_id) do update
    set data = excluded.data, published_at = excluded.published_at, published_by = excluded.published_by;
  return v_at;
end;
$$;

-- Para la página pública: el resumen de la empresa del link, si el link sigue activo.
create or replace function public.partner_view(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.partner_links;
  v_snap public.partner_snapshots;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'El link no es válido.' using errcode = '22023';
  end if;
  select * into v_link from public.partner_links where token = p_token;
  if not found then
    raise exception 'El link no es válido.' using errcode = '22023';
  end if;
  if v_link.revoked_at is not null then
    return jsonb_build_object('status', 'revoked');
  end if;
  update public.partner_links set last_seen_at = now(), views = views + 1 where id = v_link.id;
  select * into v_snap from public.partner_snapshots where company_id = v_link.company_id;
  if not found then
    return jsonb_build_object('status', 'empty', 'label', v_link.label);
  end if;
  return jsonb_build_object('status', 'ok', 'label', v_link.label, 'data', v_snap.data, 'published_at', v_snap.published_at);
end;
$$;

revoke all on function public.partner_link_create(uuid, text) from public, anon;
revoke all on function public.partner_link_revoke(uuid, uuid) from public, anon;
revoke all on function public.partner_snapshot_publish(uuid, jsonb) from public, anon;
revoke all on function public.partner_view(text) from public;
grant execute on function public.partner_link_create(uuid, text) to authenticated;
grant execute on function public.partner_link_revoke(uuid, uuid) to authenticated;
grant execute on function public.partner_snapshot_publish(uuid, jsonb) to authenticated;
grant execute on function public.partner_view(text) to anon, authenticated;
