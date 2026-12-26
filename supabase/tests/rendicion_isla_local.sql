-- Prueba de 20270127120000_rendicion_isla.sql (rendición de isla desde el portal).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/rendicion_isla_local.sql

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000f901'::uuid as company_a,
  '00000000-0000-0000-0000-00000000f902'::uuid as company_b,
  '00000000-0000-0000-0000-0000000009a1'::uuid as admin_a,
  '00000000-0000-0000-0000-0000000009a2'::uuid as admin_b,
  '00000000-0000-0000-0000-0000000009b1'::uuid as ana,
  '00000000-0000-0000-0000-0000000009c1'::uuid as bea,
  '00000000-0000-0000-0000-00000000aaa1'::uuid as req1,
  to_char((now() at time zone 'America/Santiago')::date, 'YYYY-MM-DD') as d_today,
  to_char((now() at time zone 'America/Santiago')::date - 10, 'YYYY-MM-DD') as d_old;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid' from ids, lateral unnest(array[admin_a, admin_b, ana, bea]) u;
insert into public.profiles (id, display_name, active)
select admin_a, 'Admin Isla', true from ids union all select admin_b, 'Admin Otra', true from ids
on conflict (id) do update set display_name = excluded.display_name, active = true;
insert into public.companies (id, name) select company_a, 'Empresa Isla' from ids union all select company_b, 'Empresa Otra' from ids;
insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a, 'ADMIN', null, true from ids union all
select company_b, admin_b, 'ADMIN', null, true from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select ana, company_a, 'e1', 'ana@example.invalid', 'Ana Demo' from ids union all
select bea, company_a, 'e2', 'bea@example.invalid', 'Bea Demo' from ids;
insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'main', jsonb_build_object('employees', jsonb_build_array(
  jsonb_build_object('id', 'e1', 'name', 'Ana Demo', 'area', 'Isla'),
  jsonb_build_object('id', 'e2', 'name', 'Bea Demo', 'area', 'Tienda'))), now() from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;

-- 1. Info: área y carpeta de fotos propia.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  r := public.worker_island_info();
  if r->>'area' <> 'ISLA' or r->>'prefix' <> ids.company_a::text || '/' || ids.ana::text or jsonb_array_length(r->'recent') <> 0 then
    raise exception 'FAIL info: %', r;
  end if;
  reset role;
  perform pg_temp.as_user(ids.bea);
  if public.worker_island_info()->>'area' <> 'TIENDA' then raise exception 'FAIL área de tienda'; end if;
  reset role;
  raise notice 'PASS isla: info con área y carpeta';
end $$;

-- 2. Enviar: el servidor recalcula los totales y la diferencia; reintento sin duplicar.
do $$
declare ids record; r jsonb; r2 jsonb; row public.island_rendiciones; pre text;
begin
  select * into ids from pg_temp.ids;
  pre := ids.company_a::text || '/' || ids.ana::text || '/' || ids.d_today || '/';
  perform pg_temp.as_user(ids.ana);
  r := public.worker_island_submit(ids.req1, jsonb_build_object(
    'shift_date', ids.d_today, 'shift_code', 'B', 'rendible', '1044100', 'rendible_photo', pre || 'p1.jpg',
    'envelope_number', '0418',
    'brinks', jsonb_build_array(
      jsonb_build_object('voucher', '884120', 'amount', '300000', 'time', '17:10', 'photo', pre || 'b1.jpg'),
      jsonb_build_object('voucher', '884163', 'amount', 700000, 'time', '19:45')),
    'envelope', jsonb_build_object('20000', '1', '10000', 2, '1000', '2', '100', '4', '50', '4', '500', '0'),
    'novedades', jsonb_build_array(
      jsonb_build_object('type', 'fuga', 'plate', 'xy·zw·34', 'amount', '15000', 'pump', '3', 'time', '18:42'),
      jsonb_build_object('type', 'surtidor', 'pump', '4 · Diésel', 'text', 'Despacha lento')),
    'note', 'Queda poco sencillo'));
  if (r->>'difference')::integer <> -1500 or r->>'already' <> 'false' then raise exception 'FAIL diferencia: %', r; end if;
  r2 := public.worker_island_submit(ids.req1, '{}'::jsonb);
  if r2->>'id' <> r->>'id' or r2->>'already' <> 'true' then raise exception 'FAIL reintento: %', r2; end if;
  reset role;
  select * into row from public.island_rendiciones where id = (r->>'id')::uuid;
  if row.brinks_total <> 1000000 or row.envelope_total <> 42600 or row.rendible <> 1044100 or row.envelope_number <> '0418'
     or row.employee_id <> 'e1' or row.shift_code <> 'B' or row.data->'envelope' ? '500'
     or jsonb_array_length(row.data->'novedades') <> 2 or row.data->'novedades'->0->>'plate' <> 'XY·ZW·34' then
    raise exception 'FAIL fila guardada: %', to_jsonb(row);
  end if;
  raise notice 'PASS isla: totales y diferencia calculados en el servidor';
end $$;

-- 3. Validaciones: mismo turno dos veces, fecha vieja, foto de otra carpeta, billete raro, monto sin número.
do $$
declare ids record; pre text;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  begin
    perform public.worker_island_submit(gen_random_uuid(), jsonb_build_object('shift_date', ids.d_today, 'shift_code', 'B', 'rendible', '1000'));
    raise exception 'FAIL dejó enviar el mismo turno dos veces';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.worker_island_submit(gen_random_uuid(), jsonb_build_object('shift_date', ids.d_old, 'shift_code', 'A', 'rendible', '1000'));
    raise exception 'FAIL aceptó una fecha vieja';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.worker_island_submit(gen_random_uuid(), jsonb_build_object('shift_date', ids.d_today, 'shift_code', 'A', 'rendible', '1000',
      'rendible_photo', ids.company_a::text || '/' || ids.bea::text || '/x.jpg'));
    raise exception 'FAIL aceptó una foto de otra persona';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.worker_island_submit(gen_random_uuid(), jsonb_build_object('shift_date', ids.d_today, 'shift_code', 'A', 'rendible', '1000',
      'envelope', jsonb_build_object('3000', '1')));
    raise exception 'FAIL aceptó un billete de $3.000';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.worker_island_submit(gen_random_uuid(), jsonb_build_object('shift_date', ids.d_today, 'shift_code', 'A', 'rendible', 'mil'));
    raise exception 'FAIL aceptó un rendible sin número';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.worker_island_submit(gen_random_uuid(), jsonb_build_object('shift_date', ids.d_today, 'shift_code', 'A', 'rendible', '1000',
      'novedades', jsonb_build_array(jsonb_build_object('type', 'robo'))));
    raise exception 'FAIL aceptó un tipo de novedad raro';
  exception when invalid_parameter_value then null; end;
  reset role;
  raise notice 'PASS isla: validaciones del envío';
end $$;

-- 4. Quién ve qué: la administración de la empresa sí, otra empresa no, la trabajadora no lee la tabla.
do $$
declare ids record; n integer;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  select count(*) into n from public.island_rendiciones;
  if n <> 1 then raise exception 'FAIL admin debería ver 1, ve %', n; end if;
  reset role;
  perform pg_temp.as_user(ids.admin_b);
  select count(*) into n from public.island_rendiciones;
  if n <> 0 then raise exception 'FAIL otra empresa ve %', n; end if;
  reset role;
  perform pg_temp.as_user(ids.ana);
  select count(*) into n from public.island_rendiciones;
  if n <> 0 then raise exception 'FAIL la trabajadora lee la tabla directo'; end if;
  if jsonb_array_length(public.worker_island_info()->'recent') <> 1 then raise exception 'FAIL mis rendiciones'; end if;
  reset role;
  perform pg_temp.as_user(ids.bea);
  if jsonb_array_length(public.worker_island_info()->'recent') <> 0 then raise exception 'FAIL Bea ve la rendición de Ana'; end if;
  reset role;
  raise notice 'PASS isla: cada uno ve lo suyo';
end $$;

-- 5. Fotos: la trabajadora solo en su carpeta; la administración lee todo y no sube a carpetas de trabajadoras.
do $$
declare ids record; pa text; pb text;
begin
  select * into ids from pg_temp.ids;
  pa := ids.company_a::text || '/' || ids.ana::text || '/' || ids.d_today || '/f.jpg';
  pb := ids.company_a::text || '/' || ids.bea::text || '/' || ids.d_today || '/f.jpg';
  perform pg_temp.as_user(ids.ana);
  if not public.sc_island_photo_ok(pa, true) then raise exception 'FAIL Ana no puede subir a su carpeta'; end if;
  if public.sc_island_photo_ok(pb, true) or public.sc_island_photo_ok(pb, false) then raise exception 'FAIL Ana toca la carpeta de Bea'; end if;
  if public.sc_island_photo_ok('otra/' || pa, true) then raise exception 'FAIL ruta sin empresa'; end if;
  reset role;
  perform pg_temp.as_user(ids.admin_a);
  if not public.sc_island_photo_ok(pa, false) then raise exception 'FAIL admin no ve la foto'; end if;
  if public.sc_island_photo_ok(pa, true) then raise exception 'FAIL admin sube a la carpeta de Ana'; end if;
  reset role;
  perform pg_temp.as_user(ids.admin_b);
  if public.sc_island_photo_ok(pa, false) then raise exception 'FAIL otra empresa ve la foto'; end if;
  reset role;
  raise notice 'PASS isla: fotos por carpeta';
end $$;

-- 6. Revisión: solo la administración de la empresa; guarda faltante, incidencias y nota.
do $$
declare ids record; r jsonb; v_id uuid;
begin
  select * into ids from pg_temp.ids;
  select id into v_id from public.island_rendiciones limit 1;
  perform pg_temp.as_user(ids.ana);
  begin
    perform public.island_rendicion_review(ids.company_a, v_id, '{"reviewed":true}'::jsonb, 'Ana');
    raise exception 'FAIL la trabajadora revisó';
  exception when insufficient_privilege then null; end;
  reset role;
  perform pg_temp.as_user(ids.admin_b);
  begin
    perform public.island_rendicion_review(ids.company_b, v_id, '{"reviewed":true}'::jsonb, 'Otra');
    raise exception 'FAIL otra empresa revisó';
  exception when invalid_parameter_value then null; end;
  reset role;
  perform pg_temp.as_user(ids.admin_a);
  r := public.island_rendicion_review(ids.company_a, v_id, '{"shortage_id":"sh-1","incidents":{"1":"inc-9"}}'::jsonb, 'Admin Isla');
  if r->'links'->>'shortage_id' <> 'sh-1' or r->'links'->'incidents'->>'1' <> 'inc-9' or r->>'reviewed_at' is not null then raise exception 'FAIL enlaces: %', r; end if;
  r := public.island_rendicion_review(ids.company_a, v_id, '{"reviewed":true,"note":"Conversado"}'::jsonb, 'Admin Isla');
  if r->>'reviewed_at' is null or r->>'review_note' <> 'Conversado' or r->'links'->>'shortage_id' <> 'sh-1' then raise exception 'FAIL revisada: %', r; end if;
  r := public.island_rendicion_review(ids.company_a, v_id, '{"reviewed":false}'::jsonb, 'Admin Isla');
  if r->>'reviewed_at' is not null then raise exception 'FAIL volver a pendiente: %', r; end if;
  reset role;
  raise notice 'PASS isla: revisión de la administración';
end $$;

rollback;
