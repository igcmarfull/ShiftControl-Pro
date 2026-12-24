-- Prueba de 20270108120000_anticipos_portal.sql (anticipos pedidos desde el portal).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/anticipos_portal_local.sql

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000e801'::uuid as company_a,
  '00000000-0000-0000-0000-0000000008a1'::uuid as admin_a,
  '00000000-0000-0000-0000-0000000008b1'::uuid as ana,
  '00000000-0000-0000-0000-0000000008c1'::uuid as bea,
  to_char((now() at time zone 'America/Santiago')::date, 'YYYY-MM') as ym,
  extract(day from (now() at time zone 'America/Santiago')::date)::integer as dd,
  extract(day from (date_trunc('month', (now() at time zone 'America/Santiago')::date) + interval '1 month - 1 day'))::integer as days;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid' from ids, lateral unnest(array[admin_a, ana, bea]) u;
insert into public.profiles (id, display_name, active) select admin_a, 'Admin Anticipos', true from ids
on conflict (id) do update set display_name = excluded.display_name, active = true;
insert into public.companies (id, name) select company_a, 'Empresa Anticipos' from ids;
insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a, 'ADMIN', null, true from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select ana, company_a, 'e1', 'ana@example.invalid', 'Ana Demo' from ids union all
select bea, company_a, 'e2', 'bea@example.invalid', 'Bea Demo' from ids;
insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'main', jsonb_build_object(
  'employees', jsonb_build_array(jsonb_build_object('id', 'e1', 'name', 'Ana Demo'), jsonb_build_object('id', 'e2', 'name', 'Bea Demo')),
  'advances', jsonb_build_array(jsonb_build_object('id', 'ad1', 'employeeId', 'e2', 'type', 'anticipo', 'amount', 10000, 'startMonth', ym))
), now() from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;
create function pg_temp.rules(p jsonb) returns void language sql as $$
  update public.app_state set data = jsonb_set(data, '{advanceRules}', p) where key = 'main' and company_id = (select company_a from pg_temp.ids);
$$;

-- 1. Sin reglas activadas no se puede pedir.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  r := public.worker_advance_info('main');
  if r->>'enabled' <> 'false' then raise exception 'FAIL debería venir desactivado: %', r; end if;
  begin
    perform public.worker_advance_request('main', gen_random_uuid(), 20000, null);
    raise exception 'FAIL permitió pedir sin reglas';
  exception when invalid_parameter_value then null; end;
  reset role;
  raise notice 'PASS anticipos: desactivados por defecto';
end $$;

-- 2. Tope fijo de $100.000, uno al mes.
select pg_temp.rules('{"enabled":true,"maxAmount":100000,"pct":50,"dayFrom":1,"dayTo":31,"perMonth":1,"salaries":{"e2":400000}}'::jsonb);
do $$
declare ids record; r jsonb; req jsonb; rid uuid := gen_random_uuid();
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  r := public.worker_advance_info('main');
  if (r->>'available')::numeric <> 100000 or r->>'open' <> 'true' then raise exception 'FAIL tope de Ana: %', r; end if;
  begin
    perform public.worker_advance_request('main', gen_random_uuid(), 150000, null);
    raise exception 'FAIL permitió pasar el tope';
  exception when invalid_parameter_value then
    if sqlerrm not like 'Hoy puedes pedir hasta $100.000%' then raise exception 'FAIL mensaje del tope: %', sqlerrm; end if;
  end;
  req := public.worker_advance_request('main', rid, 60000, 'Para el colegio');
  if req->>'status' <> 'pendiente' then raise exception 'FAIL pedido: %', req; end if;
  -- El mismo identificador no crea otro.
  req := public.worker_advance_request('main', rid, 60000, 'Para el colegio');
  r := public.worker_advance_info('main');
  if jsonb_array_length(r->'requests') <> 1 or (r->>'available')::numeric <> 40000 then raise exception 'FAIL después de pedir: %', r; end if;
  begin
    perform public.worker_advance_request('main', gen_random_uuid(), 10000, null);
    raise exception 'FAIL permitió un segundo anticipo en el mes';
  exception when invalid_parameter_value then
    if sqlerrm <> 'Ya pediste tu anticipo de este mes.' then raise exception 'FAIL mensaje: %', sqlerrm; end if;
  end;
  reset role;
  raise notice 'PASS anticipos: tope fijo, uno al mes y sin duplicar';
end $$;

-- 3. Con sueldo: proporcional a los días del mes, menos lo ya entregado.
do $$
declare ids record; r jsonb; expected numeric;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.bea);
  r := public.worker_advance_info('main');
  expected := greatest(0, floor((least(100000, floor(400000 * 0.5 * ids.dd / ids.days)) - 10000) / 1000) * 1000);
  if (r->>'available')::numeric <> expected or r->>'by_salary' <> 'true' then raise exception 'FAIL tope con sueldo (esperado %): %', expected, r; end if;
  if (r->>'count')::integer <> 1 then raise exception 'FAIL debería contar el anticipo ya entregado: %', r; end if;
  -- Ese anticipo ya cuenta como el del mes.
  begin
    perform public.worker_advance_request('main', gen_random_uuid(), 1000, null);
    raise exception 'FAIL permitió pedir con el anticipo del mes ya entregado';
  exception when invalid_parameter_value then null; end;
  reset role;
  raise notice 'PASS anticipos: tope según sueldo y días del mes';
end $$;

-- 4. Fuera de los días permitidos.
do $$
declare ids record; d1 integer; d2 integer;
begin
  select * into ids from pg_temp.ids;
  if ids.dd <= 15 then d1 := 20; d2 := 31; else d1 := 1; d2 := 10; end if;
  perform pg_temp.rules(jsonb_build_object('enabled', true, 'maxAmount', 100000, 'dayFrom', d1, 'dayTo', d2, 'perMonth', 2));
  perform pg_temp.as_user(ids.ana);
  begin
    perform public.worker_advance_request('main', gen_random_uuid(), 5000, null);
    raise exception 'FAIL permitió pedir fuera de los días';
  exception when invalid_parameter_value then
    if sqlerrm not like 'Los anticipos se piden del % al % de cada mes.' then raise exception 'FAIL mensaje de días: %', sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.rules(jsonb_build_object('enabled', true, 'maxAmount', 100000, 'dayFrom', 1, 'dayTo', 31, 'perMonth', 1));
  raise notice 'PASS anticipos: solo en los días permitidos';
end $$;

-- 5. La administración ve los pedidos, aprueba con otro monto; la trabajadora no puede anular uno revisado.
do $$
declare ids record; id1 uuid; r jsonb; n integer;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  select count(*) into n from public.advance_requests;
  reset role;
  if n <> 0 then raise exception 'FAIL la trabajadora puede leer la tabla directo: %', n; end if;
  perform pg_temp.as_user(ids.admin_a);
  select id into id1 from public.advance_requests where employee_id = 'e1' and status = 'pendiente';
  if id1 is null then raise exception 'FAIL la administración no ve el pedido'; end if;
  r := public.advance_request_decide(ids.company_a, id1, 'aprobado', 'Se entrega el viernes', 'ad-portal-1', 50000, 'Admin Anticipos');
  if r->>'status' <> 'aprobado' or (r->>'amount')::integer <> 50000 then raise exception 'FAIL aprobación: %', r; end if;
  begin
    perform public.advance_request_decide(ids.company_a, id1, 'rechazado', null, null, null, 'Admin');
    raise exception 'FAIL permitió decidir dos veces';
  exception when invalid_parameter_value then null; end;
  reset role;
  perform pg_temp.as_user(ids.ana);
  begin
    perform public.worker_advance_cancel(id1);
    raise exception 'FAIL permitió anular uno aprobado';
  exception when invalid_parameter_value then null; end;
  r := public.worker_advance_info('main');
  if r->'requests'->0->>'status' <> 'aprobado' or r->'requests'->0->>'decision_note' <> 'Se entrega el viernes' then raise exception 'FAIL la trabajadora no ve la respuesta: %', r; end if;
  reset role;
  perform pg_temp.as_user(ids.bea);
  begin
    perform public.advance_request_decide(ids.company_a, id1, 'aprobado', null, null, null, 'Bea');
    raise exception 'FAIL una trabajadora pudo decidir';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS anticipos: la administración decide y la trabajadora ve la respuesta';
end $$;

-- 6. Anular un pedido pendiente libera el cupo.
do $$
declare ids record; r jsonb; req jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.rules(jsonb_build_object('enabled', true, 'maxAmount', 100000, 'dayFrom', 1, 'dayTo', 31, 'perMonth', 3));
  perform pg_temp.as_user(ids.bea);
  req := public.worker_advance_request('main', gen_random_uuid(), 1000, null);
  perform public.worker_advance_cancel((req->>'id')::uuid);
  r := public.worker_advance_info('main');
  if (r->>'count')::integer <> 1 or (r->>'pending')::numeric <> 0 then raise exception 'FAIL anular no liberó el cupo: %', r; end if;
  reset role;
  if has_function_privilege('anon', 'public.worker_advance_request(text, uuid, integer, text)', 'execute') then
    raise exception 'FAIL anon puede pedir anticipos'; end if;
  if has_function_privilege('authenticated', 'public.sc_advance_limit(uuid, text, text)', 'execute') then
    raise exception 'FAIL sc_advance_limit expuesta'; end if;
  raise notice 'PASS anticipos: anular y permisos';
end $$;

rollback;
