-- Prueba de 20261219120000_requests_tank_readings.sql (solicitudes de las
-- jefas y varillajes de estanques).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/solicitudes_estanques_local.sql
--
-- Cada comprobación imprime "PASS ..." y la primera que falle detiene el
-- script con "FAIL ...".

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000a201'::uuid as company_a,
  '00000000-0000-0000-0000-0000000002a1'::uuid as admin_a,
  '00000000-0000-0000-0000-0000000002c1'::uuid as chief_isla,
  '00000000-0000-0000-0000-0000000002c2'::uuid as chief_tienda;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid'
from ids, lateral unnest(array[admin_a, chief_isla, chief_tienda]) u;

insert into public.profiles (id, display_name, active)
select id, 'Prueba ' || right(id::text, 2), true from auth.users
where id in (select admin_a from ids union select chief_isla from ids union select chief_tienda from ids)
on conflict (id) do update set active = true;

insert into public.companies (id, name) select company_a, 'Empresa Solicitudes' from ids;

insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a,      'ADMIN', null,       true from ids union all
select company_a, chief_isla,   'CHIEF', 'ESTACION', true from ids union all
select company_a, chief_tienda, 'CHIEF', 'TIENDA',   true from ids;

insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'sol', jsonb_build_object(
  'settings', jsonb_build_object('company', 'Empresa Solicitudes'),
  'employees', jsonb_build_array(
    jsonb_build_object('id', 'e-isla-1',   'name', 'Isla Uno',   'area', 'Isla'),
    jsonb_build_object('id', 'e-tienda-1', 'name', 'Tienda Uno', 'area', 'Tienda')),
  'requests', jsonb_build_array(
    jsonb_build_object('id', 'r-ok',  'employeeId', 'e-isla-1', 'type', 'Vacaciones', 'status', 'aprobada', 'from', '2026-12-01', 'to', '2026-12-05'),
    jsonb_build_object('id', 'r-pen', 'employeeId', 'e-isla-1', 'type', 'Permiso',    'status', 'pendiente', 'from', '2026-12-20', 'to', '2026-12-20'),
    jsonb_build_object('id', 'r-tie', 'employeeId', 'e-tienda-1', 'type', 'Permiso',  'status', 'pendiente', 'from', '2026-12-21', 'to', '2026-12-21')),
  'tankReadings', jsonb_build_array(
    jsonb_build_object('id', 't1', 'kind', 'varillaje', 'tankId', 'diesel', 'liters', 1000),
    jsonb_build_object('id', 't2', 'kind', 'varillaje', 'tankId', 'diesel', 'liters', 900, 'area', 'TIENDA'))
), '2026-12-01T00:00:00Z' from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;

create function pg_temp.item(p_list text, p_id text) returns jsonb language sql as $$
  select item from public.app_state, jsonb_array_elements(data->p_list) item
  where key = 'sol' and item->>'id' = p_id limit 1;
$$;

-- 1. Lectura por área.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.chief_isla);
  r := public.get_area_app_state(ids.company_a, 'sol');
  reset role;
  if jsonb_array_length(r->'data'->'requests') <> 2 or r->'data'->'requests' @> '[{"id":"r-tie"}]' then
    raise exception 'FAIL la jefa de isla debe ver solo las 2 solicitudes de isla: %', r->'data'->'requests';
  end if;
  if jsonb_array_length(r->'data'->'tankReadings') <> 1 or not (r->'data'->'tankReadings' @> '[{"id":"t1"}]') then
    raise exception 'FAIL la jefa de isla debe ver solo el varillaje de isla: %', r->'data'->'tankReadings';
  end if;
  raise notice 'PASS lectura: solicitudes y varillajes recortados por área';
end $$;

-- 2. La jefa crea una solicitud y un varillaje; no puede aprobar.
do $$
declare ids record; r jsonb; v timestamptz; data jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.chief_isla);
  r := public.get_area_app_state(ids.company_a, 'sol');
  v := public.get_app_state_version(ids.company_a, 'sol');
  data := r->'data';
  data := jsonb_set(data, '{requests}', (data->'requests') || jsonb_build_array(
    jsonb_build_object('id', 'r-new', 'employeeId', 'e-isla-1', 'type', 'Vacaciones', 'status', 'aprobada',
                       'decidedBy', 'Yo misma', 'from', '2026-12-22', 'to', '2026-12-26'),
    jsonb_build_object('id', 'r-ajena', 'employeeId', 'e-tienda-1', 'type', 'Permiso', 'status', 'pendiente')));
  data := jsonb_set(data, '{tankReadings}', (data->'tankReadings') || jsonb_build_array(
    jsonb_build_object('id', 't3', 'kind', 'varillaje', 'tankId', 'diesel', 'liters', 950, 'area', 'TIENDA')));
  perform public.save_area_app_state(ids.company_a, 'sol', v, data);
  reset role;
  if pg_temp.item('requests', 'r-new') is null then raise exception 'FAIL la solicitud nueva no se guardó'; end if;
  if pg_temp.item('requests', 'r-new')->>'status' <> 'pendiente' then
    raise exception 'FAIL la jefa se aprobó su propia solicitud: %', pg_temp.item('requests', 'r-new');
  end if;
  if pg_temp.item('requests', 'r-new') ? 'decidedBy' then raise exception 'FAIL decidedBy de la jefa no se descartó'; end if;
  if coalesce(pg_temp.item('requests', 'r-new')->>'requestedBy', '') = '' then raise exception 'FAIL falta requestedBy'; end if;
  if pg_temp.item('requests', 'r-ajena') is not null then raise exception 'FAIL entró una solicitud de tienda'; end if;
  if coalesce(pg_temp.item('tankReadings', 't3')->>'area', '') <> 'ISLA' then
    raise exception 'FAIL el varillaje nuevo debe quedar con el área de la jefa: %', pg_temp.item('tankReadings', 't3');
  end if;
  raise notice 'PASS escritura: solicitud queda pendiente con requestedBy; ajena rechazada; varillaje con área ISLA';
end $$;

-- 3. Una solicitud decidida no se modifica ni se borra; una pendiente sí.
do $$
declare ids record; r jsonb; v timestamptz; data jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.chief_isla);
  r := public.get_area_app_state(ids.company_a, 'sol');
  v := public.get_app_state_version(ids.company_a, 'sol');
  -- Se envía r-ok cambiada a rechazada y sin r-pen (borrada).
  select jsonb_agg(case when item->>'id' = 'r-ok' then item || '{"status":"rechazada","to":"2026-12-31"}'::jsonb else item end)
  into data from jsonb_array_elements(r->'data'->'requests') item where item->>'id' <> 'r-pen';
  perform public.save_area_app_state(ids.company_a, 'sol', v, jsonb_set(r->'data', '{requests}', data));
  reset role;
  if pg_temp.item('requests', 'r-ok')->>'status' <> 'aprobada' or pg_temp.item('requests', 'r-ok')->>'to' <> '2026-12-05' then
    raise exception 'FAIL una solicitud aprobada fue modificada: %', pg_temp.item('requests', 'r-ok');
  end if;
  if pg_temp.item('requests', 'r-pen') is not null then raise exception 'FAIL la solicitud pendiente no se pudo borrar'; end if;
  if pg_temp.item('requests', 'r-tie') is null then raise exception 'FAIL se perdió la solicitud de tienda'; end if;
  if pg_temp.item('tankReadings', 't2') is null then raise exception 'FAIL se perdió el varillaje de tienda'; end if;
  raise notice 'PASS bloqueo: aprobada intacta; pendiente borrable; lo de otra área se conserva';
end $$;

-- 4. Certificados de mantenciones: solo el administrador; lo anterior sigue igual.
do $$
declare ids record; a boolean; c boolean; ci boolean; ct boolean;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  a := public.can_access_evidence_path(ids.company_a::text || '/maintenance/GENERAL/2026/x.pdf');
  perform pg_temp.as_user(ids.chief_isla);
  c := public.can_access_evidence_path(ids.company_a::text || '/maintenance/ISLA/2026/x.pdf');
  ci := public.can_access_evidence_path(ids.company_a::text || '/checklists/ISLA/2026-12-19/x.jpg');
  ct := public.can_access_evidence_path(ids.company_a::text || '/checklists/TIENDA/2026-12-19/x.jpg');
  reset role;
  if not a then raise exception 'FAIL el administrador debe poder subir certificados de mantención'; end if;
  if c then raise exception 'FAIL una jefa no debe acceder a certificados de mantención'; end if;
  if not ci or ct then raise exception 'FAIL cambió el acceso de la jefa a checklists (isla %, tienda %)', ci, ct; end if;
  raise notice 'PASS evidencia: mantenciones solo administrador; checklists de la jefa sin cambios';
end $$;

select 'SOLICITUDES Y ESTANQUES: TODAS LAS PRUEBAS PASARON' as resultado;

rollback;
