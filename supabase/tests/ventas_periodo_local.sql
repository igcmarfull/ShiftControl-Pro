-- Pruebas de la migración 20261231140000_ventas_por_periodo.sql (ventas del POS por período del controlador).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas. Crea datos ficticios dentro de una
-- transacción que termina en ROLLBACK. No ejecutar contra producción.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/ventas_periodo_local.sql
--
-- Cada comprobación imprime "PASS ..."; la primera que falle detiene el script con "FAIL ...".

begin;

create temp table ctx (k text primary key, v text);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000a0001', 'admin-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000a0002', 'jefa-tienda@example.invalid'),
  ('00000000-0000-0000-0000-0000000a0003', 'jefa-isla@example.invalid'),
  ('00000000-0000-0000-0000-0000000a0004', 'jefa-inactiva@example.invalid'),
  ('00000000-0000-0000-0000-0000000b0001', 'admin-b@example.invalid');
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
  ('admB', '00000000-0000-0000-0000-0000000b0001');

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

-- ---------------------------------------------------------------------------
-- Preparación
-- ---------------------------------------------------------------------------
do $$
declare r jsonb; i jsonb; p jsonb;
begin
  r := pg_temp.call('adm', format('select public.inv_setup(%L)', pg_temp.g('A')));
  for i in select * from jsonb_array_elements(r->'inventories') loop
    perform pg_temp.put('inv_' || (i->>'code'), i->>'id');
  end loop;
  p := pg_temp.call('adm', format('select public.inv_save_product(%L, %L::jsonb)', pg_temp.g('inv_tienda'), '{"code":"T1","name":"Bebida","control_unit":"unidad"}'));
  perform pg_temp.put('pt', p->>'id');
  p := pg_temp.call('adm', format('select public.inv_save_product(%L, %L::jsonb)', pg_temp.g('inv_tienda'), '{"code":"T2","name":"Galleta","control_unit":"unidad"}'));
  perform pg_temp.put('pt2', p->>'id');
  perform pg_temp.call('adm', format('select public.inv_receive(%L, %L, %L::jsonb, %L::jsonb)', gen_random_uuid(), pg_temp.g('inv_tienda'),
    '{"supplier":"P","document_no":"F1"}', json_build_array(json_build_object('product_id', pg_temp.g('pt'), 'qty', 100),
                                                            json_build_object('product_id', pg_temp.g('pt2'), 'qty', 100))::text));
  perform pg_temp.call('adm', format('select public.coffee_machine_save(%L, %L::jsonb)', pg_temp.g('A'), '{"name":"Café demo","codes":[{"code":"K1"}]}'));
end $$;

create function pg_temp.stock(p_code text) returns integer language sql as $$
  select coalesce(sum(s.qty), 0)::integer from public.inv_stock s join public.inv_products p on p.id = s.product_id
  where p.code = p_code and p.company_id = pg_temp.g('A')::uuid $$;
create function pg_temp.d(p_back integer) returns text language sql as $$
  select to_char((now() at time zone 'America/Santiago')::date - p_back, 'YYYY-MM-DD') $$;
create function pg_temp.lines(p_period text, variadic p_items text[]) returns text language plpgsql as $$
declare v jsonb := '[]'::jsonb; i integer := 1;
begin
  while i <= array_length(p_items, 1) loop
    v := v || jsonb_build_object('date', p_items[i], 'code', p_items[i+1], 'qty', p_items[i+2]::integer, 'amount', p_items[i+2]::integer * 1000, 'period', p_period);
    i := i + 3;
  end loop;
  return v::text;
end $$;
create function pg_temp.apply(p_lines text) returns jsonb language sql as $$
  select pg_temp.call('adm', format('select public.inv_apply_sales(%L, %L, %L::jsonb)', gen_random_uuid(), pg_temp.g('A'), p_lines)) $$;
create function pg_temp.hist(p_lines text) returns jsonb language sql as $$
  select pg_temp.call('adm', format('select public.sales_history_save(%L, %L::jsonb)', pg_temp.g('A'), p_lines)) $$;
create function pg_temp.hqty(p_code text, p_date text) returns integer language sql as $$
  select coalesce(sum(qty), 0)::integer from public.sales_history where company_id = pg_temp.g('A')::uuid and pos_code = p_code and sold_on = p_date::date $$;
create function pg_temp.kqty(p_date text) returns integer language sql as $$
  select coalesce(sum(qty), 0)::integer from public.coffee_sales where company_id = pg_temp.g('A')::uuid and pos_code = 'K1' and sold_on = p_date::date $$;

do $$
declare r jsonb; v_msg text; pA text; pB text; pB1 text; pC text;
begin
  -- Período A: de hace 3 días 22:56 a hace 2 días 22:58. Período B: de hace 2 días 22:58 a hace 1 día 22:58.
  pA := pg_temp.d(3) || 'T22:56/' || pg_temp.d(2) || 'T22:58';
  pB := pg_temp.d(2) || 'T22:58/' || pg_temp.d(1) || 'T22:58';
  pB1 := pg_temp.d(2) || 'T22:58/' || pg_temp.d(1) || 'T15:04';
  pC := pg_temp.d(1) || 'T22:58/' || pg_temp.d(1) || 'T23:30';

  -- 1. Dos períodos con ventas del mismo día se suman (la última hora del día cae en el período siguiente).
  r := pg_temp.apply(pg_temp.lines(pA, pg_temp.d(2),'T1','5', pg_temp.d(2),'K1','4'));
  perform pg_temp.ok('Período A aplicado', (r->>'applied_lines')::int = 1 and (r->>'machine_lines')::int = 1 and pg_temp.stock('T1') = 95, r::text);
  perform pg_temp.hist(pg_temp.lines(pA, pg_temp.d(2),'T1','5'));
  r := pg_temp.apply(pg_temp.lines(pB, pg_temp.d(2),'T1','1', pg_temp.d(1),'T1','7', pg_temp.d(2),'K1','2'));
  perform pg_temp.ok('El período B suma la cola del día anterior sin chocar',
    (r->>'applied_lines')::int = 2 and jsonb_array_length(r->'changed') = 0 and pg_temp.stock('T1') = 87, r::text);
  perform pg_temp.ok('El café también suma los dos períodos', pg_temp.kqty(pg_temp.d(2)) = 6, pg_temp.kqty(pg_temp.d(2))::text);
  r := pg_temp.hist(pg_temp.lines(pB, pg_temp.d(2),'T1','1', pg_temp.d(1),'T1','7'));
  perform pg_temp.ok('Ventas guarda los dos períodos del día (5 + 1)', pg_temp.hqty('T1', pg_temp.d(2)) = 6 and (r->>'saved')::int = 2, r::text);

  -- 2. Tres períodos en un día (cortes excepcionales).
  r := pg_temp.apply(pg_temp.lines(pC, pg_temp.d(1),'T1','2'));
  perform pg_temp.ok('Un tercer período del día también suma', (r->>'applied_lines')::int = 1 and pg_temp.stock('T1') = 85, r::text);

  -- 3. Subir el mismo período otra vez no descuenta.
  r := pg_temp.apply(pg_temp.lines(pB, pg_temp.d(2),'T1','1', pg_temp.d(1),'T1','7'));
  perform pg_temp.ok('El mismo período otra vez ya estaba', (r->>'already')::int = 2 and (r->>'applied_lines')::int = 0 and pg_temp.stock('T1') = 85, r::text);
  r := pg_temp.hist(pg_temp.lines(pB, pg_temp.d(2),'T1','1', pg_temp.d(1),'T1','7'));
  perform pg_temp.ok('...y Ventas no cambia', (r->>'unchanged')::int = 2 and pg_temp.hqty('T1', pg_temp.d(1)) = 7, r::text);

  -- 4. Período abierto: primero hasta las 15:04, después el período cerrado. Se descuenta solo la diferencia.
  r := pg_temp.apply(pg_temp.lines(pB1, pg_temp.d(1),'T2','3', pg_temp.d(1),'K1','2'));
  perform pg_temp.ok('El período abierto se aplica', (r->>'applied_lines')::int = 1 and pg_temp.stock('T2') = 97, r::text);
  perform pg_temp.hist(pg_temp.lines(pB1, pg_temp.d(1),'T2','3'));
  r := pg_temp.apply(pg_temp.lines(pB, pg_temp.d(1),'T2','8', pg_temp.d(1),'K1','5'));
  perform pg_temp.ok('El período cerrado descuenta solo la diferencia (8 - 3)',
    (r->>'topped')::int = 1 and (r->>'units_applied')::int = 5 and pg_temp.stock('T2') = 92, r::text);
  perform pg_temp.ok('...el café queda con los vasos del período cerrado', pg_temp.kqty(pg_temp.d(1)) = 5 and (r->>'machine_updated')::int = 1, r::text);
  perform pg_temp.ok('...y la línea queda con el período cerrado',
    (select period = pB and qty_reported = 8 and qty_applied = 8 from public.inv_sales_lines where pos_code = 'T2' and sold_on = pg_temp.d(1)::date), 'línea');
  r := pg_temp.hist(pg_temp.lines(pB, pg_temp.d(1),'T2','8'));
  perform pg_temp.ok('Ventas reemplaza el período abierto por el cerrado', pg_temp.hqty('T2', pg_temp.d(1)) = 8 and (r->>'updated')::int = 1, r::text);
  r := pg_temp.apply(pg_temp.lines(pB1, pg_temp.d(1),'T2','3'));
  perform pg_temp.ok('Volver a subir el informe a medias no resta nada', pg_temp.stock('T2') = 92 and (r->>'already')::int = 1, r::text);

  -- 5. Un archivo que junta dos períodos ya subidos se cruza: no se aplica.
  r := pg_temp.apply(pg_temp.lines(pA || '', pg_temp.d(2),'T1','5'));
  perform pg_temp.ok('(control) el período A otra vez ya estaba', (r->>'already')::int = 1, r::text);
  r := pg_temp.apply(pg_temp.lines(pg_temp.d(3) || 'T22:56/' || pg_temp.d(1) || 'T22:58', pg_temp.d(2),'T1','6', pg_temp.d(1),'T1','7'));
  perform pg_temp.ok('Un archivo que junta períodos ya subidos no descuenta',
    (r->>'overlap')::int = 2 and (r->>'units_applied')::int = 0 and pg_temp.stock('T1') = 85, r::text);
  r := pg_temp.hist(pg_temp.lines(pg_temp.d(3) || 'T22:56/' || pg_temp.d(1) || 'T22:58', pg_temp.d(2),'T1','6'));
  perform pg_temp.ok('...ni cambia Ventas', (r->>'overlap')::int = 1 and pg_temp.hqty('T1', pg_temp.d(2)) = 6, r::text);
  r := pg_temp.apply(pg_temp.lines('', pg_temp.d(2),'T1','6'));
  perform pg_temp.ok('Un archivo sin período sobre días cargados por período no descuenta', (r->>'overlap')::int = 1 and pg_temp.stock('T1') = 85, r::text);

  -- 6. Filas cargadas antes del cambio (sin período): un período con más unidades descuenta la diferencia.
  r := pg_temp.apply(pg_temp.lines('', pg_temp.d(5),'T2','2'));
  perform pg_temp.ok('Sin período funciona como antes', (r->>'applied_lines')::int = 1 and pg_temp.stock('T2') = 90, r::text);
  r := pg_temp.apply(pg_temp.lines('', pg_temp.d(5),'T2','4'));
  perform pg_temp.ok('Sin período, otra cantidad se informa como antes', jsonb_array_length(r->'changed') = 1 and pg_temp.stock('T2') = 90, r::text);
  r := pg_temp.apply(pg_temp.lines(pg_temp.d(6) || 'T22:56/' || pg_temp.d(5) || 'T22:58', pg_temp.d(5),'T2','4'));
  perform pg_temp.ok('Con período, más unidades que lo cargado antes descuenta la diferencia',
    (r->>'topped')::int = 1 and pg_temp.stock('T2') = 88, r::text);
  r := pg_temp.apply(pg_temp.lines(pg_temp.d(5) || 'T22:58/' || pg_temp.d(4) || 'T22:58', pg_temp.d(5),'T2','1'));
  perform pg_temp.ok('Un período siguiente con la cola de ese día suma aparte', (r->>'applied_lines')::int = 1 and pg_temp.stock('T2') = 87, r::text);

  -- 7. Validaciones
  v_msg := pg_temp.try('adm', format('select public.inv_apply_sales(%L, %L, %L::jsonb)', gen_random_uuid(), pg_temp.g('A'),
    pg_temp.lines('ayer', pg_temp.d(1),'T1','1')));
  perform pg_temp.ok('Un período mal escrito se rechaza', v_msg = 'inv:invalid_period', v_msg);
  v_msg := pg_temp.try('adm', format('select public.inv_apply_sales(%L, %L, %L::jsonb)', gen_random_uuid(), pg_temp.g('A'),
    pg_temp.lines(pg_temp.d(1) || 'T10:00/' || pg_temp.d(2) || 'T10:00', pg_temp.d(1),'T1','1')));
  perform pg_temp.ok('Un período que termina antes de empezar se rechaza', v_msg = 'inv:invalid_period', v_msg);
  v_msg := pg_temp.try('adm', format('select public.sales_history_save(%L, %L::jsonb)', pg_temp.g('A'), pg_temp.lines('x/y', pg_temp.d(1),'T1','1')));
  perform pg_temp.ok('Ventas también rechaza un período mal escrito', v_msg = 'inv:invalid_period', v_msg);
  perform pg_temp.ok('La función de relación de períodos no es para anónimos',
    not has_function_privilege('anon', 'public.sales_period_rel(text, text)', 'execute'), 'anon');
end $$;

do $$ begin raise notice 'VENTAS POR PERÍODO: TODAS LAS PRUEBAS PASARON'; end $$;
rollback;
