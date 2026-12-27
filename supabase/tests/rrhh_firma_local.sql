-- Prueba de 20270130120000_rrhh_firma.sql (contratos, anexos y amonestaciones que se firman en el portal).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/rrhh_firma_local.sql

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000e901'::uuid as company_a,
  '00000000-0000-0000-0000-0000000009a1'::uuid as admin_a,
  '00000000-0000-0000-0000-0000000009b1'::uuid as ana,
  '00000000-0000-0000-0000-0000000009c1'::uuid as bea;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid' from ids, lateral unnest(array[admin_a, ana, bea]) u;
insert into public.profiles (id, display_name, active) select admin_a, 'Admin Personas', true from ids
on conflict (id) do update set display_name = excluded.display_name, active = true;
insert into public.companies (id, name) select company_a, 'Empresa Personas' from ids;
insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a, 'ADMIN', null, true from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select ana, company_a, 'e1', 'ana@example.invalid', 'Ana Demo' from ids union all
select bea, company_a, 'e2', 'bea@example.invalid', 'Bea Demo' from ids;
insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'main', jsonb_build_object(
  'employees', jsonb_build_array(jsonb_build_object('id', 'e1', 'name', 'Ana Demo', 'area', 'Isla'), jsonb_build_object('id', 'e2', 'name', 'Bea Demo', 'area', 'Isla'))
), now() from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;

-- 1. El anexo le llega solo a la trabajadora indicada, y lo firma.
do $$
declare ids record; v_id uuid; r jsonb; n integer;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  v_id := public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'annex', 'ref', 'hd1', 'employee_id', 'e1',
    'title', 'Anexo de contrato · Cambio de jornada', 'body', 'Desde el 01-02-2027 su jornada es de 36 horas.',
    'data', jsonb_build_object('text', repeat('Cláusula de prueba. ', 1500), 'sha256', 'abc'), 'ack_required', true));
  if v_id is null then raise exception 'FAIL no guardó el anexo'; end if;
  reset role;
  perform pg_temp.as_user(ids.bea);
  r := public.worker_portal_items();
  select count(*) into n from jsonb_array_elements(r->'items') x where x->>'kind' = 'annex';
  if n <> 0 then raise exception 'FAIL Bea ve el anexo de Ana: %', r; end if;
  reset role;
  perform pg_temp.as_user(ids.ana);
  r := public.worker_portal_items();
  select count(*) into n from jsonb_array_elements(r->'items') x where x->>'kind' = 'annex' and length(x->'data'->>'text') > 20000;
  if n <> 1 then raise exception 'FAIL Ana no ve su anexo completo: %', left(r::text, 400); end if;
  r := public.worker_portal_ack(v_id);
  if r->>'acked_at' is null then raise exception 'FAIL no quedó firmado: %', r; end if;
  reset role;
  raise notice 'PASS rrhh: anexo solo para ella, con texto largo, y firmado';
end $$;

-- 2. Firmado no se puede cambiar el texto; sí archivar con el mismo texto.
do $$
declare ids record; v_old jsonb;
begin
  select * into ids from pg_temp.ids;
  select jsonb_build_object('title', title, 'body', body, 'data', data) into v_old from public.portal_items where ref = 'hd1';
  perform pg_temp.as_user(ids.admin_a);
  begin
    perform public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'annex', 'ref', 'hd1', 'employee_id', 'e1',
      'title', v_old->>'title', 'data', jsonb_build_object('text', 'Otro texto', 'sha256', 'zzz')));
    raise exception 'FAIL dejó cambiar un anexo firmado';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'annex', 'ref', 'hd1', 'employee_id', 'e2',
      'title', v_old->>'title', 'data', v_old->'data'));
    raise exception 'FAIL dejó cambiar de trabajadora un anexo firmado';
  exception when invalid_parameter_value then null; end;
  perform public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'annex', 'ref', 'hd1', 'employee_id', 'e1',
    'title', v_old->>'title', 'body', v_old->>'body', 'data', v_old->'data', 'active', false));
  reset role;
  if (select active from public.portal_items where ref = 'hd1') then raise exception 'FAIL no archivó'; end if;
  raise notice 'PASS rrhh: firmado no se cambia, pero se archiva';
end $$;

-- 3. Sin firmar se puede corregir; contrato y amonestación piden trabajadora; los tipos de antes siguen.
do $$
declare ids record;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  perform public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'warning', 'ref', 'hd2', 'employee_id', 'e2',
    'title', 'Amonestación escrita', 'data', jsonb_build_object('text', 'Primera versión')));
  perform public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'warning', 'ref', 'hd2', 'employee_id', 'e2',
    'title', 'Amonestación escrita', 'data', jsonb_build_object('text', 'Versión corregida')));
  begin
    perform public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'contract', 'ref', 'hd3', 'title', 'Contrato'));
    raise exception 'FAIL aceptó un contrato sin trabajadora';
  exception when invalid_parameter_value then null; end;
  perform public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'notice', 'ref', 'n1', 'title', 'Aviso de siempre'));
  begin
    perform public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'otro', 'ref', 'x1', 'title', 'X'));
    raise exception 'FAIL aceptó un tipo inventado';
  exception when invalid_parameter_value then null; end;
  reset role;
  if (select data->>'text' from public.portal_items where ref = 'hd2') <> 'Versión corregida' then raise exception 'FAIL no corrigió'; end if;
  perform pg_temp.as_user(ids.ana);
  begin
    perform public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'annex', 'ref', 'hd9', 'employee_id', 'e1', 'title', 'X'));
    raise exception 'FAIL una trabajadora guardó un documento';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS rrhh: corregir sin firmar, validaciones y solo administración';
end $$;

rollback;
