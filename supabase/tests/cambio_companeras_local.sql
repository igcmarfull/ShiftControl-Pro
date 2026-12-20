-- Prueba de 20261226120000_cambio_entre_companeras.sql (cambio de turno entre compañeras).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/cambio_companeras_local.sql

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000d501'::uuid as company_a,
  '00000000-0000-0000-0000-0000000005a1'::uuid as ana,
  '00000000-0000-0000-0000-0000000005b1'::uuid as bea,
  '00000000-0000-0000-0000-0000000005c1'::uuid as cata,
  to_char((now() at time zone 'America/Santiago')::date + 3, 'YYYY-MM-DD') as d1,
  to_char((now() at time zone 'America/Santiago')::date + 4, 'YYYY-MM-DD') as d2;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid' from ids, lateral unnest(array[ana, bea, cata]) u;
insert into public.companies (id, name) select company_a, 'Empresa Cambios' from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select ana, company_a, 'e1', 'ana@example.invalid', 'Ana Demo' from ids union all
select bea, company_a, 'e2', 'bea@example.invalid', 'Bea Demo' from ids union all
select cata, company_a, 'e3', 'cata@example.invalid', 'Cata Demo' from ids;
insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'main', jsonb_build_object(
  'settings', '{}'::jsonb,
  'employees', jsonb_build_array(
    jsonb_build_object('id', 'e1', 'name', 'Ana Demo', 'area', 'Isla'),
    jsonb_build_object('id', 'e2', 'name', 'Bea Demo', 'area', 'Isla'),
    jsonb_build_object('id', 'e3', 'name', 'Cata Demo', 'area', 'Tienda')),
  'plans', jsonb_build_array(
    jsonb_build_object('id', 'p1', 'employeeId', 'e1', 'date', d1, 'code', 'A'),
    jsonb_build_object('id', 'p2', 'employeeId', 'e2', 'date', d1, 'code', 'C'),
    jsonb_build_object('id', 'p3', 'employeeId', 'e1', 'date', d2, 'code', 'B'),
    jsonb_build_object('id', 'p4', 'employeeId', 'e2', 'date', d2, 'code', 'D')),
  'requests', '[]'::jsonb
), now() from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;
create function pg_temp.req(p_id text) returns jsonb language sql as $$
  select r from public.app_state s, jsonb_array_elements(s.data->'requests') r, pg_temp.ids i
  where s.company_id = i.company_a and s.key = 'main' and r->>'id' = p_id;
$$;

-- 1. Pedir un cambio con una compañera de la misma área: queda esperando su respuesta.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  r := public.worker_portal_request('main', jsonb_build_object('type', 'Cambio de turno', 'from', ids.d1, 'swapWithId', 'e2', 'note', '¿Me cambias?'));
  reset role;
  if r->>'peerStatus' <> 'esperando' or r->>'swapDate' <> ids.d1 then raise exception 'FAIL respuesta: %', r; end if;
  if pg_temp.req(r->>'id')->>'peerStatus' <> 'esperando' then raise exception 'FAIL no quedó guardado: %', pg_temp.req(r->>'id'); end if;
  create temp table req1 as select r->>'id' as id;
  grant select on req1 to authenticated;
  -- otra área y repetido: no
  perform pg_temp.as_user(ids.ana);
  begin
    perform public.worker_portal_request('main', jsonb_build_object('type', 'Cambio de turno', 'from', ids.d1, 'swapWithId', 'e3'));
    raise exception 'FAIL permitió cambiar con otra área';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.worker_portal_request('main', jsonb_build_object('type', 'Cambio de turno', 'from', ids.d1, 'swapWithId', 'e2'));
    raise exception 'FAIL permitió repetir el mismo pedido';
  exception when invalid_parameter_value then null; end;
  -- vacaciones siguen como antes, sin peerStatus
  r := public.worker_portal_request('main', jsonb_build_object('type', 'Vacaciones', 'from', ids.d2, 'to', ids.d2));
  reset role;
  if r ? 'peerStatus' then raise exception 'FAIL vacaciones con peerStatus: %', r; end if;
  raise notice 'PASS pedir cambio: queda esperando a la compañera; misma área; sin repetir';
end $$;

-- 2. La compañera ve el ofrecimiento con los dos turnos; nadie más puede responder.
do $$
declare ids record; d jsonb; o jsonb; v_id text;
begin
  select * into ids from pg_temp.ids;
  select id into v_id from pg_temp.req1;
  perform pg_temp.as_user(ids.bea);
  d := public.worker_portal_data('main');
  reset role;
  if jsonb_array_length(d->'offers') <> 1 then raise exception 'FAIL ofrecimientos: %', d->'offers'; end if;
  o := d->'offers'->0;
  if o->>'from' <> 'Ana Demo' or o->>'theirCode' <> 'A' or o->>'myCode' <> 'C' or o->>'date' <> ids.d1 then
    raise exception 'FAIL datos del ofrecimiento: %', o;
  end if;
  if not (d ? 'plans' and d ? 'teammates') then raise exception 'FAIL se perdieron datos del portal'; end if;
  perform pg_temp.as_user(ids.cata);
  if jsonb_array_length(public.worker_portal_data('main')->'offers') <> 0 then raise exception 'FAIL otra persona ve el ofrecimiento'; end if;
  begin
    perform public.worker_portal_swap_answer('main', v_id, true);
    raise exception 'FAIL respondió alguien que no es la compañera';
  exception when insufficient_privilege then null; end;
  reset role;
  perform pg_temp.as_user(ids.ana);
  begin
    perform public.worker_portal_swap_answer('main', v_id, true);
    raise exception 'FAIL quien pidió se respondió sola';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS ofrecimiento: la compañera ve ambos turnos; solo ella responde';
end $$;

-- 3. Acepta: sigue pendiente para la jefatura y quien pidió ve «aceptado».
do $$
declare ids record; r jsonb; v_id text;
begin
  select * into ids from pg_temp.ids;
  select id into v_id from pg_temp.req1;
  perform pg_temp.as_user(ids.bea);
  r := public.worker_portal_swap_answer('main', v_id, true);
  reset role;
  if pg_temp.req(v_id)->>'peerStatus' <> 'aceptado' or pg_temp.req(v_id)->>'status' <> 'pendiente' then
    raise exception 'FAIL aceptar: %', pg_temp.req(v_id);
  end if;
  perform pg_temp.as_user(ids.ana);
  if public.worker_portal_data('main')->'swapStatus'->v_id->>'peerStatus' <> 'aceptado' then
    raise exception 'FAIL quien pidió no ve la respuesta';
  end if;
  reset role;
  perform pg_temp.as_user(ids.bea);
  begin
    perform public.worker_portal_swap_answer('main', v_id, false);
    raise exception 'FAIL se pudo responder dos veces';
  exception when invalid_parameter_value then null; end;
  reset role;
  raise notice 'PASS aceptar: queda para la jefatura y quien pidió lo ve';
end $$;

-- 4. No acepta: la solicitud queda rechazada con el motivo.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  r := public.worker_portal_request('main', jsonb_build_object('type', 'Cambio de turno', 'from', ids.d2, 'swapWithId', 'e2'));
  reset role;
  perform pg_temp.as_user(ids.bea);
  perform public.worker_portal_swap_answer('main', r->>'id', false);
  reset role;
  r := pg_temp.req(r->>'id');
  if r->>'status' <> 'rechazada' or r->>'peerStatus' <> 'rechazado' or r->>'decisionNote' <> 'Bea Demo no aceptó el cambio.' then
    raise exception 'FAIL rechazar: %', r;
  end if;
  raise notice 'PASS no aceptar: la solicitud queda rechazada con el motivo';
end $$;

rollback;
