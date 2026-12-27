-- Prueba de 20270129120000_banco_reemplazos.sql (banco de reemplazos sobre Turnos disponibles).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/banco_reemplazos_local.sql

begin;

create temp table ids as
with t as (select (now() at time zone 'America/Santiago')::date as today)
select
  '00000000-0000-0000-0000-00000000e701'::uuid as company_a,
  '00000000-0000-0000-0000-00000000e702'::uuid as company_b,
  '00000000-0000-0000-0000-0000000007a0'::uuid as admin_a,
  '00000000-0000-0000-0000-0000000007b0'::uuid as admin_b,
  '00000000-0000-0000-0000-0000000007a1'::uuid as ana,
  '00000000-0000-0000-0000-0000000007b1'::uuid as bea,
  '00000000-0000-0000-0000-0000000007c1'::uuid as cata,
  t.today + 3 as d1, t.today + 5 as d2,
  extract(isodow from t.today + 3)::int::text as dow1
from t;
grant select on ids to authenticated, anon;

create function pg_temp.d(p date) returns text language sql immutable as $$ select to_char(p, 'YYYY-MM-DD') $$;

insert into auth.users (id, email)
select u, u::text || '@example.invalid' from ids, lateral unnest(array[admin_a, admin_b, ana, bea, cata]) u;
insert into public.profiles (id, display_name, active)
select admin_a, 'Admin Banco', true from ids union all select admin_b, 'Admin Otra', true from ids
on conflict (id) do update set display_name = excluded.display_name, active = true;
insert into public.companies (id, name) select company_a, 'Empresa Banco' from ids union all select company_b, 'Empresa Otra' from ids;
insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a, 'ADMIN', null, true from ids union all
select company_b, admin_b, 'ADMIN', null, true from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select ana, company_a, 'e1', 'ana@example.invalid', 'Ana Demo' from ids union all
select bea, company_a, 'e2', 'bea@example.invalid', 'Bea Demo' from ids union all
select cata, company_a, 'e3', 'cata@example.invalid', 'Cata Demo' from ids;

-- s1: «la primera que acepta» con monto; s2: «tú eliges»; s3: mismo día que s1, para ver que el asignado cuenta;
-- s4: de tienda.
insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'main', jsonb_build_object(
  'settings', '{}'::jsonb,
  'employees', jsonb_build_array(
    jsonb_build_object('id', 'e1', 'name', 'Ana Demo', 'area', 'Isla'),
    jsonb_build_object('id', 'e2', 'name', 'Bea Demo', 'area', 'Isla'),
    jsonb_build_object('id', 'e3', 'name', 'Cata Demo', 'area', 'Tienda')),
  'plans', '[]'::jsonb,
  'openShifts', jsonb_build_array(
    jsonb_build_object('id', 's1', 'date', pg_temp.d(d1), 'code', 'B', 'area', 'ISLA', 'status', 'abierto', 'mode', 'first', 'amount', 35000, 'takers', '[]'::jsonb),
    jsonb_build_object('id', 's2', 'date', pg_temp.d(d2), 'code', 'C', 'area', 'ISLA', 'status', 'abierto', 'takers', '[]'::jsonb),
    jsonb_build_object('id', 's3', 'date', pg_temp.d(d1), 'code', 'C', 'area', 'ISLA', 'status', 'abierto', 'takers', '[]'::jsonb),
    jsonb_build_object('id', 's4', 'date', pg_temp.d(d1), 'code', 'B', 'area', 'TIENDA', 'status', 'abierto', 'takers', '[]'::jsonb))
), now() from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;

-- 1. Anotarse en el banco: valida días y turnos y devuelve lo guardado.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  r := public.worker_relief_get();
  if (r->>'inPool')::boolean or r->>'area' <> 'ISLA' then raise exception 'FAIL antes de anotarse: %', r; end if;
  begin perform public.worker_relief_set(true, '{}'::jsonb); raise exception 'FAIL banco sin días';
  exception when sqlstate '22023' then null; end;
  begin perform public.worker_relief_set(true, '{"8":["B"]}'::jsonb); raise exception 'FAIL día 8';
  exception when sqlstate '22023' then null; end;
  begin perform public.worker_relief_set(true, '{"1":["X"]}'::jsonb); raise exception 'FAIL turno X';
  exception when sqlstate '22023' then null; end;
  r := public.worker_relief_set(true, jsonb_build_object(ids.dow1, jsonb_build_array('b', 'B', 'A')), 'Solo con aviso de un día');
  if not (r->>'inPool')::boolean or r->'days'->ids.dow1 <> '["A","B"]'::jsonb or r->>'note' <> 'Solo con aviso de un día' then
    raise exception 'FAIL guardado: %', r;
  end if;
  reset role;
  raise notice 'PASS banco: se anota con sus días y turnos, y valida lo que manda';
end $$;

-- 2. Turnos disponibles: monto, modo, si le calza según el banco; queda anotado que los vio.
do $$
declare ids record; r jsonb; s1 jsonb; s2 jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  r := public.worker_portal_open_shifts('main');
  if not (r->>'pool')::boolean then raise exception 'FAIL pool: %', r; end if;
  if (select count(*) from jsonb_array_elements(r->'shifts') x where x->>'id' = 's4') <> 0 then raise exception 'FAIL ve el de tienda'; end if;
  select x into s1 from jsonb_array_elements(r->'shifts') x where x->>'id' = 's1';
  select x into s2 from jsonb_array_elements(r->'shifts') x where x->>'id' = 's2';
  if (s1->>'amount')::int <> 35000 or s1->>'mode' <> 'first' or not coalesce((s1->>'fits')::boolean, false) then raise exception 'FAIL s1: %', s1; end if;
  if s2->>'mode' <> 'choose' or s2 ? 'amount' or s2 ? 'fits' then raise exception 'FAIL s2: %', s2; end if;
  reset role;
  if (select count(*) from public.open_shift_events where company_id = ids.company_a and employee_id = 'e1' and kind = 'seen') <> 3 then
    raise exception 'FAIL vistos';
  end if;
  raise notice 'PASS banco: el turno trae monto, modo y si le calza; queda anotado que lo vio';
end $$;

-- 3. «Esta vez no puedo».
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.bea);
  r := public.worker_portal_decline_shift('main', 's1');
  if not (r->>'declined')::boolean then raise exception 'FAIL no puedo: %', r; end if;
  r := public.worker_portal_open_shifts('main');
  if not coalesce((select (x->>'declined')::boolean from jsonb_array_elements(r->'shifts') x where x->>'id' = 's1'), false) then
    raise exception 'FAIL no puedo al volver a leer: %', r;
  end if;
  begin perform public.worker_portal_decline_shift('main', 's4'); raise exception 'FAIL no puedo en otra área';
  exception when sqlstate '42501' then null; end;
  reset role;
  raise notice 'PASS banco: «esta vez no puedo» queda anotado';
end $$;

-- 4. La primera que acepta se lo queda al tiro; la segunda ya no puede; el asignado cuenta para sus reglas.
do $$
declare ids record; r jsonb; o jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  r := public.worker_portal_take_shift('main', 's1', true);
  if r->>'status' <> 'asignado' or not (r->>'assignedToMe')::boolean or not (r->>'auto')::boolean then raise exception 'FAIL primera: %', r; end if;
  -- s3 es el mismo día: ahora tiene turno.
  r := public.worker_portal_open_shifts('main');
  if (select x->>'reason' from jsonb_array_elements(r->'shifts') x where x->>'id' = 's3') <> 'Ese día ya tienes turno.' then
    raise exception 'FAIL el asignado no cuenta: %', r;
  end if;
  reset role;
  perform pg_temp.as_user(ids.bea);
  begin perform public.worker_portal_take_shift('main', 's1', true); raise exception 'FAIL segunda toma un turno asignado';
  exception when sqlstate '22023' then null; end;
  reset role;
  select x into o from public.app_state s, jsonb_array_elements(s.data->'openShifts') x where s.company_id = ids.company_a and x->>'id' = 's1';
  if o->>'assignedTo' <> 'e1' or not (o->>'autoAssigned')::boolean or o->>'assignedBy' !~ 'primera' or jsonb_array_length(o->'takers') <> 1 then
    raise exception 'FAIL turno guardado: %', o;
  end if;
  if not exists (select 1 from public.open_shift_events where company_id = ids.company_a and shift_id = 's1' and employee_id = 'e1' and kind = 'taken') then
    raise exception 'FAIL evento tomó';
  end if;
  raise notice 'PASS banco: la primera que acepta se lo queda y cuenta para sus reglas';
end $$;

-- 5. «Tú eliges»: queda como interesada; retirarse lo anota.
do $$
declare ids record; r jsonb; o jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.bea);
  r := public.worker_portal_take_shift('main', 's2', true);
  if r->>'status' <> 'abierto' or not (r->>'mine')::boolean then raise exception 'FAIL interesada: %', r; end if;
  begin perform public.worker_portal_decline_shift('main', 's2'); raise exception 'FAIL no puedo después de ofrecerse';
  exception when sqlstate '22023' then null; end;
  r := public.worker_portal_take_shift('main', 's2', false);
  if (r->>'mine')::boolean then raise exception 'FAIL retirarse: %', r; end if;
  reset role;
  if not exists (select 1 from public.open_shift_events where company_id = ids.company_a and shift_id = 's2' and employee_id = 'e2' and kind = 'withdrawn') then
    raise exception 'FAIL evento retirado';
  end if;
  raise notice 'PASS banco: en «tú eliges» queda como interesada y puede retirarse';
end $$;

-- 6. Solo la administración de la empresa lee el banco y los eventos, y puede sacar a alguien con una nota.
do $$
declare ids record; n int; row public.relief_pool;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  select count(*) into n from public.relief_pool; if n <> 0 then raise exception 'FAIL la trabajadora lee el banco'; end if;
  select count(*) into n from public.open_shift_events; if n <> 0 then raise exception 'FAIL la trabajadora lee eventos'; end if;
  begin perform public.relief_pool_admin_set(ids.company_a, 'e1', false, 'x'); raise exception 'FAIL trabajadora como admin';
  exception when sqlstate '42501' then null; end;
  reset role;
  perform pg_temp.as_user(ids.admin_b);
  select count(*) into n from public.relief_pool where company_id = ids.company_a; if n <> 0 then raise exception 'FAIL otra empresa lee'; end if;
  begin perform public.relief_pool_admin_set(ids.company_a, 'e1', false, 'x'); raise exception 'FAIL admin de otra empresa';
  exception when sqlstate '42501' then null; end;
  reset role;
  perform pg_temp.as_user(ids.admin_a);
  select count(*) into n from public.open_shift_events where company_id = ids.company_a; if n < 5 then raise exception 'FAIL admin eventos: %', n; end if;
  row := public.relief_pool_admin_set(ids.company_a, 'e1', false, 'Por ahora no');
  if row.active or row.admin_note <> 'Por ahora no' or row.days = '{}'::jsonb then raise exception 'FAIL sacar del banco: %', row; end if;
  reset role;
  perform pg_temp.as_user(ids.ana);
  if (public.worker_relief_get()->>'inPool')::boolean or public.worker_relief_get()->>'adminNote' <> 'Por ahora no' then raise exception 'FAIL ve que la sacaron'; end if;
  reset role;
  raise notice 'PASS banco: solo la administración lo lee y puede sacar a alguien';
end $$;

rollback;
