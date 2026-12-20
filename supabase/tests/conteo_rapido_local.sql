-- Prueba de 20261231120000_conteo_rapido.sql (conteo rápido por turno).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas (incluidas inventario y proveedores).
-- Crea empresas, usuarios y datos ficticios dentro de una transacción que
-- termina en ROLLBACK. No ejecutar contra producción.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/ventas_historial_local.sql
--
-- Cada comprobación imprime "PASS ..."; la primera que falle detiene el script
-- con "FAIL ...". Al final imprime " LAS PRUEBAS PASARON".

begin;

create temp table ctx (k text primary key, v text);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000a0001', 'admin-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000a0002', 'jefa-tienda@example.invalid'),
  ('00000000-0000-0000-0000-0000000a0003', 'jefa-isla@example.invalid'),
  ('00000000-0000-0000-0000-0000000a0004', 'jefa-inactiva@example.invalid'),
  ('00000000-0000-0000-0000-0000000b0001', 'admin-b@example.invalid'),
  ('00000000-0000-0000-0000-0000000c0001', 'ana@example.invalid'),
  ('00000000-0000-0000-0000-0000000c0002', 'zoe@example.invalid');
insert into public.profiles (id, display_name, active)
select id, 'Prueba ' || right(id::text, 4), true from auth.users on conflict (id) do update set active = true;
insert into public.companies (id, name) values
  ('00000000-0000-0000-0000-00000000000a', 'Empresa A'),
  ('00000000-0000-0000-0000-00000000000b', 'Empresa B');
insert into public.company_memberships (company_id, user_id, role, area, active) values
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000a0001', 'ADMIN', null, true),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000a0002', 'CHIEF', 'TIENDA', true),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000a0003', 'CHIEF', 'ESTACION', true),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000a0004', 'CHIEF', 'TIENDA', false),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000b0001', 'ADMIN', null, true);
insert into ctx values
  ('A', '00000000-0000-0000-0000-00000000000a'), ('B', '00000000-0000-0000-0000-00000000000b'),
  ('adm', '00000000-0000-0000-0000-0000000a0001'), ('jt', '00000000-0000-0000-0000-0000000a0002'),
  ('ji', '00000000-0000-0000-0000-0000000a0003'), ('off', '00000000-0000-0000-0000-0000000a0004'),
  ('admB', '00000000-0000-0000-0000-0000000b0001'),
  ('ana', '00000000-0000-0000-0000-0000000c0001'), ('zoe', '00000000-0000-0000-0000-0000000c0002');
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000c0001', '00000000-0000-0000-0000-00000000000a', 'e1', 'ana@example.invalid', 'Ana Demo'),
  ('00000000-0000-0000-0000-0000000c0002', '00000000-0000-0000-0000-00000000000b', 'e1', 'zoe@example.invalid', 'Zoe Demo');

create function pg_temp.g(p_k text) returns text language sql as $$ select v from ctx where k = p_k $$;
create function pg_temp.put(p_k text, p_v text) returns void language sql as $$
  insert into ctx values (p_k, p_v) on conflict (k) do update set v = excluded.v $$;
create function pg_temp.call(p_user text, p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.g(p_user), true);
  set local role authenticated;
  execute p_sql into v;
  reset role;
  return v;
exception when others then
  reset role;
  raise;
end $$;
create function pg_temp.try(p_user text, p_sql text) returns text language plpgsql as $$
declare v_msg text;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.g(p_user), true);
  begin
    set local role authenticated;
    execute p_sql;
    reset role;
    return 'OK';
  exception when others then
    reset role;
    get stacked diagnostics v_msg = message_text;
    return v_msg;
  end;
end $$;
create function pg_temp.ok(p_name text, p_cond boolean, p_detail text default '') returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'FAIL %  %', p_name, p_detail; end if;
  raise notice 'PASS %', p_name;
end $$;

do $$
declare r jsonb; i jsonb; p jsonb;
begin
  r := pg_temp.call('adm', format('select public.inv_setup(%L)', pg_temp.g('A')));
  for i in select * from jsonb_array_elements(r->'inventories') loop perform pg_temp.put('inv_' || (i->>'code'), i->>'id'); end loop;
  p := pg_temp.call('adm', format('select public.inv_save_product(%L, %L::jsonb)', pg_temp.g('inv_cigarrillos'), '{"code":"C1","name":"Cigarro A","control_unit":"cajetilla"}'));
  perform pg_temp.put('c1', p->>'id');
  p := pg_temp.call('adm', format('select public.inv_save_product(%L, %L::jsonb)', pg_temp.g('inv_tienda'), '{"code":"T1","name":"Bebida","control_unit":"unidad"}'));
  perform pg_temp.put('t1', p->>'id');
  p := pg_temp.call('adm', format('select public.inv_save_product(%L, %L::jsonb)', pg_temp.g('inv_tienda'), '{"code":"T2","name":"Galletas","control_unit":"unidad"}'));
  perform pg_temp.put('t2', p->>'id');
  p := pg_temp.call('adm', format('select public.inv_save_product(%L, %L::jsonb)', pg_temp.g('inv_lubricantes'), '{"code":"L1","name":"Aceite","control_unit":"envase"}'));
  perform pg_temp.put('l1', p->>'id');
end $$;

do $$
declare r jsonb; v_msg text; v_n jsonb; v_req uuid := gen_random_uuid();
begin
  r := pg_temp.call('adm', format('select public.inv_quick_count_today(%L)', pg_temp.g('A')));
  perform pg_temp.ok('Sin configurar está apagado', (r->>'active')::boolean = false and jsonb_array_length(r->'products') = 0, r::text);
  r := pg_temp.call('ana', 'select public.worker_portal_quick_count()');
  perform pg_temp.ok('La trabajadora no ve productos si está apagado', (r->>'active')::boolean = false, r::text);

  v_msg := pg_temp.try('jt', format('select public.inv_quick_count_config_save(%L, %L::jsonb)', pg_temp.g('A'), '{"active":true}'));
  perform pg_temp.ok('La jefa no configura', v_msg <> 'OK', v_msg);
  v_msg := pg_temp.try('admB', format('select public.inv_quick_count_config_save(%L, %L::jsonb)', pg_temp.g('B'), format('{"active":true,"fixed_products":["%s"]}', pg_temp.g('c1'))));
  perform pg_temp.ok('Otra empresa no usa productos ajenos', v_msg <> 'OK', v_msg);

  r := pg_temp.call('adm', format('select public.inv_quick_count_config_save(%L, %L::jsonb)', pg_temp.g('A'),
    format('{"active":true,"fixed_products":["%s"],"rotate_inventories":["%s"],"rotate_count":1}', pg_temp.g('c1'), pg_temp.g('inv_tienda'))));
  perform pg_temp.ok('El admin configura: 1 fijo + 1 que rota', (r->>'active')::boolean and jsonb_array_length(r->'products') = 2
    and r->'products'->0->>'id' = pg_temp.g('c1') and (r->'products'->0->>'fixed')::boolean
    and r->'products'->1->>'id' in (pg_temp.g('t1'), pg_temp.g('t2')), r::text);
  perform pg_temp.ok('El turno tiene formato fecha + letra', r->>'slot' ~ '^\d{4}-\d{2}-\d{2} [MTN]$', r->>'slot');

  r := pg_temp.call('ana', 'select public.worker_portal_quick_count()');
  perform pg_temp.ok('La trabajadora ve los mismos productos', jsonb_array_length(r->'products') = 2, r::text);
  r := pg_temp.call('jt', format('select public.inv_quick_count_today(%L)', pg_temp.g('A')));
  perform pg_temp.ok('La jefa de tienda ve el conteo', jsonb_array_length(r->'products') = 2, r::text);
  v_msg := pg_temp.try('ji', format('select public.inv_quick_count_today(%L)', pg_temp.g('A')));
  perform pg_temp.ok('La jefa de isla no', v_msg <> 'OK', v_msg);

  r := pg_temp.call('ana', format('select public.worker_portal_quick_count_submit(%L, %L::jsonb)', v_req,
    format('[{"product_id":"%s","qty":38},{"product_id":"%s","qty":0}]', pg_temp.g('c1'), pg_temp.g('t1'))));
  perform pg_temp.ok('La trabajadora envía su conteo', (r->>'already')::boolean = false, r::text);
  r := pg_temp.call('ana', format('select public.worker_portal_quick_count_submit(%L, %L::jsonb)', v_req,
    format('[{"product_id":"%s","qty":99}]', pg_temp.g('c1'))));
  perform pg_temp.ok('Reenviar el mismo conteo no duplica', (r->>'already')::boolean, r::text);
  v_msg := pg_temp.try('ana', format('select public.worker_portal_quick_count_submit(%L, %L::jsonb)', gen_random_uuid(),
    format('[{"product_id":"%s","qty":-1}]', pg_temp.g('c1'))));
  perform pg_temp.ok('Una cantidad negativa se rechaza', v_msg <> 'OK', v_msg);
  v_msg := pg_temp.try('ana', format('select public.worker_portal_quick_count_submit(%L, %L::jsonb)', gen_random_uuid(),
    format('[{"product_id":"%s","qty":1},{"product_id":"%s","qty":2}]', pg_temp.g('c1'), pg_temp.g('c1'))));
  perform pg_temp.ok('Un producto repetido se rechaza', v_msg <> 'OK', v_msg);
  v_msg := pg_temp.try('zoe', format('select public.worker_portal_quick_count_submit(%L, %L::jsonb)', gen_random_uuid(),
    format('[{"product_id":"%s","qty":1}]', pg_temp.g('c1'))));
  perform pg_temp.ok('Otra empresa no cuenta aquí', v_msg <> 'OK', v_msg);

  r := pg_temp.call('jt', format('select public.inv_quick_count_submit(%L, %L, %L::jsonb)', gen_random_uuid(), pg_temp.g('A'),
    format('[{"product_id":"%s","qty":37}]', pg_temp.g('c1'))));
  perform pg_temp.ok('La jefa de tienda cuenta desde la app', (r->>'already')::boolean = false, r::text);
  v_msg := pg_temp.try('ji', format('select public.inv_quick_count_submit(%L, %L, %L::jsonb)', gen_random_uuid(), pg_temp.g('A'),
    format('[{"product_id":"%s","qty":1}]', pg_temp.g('c1'))));
  perform pg_temp.ok('La jefa de isla no cuenta', v_msg <> 'OK', v_msg);

  v_n := pg_temp.call('adm', format('select to_jsonb(count(*)) from public.inv_quick_counts where company_id = %L', pg_temp.g('A')));
  perform pg_temp.ok('El admin lee los 2 conteos', (v_n#>>'{}')::int = 2, v_n::text);
  v_n := pg_temp.call('ana', 'select to_jsonb(count(*)) from public.inv_quick_counts');
  perform pg_temp.ok('La trabajadora no lee la tabla', (v_n#>>'{}')::int = 0, v_n::text);
  v_n := pg_temp.call('admB', 'select to_jsonb(count(*)) from public.inv_quick_counts');
  perform pg_temp.ok('Otra empresa no lee', (v_n#>>'{}')::int = 0, v_n::text);
  v_msg := pg_temp.try('adm', format('update public.inv_quick_counts set lines = %L::jsonb', '[]'));
  perform pg_temp.ok('Nadie cambia un conteo', v_msg <> 'OK', v_msg);
  v_msg := pg_temp.try('adm', format('insert into public.inv_quick_counts (company_id, request_id, slot, source, lines) values (%L, gen_random_uuid(), %L, %L, %L::jsonb)', pg_temp.g('A'), '2026-12-20 M', 'app', '[]'));
  perform pg_temp.ok('Nadie inserta directo', v_msg <> 'OK', v_msg);

  v_n := pg_temp.call('adm', $q$select to_jsonb(public.sc_quick_count_slot('2026-12-20 23:30:00-03'::timestamptz))$q$);
  perform pg_temp.ok('23:30 es la noche del día siguiente', v_n#>>'{}' = '2026-12-21 N', v_n::text);
  v_n := pg_temp.call('adm', $q$select to_jsonb(public.sc_quick_count_slot('2026-12-20 15:00:00-03'::timestamptz))$q$);
  perform pg_temp.ok('15:00 es la tarde', v_n#>>'{}' = '2026-12-20 T', v_n::text);
end $$;

do $$ begin raise notice 'CONTEO RÁPIDO: TODAS LAS PRUEBAS PASARON'; end $$;
rollback;
