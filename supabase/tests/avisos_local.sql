-- Prueba de 20261225120000_push_avisos.sql (avisos al celular).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/avisos_local.sql

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000c401'::uuid as company_a,
  '00000000-0000-0000-0000-00000000c402'::uuid as company_b,
  '00000000-0000-0000-0000-0000000004a1'::uuid as admin_a,
  '00000000-0000-0000-0000-0000000004c1'::uuid as chief_a,
  '00000000-0000-0000-0000-0000000004d1'::uuid as worker_a,
  '00000000-0000-0000-0000-0000000004e1'::uuid as stranger;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid'
from ids, lateral unnest(array[admin_a, chief_a, worker_a, stranger]) u;
insert into public.profiles (id, display_name, active)
select admin_a, 'Admin Avisos', true from ids union all
select chief_a, 'Jefa Avisos', true from ids union all
select stranger, 'Sin Empresa', true from ids
on conflict (id) do update set display_name = excluded.display_name, active = true;
insert into public.companies (id, name)
select company_a, 'Empresa Avisos' from ids union all
select company_b, 'Empresa Otra' from ids;
insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a, 'ADMIN', null, true from ids union all
select company_a, chief_a, 'CHIEF', 'TIENDA', true from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select worker_a, company_a, 'e1', 'worker@example.invalid', 'Ana Demo' from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;
create function pg_temp.key(p_n int) returns text language sql as $$
  select 'B' || repeat(chr(65 + p_n % 26), 86);
$$;

-- 1. Admin, jefa y trabajadora del portal se suscriben; el mismo equipo no se duplica.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  r := public.push_subscribe(ids.company_a, 'https://push.example/a1', pg_temp.key(1), 'AAAAAAAAAAAAAAAAAAAAAA', 'Chrome');
  if (r->>'devices')::int <> 1 then raise exception 'FAIL admin: %', r; end if;
  r := public.push_subscribe(ids.company_a, 'https://push.example/a1', pg_temp.key(2), 'BBBBBBBBBBBBBBBBBBBBBB', 'Chrome');
  if (r->>'devices')::int <> 1 then raise exception 'FAIL el mismo equipo se duplicó: %', r; end if;
  reset role;
  perform pg_temp.as_user(ids.chief_a);
  perform public.push_subscribe(ids.company_a, 'https://push.example/c1', pg_temp.key(3), 'CCCCCCCCCCCCCCCCCCCCCC');
  reset role;
  perform pg_temp.as_user(ids.worker_a);
  perform public.push_subscribe(ids.company_a, 'https://push.example/w1', pg_temp.key(4), 'DDDDDDDDDDDDDDDDDDDDDD');
  reset role;
  if (select count(*) from public.push_subscriptions s where s.company_id = ids.company_a) <> 3 then
    raise exception 'FAIL suscripciones: %', (select count(*) from public.push_subscriptions);
  end if;
  if (select p256dh from public.push_subscriptions where endpoint = 'https://push.example/a1') <> pg_temp.key(2) then
    raise exception 'FAIL no actualizó las claves del equipo';
  end if;
  raise notice 'PASS suscripción: administración, jefa y portal; un registro por equipo';
end $$;

-- 2. Permisos: alguien sin empresa, otra empresa, datos malos, lectura directa.
do $$
declare ids record; ok boolean;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.stranger);
  begin
    perform public.push_subscribe(ids.company_a, 'https://push.example/x', pg_temp.key(5), 'EEEEEEEEEEEEEEEEEEEEEE');
    raise exception 'FAIL alguien sin empresa se suscribió';
  exception when insufficient_privilege then null; end;
  reset role;
  perform pg_temp.as_user(ids.worker_a);
  begin
    perform public.push_subscribe(ids.company_b, 'https://push.example/x', pg_temp.key(5), 'EEEEEEEEEEEEEEEEEEEEEE');
    raise exception 'FAIL la trabajadora se suscribió en otra empresa';
  exception when insufficient_privilege then null; end;
  begin
    perform public.push_subscribe(ids.company_a, 'http://push.example/x', pg_temp.key(5), 'EEEEEEEEEEEEEEEEEEEEEE');
    raise exception 'FAIL aceptó una dirección sin https';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.push_subscribe(ids.company_a, 'https://push.example/x', 'corta', 'EEEEEEEEEEEEEEEEEEEEEE');
    raise exception 'FAIL aceptó una clave mal formada';
  exception when invalid_parameter_value then null; end;
  begin
    perform count(*) from public.push_subscriptions;
    raise exception 'FAIL la tabla se puede leer directo';
  exception when insufficient_privilege then null; end;
  begin
    perform public.push_devices(ids.company_a);
    raise exception 'FAIL la trabajadora ve los equipos';
  exception when insufficient_privilege then null; end;
  -- solo puede quitar su propio equipo
  ok := public.push_unsubscribe('https://push.example/a1');
  if ok then raise exception 'FAIL quitó el equipo de otra persona'; end if;
  reset role;
  perform pg_temp.as_user(ids.chief_a);
  begin
    perform public.push_devices(ids.company_a);
    raise exception 'FAIL la jefa ve los equipos';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS permisos: solo miembros o cuentas del portal; tabla cerrada';
end $$;

-- 3. El administrador ve quién tiene avisos; cada uno quita su equipo.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  r := public.push_devices(ids.company_a);
  reset role;
  if jsonb_array_length(r) <> 3 then raise exception 'FAIL push_devices: %', r; end if;
  if not exists (select 1 from jsonb_array_elements(r) x where x->>'label' = 'Ana Demo' and x->>'kind' = 'Portal') then
    raise exception 'FAIL falta la trabajadora: %', r;
  end if;
  if not exists (select 1 from jsonb_array_elements(r) x where x->>'label' = 'Jefa Avisos' and x->>'kind' = 'Jefatura') then
    raise exception 'FAIL falta la jefa: %', r;
  end if;
  perform pg_temp.as_user(ids.worker_a);
  if not public.push_unsubscribe('https://push.example/w1') then raise exception 'FAIL no quitó su equipo'; end if;
  reset role;
  if exists (select 1 from public.push_subscriptions where endpoint = 'https://push.example/w1') then
    raise exception 'FAIL el equipo sigue';
  end if;
  raise notice 'PASS administrador ve quién tiene avisos; cada uno quita su equipo';
end $$;

-- 4. Máximo 10 equipos por persona.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.chief_a);
  for i in 1..12 loop
    r := public.push_subscribe(ids.company_a, 'https://push.example/c-' || i, pg_temp.key(i), 'FFFFFFFFFFFFFFFFFFFFFF');
  end loop;
  reset role;
  if (r->>'devices')::int <> 10 then raise exception 'FAIL tope de equipos: %', r; end if;
  raise notice 'PASS máximo 10 equipos por persona';
end $$;

rollback;
