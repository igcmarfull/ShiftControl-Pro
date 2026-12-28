-- Prueba de 20270131120000_tienda_incognito.sql (temperaturas e insumos desde el portal, cliente incógnito con link).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/tienda_incognito_local.sql

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000f901'::uuid as company_a,
  '00000000-0000-0000-0000-00000000f902'::uuid as company_b,
  '00000000-0000-0000-0000-0000000f09a1'::uuid as admin_a,
  '00000000-0000-0000-0000-0000000f09a2'::uuid as admin_b,
  '00000000-0000-0000-0000-0000000f09b1'::uuid as tina,
  '00000000-0000-0000-0000-0000000f09c1'::uuid as isa;
grant select on ids to authenticated, anon;
create temp table tok (token text, id uuid);
grant all on tok to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid' from ids, lateral unnest(array[admin_a, admin_b, tina, isa]) u;
insert into public.profiles (id, display_name, active)
select admin_a, 'Admin Tienda', true from ids union all select admin_b, 'Admin Otra', true from ids
on conflict (id) do update set display_name = excluded.display_name, active = true;
insert into public.companies (id, name) select company_a, 'Empresa Tienda' from ids union all select company_b, 'Empresa Otra' from ids;
insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a, 'ADMIN', null, true from ids union all
select company_b, admin_b, 'ADMIN', null, true from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select tina, company_a, 't1', 'tina@example.invalid', 'Tina Demo' from ids union all
select isa, company_a, 'i1', 'isa@example.invalid', 'Isa Demo' from ids;
insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'main', jsonb_build_object(
  'employees', jsonb_build_array(jsonb_build_object('id', 't1', 'name', 'Tina Demo', 'area', 'Tienda'), jsonb_build_object('id', 'i1', 'name', 'Isa Demo', 'area', 'Isla'))
), now() from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;

-- 1. La lista de refrigeradores llega solo a la tienda; la temperatura se anota y aparece en temps_today.
do $$
declare ids record; r jsonb; n integer;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  perform public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'fridges', 'ref', 'list', 'area', 'TIENDA', 'title', 'Temperaturas',
    'ack_required', false, 'data', jsonb_build_object('fridges', jsonb_build_array(jsonb_build_object('id', 'f1', 'name', 'Bebidas', 'min', 0, 'max', 5)))));
  perform public.portal_item_save(ids.company_a, jsonb_build_object('kind', 'supplies', 'ref', 'list', 'area', 'TIENDA', 'title', 'Insumos',
    'ack_required', false, 'data', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('id', 's1', 'name', 'Vasos de café')))));
  reset role;
  perform pg_temp.as_user(ids.isa);
  r := public.worker_portal_items();
  select count(*) into n from jsonb_array_elements(r->'items') x where x->>'kind' in ('fridges', 'supplies');
  if n <> 0 then raise exception 'FAIL la isla ve listas de la tienda: %', r; end if;
  reset role;
  perform pg_temp.as_user(ids.tina);
  r := public.worker_portal_items();
  select count(*) into n from jsonb_array_elements(r->'items') x where x->>'kind' in ('fridges', 'supplies');
  if n <> 2 then raise exception 'FAIL la tienda no ve sus listas: %', r; end if;
  if jsonb_array_length(r->'temps_today') <> 0 then raise exception 'FAIL temps_today no parte vacío'; end if;
  perform public.worker_portal_report(gen_random_uuid(), 'temperature', jsonb_build_object('slot', 'am',
    'readings', jsonb_build_array(jsonb_build_object('id', 'f1', 'name', 'Bebidas', 'temp', '3,5'))));
  r := public.worker_portal_items();
  if jsonb_array_length(r->'temps_today') <> 1 or r->'temps_today'->0->>'slot' <> 'am' then raise exception 'FAIL temps_today: %', r->'temps_today'; end if;
  begin
    perform public.worker_portal_report(gen_random_uuid(), 'temperature', jsonb_build_object('slot', 'am',
      'readings', jsonb_build_array(jsonb_build_object('id', 'f1', 'temp', 'frío'))));
    raise exception 'FAIL aceptó una temperatura sin número';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.worker_portal_report(gen_random_uuid(), 'temperature', jsonb_build_object('slot', 'noche', 'readings', jsonb_build_array(jsonb_build_object('temp', '4'))));
    raise exception 'FAIL aceptó un registro sin mañana o tarde';
  exception when invalid_parameter_value then null; end;
  reset role;
  raise notice 'PASS tienda: refrigeradores solo en la tienda y temperatura anotada';
end $$;

-- 2. Insumos: avisa que se está acabando; valida el nivel. Los tipos de antes siguen funcionando.
do $$
declare ids record; n integer;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.tina);
  perform public.worker_portal_report(gen_random_uuid(), 'supply', jsonb_build_object('id', 's1', 'name', 'Vasos de café', 'level', 'poco'));
  begin
    perform public.worker_portal_report(gen_random_uuid(), 'supply', jsonb_build_object('id', 's1', 'name', 'Vasos de café', 'level', 'harto'));
    raise exception 'FAIL aceptó un nivel inventado';
  exception when invalid_parameter_value then null; end;
  perform public.worker_portal_report(gen_random_uuid(), 'production', jsonb_build_object('tramo', '1'));
  reset role;
  select count(*) into n from public.portal_reports where company_id = ids.company_a and kind in ('temperature', 'supply', 'production');
  if n <> 3 then raise exception 'FAIL registros guardados: %', n; end if;
  perform pg_temp.as_user(ids.admin_b);
  select count(*) into n from public.portal_reports where kind in ('temperature', 'supply');
  if n <> 0 then raise exception 'FAIL otra empresa ve los registros'; end if;
  reset role;
  raise notice 'PASS tienda: insumo por acabarse, validaciones y aislado por empresa';
end $$;

-- 3. Cliente incógnito: link de un solo uso, sin cuenta.
do $$
declare ids record; r jsonb; v_tok text; v_id uuid; n integer;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.tina);
  begin
    perform public.mystery_link_create(ids.company_a, 'Visita', jsonb_build_object('questions', jsonb_build_array(jsonb_build_object('id', 'q1', 'text', '¿Saludaron?', 'type', 'yesno'))), 30);
    raise exception 'FAIL una trabajadora creó un link';
  exception when insufficient_privilege then null; end;
  reset role;
  perform pg_temp.as_user(ids.admin_a);
  begin
    perform public.mystery_link_create(ids.company_a, 'Visita', jsonb_build_object('questions', '[]'::jsonb), 30);
    raise exception 'FAIL aceptó un checklist vacío';
  exception when invalid_parameter_value then null; end;
  r := public.mystery_link_create(ids.company_a, 'Visita de enero', jsonb_build_object('title', 'Visita', 'questions',
    jsonb_build_array(jsonb_build_object('id', 'q1', 'text', '¿Saludaron?', 'type', 'yesno'), jsonb_build_object('id', 'q2', 'text', 'Limpieza del baño', 'type', 'score'))), 30);
  if coalesce(r->>'token', '') !~ '^[0-9a-f]{64}$' then raise exception 'FAIL token: %', r; end if;
  insert into pg_temp.tok values (r->>'token', (r->>'id')::uuid);
  reset role;

  select token, id into v_tok, v_id from pg_temp.tok;
  set local role anon;
  r := public.mystery_form(v_tok);
  if r->>'status' <> 'open' or jsonb_array_length(r->'form'->'questions') <> 2 then raise exception 'FAIL formulario: %', r; end if;
  if r::text ilike '%Empresa Tienda%' then raise exception 'FAIL el formulario muestra la empresa'; end if;
  begin
    perform public.mystery_form(repeat('0', 64));
    raise exception 'FAIL aceptó un token inventado';
  exception when no_data_found then null; end;
  begin
    perform public.mystery_submit(v_tok, jsonb_build_object('answers', '{}'::jsonb));
    raise exception 'FAIL aceptó una visita sin respuestas';
  exception when invalid_parameter_value then null; end;
  begin
    select count(*) into n from public.mystery_visits;
    raise exception 'FAIL anon puede leer las visitas';
  exception when insufficient_privilege then null; end;
  r := public.mystery_submit(v_tok, jsonb_build_object('visitor', 'Persona Demo', 'visited_time', '15:40',
    'answers', jsonb_build_object('q1', 'si', 'q2', 4), 'comment', 'Todo bien.'));
  if (r->>'ok')::boolean is not true then raise exception 'FAIL no guardó: %', r; end if;
  begin
    perform public.mystery_submit(v_tok, jsonb_build_object('answers', jsonb_build_object('q1', 'no')));
    raise exception 'FAIL dejó mandar dos veces';
  exception when invalid_parameter_value then null; end;
  r := public.mystery_form(v_tok);
  if r->>'status' <> 'used' or r->'form' <> 'null'::jsonb then raise exception 'FAIL después de usarlo: %', r; end if;
  reset role;

  perform pg_temp.as_user(ids.admin_a);
  select count(*) into n from public.mystery_visits where link_id = v_id and answers->>'q2' = '4' and visitor = 'Persona Demo';
  if n <> 1 then raise exception 'FAIL la administración no ve la visita'; end if;
  reset role;
  perform pg_temp.as_user(ids.admin_b);
  select count(*) into n from public.mystery_visits;
  if n <> 0 then raise exception 'FAIL otra empresa ve la visita'; end if;
  reset role;
  perform pg_temp.as_user(ids.tina);
  select count(*) into n from public.mystery_links;
  if n <> 0 then raise exception 'FAIL una trabajadora ve los links'; end if;
  reset role;
  raise notice 'PASS incógnito: link de un solo uso, sin cuenta, y solo lo ve la administración';
end $$;

-- 4. Anular un link: ya no se puede responder.
do $$
declare ids record; r jsonb; v_tok text;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  r := public.mystery_link_create(ids.company_a, null, jsonb_build_object('questions', jsonb_build_array(jsonb_build_object('id', 'q1', 'text', 'X', 'type', 'yesno'))), 500);
  v_tok := r->>'token';
  if (r->>'expires_at')::timestamptz > now() + interval '91 days' then raise exception 'FAIL no limitó los días'; end if;
  if not public.mystery_link_revoke(ids.company_a, (r->>'id')::uuid) then raise exception 'FAIL no anuló'; end if;
  reset role;
  perform pg_temp.as_user(ids.admin_b);
  begin
    perform public.mystery_link_revoke(ids.company_a, (r->>'id')::uuid);
    raise exception 'FAIL otra empresa anuló un link';
  exception when insufficient_privilege then null; end;
  reset role;
  set local role anon;
  r := public.mystery_form(v_tok);
  if r->>'status' <> 'closed' then raise exception 'FAIL estado después de anular: %', r; end if;
  begin
    perform public.mystery_submit(v_tok, jsonb_build_object('answers', jsonb_build_object('q1', 'si')));
    raise exception 'FAIL dejó responder un link anulado';
  exception when invalid_parameter_value then null; end;
  reset role;
  if has_function_privilege('anon', 'public.mystery_link_create(uuid, text, jsonb, integer)', 'execute') then
    raise exception 'FAIL anon puede crear links'; end if;
  raise notice 'PASS incógnito: anular, límite de días y permisos';
end $$;

rollback;
