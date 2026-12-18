-- Prueba de 20261218120000_app_state_safe_text.sql (textos seguros en app_state).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Usa datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/texto_seguro_local.sql
--
-- Cada comprobación imprime "PASS ..."; la primera que falle detiene el script
-- con "FAIL ...". Al final imprime "TEXTO SEGURO: TODAS LAS PRUEBAS PASARON".

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000a001'::uuid as company_a,
  '00000000-0000-0000-0000-0000000000a1'::uuid as admin_a,
  '00000000-0000-0000-0000-0000000000c1'::uuid as chief_isla;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid' from ids, lateral unnest(array[admin_a, chief_isla]) u;
insert into public.profiles (id, display_name, active)
select id, 'Prueba ' || right(id::text, 2), true from auth.users
on conflict (id) do update set active = true;
insert into public.companies (id, name) select company_a, 'Empresa A' from ids;
insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a, 'ADMIN', null, true from ids union all
select company_a, chief_isla, 'CHIEF', 'ESTACION', true from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;

-- 1. La regla es la misma del cliente (sanitizeState en state-manager.js).
do $$
declare r jsonb;
begin
  r := public.sc_safe_text_json(jsonb_build_object(
    'a', '<img src=x onerror="alert(1)">',
    'b', 'O''Higgins & Cía',
    'c', 'Tom &amp; Jerry &#39;x&#39;',
    'd', jsonb_build_array('ok', '"x"', 5, true, null, jsonb_build_object('<k>', '<v>')),
    'e', 12.5, 'f', false, 'g', null, 'h', '{}'::jsonb, 'i', '[]'::jsonb));
  if r->>'a' <> '‹img src=x onerror=”alert(1)”›' then raise exception 'FAIL etiqueta: %', r->>'a'; end if;
  if r->>'b' <> 'O’Higgins & Cía' then raise exception 'FAIL apóstrofo o & suelto: %', r->>'b'; end if;
  if r->>'c' <> 'Tom ＆amp; Jerry ＆#39;x＆#39;' then raise exception 'FAIL entidades: %', r->>'c'; end if;
  if r->'d' <> jsonb_build_array('ok', '”x”', 5, true, null, jsonb_build_object('<k>', '‹v›')) then
    raise exception 'FAIL lista anidada (las claves no se tocan): %', r->'d'; end if;
  if r->'e' <> '12.5' or r->'f' <> 'false' or r->'g' <> 'null' or r->'h' <> '{}' or r->'i' <> '[]' then
    raise exception 'FAIL valores no textuales: %', r; end if;
  if public.sc_safe_text_json('{"x":["sin cambios", 1]}') <> '{"x":["sin cambios", 1]}' then
    raise exception 'FAIL texto seguro cambió'; end if;
  raise notice 'PASS regla igual al cliente: < > " '' y entidades; claves, números y & suelto intactos';
end $$;

-- 2. El administrador escribe directo: queda guardado limpio.
insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'main', jsonb_build_object(
  'settings', jsonb_build_object('company', 'Empresa A'),
  'employees', jsonb_build_array(
    jsonb_build_object('id', 'e-isla-1', 'name', 'Isla Uno', 'area', 'Isla'),
    jsonb_build_object('id', 'e-tienda-1', 'name', 'Tienda Uno', 'area', 'Tienda')),
  'plans', '[]'::jsonb, 'invoices', '[]'::jsonb, 'audit', '[]'::jsonb
), '2026-12-01T00:00:00Z' from ids;

do $$
declare ids record; d jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  update public.app_state
  set data = jsonb_set(data, '{employees,0,name}', '"<script>robar()</script>"')
  where company_id = ids.company_a and key = 'main';
  reset role;
  select data into d from public.app_state where company_id = ids.company_a and key = 'main';
  if d->'employees'->0->>'name' <> '‹script›robar()‹/script›' then
    raise exception 'FAIL escritura directa del administrador: %', d->'employees'->0->>'name'; end if;
  raise notice 'PASS administrador: lo que escribe directo queda limpio';
end $$;

-- 3. La jefa guarda por la función de su área, incluso sin la app: queda limpio.
do $$
declare ids record; r jsonb; v timestamptz; d jsonb; saved jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.chief_isla);
  r := public.get_area_app_state(ids.company_a, 'main');
  v := public.get_app_state_version(ids.company_a, 'main');
  saved := public.save_area_app_state(ids.company_a, 'main', v,
    jsonb_set(r->'data', '{employees,0,name}', '"<img src=x onerror=alert(1)>"'));
  reset role;
  select data into d from public.app_state where company_id = ids.company_a and key = 'main';
  if d->'employees'->0->>'name' <> '‹img src=x onerror=alert(1)›' then
    raise exception 'FAIL jefa por función: %', d->'employees'->0->>'name'; end if;
  if d->'employees'->1->>'name' <> 'Tienda Uno' then raise exception 'FAIL tocó otra área'; end if;
  raise notice 'PASS jefa: lo que guarda por save_area_app_state queda limpio y no toca otra área';
end $$;

-- 4. Factura rechazada de su área con un apóstrofo guardado antes de esta
--    migración. Sin la limpieza única, el texto limpio que envía la app se
--    toma como cambio y la factura vuelve a «pendiente de aprobación».
create function pg_temp.raw_invoice() returns void language plpgsql as $$
declare ids record;
begin
  select * into ids from pg_temp.ids;
  alter table public.app_state disable trigger app_state_safe_text;
  update public.app_state
  set data = jsonb_set(data, '{invoices}', jsonb_build_array(jsonb_build_object(
    'id', 'f-rech', 'area', 'ISLA', 'proveedor', 'Distribuidora O''Higgins',
    'aprobacion', 'rechazada', 'estado', 'rechazada', 'rechazadaPor', 'Admin', 'monto', 1000)))
  where company_id = ids.company_a and key = 'main';
  alter table public.app_state enable trigger app_state_safe_text;
end $$;

create function pg_temp.chief_saves_unchanged() returns text language plpgsql as $$
declare ids record; r jsonb; v timestamptz; saved jsonb; result text;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.chief_isla);
  r := public.get_area_app_state(ids.company_a, 'main');
  v := public.get_app_state_version(ids.company_a, 'main');
  reset role;
  -- La app ya limpia los textos al cargar (state-manager.js).
  r := public.sc_safe_text_json(r->'data');
  perform pg_temp.as_user(ids.chief_isla);
  saved := public.save_area_app_state(ids.company_a, 'main', v, r);
  reset role;
  select i->>'aprobacion' into result
  from public.app_state, jsonb_array_elements(data->'invoices') i
  where company_id = ids.company_a and key = 'main' and i->>'id' = 'f-rech';
  return result;
end $$;

do $$
declare estado text;
begin
  perform pg_temp.raw_invoice();
  estado := pg_temp.chief_saves_unchanged();
  if estado <> 'pendiente_aprobacion' then
    raise exception 'FAIL se esperaba reproducir el problema sin limpieza (quedó %)', estado; end if;
  raise notice 'PASS sin limpieza se reproduce el problema: la factura rechazada vuelve a pendiente';

  perform pg_temp.raw_invoice();
  -- Limpieza única, igual que en la migración.
  update public.app_state state
  set data = public.sc_safe_text_json(state.data), updated_at = now()
  where state.data is distinct from public.sc_safe_text_json(state.data);
  estado := pg_temp.chief_saves_unchanged();
  if estado <> 'rechazada' then
    raise exception 'FAIL con la limpieza la factura debía seguir rechazada (quedó %)', estado; end if;
  raise notice 'PASS con la limpieza: la jefa guarda y la factura sigue rechazada';
end $$;

-- 5. La limpieza única solo sube updated_at de las filas que cambia.
do $$
declare ids record; t_before timestamptz; t_after timestamptz; n int;
begin
  select * into ids from pg_temp.ids;
  update public.app_state set updated_at = '2026-12-01T00:00:00Z' where company_id = ids.company_a;
  update public.app_state state
  set data = public.sc_safe_text_json(state.data), updated_at = now()
  where state.data is distinct from public.sc_safe_text_json(state.data);
  get diagnostics n = row_count;
  select updated_at into t_after from public.app_state where company_id = ids.company_a and key = 'main';
  if n <> 0 or t_after <> '2026-12-01T00:00:00Z' then
    raise exception 'FAIL la limpieza tocó una fila ya limpia (% filas, %)', n, t_after; end if;
  raise notice 'PASS limpieza única: una fila ya limpia no cambia ni su updated_at';
end $$;

-- 6. Funciones internas sin acceso desde la API.
do $$
begin
  if has_function_privilege('authenticated', 'public.sc_safe_text_json(jsonb)', 'execute')
     or has_function_privilege('anon', 'public.sc_safe_text_json(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.sc_app_state_safe_text()', 'execute') then
    raise exception 'FAIL las funciones internas quedaron expuestas'; end if;
  raise notice 'PASS funciones internas no expuestas a anon ni authenticated';
end $$;

\echo 'TEXTO SEGURO: TODAS LAS PRUEBAS PASARON'
rollback;
