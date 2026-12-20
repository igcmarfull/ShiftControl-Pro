-- Historial y restaurar: copias automáticas de app_state.
--
-- Cada vez que cambia public.app_state.data, el disparador guarda el estado
-- ANTERIOR en public.app_state_versions:
-- - como máximo una copia cada 15 minutos por empresa y clave;
-- - siempre, sin esperar, si el cambio borra registros (una persona, o 3 o
--   más registros de cualquier lista): así se puede recuperar lo borrado.
-- Limpieza automática al guardar una copia:
-- - las copias de las últimas 48 horas se guardan todas;
-- - de ahí a 30 días queda una por día (la última de cada día), más las de
--   borrados y las de «antes de restaurar»;
-- - lo que tenga más de 30 días se borra.
--
-- Solo el ADMIN activo de la empresa ve el historial y restaura, siempre por
-- funciones: la tabla no se lee ni se escribe directo desde la app.
-- Antes de restaurar se guarda una copia del estado actual, así que una
-- restauración también se puede deshacer.
--
-- Reversión: supabase/rollback/20261224120000_app_state_history.rollback.sql

begin;

create table public.app_state_versions (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies (id) on delete cascade,
  key text not null,
  data jsonb not null,
  state_at timestamptz,
  saved_at timestamptz not null default now(),
  saved_by uuid,
  stats jsonb not null default '{}'::jsonb,
  reason text not null default 'auto' check (reason in ('auto', 'borrado', 'antes de restaurar'))
);
create index app_state_versions_company_key_idx
  on public.app_state_versions (company_id, key, saved_at desc);

alter table public.app_state_versions enable row level security;
revoke all on table public.app_state_versions from public, anon, authenticated;

-- Cantidad de elementos de cada lista del estado: {"employees":14,"plans":673,...}.
create or replace function public.sc_state_stats(p_data jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(item.key, jsonb_array_length(item.value)), '{}'::jsonb)
  from jsonb_each(case when jsonb_typeof(p_data) = 'object' then p_data else '{}'::jsonb end) item
  where jsonb_typeof(item.value) = 'array';
$$;
revoke all on function public.sc_state_stats(jsonb) from public, anon, authenticated;

-- ¿El cambio de p_old a p_new borra registros?
create or replace function public.sc_state_deletes(p_old jsonb, p_new jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select exists (
    select 1
    from jsonb_each(public.sc_state_stats(p_old)) o
    where (o.value)::int - coalesce((public.sc_state_stats(p_new)->>o.key)::int, 0)
      >= case when o.key = 'employees' then 1 else 3 end
  );
$$;
revoke all on function public.sc_state_deletes(jsonb, jsonb) from public, anon, authenticated;

create or replace function public.sc_prune_app_state_versions(p_company_id uuid, p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.app_state_versions v
  where v.company_id = p_company_id and v.key = p_key
    and v.saved_at < now() - interval '30 days';

  delete from public.app_state_versions v
  using (
    select id,
      row_number() over (
        partition by (saved_at at time zone 'America/Santiago')::date
        order by saved_at desc
      ) as rank
    from public.app_state_versions
    where company_id = p_company_id and key = p_key
      and saved_at < now() - interval '48 hours'
      and reason = 'auto'
  ) old
  where v.id = old.id and old.rank > 1;
$$;
revoke all on function public.sc_prune_app_state_versions(uuid, text) from public, anon, authenticated;

create or replace function public.sc_app_state_keep_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last timestamptz;
  v_deletes boolean;
begin
  if old.data is not distinct from new.data
    or coalesce(current_setting('sc.skip_version', true), '') = '1' then
    return new;
  end if;
  v_deletes := public.sc_state_deletes(old.data, new.data);
  select max(v.saved_at) into v_last
  from public.app_state_versions v
  where v.company_id = old.company_id and v.key = old.key and v.reason <> 'antes de restaurar';
  if v_deletes or v_last is null or v_last < now() - interval '15 minutes' then
    insert into public.app_state_versions (company_id, key, data, state_at, saved_by, stats, reason)
    values (old.company_id, old.key, old.data, old.updated_at, (select auth.uid()),
      public.sc_state_stats(old.data), case when v_deletes then 'borrado' else 'auto' end);
    perform public.sc_prune_app_state_versions(old.company_id, old.key);
  end if;
  return new;
end;
$$;
revoke all on function public.sc_app_state_keep_version() from public, anon, authenticated;

create trigger app_state_keep_version
after update of data on public.app_state
for each row execute function public.sc_app_state_keep_version();

-- Nombre visible de quien guardó: perfil (administración/jefatura) o portal.
create or replace function public.sc_user_label(p_company_id uuid, p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.display_name from public.profiles p where p.id = p_user_id),
    (select coalesce(w.display_name, 'Trabajadora') || ' (portal)'
       from public.worker_accounts w where w.user_id = p_user_id and w.company_id = p_company_id),
    case when p_user_id is null then 'Sistema' else 'Otra cuenta' end);
$$;
revoke all on function public.sc_user_label(uuid, uuid) from public, anon, authenticated;

-- Lista de copias (sin los datos), de la más nueva a la más antigua.
create or replace function public.app_state_history(p_company_id uuid, p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo el administrador ve el historial.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', v.id,
        'savedAt', v.saved_at,
        'stateAt', v.state_at,
        'savedBy', public.sc_user_label(p_company_id, v.saved_by),
        'reason', v.reason,
        'stats', v.stats) order by v.saved_at desc)
    from (
      select * from public.app_state_versions
      where company_id = p_company_id and key = p_key
      order by saved_at desc
      limit 400
    ) v), '[]'::jsonb);
end;
$$;

-- Una copia con sus datos.
create or replace function public.app_state_version(p_company_id uuid, p_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.app_state_versions;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo el administrador ve el historial.' using errcode = '42501';
  end if;
  select * into v_row from public.app_state_versions
  where id = p_id and company_id = p_company_id;
  if v_row.id is null then
    raise exception 'Esa copia ya no existe.' using errcode = '22023';
  end if;
  return jsonb_build_object('id', v_row.id, 'savedAt', v_row.saved_at, 'stateAt', v_row.state_at,
    'reason', v_row.reason, 'stats', v_row.stats, 'data', v_row.data);
end;
$$;

-- Vuelve todo el estado a una copia. Antes guarda el estado actual.
create or replace function public.app_state_restore(p_company_id uuid, p_key text, p_id bigint)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.app_state_versions;
  v_current public.app_state;
  v_now timestamptz := now();
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo el administrador puede restaurar.' using errcode = '42501';
  end if;
  select * into v_row from public.app_state_versions
  where id = p_id and company_id = p_company_id and key = p_key;
  if v_row.id is null then
    raise exception 'Esa copia ya no existe.' using errcode = '22023';
  end if;
  select * into v_current from public.app_state
  where company_id = p_company_id and key = p_key
  for update;
  if v_current.company_id is null then
    raise exception 'La empresa no tiene datos.' using errcode = '22023';
  end if;
  insert into public.app_state_versions (company_id, key, data, state_at, saved_by, stats, reason)
  values (p_company_id, p_key, v_current.data, v_current.updated_at, (select auth.uid()),
    public.sc_state_stats(v_current.data), 'antes de restaurar');
  -- La copia de «antes de restaurar» ya quedó: el disparador no guarda otra.
  perform set_config('sc.skip_version', '1', true);
  update public.app_state
  set data = v_row.data, updated_at = v_now
  where company_id = p_company_id and key = p_key;
  perform set_config('sc.skip_version', '', true);
  return v_now;
end;
$$;

revoke all on function public.app_state_history(uuid, text) from public, anon;
revoke all on function public.app_state_version(uuid, bigint) from public, anon;
revoke all on function public.app_state_restore(uuid, text, bigint) from public, anon;
grant execute on function public.app_state_history(uuid, text) to authenticated;
grant execute on function public.app_state_version(uuid, bigint) to authenticated;
grant execute on function public.app_state_restore(uuid, text, bigint) to authenticated;

-- Primera copia: el estado de hoy, para tener desde dónde volver.
insert into public.app_state_versions (company_id, key, data, state_at, stats, reason)
select s.company_id, s.key, s.data, s.updated_at, public.sc_state_stats(s.data), 'auto'
from public.app_state s;

commit;
