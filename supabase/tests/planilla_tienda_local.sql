-- Prueba de 20270128120000_planilla_tienda.sql (planilla de tienda desde el portal).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/planilla_tienda_local.sql

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000fa01'::uuid as company_a,
  '00000000-0000-0000-0000-00000000fa02'::uuid as company_b,
  '00000000-0000-0000-0000-000000000aa1'::uuid as admin_a,
  '00000000-0000-0000-0000-000000000aa2'::uuid as admin_b,
  '00000000-0000-0000-0000-000000000ab1'::uuid as caro,
  '00000000-0000-0000-0000-000000000ac1'::uuid as dani,
  '00000000-0000-0000-0000-00000000bbb1'::uuid as req1,
  '00000000-0000-0000-0000-00000000bbb2'::uuid as req2,
  to_char((now() at time zone 'America/Santiago')::date, 'YYYY-MM-DD') as d_today,
  to_char((now() at time zone 'America/Santiago')::date - 1, 'YYYY-MM-DD') as d_yday,
  to_char((now() at time zone 'America/Santiago')::date - 10, 'YYYY-MM-DD') as d_old;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid' from ids, lateral unnest(array[admin_a, admin_b, caro, dani]) u;
insert into public.profiles (id, display_name, active)
select admin_a, 'Admin Tienda', true from ids union all select admin_b, 'Admin Otra', true from ids
on conflict (id) do update set display_name = excluded.display_name, active = true;
insert into public.companies (id, name) select company_a, 'Empresa Tienda' from ids union all select company_b, 'Empresa Otra' from ids;
insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a, 'ADMIN', null, true from ids union all
select company_b, admin_b, 'ADMIN', null, true from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select caro, company_a, 't1', 'caro@example.invalid', 'Caro Demo' from ids union all
select dani, company_a, 't2', 'dani@example.invalid', 'Dani Demo' from ids;
-- Estado: trabajadoras, orden de la planilla, un conteo de la vitrina y dos entregas (una antes y otra después).
insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'main', jsonb_build_object(
  'employees', jsonb_build_array(
    jsonb_build_object('id', 't1', 'name', 'Caro Demo', 'area', 'Tienda'),
    jsonb_build_object('id', 't2', 'name', 'Dani Demo', 'area', 'Tienda'),
    jsonb_build_object('id', 't3', 'name', 'Ex Demo', 'area', 'Tienda', 'active', false)),
  'cigOrder', jsonb_build_array('AZUL', 'ROJO'),
  'cigCounts', jsonb_build_array(jsonb_build_object('id', 'cc1', 'date', d_old, 'time', '08:00', 'counts', jsonb_build_object('ROJO', 5, 'AZUL', 3))),
  'cigDeliveries', jsonb_build_array(
    jsonb_build_object('id', 'cd0', 'date', d_old, 'time', '07:00', 'items', jsonb_build_array(jsonb_build_object('code', 'ROJO', 'qty', 99))),
    jsonb_build_object('id', 'cd1', 'date', d_yday, 'time', '16:00', 'items', jsonb_build_array(jsonb_build_object('code', 'ROJO', 'cartons', 1, 'factor', 10, 'qty', 10))))
), now() from ids;
insert into public.inv_inventories (id, company_id, code, name, area, control_unit)
select '00000000-0000-0000-0000-00000000c001', company_a, 'cigarrillos', 'Cigarrillos', 'TIENDA', 'cajetilla' from ids;
insert into public.inv_products (company_id, inventory_id, code, name, category, control_unit, receive_factor, active)
select company_a, '00000000-0000-0000-0000-00000000c001', c, n, cat, 'cajetilla', f, act
from ids, (values ('ROJO', 'Cigarrillo Demo Rojo 20', '', 10, true), ('AZUL', 'Cigarrillo Demo Azul 20', '', 10, true),
  ('GO1', 'GO 1000 Demo Menta', 'Vapers', 1, true), ('OLD', 'Cigarrillo Demo Viejo', '', 10, false)) v(c, n, cat, f, act);

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;

-- 1. Info: productos en el orden de la planilla, vapers marcados, saldo del último conteo y lo repuesto después.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.caro);
  r := public.worker_tienda_info();
  if r->>'area' <> 'TIENDA' or r->>'prefix' <> ids.company_a::text || '/' || ids.caro::text then raise exception 'FAIL info: %', r; end if;
  if (select string_agg(p->>'code', ',') from jsonb_array_elements(r->'products') p) <> 'AZUL,ROJO,GO1' then
    raise exception 'FAIL orden de productos: %', r->'products';
  end if;
  if not (select (p->>'vaper')::boolean from jsonb_array_elements(r->'products') p where p->>'code' = 'GO1')
     or (select (p->>'vaper')::boolean from jsonb_array_elements(r->'products') p where p->>'code' = 'ROJO') then
    raise exception 'FAIL vapers: %', r->'products';
  end if;
  if r->'prev'->>'source' <> 'conteo' or (r->'prev'->'counts'->>'ROJO')::int <> 5 then raise exception 'FAIL saldo anterior: %', r->'prev'; end if;
  if jsonb_array_length(r->'deliveries') <> 1 or r->'deliveries'->0->>'date' <> ids.d_yday then raise exception 'FAIL entregas: %', r->'deliveries'; end if;
  if (select string_agg(p->>'name', ',') from jsonb_array_elements(r->'people') p) <> 'Caro Demo,Dani Demo' then raise exception 'FAIL personas: %', r->'people'; end if;
  reset role;
  raise notice 'PASS tienda: info con productos, saldo, repuesto y personas';
end $$;

-- 2. Enviar: el servidor recalcula; compras cuentan como rendido, el consumo no; reintento sin duplicar.
do $$
declare ids record; r jsonb; r2 jsonb; row public.tienda_planillas; pre text;
begin
  select * into ids from pg_temp.ids;
  pre := ids.company_a::text || '/' || ids.caro::text || '/' || ids.d_today || '/';
  perform pg_temp.as_user(ids.caro);
  r := public.worker_tienda_submit(ids.req1, jsonb_build_object(
    'shift_date', ids.d_today, 'shift_code', 'C', 'rendible', '300000', 'rendible_photo', pre || 'p.jpg',
    'counts', jsonb_build_object('ROJO', '12', 'AZUL', 2, 'GO1', '0'),
    'brinks', jsonb_build_array(jsonb_build_object('voucher', '1', 'amount', '100000')),
    'envelope', jsonb_build_object('20000', '2', '1000', 3),
    'compras', jsonb_build_array(jsonb_build_object('supplier', 'Proveedor Demo', 'invoice', '235150', 'amount', '141700', 'photo', pre || 'f.jpg')),
    'consumos', jsonb_build_array(jsonb_build_object('employee_id', 't2', 'amount', '2690', 'detail', 'bebida')),
    'note', 'Falta cambio'));
  -- 100000 + 43000 + 141700 − 300000 = −15300
  if (r->>'difference')::int <> -15300 or (r->>'already')::boolean then raise exception 'FAIL envío: %', r; end if;
  r2 := public.worker_tienda_submit(ids.req1, jsonb_build_object('shift_date', ids.d_today, 'shift_code', 'C', 'rendible', '1'));
  if not (r2->>'already')::boolean or r2->>'id' <> r->>'id' then raise exception 'FAIL reintento: %', r2; end if;
  reset role;
  select * into row from public.tienda_planillas where id = (r->>'id')::uuid;
  if row.envelope_total <> 43000 or row.purchases_total <> 141700 or row.consumption_total <> 2690 or row.employee_name <> 'Caro Demo'
     or (row.counts->>'ROJO')::int <> 12 or row.data->'consumos'->0->>'name' <> 'Dani Demo' then
    raise exception 'FAIL fila: %', row;
  end if;
  raise notice 'PASS tienda: totales en el servidor, compras como rendido y reintento sin duplicar';
end $$;

-- 3. Después de una planilla, «había» es su saldo y solo cuenta lo repuesto después.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.dani);
  r := public.worker_tienda_info();
  if r->'prev'->>'source' <> 'planilla' or (r->'prev'->'counts'->>'ROJO')::int <> 12 or r->'prev'->>'by' !~ 'Caro Demo' then
    raise exception 'FAIL saldo desde la planilla: %', r->'prev';
  end if;
  if jsonb_array_length(r->'deliveries') <> 0 then raise exception 'FAIL entregas después de la planilla: %', r->'deliveries'; end if;
  if jsonb_array_length(r->'recent') <> 0 then raise exception 'FAIL las últimas son solo mías'; end if;
  reset role;
  raise notice 'PASS tienda: el saldo sigue de una planilla a la siguiente';
end $$;

-- 4. Validaciones.
do $$
declare ids record; msg text; base jsonb;
begin
  select * into ids from pg_temp.ids;
  base := jsonb_build_object('shift_date', ids.d_today, 'shift_code', 'B', 'rendible', '1000');
  perform pg_temp.as_user(ids.dani);
  begin perform public.worker_tienda_submit(gen_random_uuid(), base || jsonb_build_object('shift_date', ids.d_old)); raise exception 'FAIL fecha vieja';
  exception when sqlstate '22023' then null; end;
  begin perform public.worker_tienda_submit(gen_random_uuid(), base || jsonb_build_object('counts', jsonb_build_object('ROJO', '-1'))); raise exception 'FAIL saldo negativo';
  exception when sqlstate '22023' then null; end;
  begin perform public.worker_tienda_submit(gen_random_uuid(), base || jsonb_build_object('compras', jsonb_build_array(jsonb_build_object('supplier', '', 'amount', '10')))); raise exception 'FAIL compra sin proveedor';
  exception when sqlstate '22023' then null; end;
  begin perform public.worker_tienda_submit(gen_random_uuid(), base || jsonb_build_object('consumos', jsonb_build_array(jsonb_build_object('employee_id', 'zz', 'amount', '10')))); raise exception 'FAIL consumo de alguien que no existe';
  exception when sqlstate '22023' then get stacked diagnostics msg = message_text; if msg !~ 'trabajadora' then raise exception 'FAIL mensaje consumo: %', msg; end if; end;
  begin perform public.worker_tienda_submit(gen_random_uuid(), base || jsonb_build_object('compras', jsonb_build_array(jsonb_build_object('supplier', 'X', 'amount', '10', 'photo', ids.company_a::text || '/' || ids.caro::text || '/x.jpg')))); raise exception 'FAIL foto de otra';
  exception when sqlstate '22023' then null; end;
  perform public.worker_tienda_submit(ids.req2, base);
  begin perform public.worker_tienda_submit(gen_random_uuid(), base); raise exception 'FAIL turno repetido';
  exception when sqlstate '22023' then get stacked diagnostics msg = message_text; if msg !~ 'Ya enviaste' then raise exception 'FAIL mensaje repetido: %', msg; end if; end;
  reset role;
  raise notice 'PASS tienda: validaciones';
end $$;

-- 5. Visibilidad: solo la administración de la empresa lee las planillas.
do $$
declare ids record; n int;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.admin_a);
  select count(*) into n from public.tienda_planillas; if n <> 2 then raise exception 'FAIL admin ve %', n; end if;
  reset role;
  perform pg_temp.as_user(ids.admin_b);
  select count(*) into n from public.tienda_planillas; if n <> 0 then raise exception 'FAIL otra empresa ve %', n; end if;
  reset role;
  perform pg_temp.as_user(ids.caro);
  select count(*) into n from public.tienda_planillas; if n <> 0 then raise exception 'FAIL la cajera lee la tabla: %', n; end if;
  begin insert into public.tienda_planillas (company_id, request_id, employee_id, shift_date, shift_code, rendible)
    values (ids.company_a, gen_random_uuid(), 't1', current_date, 'B', 1); raise exception 'FAIL insert directo';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS tienda: visibilidad';
end $$;

-- 6. Revisión: solo administración; guarda faltante y conteo.
do $$
declare ids record; r jsonb; v uuid;
begin
  select * into ids from pg_temp.ids;
  select id into v from public.tienda_planillas where request_id = ids.req1;
  perform pg_temp.as_user(ids.admin_a);
  r := public.tienda_planilla_review(ids.company_a, v, jsonb_build_object('reviewed', true, 'note', 'Ok', 'shortage_id', 'sh1', 'count_id', 'cc9'), 'Admin');
  if r->>'reviewed_at' is null or r->'links'->>'count_id' <> 'cc9' or r->'links'->>'shortage_id' <> 'sh1' then raise exception 'FAIL revisión: %', r; end if;
  r := public.tienda_planilla_review(ids.company_a, v, jsonb_build_object('reviewed', false), 'Admin');
  if r->>'reviewed_at' is not null or r->'links'->>'count_id' <> 'cc9' then raise exception 'FAIL volver a pendiente: %', r; end if;
  reset role;
  perform pg_temp.as_user(ids.admin_b);
  begin perform public.tienda_planilla_review(ids.company_a, v, '{"reviewed":true}', 'X'); raise exception 'FAIL otra empresa revisa';
  exception when sqlstate '42501' then null; end;
  reset role;
  perform pg_temp.as_user(ids.caro);
  begin perform public.tienda_planilla_review(ids.company_a, v, '{"reviewed":true}', 'X'); raise exception 'FAIL cajera revisa';
  exception when sqlstate '42501' then null; end;
  reset role;
  raise notice 'PASS tienda: revisión';
end $$;

rollback;
