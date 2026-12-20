-- Prueba de 20261229120000_turnos_disponibles.sql (turnos disponibles en el portal).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/turnos_disponibles_local.sql

begin;

create temp table ids as
with t as (select (now() at time zone 'America/Santiago')::date as today),
     m as (select (t.today + 14) - (extract(isodow from t.today + 14)::int - 1) as mon,
                  (date_trunc('month', t.today) + interval '2 months')::date as m0, t.today from t)
select
  '00000000-0000-0000-0000-00000000d601'::uuid as company_a,
  '00000000-0000-0000-0000-0000000006a1'::uuid as ana,
  '00000000-0000-0000-0000-0000000006b1'::uuid as bea,
  '00000000-0000-0000-0000-0000000006c1'::uuid as cata,
  '00000000-0000-0000-0000-0000000006d1'::uuid as dani,
  '00000000-0000-0000-0000-0000000006e1'::uuid as eli,
  m.mon, m.m0, m.today,
  (select array_agg(g::date order by g) from generate_series(m.m0, (m.m0 + interval '1 month - 1 day')::date, interval '1 day') g
   where extract(isodow from g) = 7) as sundays
from m;
grant select on ids to authenticated, anon;

create function pg_temp.d(p date) returns text language sql immutable as $$ select to_char(p, 'YYYY-MM-DD') $$;
create function pg_temp.plan(p_emp text, p_day date, p_code text) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', p_emp || '-' || to_char(p_day, 'YYYYMMDD'), 'employeeId', p_emp, 'date', to_char(p_day, 'YYYY-MM-DD'), 'code', p_code)
$$;

insert into auth.users (id, email)
select u, u::text || '@example.invalid' from ids, lateral unnest(array[ana, bea, cata, dani, eli]) u;
insert into public.companies (id, name) select company_a, 'Empresa Turnos' from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select ana, company_a, 'e1', 'ana@example.invalid', 'Ana Demo' from ids union all
select bea, company_a, 'e2', 'bea@example.invalid', 'Bea Demo' from ids union all
select cata, company_a, 'e3', 'cata@example.invalid', 'Cata Demo' from ids union all
select dani, company_a, 'e4', 'dani@example.invalid', 'Dani Demo' from ids union all
select eli, company_a, 'e5', 'eli@example.invalid', 'Eli Demo' from ids;

insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'main', jsonb_build_object(
  'settings', '{}'::jsonb,
  'employees', jsonb_build_array(
    jsonb_build_object('id', 'e1', 'name', 'Ana Demo', 'area', 'Isla'),
    jsonb_build_object('id', 'e2', 'name', 'Bea Demo', 'area', 'Isla'),
    jsonb_build_object('id', 'e3', 'name', 'Cata Demo', 'area', 'Tienda'),
    jsonb_build_object('id', 'e4', 'name', 'Dani Demo', 'area', 'Isla', 'weeklyHours', 20),
    jsonb_build_object('id', 'e5', 'name', 'Eli Demo', 'area', 'Isla', 'weeklyHours', 45)),
  'plans',
    -- Ana: noche (A) el jueves → no descansa 12 h después de un B el miércoles.
    jsonb_build_array(pg_temp.plan('e1', mon, 'B'), pg_temp.plan('e1', mon + 1, 'B'), pg_temp.plan('e1', mon + 3, 'A'))
    -- Bea: 5 turnos B esa semana (37,5 h): un sexto pasa las 42 h.
    || jsonb_build_array(pg_temp.plan('e2', mon, 'B'), pg_temp.plan('e2', mon + 1, 'B'), pg_temp.plan('e2', mon + 3, 'B'),
                         pg_temp.plan('e2', mon + 4, 'B'), pg_temp.plan('e2', mon + 5, 'B'))
    -- Eli: 6 días seguidos hasta el martes.
    || (select jsonb_agg(pg_temp.plan('e5', mon + k, 'B')) from generate_series(-4, 1) k)
    -- Bea trabaja todos los domingos del mes m0 menos el tercero.
    || (select jsonb_agg(pg_temp.plan('e2', s, 'B')) from unnest(sundays) s where s <> sundays[3]),
  'absences', jsonb_build_array(jsonb_build_object('id', 'ab1', 'employeeId', 'e5', 'type', 'Licencia', 'start', pg_temp.d(sundays[3]), 'end', pg_temp.d(sundays[3]))),
  'openShifts', jsonb_build_array(
    jsonb_build_object('id', 'os1', 'date', pg_temp.d(mon + 2), 'code', 'B', 'area', 'ISLA', 'status', 'abierto', 'takers', '[]'::jsonb),
    jsonb_build_object('id', 'os2', 'date', pg_temp.d(sundays[3]), 'code', 'B', 'area', 'ISLA', 'status', 'abierto', 'takers', '[]'::jsonb),
    jsonb_build_object('id', 'os3', 'date', pg_temp.d(today - 1), 'code', 'C', 'area', 'ISLA', 'status', 'abierto', 'takers', '[]'::jsonb),
    jsonb_build_object('id', 'os4', 'date', pg_temp.d(mon + 2), 'code', 'C', 'area', 'TIENDA', 'status', 'abierto', 'takers', '[]'::jsonb))
), now() from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;
create function pg_temp.os(p_id text) returns jsonb language sql as $$
  select o from public.app_state s, jsonb_array_elements(s.data->'openShifts') o, pg_temp.ids i
  where s.company_id = i.company_a and s.key = 'main' and o->>'id' = p_id;
$$;
create function pg_temp.find(p_list jsonb, p_id text) returns jsonb language sql as $$
  select x from jsonb_array_elements(p_list->'shifts') x where x->>'id' = p_id;
$$;

-- 1. Reglas: descanso, horas, días seguidos, domingos, ausencia, área.
do $$
declare ids record; v jsonb; r text;
begin
  select * into ids from pg_temp.ids;
  select data into v from public.app_state where company_id = ids.company_a and key = 'main';
  r := public.sc_open_shift_check(v, 'e1', ids.mon + 2, 'B');
  if r is distinct from 'Quedarías con menos de 12 horas de descanso entre turnos.' then raise exception 'FAIL descanso: %', r; end if;
  r := public.sc_open_shift_check(v, 'e2', ids.mon + 2, 'B');
  if r is distinct from 'Pasarías tus 42 horas semanales.' then raise exception 'FAIL horas: %', r; end if;
  r := public.sc_open_shift_check(v, 'e5', ids.mon + 2, 'B');
  if r is distinct from 'Serían más de 6 días seguidos sin descanso.' then raise exception 'FAIL días seguidos: %', r; end if;
  r := public.sc_open_shift_check(v, 'e4', ids.mon + 2, 'B');
  if r is not null then raise exception 'FAIL Dani debería poder: %', r; end if;
  r := public.sc_open_shift_check(v, 'e1', ids.mon, 'C');
  if r is distinct from 'Ese día ya tienes turno.' then raise exception 'FAIL mismo día: %', r; end if;
  r := public.sc_open_shift_check(v, 'e2', ids.sundays[3], 'B');
  if r is distinct from 'Te quedarías con menos de 2 domingos libres este mes.' then raise exception 'FAIL domingos: %', r; end if;
  r := public.sc_open_shift_check(v, 'e1', ids.sundays[3], 'B');
  if r is not null then raise exception 'FAIL Ana tiene domingos libres: %', r; end if;
  r := public.sc_open_shift_check(v, 'e5', ids.sundays[3], 'B');
  if r is distinct from 'Ese día tienes una ausencia registrada.' then raise exception 'FAIL ausencia: %', r; end if;
  r := public.sc_open_shift_check(v, 'e3', ids.mon + 2, 'B', 'ISLA');
  if r is distinct from 'Es de otra área.' then raise exception 'FAIL área: %', r; end if;
  raise notice 'PASS reglas: descanso, horas, días seguidos, domingos, ausencia y área';
end $$;

-- 2. El portal muestra solo los turnos abiertos de mi área desde hoy, con el motivo.
do $$
declare ids record; l jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  l := public.worker_portal_open_shifts('main');
  reset role;
  if pg_temp.find(l, 'os3') is not null or pg_temp.find(l, 'os4') is not null then raise exception 'FAIL ve pasados u otra área: %', l; end if;
  if pg_temp.find(l, 'os1')->>'reason' is null or pg_temp.find(l, 'os2') ? 'reason' then raise exception 'FAIL motivos: %', l; end if;
  perform pg_temp.as_user(ids.cata);
  l := public.worker_portal_open_shifts('main');
  reset role;
  if jsonb_array_length(l->'shifts') <> 1 or pg_temp.find(l, 'os4') is null then raise exception 'FAIL tienda: %', l; end if;
  raise notice 'PASS lista: mi área, desde hoy, con motivo cuando no puedo';
end $$;

-- 3. Tomar: el servidor revisa de nuevo; no se puede si no corresponde.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  begin
    perform public.worker_portal_take_shift('main', 'os1', true);
    raise exception 'FAIL Ana tomó un turno sin descanso';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.worker_portal_take_shift('main', 'os3', true);
    raise exception 'FAIL tomó un turno pasado';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.worker_portal_take_shift('main', 'os4', true);
    raise exception 'FAIL tomó un turno de otra área';
  exception when insufficient_privilege then null; end;
  reset role;
  perform pg_temp.as_user(ids.dani);
  r := public.worker_portal_take_shift('main', 'os1', true);
  r := public.worker_portal_take_shift('main', 'os1', true);
  reset role;
  if (r->>'mine')::boolean is not true or (r->>'takers')::int <> 1 then raise exception 'FAIL Dani: %', r; end if;
  if jsonb_array_length(pg_temp.os('os1')->'takers') <> 1 or pg_temp.os('os1')->'takers'->0->>'name' <> 'Dani Demo' then
    raise exception 'FAIL no quedó guardado una sola vez: %', pg_temp.os('os1');
  end if;
  perform pg_temp.as_user(ids.ana);
  r := public.worker_portal_take_shift('main', 'os2', true);
  reset role;
  perform pg_temp.as_user(ids.dani);
  r := public.worker_portal_take_shift('main', 'os2', true);
  r := public.worker_portal_take_shift('main', 'os2', false);
  reset role;
  if (r->>'mine')::boolean or jsonb_array_length(pg_temp.os('os2')->'takers') <> 1 then raise exception 'FAIL retirarse: %', pg_temp.os('os2'); end if;
  raise notice 'PASS tomar y retirarse: revisión en el servidor, sin duplicados';
end $$;

-- 4. Asignado: lo ve solo a quien se lo dieron; ya no se puede tomar.
do $$
declare ids record; l jsonb;
begin
  select * into ids from pg_temp.ids;
  update public.app_state
  set data = jsonb_set(data, '{openShifts}', (
        select jsonb_agg(case when o->>'id' = 'os1' then o || '{"status":"asignado","assignedTo":"e4"}'::jsonb else o end)
        from jsonb_array_elements(data->'openShifts') o))
  where company_id = ids.company_a and key = 'main';
  perform pg_temp.as_user(ids.dani);
  l := public.worker_portal_open_shifts('main');
  reset role;
  if (pg_temp.find(l, 'os1')->>'assignedToMe')::boolean is not true then raise exception 'FAIL Dani no ve su turno: %', l; end if;
  perform pg_temp.as_user(ids.ana);
  l := public.worker_portal_open_shifts('main');
  begin
    perform public.worker_portal_take_shift('main', 'os1', true);
    raise exception 'FAIL tomó un turno ya asignado';
  exception when invalid_parameter_value then null; end;
  reset role;
  if pg_temp.find(l, 'os1') is not null then raise exception 'FAIL Ana ve un turno asignado a otra: %', l; end if;
  raise notice 'PASS asignado: lo ve quien lo recibió y nadie más puede tomarlo';
end $$;

-- 5. Sin cuenta del portal: nada.
do $$
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000006ff', true);
  set local role authenticated;
  begin
    perform public.worker_portal_open_shifts('main');
    raise exception 'FAIL sin cuenta vio turnos';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS sin cuenta del portal no ve nada';
end $$;

rollback;
