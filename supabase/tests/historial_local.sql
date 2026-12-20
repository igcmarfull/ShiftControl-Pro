-- Prueba de 20261224120000_app_state_history.sql (historial y restaurar).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/historial_local.sql

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000b301'::uuid as company_a,
  '00000000-0000-0000-0000-00000000b302'::uuid as company_b,
  '00000000-0000-0000-0000-0000000003a1'::uuid as admin_a,
  '00000000-0000-0000-0000-0000000003a2'::uuid as admin_b,
  '00000000-0000-0000-0000-0000000003c1'::uuid as chief_a;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid'
from ids, lateral unnest(array[admin_a, admin_b, chief_a]) u;
insert into public.profiles (id, display_name, active)
select admin_a, 'Admin Historial', true from ids union all
select admin_b, 'Admin Otra', true from ids union all
select chief_a, 'Jefa Historial', true from ids
on conflict (id) do update set display_name = excluded.display_name, active = true;
insert into public.companies (id, name)
select company_a, 'Empresa Historial' from ids union all
select company_b, 'Empresa Otra' from ids;
insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a, 'ADMIN', null, true from ids union all
select company_b, admin_b, 'ADMIN', null, true from ids union all
select company_a, chief_a, 'CHIEF', 'ESTACION', true from ids;

insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'hist', jsonb_build_object(
  'settings', '{}'::jsonb,
  'employees', jsonb_build_array(
    jsonb_build_object('id', 'e1', 'name', 'Uno', 'area', 'Isla'),
    jsonb_build_object('id', 'e2', 'name', 'Dos', 'area', 'Isla')),
  'plans', jsonb_build_array(
    jsonb_build_object('id', 'p1', 'employeeId', 'e1', 'date', '2026-12-01', 'code', 'A'),
    jsonb_build_object('id', 'p2', 'employeeId', 'e2', 'date', '2026-12-01', 'code', 'B'),
    jsonb_build_object('id', 'p3', 'employeeId', 'e2', 'date', '2026-12-02', 'code', 'B'))
), '2026-12-01T00:00:00Z' from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;
create function pg_temp.versions() returns bigint language sql as $$
  select count(*) from public.app_state_versions v, pg_temp.ids i where v.company_id = i.company_a;
$$;

-- 1. Un cambio guarda el estado anterior; otro dentro de 15 minutos no.
do $$
declare ids record;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  update public.app_state set data = jsonb_set(data, '{settings,company}', '"Uno"'), updated_at = now()
  where company_id = ids.company_a and key = 'hist';
  reset role;
  if pg_temp.versions() <> 1 then raise exception 'FAIL primer cambio: % copias', pg_temp.versions(); end if;
  if (select saved_by from public.app_state_versions where company_id = ids.company_a) <> ids.admin_a then
    raise exception 'FAIL la copia no registra quién guardó';
  end if;
  if (select stats->>'plans' from public.app_state_versions where company_id = ids.company_a) <> '3' then
    raise exception 'FAIL stats de la copia';
  end if;
  perform pg_temp.as_user(ids.admin_a);
  update public.app_state set data = jsonb_set(data, '{settings,company}', '"Dos"'), updated_at = now()
  where company_id = ids.company_a and key = 'hist';
  update public.app_state set updated_at = now() where company_id = ids.company_a and key = 'hist';
  reset role;
  if pg_temp.versions() <> 1 then raise exception 'FAIL cambio a los pocos minutos o sin cambio de datos creó copia: %', pg_temp.versions(); end if;
  update public.app_state_versions set saved_at = saved_at - interval '20 minutes' where company_id = ids.company_a;
  update public.app_state set data = jsonb_set(data, '{settings,company}', '"Tres"') where company_id = ids.company_a and key = 'hist';
  if pg_temp.versions() <> 2 then raise exception 'FAIL pasados 15 minutos no creó copia: %', pg_temp.versions(); end if;
  raise notice 'PASS copias: una cada 15 minutos, con quién y conteos';
end $$;

-- 2. Borrar una persona guarda copia al tiro, marcada como borrado.
do $$
declare ids record;
begin
  select * into ids from pg_temp.ids;
  update public.app_state
  set data = jsonb_set(jsonb_set(data, '{employees}', jsonb_build_array(data->'employees'->0)),
    '{plans}', jsonb_build_array(data->'plans'->0))
  where company_id = ids.company_a and key = 'hist';
  if pg_temp.versions() <> 3 then raise exception 'FAIL el borrado no creó copia: %', pg_temp.versions(); end if;
  if not exists (select 1 from public.app_state_versions v where v.company_id = ids.company_a and v.reason = 'borrado'
    and v.stats->>'employees' = '2') then
    raise exception 'FAIL la copia del borrado no quedó marcada o no tiene a las 2 personas';
  end if;
  raise notice 'PASS borrado: copia inmediata marcada «borrado»';
end $$;

-- 3. Permisos: solo el admin de la empresa lista, lee y restaura.
do $$
declare ids record; r jsonb; ok boolean;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  r := public.app_state_history(ids.company_a, 'hist');
  reset role;
  if jsonb_array_length(r) <> 3 then raise exception 'FAIL el admin ve % copias', jsonb_array_length(r); end if;
  if r->0 ? 'data' then raise exception 'FAIL la lista no debe traer los datos'; end if;
  if r->0->>'savedBy' is null then raise exception 'FAIL falta quién guardó'; end if;
  foreach ok in array array[true, false] loop
    begin
      perform pg_temp.as_user(case when ok then ids.chief_a else ids.admin_b end);
      perform public.app_state_history(ids.company_a, 'hist');
      reset role;
      raise exception 'FAIL % vio el historial', case when ok then 'la jefa' else 'otra empresa' end;
    exception when insufficient_privilege then reset role;
    end;
  end loop;
  begin
    perform pg_temp.as_user(ids.admin_a);
    perform count(*) from public.app_state_versions;
    reset role;
    raise exception 'FAIL la tabla se lee directo';
  exception when insufficient_privilege then reset role;
  end;
  begin
    perform pg_temp.as_user(ids.admin_b);
    perform public.app_state_restore(ids.company_a, 'hist', (r->0->>'id')::bigint);
    reset role;
    raise exception 'FAIL otra empresa restauró';
  exception when insufficient_privilege then reset role;
  end;
  raise notice 'PASS permisos: solo el admin de la empresa; tabla cerrada';
end $$;

-- 4. Restaurar vuelve a la copia y guarda «antes de restaurar», sin duplicar.
do $$
declare ids record; r jsonb; v jsonb; before bigint; id_borrado bigint;
begin
  select * into ids from pg_temp.ids;
  select v.id into id_borrado from public.app_state_versions v where v.company_id = ids.company_a and v.reason = 'borrado';
  perform pg_temp.as_user(ids.admin_a);
  v := public.app_state_version(ids.company_a, id_borrado);
  reset role;
  if jsonb_array_length(v->'data'->'employees') <> 2 then raise exception 'FAIL la copia no trae los datos'; end if;
  before := pg_temp.versions();
  perform pg_temp.as_user(ids.admin_a);
  perform public.app_state_restore(ids.company_a, 'hist', id_borrado);
  reset role;
  if (select jsonb_array_length(data->'employees') from public.app_state where company_id = ids.company_a and key = 'hist') <> 2 then
    raise exception 'FAIL no se restauró';
  end if;
  if pg_temp.versions() <> before + 1 then raise exception 'FAIL restaurar dejó % copias nuevas', pg_temp.versions() - before; end if;
  if not exists (select 1 from public.app_state_versions v where v.company_id = ids.company_a
    and v.reason = 'antes de restaurar' and v.stats->>'employees' = '1') then
    raise exception 'FAIL falta la copia «antes de restaurar»';
  end if;
  raise notice 'PASS restaurar: vuelve a la copia y guarda el estado anterior';
end $$;

-- 5. Limpieza: más de 30 días se borra; entre 48 h y 30 días queda la última de cada día.
do $$
declare ids record; left_count int;
begin
  select * into ids from pg_temp.ids;
  insert into public.app_state_versions (company_id, key, data, saved_at, stats, reason)
  select ids.company_a, 'hist', '{}'::jsonb, t, '{}'::jsonb, r
  from (values
    (now() - interval '40 days', 'auto'),
    (now() - interval '40 days', 'borrado'),
    ((date_trunc('day', now() at time zone 'America/Santiago') - interval '5 days' + interval '10 hours') at time zone 'America/Santiago', 'auto'),
    ((date_trunc('day', now() at time zone 'America/Santiago') - interval '5 days' + interval '12 hours') at time zone 'America/Santiago', 'auto'),
    ((date_trunc('day', now() at time zone 'America/Santiago') - interval '5 days' + interval '11 hours') at time zone 'America/Santiago', 'borrado')
  ) x(t, r);
  perform public.sc_prune_app_state_versions(ids.company_a, 'hist');
  select count(*) into left_count from public.app_state_versions v
  where v.company_id = ids.company_a and v.saved_at < now() - interval '48 hours';
  if left_count <> 2 then raise exception 'FAIL limpieza dejó % copias antiguas (esperadas 2)', left_count; end if;
  if exists (select 1 from public.app_state_versions v where v.company_id = ids.company_a and v.saved_at < now() - interval '30 days') then
    raise exception 'FAIL quedó una copia de más de 30 días';
  end if;
  raise notice 'PASS limpieza: 30 días y una por día después de 48 h';
end $$;

rollback;
