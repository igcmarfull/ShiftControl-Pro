-- Prueba de 20261227120000_edicion_en_vivo.sql (canal privado de Realtime por empresa).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas y la capa
-- supabase/tests/compat_supabase_local.sql (que simula realtime.messages y realtime.topic()).
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000c501'::uuid as company_a,
  '00000000-0000-0000-0000-00000000c502'::uuid as company_b,
  '00000000-0000-0000-0000-0000000005a1'::uuid as admin_a,
  '00000000-0000-0000-0000-0000000005c1'::uuid as chief_a,
  '00000000-0000-0000-0000-0000000005d1'::uuid as worker_a,
  '00000000-0000-0000-0000-0000000005e1'::uuid as off_a;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid'
from ids, lateral unnest(array[admin_a, chief_a, worker_a, off_a]) u;
insert into public.companies (id, name)
select company_a, 'Empresa Vivo' from ids union all
select company_b, 'Empresa Otra' from ids;
insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a, 'ADMIN', null, true from ids union all
select company_a, chief_a, 'CHIEF', 'TIENDA', true from ids union all
select company_a, off_a, 'CHIEF', null, false from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select worker_a, company_a, 'e1', 'worker@example.invalid', 'Ana Demo' from ids;
insert into realtime.messages (topic, extension, event, payload)
select 'sc-live:' || company_a, 'broadcast', 'saved', '{"by":"x"}'::jsonb from ids union all
select 'sc-live:' || company_b, 'broadcast', 'saved', '{"by":"y"}'::jsonb from ids;

create function pg_temp.as_user(p_user uuid, p_topic text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('realtime.topic', p_topic, true);
  set local role authenticated;
end $$;

-- 1. Administración y jefa activa leen y envían en el canal de su empresa.
do $$
declare ids record; n int;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a, 'sc-live:' || ids.company_a);
  select count(*) into n from realtime.messages;
  if n <> 1 then raise exception 'FAIL la administración ve % mensajes (esperado 1)', n; end if;
  insert into realtime.messages (topic, extension, event, payload) values ('sc-live:' || ids.company_a, 'broadcast', 'saved', '{}');
  reset role;
  perform pg_temp.as_user(ids.chief_a, 'sc-live:' || ids.company_a);
  insert into realtime.messages (topic, extension, event, payload) values ('sc-live:' || ids.company_a, 'presence', 'presence', '{}');
  reset role;
  raise notice 'PASS administración y jefa entran al canal de su empresa';
end $$;

-- 2. Otra empresa, jefa inactiva, portal de trabajadoras y temas inventados quedan fuera.
do $$
declare ids record; n int;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a, 'sc-live:' || ids.company_b);
  select count(*) into n from realtime.messages;
  if n <> 0 then raise exception 'FAIL ve el canal de otra empresa'; end if;
  begin
    insert into realtime.messages (topic, extension, event, payload) values ('sc-live:' || ids.company_b, 'broadcast', 'saved', '{}');
    raise exception 'FAIL envió al canal de otra empresa';
  exception when insufficient_privilege then null; end;
  reset role;
  perform pg_temp.as_user(ids.off_a, 'sc-live:' || ids.company_a);
  select count(*) into n from realtime.messages;
  if n <> 0 then raise exception 'FAIL una jefa inactiva ve el canal'; end if;
  reset role;
  perform pg_temp.as_user(ids.worker_a, 'sc-live:' || ids.company_a);
  select count(*) into n from realtime.messages;
  if n <> 0 then raise exception 'FAIL el portal de trabajadoras ve el canal'; end if;
  reset role;
  perform pg_temp.as_user(ids.admin_a, 'sc-live:no-es-uuid');
  select count(*) into n from realtime.messages;
  if n <> 0 then raise exception 'FAIL aceptó un tema mal formado'; end if;
  reset role;
  if public.sc_live_can_join(null) then raise exception 'FAIL tema nulo'; end if;
  raise notice 'PASS otra empresa, jefa inactiva, portal y temas raros quedan fuera';
end $$;

rollback;
