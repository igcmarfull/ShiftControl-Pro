-- Pruebas de las migraciones 20261210120000_cash_control.sql, 20261211120000_cash_aramco.sql y 20261214120000_cash_tienda_pagos.sql (Centro de Control de Efectivo).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas. Usa empresas, usuarios, trabajadoras,
-- RUT y montos ficticios dentro de una transacción que termina en ROLLBACK. No ejecutar contra producción.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/efectivo_local.sql

begin;

create temp table ctx (k text primary key, v text);
grant all on ctx to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000a0001', 'admin-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000a0002', 'jefa-tienda@example.invalid'),
  ('00000000-0000-0000-0000-0000000a0003', 'jefa-isla@example.invalid'),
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
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000b0001', 'ADMIN', null, true);
insert into ctx values
  ('A', '00000000-0000-0000-0000-00000000000a'), ('B', '00000000-0000-0000-0000-00000000000b'),
  ('adm', '00000000-0000-0000-0000-0000000a0001'), ('jt', '00000000-0000-0000-0000-0000000a0002'),
  ('ji', '00000000-0000-0000-0000-0000000a0003'), ('admB', '00000000-0000-0000-0000-0000000b0001'),
  ('d1', ((now() at time zone 'America/Santiago')::date - 3)::text),
  ('d2', ((now() at time zone 'America/Santiago')::date - 2)::text);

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
create function pg_temp.n(p_user text, p_sql text) returns integer language sql as $$
  select (pg_temp.call(p_user, 'select to_jsonb(count(*)) from (' || p_sql || ') q')#>>'{}')::int $$;
-- Transacción Brink's de prueba
create function pg_temp.tx(p_id text, p_amount bigint, p_hm text, p_day text default null, p_kind text default 'sin_atribuir', p_emp text default null)
returns jsonb language sql as $$
  select jsonb_build_object('tx_id', p_id, 'machine', '9999', 'point', 'PUNTO DE PRUEBA', 'service', 'S1', 'user_ref', '111111111',
    'user_name', 'USUARIA PRUEBA', 'amount', p_amount, 'dc', 0, 'started_at', coalesce(p_day, pg_temp.g('d1')) || 'T' || p_hm || ':00',
    'ended_at', coalesce(p_day, pg_temp.g('d1')) || 'T' || p_hm || ':30', 'brinks_at', coalesce(p_day, pg_temp.g('d1')) || 'T' || p_hm || ':59',
    'deposit_date', coalesce(p_day, pg_temp.g('d1')), 'operational_date', coalesce(p_day, pg_temp.g('d1')), 'shift', 'C',
    'kind', p_kind, 'employee_id', p_emp) $$;
create function pg_temp.hash(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;

do $$
declare r jsonb; v_msg text; v_imp text; v_tx text; v_env text; v_env2 text; v_link text; v_adj text; v_lines text;
begin
  v_lines := jsonb_build_array(
    jsonb_build_object('worker', 'Ana Prueba Uno', 'employee_id', 'e01', 'method', 'Efectivo', 'sales', 500000, 'cash', 500000),
    jsonb_build_object('worker', 'Ana Prueba Uno', 'employee_id', 'e01', 'method', 'Visa Electron', 'sales', 120000, 'cash', 0),
    jsonb_build_object('worker', 'Berta Prueba Dos', 'method', 'Efectivo', 'sales', 300000, 'cash', 300000))::text;

  -- iTam
  r := pg_temp.call('adm', format($q$select public.cash_import_itam(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'itam1.xls', 'file_hash', pg_temp.hash('itam1'), 'closure', '100-1', 'operational_date', pg_temp.g('d1')), v_lines));
  perform pg_temp.ok('Importa el reporte iTam', (r->>'duplicate')::boolean = false and (r->>'lines')::int = 3 and (r->>'cash')::bigint = 800000, r::text);
  perform pg_temp.put('itam1', r->>'import_id');
  r := pg_temp.call('adm', format($q$select public.cash_import_itam(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'itam1 copia.xls', 'file_hash', pg_temp.hash('itam1'), 'closure', '100-1', 'operational_date', pg_temp.g('d1')), v_lines));
  perform pg_temp.ok('El mismo archivo iTam dos veces no duplica', (r->>'duplicate')::boolean and pg_temp.n('adm', 'select 1 from public.cash_itam_lines') = 3, r::text);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_itam(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'otro.xls', 'file_hash', pg_temp.hash('itam1b'), 'closure', '100-1', 'operational_date', pg_temp.g('d1')), v_lines));
  perform pg_temp.ok('Otro archivo con el mismo cierre se rechaza', v_msg = 'inv:closure_exists', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_itam(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'f.xls', 'file_hash', pg_temp.hash('itam-f'), 'closure', '101-1', 'operational_date', (now() at time zone 'America/Santiago')::date + 5), v_lines));
  perform pg_temp.ok('Una jornada futura se rechaza', v_msg = 'inv:invalid_date', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_itam(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'r.xls', 'file_hash', pg_temp.hash('itam-r'), 'closure', '102-1', 'operational_date', pg_temp.g('d2')),
    jsonb_build_array(jsonb_build_object('worker', 'X', 'method', 'Efectivo', 'cash', 1), jsonb_build_object('worker', 'X', 'method', 'Efectivo', 'cash', 2))::text));
  perform pg_temp.ok('Una trabajadora con el mismo medio repetido se rechaza', v_msg = 'inv:duplicate_line', v_msg);
  perform pg_temp.ok('Si falla una línea no queda nada del reporte', pg_temp.n('adm', $q$select 1 from public.cash_imports where closure = '102-1'$q$) = 0);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_itam(%L, %L::jsonb, '[]'::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'v.xls', 'file_hash', pg_temp.hash('itam-v'), 'closure', '103-1', 'operational_date', pg_temp.g('d2'))));
  perform pg_temp.ok('Un reporte vacío se rechaza', v_msg = 'inv:lines_required', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_itam_identify(%L, %L, 'Berta Prueba Dos', 'e02')$q$, pg_temp.g('A'), pg_temp.g('itam1')));
  perform pg_temp.ok('Identifica a una trabajadora del reporte', (r->>'lines')::int = 1 and
    pg_temp.n('adm', $q$select 1 from public.cash_itam_lines where employee_id = 'e02'$q$) = 1, r::text);

  -- Brink's
  r := pg_temp.call('adm', format($q$select public.cash_import_brinks(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'brinks1.xlsx', 'file_hash', pg_temp.hash('brinks1')),
    jsonb_build_array(pg_temp.tx('T1', 300000, '15:10', null, 'trabajadora', 'e01'), pg_temp.tx('T2', 200000, '16:00'), pg_temp.tx('T3', 450000, '23:04'))::text));
  perform pg_temp.ok('Importa el historial Brink''s', (r->>'inserted')::int = 3 and (r->>'total')::bigint = 950000, r::text);
  perform pg_temp.put('br1', r->>'import_id');
  r := pg_temp.call('adm', format($q$select public.cash_import_brinks(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'brinks1.xlsx', 'file_hash', pg_temp.hash('brinks1')), jsonb_build_array(pg_temp.tx('T1', 300000, '15:10'))::text));
  perform pg_temp.ok('El mismo archivo Brink''s dos veces no duplica', (r->>'duplicate')::boolean and pg_temp.n('adm', 'select 1 from public.cash_brinks_tx') = 3, r::text);
  r := pg_temp.call('adm', format($q$select public.cash_import_brinks(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'brinks-semana.xlsx', 'file_hash', pg_temp.hash('brinks2')),
    jsonb_build_array(pg_temp.tx('T1', 300000, '15:10'), pg_temp.tx('T2', 200000, '16:00'), pg_temp.tx('T4', 100000, '10:00', pg_temp.g('d2')))::text));
  perform pg_temp.ok('Un archivo que se traslapa agrega solo las transacciones nuevas', (r->>'inserted')::int = 1 and (r->>'skipped')::int = 2
    and pg_temp.n('adm', 'select 1 from public.cash_brinks_tx') = 4, r::text);
  perform pg_temp.ok('Lo ya atribuido no se pisa al reimportar', pg_temp.n('adm', $q$select 1 from public.cash_brinks_tx where tx_id = 'T1' and kind = 'trabajadora' and employee_id = 'e01'$q$) = 1);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_brinks(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'raro.xlsx', 'file_hash', pg_temp.hash('brinks3')),
    jsonb_build_array(pg_temp.tx('T9', 5000, '11:00'), pg_temp.tx('T2', 999999, '16:00'))::text));
  perform pg_temp.ok('Una transacción existente con otro monto rechaza el archivo', v_msg = 'inv:tx_conflict', v_msg);
  perform pg_temp.ok('Y no queda nada de ese archivo', pg_temp.n('adm', $q$select 1 from public.cash_brinks_tx where tx_id = 'T9'$q$) = 0
    and pg_temp.n('adm', $q$select 1 from public.cash_imports where file_name = 'raro.xlsx'$q$) = 0);
  r := pg_temp.call('adm', format($q$select public.cash_import_brinks(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'dup.xlsx', 'file_hash', pg_temp.hash('brinks4')),
    jsonb_build_array(pg_temp.tx('T7', 5000, '11:00', pg_temp.g('d2')), pg_temp.tx('T7', 5000, '11:00', pg_temp.g('d2')))::text));
  perform pg_temp.ok('Una transacción repetida dentro del archivo se cuenta una vez', (r->>'inserted')::int = 1 and (r->>'skipped')::int = 1
    and pg_temp.n('adm', $q$select 1 from public.cash_brinks_tx where tx_id = 'T7'$q$) = 1, r::text);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_brinks(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'neg.xlsx', 'file_hash', pg_temp.hash('brinks5')), jsonb_build_array(pg_temp.tx('T8', -5, '11:00'))::text));
  perform pg_temp.ok('Un monto negativo se rechaza', v_msg = 'inv:invalid_line', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_brinks(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'sin-huella.xlsx', 'file_hash', 'abc'), jsonb_build_array(pg_temp.tx('T8', 5, '11:00'))::text));
  perform pg_temp.ok('Un archivo sin huella válida se rechaza', v_msg = 'inv:invalid_file', v_msg);

  -- Atribución
  select id::text into v_tx from public.cash_brinks_tx where tx_id = 'T2';
  perform pg_temp.put('T2', v_tx);
  v_msg := pg_temp.try('adm', format($q$select public.cash_brinks_attribute(%L, %L, 'trabajadora', null, null, null, null)$q$, pg_temp.g('A'), v_tx));
  perform pg_temp.ok('Atribuir a trabajadora exige elegirla', v_msg = 'inv:employee_required', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_brinks_attribute(%L, %L, 'trabajadora', 'e02', null, 'B', 'Confirmado con la jefa de isla')$q$, pg_temp.g('A'), v_tx));
  perform pg_temp.ok('Atribuye un depósito a una trabajadora', r->>'employee_id' = 'e02', r::text);
  perform pg_temp.ok('La atribución guarda antes y después en la auditoría', pg_temp.n('adm',
    $q$select 1 from public.inv_audit where action = 'cash.brinks.attribute' and details#>>'{antes,kind}' = 'sin_atribuir' and details#>>'{despues,employee_id}' = 'e02'$q$) = 1);

  -- Alias
  r := pg_temp.call('adm', format($q$select public.cash_alias_save(%L, 'brinks', 'id:77777777', 'e02', true)$q$, pg_temp.g('A')));
  perform pg_temp.ok('Confirma una equivalencia', r->>'employee_id' = 'e02', r::text);
  r := pg_temp.call('adm', format($q$select public.cash_alias_save(%L, 'brinks', 'id:77777777', 'e02', false)$q$, pg_temp.g('A')));
  perform pg_temp.ok('Desactivar una equivalencia la conserva', (r->>'active')::boolean = false and pg_temp.n('adm', 'select 1 from public.cash_aliases') = 1, r::text);
  v_msg := pg_temp.try('adm', format($q$select public.cash_alias_save(%L, 'brinks', 'parecido', 'e02', true)$q$, pg_temp.g('A')));
  perform pg_temp.ok('Una clave de equivalencia inválida se rechaza', v_msg = 'inv:invalid_key', v_msg);

  -- Sobres
  r := pg_temp.call('adm', format($q$select public.cash_envelope_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('folio', 'B-001', 'employee_id', 'e02', 'operational_date', pg_temp.g('d1'), 'shift', 'A', 'declared', 300000)));
  perform pg_temp.ok('Registra un sobre recibido', r->>'status' = 'recibido', r::text);
  v_env := r->>'id';
  v_msg := pg_temp.try('adm', format($q$select public.cash_envelope_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('folio', 'B-001', 'employee_id', 'e01', 'operational_date', pg_temp.g('d1'), 'declared', 1)));
  perform pg_temp.ok('Un folio repetido se rechaza', v_msg = 'inv:folio_exists', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_envelope_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('folio', 'B-009', 'employee_id', 'e01', 'operational_date', pg_temp.g('d1'), 'shift', 'D', 'declared', 1)));
  perform pg_temp.ok('Un turno que no es A, B o C se rechaza', v_msg = 'inv:invalid_envelope', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_envelope_verify(%L, %L, 290000, null)$q$, pg_temp.g('A'), v_env));
  perform pg_temp.ok('Un conteo distinto exige nota', v_msg = 'inv:note_required', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_envelope_verify(%L, %L, 290000, 'Faltan 10 mil, avisado a la trabajadora')$q$, pg_temp.g('A'), v_env));
  perform pg_temp.ok('El sobre queda observado con lo contado', r->>'status' = 'observado' and (r->>'counted')::bigint = 290000, r::text);
  r := pg_temp.call('adm', format($q$select public.cash_envelope_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('folio', 'B-002', 'employee_id', 'e01', 'operational_date', pg_temp.g('d1'), 'shift', 'C', 'declared', 200000, 'counted', 200000)));
  perform pg_temp.ok('Un sobre contado al recibirlo queda verificado', r->>'status' = 'verificado', r::text);
  v_env2 := r->>'id';

  -- Custodia
  r := pg_temp.call('adm', format($q$select public.cash_custody_move(%L, 'inicial', %L, 50000, 'Saldo al iniciar el control')$q$, pg_temp.g('A'), pg_temp.g('d1')));
  perform pg_temp.ok('Registra el saldo inicial de custodia', (r->>'amount')::bigint = 50000, r::text);
  v_msg := pg_temp.try('adm', format($q$select public.cash_custody_move(%L, 'inicial', %L, 1, 'otro saldo')$q$, pg_temp.g('A'), pg_temp.g('d1')));
  perform pg_temp.ok('No acepta un segundo saldo inicial', v_msg = 'inv:initial_exists', v_msg);
  select id::text into v_tx from public.cash_brinks_tx where tx_id = 'T3';
  perform pg_temp.put('T3', v_tx);
  v_msg := pg_temp.try('adm', format($q$select public.cash_custody_link(%L, %L, %L, 100000)$q$, pg_temp.g('A'), v_tx, v_env));
  perform pg_temp.ok('Solo un depósito de custodia lleva sobres', v_msg = 'inv:not_custody', v_msg);
  perform pg_temp.call('adm', format($q$select public.cash_brinks_attribute(%L, %L, 'custodia', null, null, null, 'Administración deposita sobres')$q$, pg_temp.g('A'), v_tx));
  r := pg_temp.call('adm', format($q$select public.cash_custody_link(%L, %L, %L, 290000)$q$, pg_temp.g('A'), v_tx, v_env));
  perform pg_temp.ok('Enlaza un sobre completo a la transferencia', (r->>'tx_remaining')::bigint = 160000 and (r->>'envelope_remaining')::bigint = 0, r::text);
  v_link := r->>'id';
  r := pg_temp.call('adm', format($q$select public.cash_custody_link(%L, %L, %L, 150000)$q$, pg_temp.g('A'), v_tx, v_env2));
  perform pg_temp.ok('Enlaza parte de otro sobre (transferencia parcial)', (r->>'tx_remaining')::bigint = 10000 and (r->>'envelope_remaining')::bigint = 50000, r::text);
  v_msg := pg_temp.try('adm', format($q$select public.cash_custody_link(%L, %L, %L, 20000)$q$, pg_temp.g('A'), v_tx, v_env2));
  perform pg_temp.ok('No se enlaza más que el monto de la transferencia', v_msg = 'inv:over_tx', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_custody_link(%L, %L, %L, 1)$q$, pg_temp.g('A'), v_tx, v_env));
  perform pg_temp.ok('No se enlaza más de lo que tiene el sobre', v_msg like 'inv:over_%', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_brinks_attribute(%L, %L, 'trabajadora', 'e01', null, null, null)$q$, pg_temp.g('A'), v_tx));
  perform pg_temp.ok('Un depósito con sobres enlazados sigue siendo de custodia', v_msg = 'inv:has_links', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_envelope_void(%L, %L, 'Error de registro')$q$, pg_temp.g('A'), v_env));
  perform pg_temp.ok('Un sobre enlazado no se anula', v_msg = 'inv:has_links', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_envelope_verify(%L, %L, 100000, 'Recuento corregido')$q$, pg_temp.g('A'), v_env2));
  perform pg_temp.ok('Un recuento no puede quedar bajo lo ya transferido', v_msg = 'inv:below_links', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_custody_link_void(%L, %L, 'Enlace equivocado')$q$, pg_temp.g('A'), v_link));
  perform pg_temp.ok('Un enlace se anula con motivo y queda registrado', (r->>'voided')::boolean and pg_temp.n('adm', 'select 1 from public.cash_custody_links') = 2, r::text);
  perform pg_temp.call('adm', format($q$select public.cash_custody_link(%L, %L, %L, 160000)$q$, pg_temp.g('A'), v_tx, v_env));

  -- Ajustes
  v_msg := pg_temp.try('adm', format($q$select public.cash_adjustment_request(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('employee_id', 'e02', 'operational_date', pg_temp.g('d1'), 'amount', 0, 'reason', 'Sin motivo real')));
  perform pg_temp.ok('Un ajuste en cero se rechaza', v_msg = 'inv:invalid_adjustment', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_adjustment_request(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('employee_id', 'e02', 'operational_date', pg_temp.g('d1'), 'amount', 10000, 'reason', 'Vale de caja por compra de insumos', 'document_ref', 'Boleta 123')));
  perform pg_temp.ok('Registra un ajuste pendiente', r->>'status' = 'pendiente', r::text);
  v_adj := r->>'id';
  v_msg := pg_temp.try('adm', format($q$select public.cash_adjustment_decide(%L, %L, 'rechazado', null)$q$, pg_temp.g('A'), v_adj));
  perform pg_temp.ok('Rechazar exige motivo', v_msg = 'inv:note_required', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_adjustment_decide(%L, %L, 'aprobado', 'Boleta revisada')$q$, pg_temp.g('A'), v_adj));
  perform pg_temp.ok('Aprueba el ajuste', r->>'status' = 'aprobado', r::text);
  v_msg := pg_temp.try('adm', format($q$select public.cash_adjustment_decide(%L, %L, 'rechazado', 'Cambio de opinión')$q$, pg_temp.g('A'), v_adj));
  perform pg_temp.ok('Un ajuste decidido no se vuelve a decidir', v_msg = 'inv:already_decided', v_msg);

  -- Cierre y reapertura
  v_msg := pg_temp.try('adm', format($q$select public.cash_day_set(%L, %L, 'cierre', null, null)$q$, pg_temp.g('A'), pg_temp.g('d1')));
  perform pg_temp.ok('Cerrar exige la foto de los totales', v_msg = 'inv:snapshot_required', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_day_set(%L, %L, 'cierre', 'Revisado con gerencia', '{"expected":800000,"difference":0}'::jsonb)$q$, pg_temp.g('A'), pg_temp.g('d1')));
  perform pg_temp.ok('Cierra la jornada', r->>'status' = 'cerrada' and (r#>>'{snapshot,expected}')::int = 800000, r::text);
  v_msg := pg_temp.try('adm', format($q$select public.cash_envelope_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('folio', 'B-003', 'employee_id', 'e01', 'operational_date', pg_temp.g('d1'), 'declared', 1000)));
  perform pg_temp.ok('Una jornada cerrada no acepta sobres', v_msg = 'inv:day_closed', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_brinks_attribute(%L, %L, 'otro', null, null, null, null)$q$, pg_temp.g('A'), pg_temp.g('T2')));
  perform pg_temp.ok('Una jornada cerrada no acepta cambios de atribución', v_msg = 'inv:day_closed', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_brinks_attribute(%L, %L, 'sin_atribuir', null, %L, null, null)$q$, pg_temp.g('A'),
    (select id from public.cash_brinks_tx where tx_id = 'T4'), pg_temp.g('d1')));
  perform pg_temp.ok('No se mueve un depósito hacia una jornada cerrada', v_msg = 'inv:day_closed', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_void(%L, %L, 'Archivo equivocado')$q$, pg_temp.g('A'), pg_temp.g('itam1')));
  perform pg_temp.ok('No se anula una importación de una jornada cerrada', v_msg = 'inv:day_closed', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_brinks(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'tarde.xlsx', 'file_hash', pg_temp.hash('brinks6')), jsonb_build_array(pg_temp.tx('T10', 5000, '12:00'))::text));
  perform pg_temp.ok('No entra un depósito nuevo a una jornada cerrada', v_msg = 'inv:day_closed', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_day_set(%L, %L, 'revision', null, null)$q$, pg_temp.g('A'), pg_temp.g('d1')));
  perform pg_temp.ok('Una jornada cerrada no pasa a revisión sin reabrirla', v_msg = 'inv:day_closed', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_day_set(%L, %L, 'reapertura', '', null)$q$, pg_temp.g('A'), pg_temp.g('d1')));
  perform pg_temp.ok('Reabrir exige motivo', v_msg = 'inv:reason_required', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_day_set(%L, %L, 'reapertura', 'Llegó un sobre atrasado', null)$q$, pg_temp.g('A'), pg_temp.g('d1')));
  perform pg_temp.ok('Reabre la jornada en revisión y conserva la foto del cierre', r->>'status' = 'en_revision' and r->'snapshot' is not null, r::text);
  perform pg_temp.ok('La reapertura queda en la auditoría con usuario, fecha y motivo', pg_temp.n('adm',
    $q$select 1 from public.inv_audit where action = 'cash.day.reapertura' and details->>'note' = 'Llegó un sobre atrasado' and user_id is not null and at is not null$q$) = 1);

  -- Anulación y reimportación
  r := pg_temp.call('adm', format($q$select public.cash_import_void(%L, %L, 'Archivo de prueba equivocado')$q$, pg_temp.g('A'), pg_temp.g('itam1')));
  perform pg_temp.ok('Anula una importación iTam sin borrarla', (r->>'voided')::boolean and pg_temp.n('adm', 'select 1 from public.cash_itam_lines') = 3
    and pg_temp.n('adm', 'select 1 from public.cash_imports where voided_at is not null and void_reason is not null') = 1, r::text);
  r := pg_temp.call('adm', format($q$select public.cash_import_itam(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'itam1.xls', 'file_hash', pg_temp.hash('itam1'), 'closure', '100-1', 'operational_date', pg_temp.g('d1')), v_lines));
  perform pg_temp.ok('Después de anular, el mismo archivo se puede volver a importar', (r->>'duplicate')::boolean = false, r::text);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_void(%L, %L, 'Archivo equivocado')$q$, pg_temp.g('A'), pg_temp.g('br1')));
  perform pg_temp.ok('No se anula un archivo Brink''s con sobres enlazados', v_msg = 'inv:has_links', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_import_void(%L, (select id from public.cash_imports where file_name = 'brinks-semana.xlsx'), 'Período equivocado')$q$, pg_temp.g('A')));
  perform pg_temp.ok('Anular un archivo Brink''s anula solo las transacciones que trajo nuevas',
    pg_temp.n('adm', 'select 1 from public.cash_brinks_tx where voided_at is null') = 4 and
    pg_temp.n('adm', $q$select 1 from public.cash_brinks_tx where tx_id = 'T4' and voided_at is not null$q$) = 1, r::text);
  r := pg_temp.call('adm', format($q$select public.cash_import_brinks(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'brinks-semana.xlsx', 'file_hash', pg_temp.hash('brinks2')),
    jsonb_build_array(pg_temp.tx('T1', 300000, '15:10'), pg_temp.tx('T2', 200000, '16:00'), pg_temp.tx('T4', 100000, '10:00', pg_temp.g('d2')))::text));
  perform pg_temp.ok('Reimportarlo devuelve la transacción anulada sin duplicarla', (r->>'inserted')::int = 1 and
    pg_temp.n('adm', 'select 1 from public.cash_brinks_tx') = 5 and pg_temp.n('adm', 'select 1 from public.cash_brinks_tx where voided_at is null') = 5, r::text);

  -- Permisos y aislamiento
  v_msg := pg_temp.try('jt', format($q$select public.cash_envelope_create(%L, '{}'::jsonb)$q$, pg_temp.g('A')));
  perform pg_temp.ok('La jefa de tienda no usa el control de efectivo', v_msg = 'inv:forbidden', v_msg);
  v_msg := pg_temp.try('ji', format($q$select public.cash_import_brinks(%L, '{}'::jsonb, '[]'::jsonb)$q$, pg_temp.g('A')));
  perform pg_temp.ok('La jefa de isla no importa depósitos', v_msg = 'inv:forbidden', v_msg);
  v_msg := pg_temp.try('admB', format($q$select public.cash_day_set(%L, %L, 'revision', null, null)$q$, pg_temp.g('A'), pg_temp.g('d2')));
  perform pg_temp.ok('Otra empresa no escribe en esta', v_msg like 'inv:%', v_msg);
  perform pg_temp.ok('La jefa de isla no ve depósitos, sobres ni reportes',
    pg_temp.n('ji', 'select 1 from public.cash_brinks_tx') + pg_temp.n('ji', 'select 1 from public.cash_envelopes') + pg_temp.n('ji', 'select 1 from public.cash_itam_lines') = 0);
  perform pg_temp.ok('Otra empresa no ve nada de esta',
    pg_temp.n('admB', 'select 1 from public.cash_brinks_tx') + pg_temp.n('admB', 'select 1 from public.cash_imports') + pg_temp.n('admB', 'select 1 from public.cash_days') = 0);
  v_msg := pg_temp.try('adm', format($q$insert into public.cash_envelopes (company_id, folio, employee_id, operational_date, declared, received_on, received_by)
    values (%L, 'X', 'e01', %L, 1, %L, %L)$q$, pg_temp.g('A'), pg_temp.g('d2'), pg_temp.g('d2'), pg_temp.g('adm')));
  perform pg_temp.ok('Nadie escribe directo en las tablas', v_msg ilike '%permission denied%', v_msg);
  v_msg := pg_temp.try('adm', $q$delete from public.cash_brinks_tx$q$);
  perform pg_temp.ok('Nadie borra directo', v_msg ilike '%permission denied%', v_msg);
  v_msg := pg_temp.try('adm', format('select public.cash_day_check(%L, %L)', pg_temp.g('A'), pg_temp.g('d1')));
  perform pg_temp.ok('Las ayudas internas no se pueden llamar', v_msg ilike '%permission denied%', v_msg);
  begin
    delete from public.cash_envelopes;
    perform pg_temp.ok('Ni el dueño de la base borra sobres', false);
  exception when others then
    get stacked diagnostics v_msg = message_text;
    perform pg_temp.ok('Ni el dueño de la base borra sobres', v_msg = 'inv:immutable', v_msg);
  end;

  -- Auditoría
  perform pg_temp.ok('Cada importación queda en la auditoría', pg_temp.n('adm', $q$select 1 from public.inv_audit where action like 'cash.import.%'$q$) >= 6);
  perform pg_temp.ok('Los sobres quedan en la auditoría', pg_temp.n('adm', $q$select 1 from public.inv_audit where action like 'cash.envelope.%'$q$) = 3);
end $$;

-- Resumen de estación de Aramco (migración 20261211120000_cash_aramco.sql)
create function pg_temp.ad(p_day text, p_dep bigint, p_vc bigint default 900000) returns jsonb language sql as $$
  select jsonb_build_object('day', p_day, 'local', 'CH0000 - ESTACIÓN DE PRUEBA', 'venta_consignada', p_vc, 'venta_electronica', 400000,
    'propina_vuelto', -1000, 'venta_efectivo', p_vc - 401000, 'efectivo_depositado', p_dep, 'ingresos_manuales', 0, 'pago_itam', 0,
    'deuda_efectivo', p_vc - 401000 - p_dep) $$;

do $$
declare r jsonb; v_msg text; v_imp text; v_days text;
begin
  v_days := jsonb_build_array(pg_temp.ad(pg_temp.g('d1'), 500000), pg_temp.ad(pg_temp.g('d2'), 450000, 0))::text;
  r := pg_temp.call('adm', format($q$select public.cash_import_aramco(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'resumen.xlsx', 'file_hash', pg_temp.hash('aramco1')), v_days));
  v_imp := r->>'import_id';
  perform pg_temp.ok('Importa el resumen de Aramco', (r->>'duplicate')::boolean = false and (r->>'days')::int = 2 and
    pg_temp.n('adm', 'select 1 from public.cash_aramco_days') = 2 and
    pg_temp.n('adm', format($q$select 1 from public.cash_imports where id = %L and kind = 'aramco' and rows_count = 2 and total = 950000
      and period_from = %L and period_to = %L$q$, v_imp, pg_temp.g('d1'), pg_temp.g('d2'))) = 1, r::text);
  r := pg_temp.call('adm', format($q$select public.cash_import_aramco(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'resumen.xlsx', 'file_hash', pg_temp.hash('aramco1')), v_days));
  perform pg_temp.ok('El mismo resumen dos veces no duplica', (r->>'duplicate')::boolean and pg_temp.n('adm', 'select 1 from public.cash_aramco_days') = 2, r::text);
  r := pg_temp.call('adm', format($q$select public.cash_import_aramco(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'resumen-nuevo.xlsx', 'file_hash', pg_temp.hash('aramco2')),
    jsonb_build_array(pg_temp.ad(pg_temp.g('d2'), 450000))::text));
  perform pg_temp.ok('Un resumen más nuevo se agrega sin cambiar el anterior',
    pg_temp.n('adm', 'select 1 from public.cash_aramco_days') = 3 and
    pg_temp.n('adm', format($q$select 1 from public.cash_aramco_days where import_id = %L and venta_consignada = 0$q$, v_imp)) = 1, r::text);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_aramco(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'r.xlsx', 'file_hash', pg_temp.hash('aramco3')), jsonb_build_array(pg_temp.ad(pg_temp.g('d1'), 1), pg_temp.ad(pg_temp.g('d1'), 2))::text));
  perform pg_temp.ok('Un día repetido rechaza el resumen completo', v_msg = 'inv:duplicate_day' and
    pg_temp.n('adm', $q$select 1 from public.cash_imports where kind = 'aramco'$q$) = 2, v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_aramco(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'r.xlsx', 'file_hash', pg_temp.hash('aramco3')), jsonb_build_array(pg_temp.ad('2099-01-01', 1))::text));
  perform pg_temp.ok('Un día futuro se rechaza', v_msg = 'inv:invalid_date', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_aramco(%L, %L::jsonb, '[]'::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'r.xlsx', 'file_hash', pg_temp.hash('aramco3'))));
  perform pg_temp.ok('Un resumen sin días se rechaza', v_msg = 'inv:days_required', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_import_void(%L, %L, 'Archivo equivocado')$q$, pg_temp.g('A'), v_imp));
  perform pg_temp.ok('Anular un resumen deja sus días guardados',
    pg_temp.n('adm', format($q$select 1 from public.cash_imports where id = %L and voided_at is not null$q$, v_imp)) = 1 and
    pg_temp.n('adm', 'select 1 from public.cash_aramco_days') = 3, r::text);
  v_msg := pg_temp.try('ji', format($q$select public.cash_import_aramco(%L, '{}'::jsonb, '[]'::jsonb)$q$, pg_temp.g('A')));
  perform pg_temp.ok('La jefa de isla no importa el resumen de Aramco', v_msg = 'inv:forbidden', v_msg);
  perform pg_temp.ok('Ni la jefa de isla ni otra empresa ven los días de Aramco',
    pg_temp.n('ji', 'select 1 from public.cash_aramco_days') + pg_temp.n('admB', 'select 1 from public.cash_aramco_days') = 0);
  v_msg := pg_temp.try('adm', $q$delete from public.cash_aramco_days$q$);
  perform pg_temp.ok('Nadie borra directo los días de Aramco', v_msg ilike '%permission denied%', v_msg);
  begin
    delete from public.cash_aramco_days;
    perform pg_temp.ok('Ni el dueño de la base borra días de Aramco', false);
  exception when others then
    get stacked diagnostics v_msg = message_text;
    perform pg_temp.ok('Ni el dueño de la base borra días de Aramco', v_msg = 'inv:immutable', v_msg);
  end;
  perform pg_temp.ok('Cada resumen de Aramco queda en la auditoría', pg_temp.n('adm', $q$select 1 from public.inv_audit where action = 'cash.import.aramco'$q$) = 2);
end $$;

-- Depósitos en el banco, liquidación Klap y explicación del Pago iTam (migración 20261214120000_cash_tienda_pagos.sql)
create function pg_temp.kt(p_code text, p_total bigint, p_day text default null) returns jsonb language sql as $$
  select jsonb_build_object('code', p_code, 'terminal', '9999999', 'branch_code', '1', 'sale_date', coalesce(p_day, pg_temp.g('d1')),
    'liquidation_date', coalesce(p_day, pg_temp.g('d1')), 'liquidation_number', 'L-1', 'payment_date', coalesce(p_day, pg_temp.g('d1')),
    'tx_type', 'VENTA', 'installments', 0, 'sale', p_total, 'tip', 0, 'total', p_total, 'commission', p_total / 100,
    'paid', p_total - p_total / 100, 'brand', 'MARCA', 'issuer', 'EMISOR') $$;

do $$
declare r jsonb; v_msg text; v_e1 text; v_e2 text; v_dep text; v_imp text; v_tx text; v_item text; v_txs text;
begin
  -- Sobres nuevos de tienda
  r := pg_temp.call('adm', format($q$select public.cash_envelope_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('folio', 'T-001', 'employee_id', 'e01', 'operational_date', pg_temp.g('d2'), 'declared', 200000, 'received_on', pg_temp.g('d2'))));
  v_e1 := r->>'id';
  r := pg_temp.call('adm', format($q$select public.cash_envelope_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('folio', 'T-002', 'employee_id', 'e02', 'operational_date', pg_temp.g('d2'), 'declared', 100000, 'received_on', pg_temp.g('d2'))));
  v_e2 := r->>'id';

  r := pg_temp.call('adm', format($q$select public.cash_bank_deposit_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('deposited_on', pg_temp.g('d2'), 'amount', 290000, 'bank', 'BANCO DE PRUEBA', 'reference', 'C-1',
      'photo_path', pg_temp.g('A') || '/x/comprobante.jpg',
      'links', jsonb_build_array(jsonb_build_object('envelope_id', v_e1, 'amount', 200000), jsonb_build_object('envelope_id', v_e2, 'amount', 100000)))));
  v_dep := r->>'id';
  perform pg_temp.ok('Registra un depósito en el banco con sus sobres y su diferencia',
    (r->>'envelopes')::int = 2 and (r->>'envelopes_amount')::bigint = 300000 and (r->>'difference')::bigint = -10000 and
    pg_temp.n('adm', 'select 1 from public.cash_bank_links') = 2, r::text);
  v_msg := pg_temp.try('adm', format($q$select public.cash_bank_deposit_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('deposited_on', pg_temp.g('d2'), 'amount', 1000, 'links', jsonb_build_array(jsonb_build_object('envelope_id', v_e1, 'amount', 1)))));
  perform pg_temp.ok('Un sobre ya depositado completo no se vuelve a usar', v_msg like 'inv:over_envelope%', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_bank_deposit_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('deposited_on', pg_temp.g('d2'), 'amount', 1000, 'photo_path', pg_temp.g('B') || '/x/c.jpg')));
  perform pg_temp.ok('Un comprobante de otra empresa se rechaza', v_msg = 'inv:invalid_receipt', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_bank_deposit_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('deposited_on', pg_temp.g('d1'), 'amount', 1000, 'links', jsonb_build_array(jsonb_build_object('envelope_id', v_e1, 'amount', 1)))));
  perform pg_temp.ok('Un depósito anterior a la jornada del sobre se rechaza', v_msg = 'inv:envelope_later', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_bank_deposit_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('deposited_on', '2099-01-01', 'amount', 1000)));
  perform pg_temp.ok('Un depósito con fecha futura se rechaza', v_msg = 'inv:invalid_date', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_bank_deposit_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('deposited_on', pg_temp.g('d2'), 'amount', 0)));
  perform pg_temp.ok('Un depósito sin monto se rechaza', v_msg = 'inv:invalid_amount', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_bank_deposit_void(%L, %L, 'no')$q$, pg_temp.g('A'), v_dep));
  perform pg_temp.ok('Anular un depósito pide motivo', v_msg = 'inv:reason_required', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_bank_deposit_void(%L, %L, 'Depósito mal ingresado')$q$, pg_temp.g('A'), v_dep));
  perform pg_temp.ok('Anular un depósito libera sus sobres sin borrar nada',
    (r->>'voided')::boolean and pg_temp.n('adm', 'select 1 from public.cash_bank_links where voided_at is not null') = 2 and
    public.cash_envelope_used(v_e1::uuid) = 0, r::text);
  r := pg_temp.call('adm', format($q$select public.cash_bank_deposit_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('deposited_on', pg_temp.g('d2'), 'amount', 150000, 'links', jsonb_build_array(jsonb_build_object('envelope_id', v_e1, 'amount', 150000)))));
  perform pg_temp.ok('Un sobre liberado se puede depositar de nuevo', public.cash_envelope_used(v_e1::uuid) = 150000, r::text);
  select id::text into v_tx from public.cash_brinks_tx where company_id = pg_temp.g('A')::uuid and kind = 'custodia' limit 1;
  v_msg := pg_temp.try('adm', format($q$select public.cash_custody_link(%L, %L, %L, 60000)$q$, pg_temp.g('A'), v_tx, v_e1));
  perform pg_temp.ok('Lo depositado en el banco ya no se puede enlazar a Brink''s', v_msg like 'inv:over%', v_msg);
  v_msg := pg_temp.try('ji', format($q$select public.cash_bank_deposit_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('deposited_on', pg_temp.g('d2'), 'amount', 1000)));
  perform pg_temp.ok('La jefa de isla no registra depósitos', v_msg = 'inv:forbidden', v_msg);
  perform pg_temp.ok('Otra empresa no ve los depósitos', pg_temp.n('admB', 'select 1 from public.cash_bank_deposits') + pg_temp.n('ji', 'select 1 from public.cash_bank_links') = 0);
  v_msg := pg_temp.try('adm', $q$delete from public.cash_bank_deposits$q$);
  perform pg_temp.ok('Nadie borra directo los depósitos', v_msg ilike '%permission denied%', v_msg);
  begin
    delete from public.cash_bank_links;
    perform pg_temp.ok('Ni el dueño de la base borra enlaces al banco', false);
  exception when others then
    get stacked diagnostics v_msg = message_text;
    perform pg_temp.ok('Ni el dueño de la base borra enlaces al banco', v_msg = 'inv:immutable', v_msg);
  end;

  -- Comprobantes
  perform set_config('request.jwt.claim.sub', pg_temp.g('adm'), true);
  perform pg_temp.ok('El comprobante de la propia empresa se puede subir', public.cash_can_use_receipt_path(pg_temp.g('A') || '/x/c.jpg'));
  perform pg_temp.ok('Un comprobante de otra empresa no', not public.cash_can_use_receipt_path(pg_temp.g('B') || '/x/c.jpg'));
  perform pg_temp.ok('Una ruta sin empresa no', not public.cash_can_use_receipt_path('c.jpg') and not public.cash_can_use_receipt_path('../c.jpg'));
  perform set_config('request.jwt.claim.sub', pg_temp.g('ji'), true);
  perform pg_temp.ok('La jefa de isla no ve comprobantes', not public.cash_can_use_receipt_path(pg_temp.g('A') || '/x/c.jpg'));

  -- Liquidación Klap
  v_txs := jsonb_build_array(pg_temp.kt('MC1', 10000), pg_temp.kt('MC2', 25000))::text;
  r := pg_temp.call('adm', format($q$select public.cash_import_klap(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'klap.csv', 'file_hash', pg_temp.hash('klap1')), v_txs));
  v_imp := r->>'import_id';
  perform pg_temp.ok('Importa la liquidación Klap', (r->>'inserted')::int = 2 and (r->>'total')::bigint = 35000 and
    pg_temp.n('adm', format($q$select 1 from public.cash_imports where id = %L and kind = 'klap' and rows_count = 2$q$, v_imp)) = 1, r::text);
  r := pg_temp.call('adm', format($q$select public.cash_import_klap(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'klap.csv', 'file_hash', pg_temp.hash('klap1')), v_txs));
  perform pg_temp.ok('El mismo archivo Klap dos veces no duplica', (r->>'duplicate')::boolean, r::text);
  r := pg_temp.call('adm', format($q$select public.cash_import_klap(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'klap2.csv', 'file_hash', pg_temp.hash('klap2')), jsonb_build_array(pg_temp.kt('MC2', 25000), pg_temp.kt('MC3', 5000))::text));
  perform pg_temp.ok('Un archivo que se traslapa cuenta solo lo nuevo', (r->>'inserted')::int = 1 and (r->>'skipped')::int = 1 and
    pg_temp.n('adm', 'select distinct t.code from public.cash_klap_tx t join public.cash_imports i on i.id = t.import_id where i.voided_at is null') = 3, r::text);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_klap(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'klap3.csv', 'file_hash', pg_temp.hash('klap3')), jsonb_build_array(pg_temp.kt('MC1', 99999))::text));
  perform pg_temp.ok('Una transacción con otro monto se rechaza sin fusionar', v_msg = 'inv:tx_conflict' and
    pg_temp.n('adm', $q$select 1 from public.cash_imports where kind = 'klap'$q$) = 2, v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_import_klap(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'klap3.csv', 'file_hash', pg_temp.hash('klap3')), jsonb_build_array(pg_temp.kt('MC9', 1), pg_temp.kt('MC9', 1))::text));
  perform pg_temp.ok('Una transacción repetida en el archivo se rechaza', v_msg = 'inv:duplicate_line', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_import_void(%L, %L, 'Archivo equivocado')$q$, pg_temp.g('A'), v_imp));
  perform pg_temp.ok('Anular una liquidación no borra nada ni pierde lo que trae otra vigente',
    pg_temp.n('adm', 'select distinct t.code from public.cash_klap_tx t join public.cash_imports i on i.id = t.import_id where i.voided_at is null') = 2 and pg_temp.n('adm', 'select 1 from public.cash_klap_tx') = 4, r::text);
  r := pg_temp.call('adm', format($q$select public.cash_import_klap(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'klap4.csv', 'file_hash', pg_temp.hash('klap4')), jsonb_build_array(pg_temp.kt('MC1', 10000))::text));
  perform pg_temp.ok('Reimportar recupera la transacción del archivo anulado', (r->>'inserted')::int = 1 and
    pg_temp.n('adm', 'select distinct t.code from public.cash_klap_tx t join public.cash_imports i on i.id = t.import_id where i.voided_at is null') = 3, r::text);
  perform pg_temp.ok('Ni la jefa de isla ni otra empresa ven la liquidación Klap',
    pg_temp.n('ji', 'select 1 from public.cash_klap_tx') + pg_temp.n('admB', 'select 1 from public.cash_klap_tx') = 0);
  v_msg := pg_temp.try('adm', $q$delete from public.cash_klap_tx$q$);
  perform pg_temp.ok('Nadie borra directo la liquidación Klap', v_msg ilike '%permission denied%', v_msg);

  -- Explicación del Pago iTam
  v_msg := pg_temp.try('adm', format($q$select public.cash_pago_itam_explain(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('aramco_day', pg_temp.g('d1'), 'kind', 'faltante', 'amount', 5000)));
  perform pg_temp.ok('Un faltante sin trabajadora se rechaza', v_msg = 'inv:employee_required', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_pago_itam_explain(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('aramco_day', pg_temp.g('d1'), 'kind', 'otro', 'amount', 5000)));
  perform pg_temp.ok('«Otro» sin nota se rechaza', v_msg = 'inv:note_required', v_msg);
  v_msg := pg_temp.try('adm', format($q$select public.cash_pago_itam_explain(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('aramco_day', pg_temp.g('d1'), 'kind', 'cualquiera', 'amount', 5000)));
  perform pg_temp.ok('Una causa desconocida se rechaza', v_msg = 'inv:invalid_kind', v_msg);
  r := pg_temp.call('adm', format($q$select public.cash_pago_itam_explain(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('aramco_day', pg_temp.g('d1'), 'kind', 'faltante', 'employee_id', 'e01', 'operational_date', pg_temp.g('d1'), 'amount', 5000)));
  v_item := r->>'id';
  perform pg_temp.call('adm', format($q$select public.cash_pago_itam_explain(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('aramco_day', pg_temp.g('d1'), 'kind', 'custodia', 'employee_id', 'e01', 'amount', 3000)));
  perform pg_temp.ok('Guarda las explicaciones; solo el faltante lleva trabajadora',
    pg_temp.n('adm', $q$select 1 from public.cash_pago_itam_items where employee_id is not null$q$) = 1 and
    pg_temp.n('adm', 'select 1 from public.cash_pago_itam_items') = 2);
  r := pg_temp.call('adm', format($q$select public.cash_pago_itam_explain_void(%L, %L, 'Era de otro día')$q$, pg_temp.g('A'), v_item));
  perform pg_temp.ok('Una explicación se anula con motivo sin borrarse',
    pg_temp.n('adm', 'select 1 from public.cash_pago_itam_items where voided_at is not null') = 1 and pg_temp.n('adm', 'select 1 from public.cash_pago_itam_items') = 2, r::text);
  v_msg := pg_temp.try('ji', format($q$select public.cash_pago_itam_explain(%L, '{}'::jsonb)$q$, pg_temp.g('A')));
  perform pg_temp.ok('La jefa de isla no explica el Pago iTam', v_msg = 'inv:forbidden', v_msg);
  perform pg_temp.ok('Otra empresa no ve las explicaciones', pg_temp.n('admB', 'select 1 from public.cash_pago_itam_items') = 0);
  begin
    delete from public.cash_pago_itam_items;
    perform pg_temp.ok('Ni el dueño de la base borra explicaciones', false);
  exception when others then
    get stacked diagnostics v_msg = message_text;
    perform pg_temp.ok('Ni el dueño de la base borra explicaciones', v_msg = 'inv:immutable', v_msg);
  end;

  -- Aramco detallado guarda los medios
  r := pg_temp.call('adm', format($q$select public.cash_import_aramco(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'detalle.xlsx', 'file_hash', pg_temp.hash('aramco-det')),
    jsonb_build_array(pg_temp.ad(pg_temp.g('d1'), 500000) || jsonb_build_object('venta_total', 1300000, 'venta_efectivo_pos', 500000,
      'diferencia_consignada', 0, 'medios', jsonb_build_object('klap', jsonb_build_object('venta', 400000, 'pago', 0))))::text));
  perform pg_temp.ok('El resumen detallado guarda el total y los medios de pago',
    pg_temp.n('adm', $q$select 1 from public.cash_aramco_days where venta_total = 1300000 and (medios->'klap'->>'venta')::int = 400000$q$) = 1, r::text);

  perform pg_temp.ok('Todo queda en la auditoría',
    pg_temp.n('adm', $q$select 1 from public.inv_audit where action in ('cash.bank.deposit', 'cash.bank.deposit.void', 'cash.import.klap',
      'cash.pago_itam.explain', 'cash.pago_itam.explain.void')$q$) = 9);
  perform pg_temp.ok('Las funciones nuevas no se ejecutan sin sesión',
    not has_function_privilege('anon', 'public.cash_bank_deposit_create(uuid,jsonb)', 'execute') and
    not has_function_privilege('anon', 'public.cash_import_klap(uuid,jsonb,jsonb)', 'execute') and
    not has_function_privilege('authenticated', 'public.cash_envelope_used(uuid)', 'execute'));
end $$;

-- Klap sumado por día (20261215120000_cash_klap_dias)
do $$
declare
  r jsonb;
  v_sql text := format($q$select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from public.cash_klap_days(%L, %L, %L) d$q$,
                       pg_temp.g('A'), pg_temp.g('d1'), pg_temp.g('d1'));
begin
  -- vigentes: MC2 y MC3 (klap2) y MC1 (klap4); klap1 está anulado
  r := pg_temp.call('adm', v_sql);
  perform pg_temp.ok('Klap por día suma una vez cada código de los archivos vigentes',
    jsonb_array_length(r) = 1 and (r->0->>'n')::int = 3 and (r->0->>'total')::bigint = 40000 and (r->0->>'commission')::bigint = 400
    and (r->0->>'paid')::bigint = 39600, r::text);
  perform pg_temp.call('adm', format($q$select public.cash_import_klap(%L, %L::jsonb, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('file_name', 'klap5.csv', 'file_hash', pg_temp.hash('klap5')),
    jsonb_build_array(pg_temp.kt('MC3', 5000), pg_temp.kt('MC4', 7000))::text));
  r := pg_temp.call('adm', v_sql);
  perform pg_temp.ok('Un código que está en dos archivos vigentes se cuenta una vez',
    (r->0->>'n')::int = 4 and (r->0->>'total')::bigint = 47000, r::text);
  r := pg_temp.call('adm', format($q$select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from public.cash_klap_days(%L, %L, %L) d$q$,
                                  pg_temp.g('A'), (pg_temp.g('d1')::date + 1)::text, (pg_temp.g('d1')::date + 5)::text));
  perform pg_temp.ok('Fuera del rango de fechas no trae nada', jsonb_array_length(r) = 0, r::text);
  perform pg_temp.ok('Ni la jefa de isla ni otra empresa ven Klap por día',
    jsonb_array_length(pg_temp.call('ji', v_sql)) = 0 and jsonb_array_length(pg_temp.call('admB', v_sql)) = 0);
  perform pg_temp.ok('Klap por día no se ejecuta sin sesión',
    not has_function_privilege('anon', 'public.cash_klap_days(uuid,date,date)', 'execute') and
    has_function_privilege('authenticated', 'public.cash_klap_days(uuid,date,date)', 'execute'));
end $$;

-- Pago iTam respaldado con depósitos de isla en el banco (20261216120000_cash_pago_banco)
do $$
declare
  r jsonb;
  v_msg text;
  v_d1 uuid;
  v_d2 uuid;
  v_dep text := $q$select public.cash_bank_deposit_create(%L, %L::jsonb)$q$;
  v_exp text := $q$select public.cash_pago_itam_explain(%L, %L::jsonb)$q$;
  pago jsonb;
begin
  v_d1 := (pg_temp.call('adm', format(v_dep, pg_temp.g('A'), jsonb_build_object('deposited_on', pg_temp.g('d2'), 'amount', 300000, 'reference', 'I-1'))))->>'id';
  v_d2 := (pg_temp.call('adm', format(v_dep, pg_temp.g('A'), jsonb_build_object('deposited_on', pg_temp.g('d2'), 'amount', 200000, 'reference', 'I-2'))))->>'id';
  pago := jsonb_build_object('aramco_day', pg_temp.g('d2'), 'kind', 'banco', 'note', 'Pago desde el banco',
    'deposits', jsonb_build_array(jsonb_build_object('bank_deposit_id', v_d1, 'amount', 250000), jsonb_build_object('bank_deposit_id', v_d2, 'amount', 200000)));
  r := pg_temp.call('adm', format(v_exp, pg_temp.g('A'), pago));
  perform pg_temp.ok('Un Pago iTam se explica con varios depósitos de una vez',
    jsonb_array_length(r->'ids') = 2 and (r->>'amount')::bigint = 450000 and
    pg_temp.n('adm', format($q$select 1 from public.cash_pago_itam_items where kind = 'banco' and bank_deposit_id in (%L, %L) and voided_at is null$q$, v_d1, v_d2)) = 2, r::text);
  v_msg := pg_temp.try('adm', format(v_exp, pg_temp.g('A'), jsonb_build_object('aramco_day', pg_temp.g('d2'), 'kind', 'banco',
    'deposits', jsonb_build_array(jsonb_build_object('bank_deposit_id', v_d1, 'amount', 60000)))));
  perform pg_temp.ok('Un depósito no explica más que su monto', v_msg = 'inv:over_deposit', v_msg);
  v_msg := pg_temp.try('adm', format(v_exp, pg_temp.g('A'), jsonb_build_object('aramco_day', pg_temp.g('d2'), 'kind', 'banco',
    'deposits', jsonb_build_array(jsonb_build_object('bank_deposit_id', v_d1, 'amount', 10000), jsonb_build_object('bank_deposit_id', v_d1, 'amount', 10000)))));
  perform pg_temp.ok('El mismo depósito dos veces se rechaza', v_msg = 'inv:duplicate_deposit', v_msg);
  v_msg := pg_temp.try('adm', format(v_exp, pg_temp.g('A'), jsonb_build_object('aramco_day', pg_temp.g('d2'), 'kind', 'banco', 'deposits', '[]'::jsonb)));
  perform pg_temp.ok('Sin depósitos no se registra', v_msg = 'inv:deposits_required', v_msg);
  v_msg := pg_temp.try('adm', format(v_exp, pg_temp.g('A'), jsonb_build_object('aramco_day', pg_temp.g('d2'), 'kind', 'banco',
    'deposits', jsonb_build_array(jsonb_build_object('bank_deposit_id', gen_random_uuid(), 'amount', 1000)))));
  perform pg_temp.ok('Un depósito que no existe se rechaza', v_msg = 'inv:not_found', v_msg);
  v_msg := pg_temp.try('admB', format(v_exp, pg_temp.g('B'), jsonb_build_object('aramco_day', pg_temp.g('d2'), 'kind', 'banco',
    'deposits', jsonb_build_array(jsonb_build_object('bank_deposit_id', v_d2, 'amount', 1000)))));
  perform pg_temp.ok('Otra empresa no usa depósitos ajenos', v_msg = 'inv:not_found', v_msg);
  v_msg := pg_temp.try('ji', format(v_exp, pg_temp.g('A'), pago));
  perform pg_temp.ok('La jefa de isla no explica Pagos iTam', v_msg = 'inv:forbidden', v_msg);
  perform pg_temp.ok('Las demás causas siguen igual',
    (pg_temp.try('adm', format(v_exp, pg_temp.g('A'), jsonb_build_object('aramco_day', pg_temp.g('d2'), 'kind', 'otro', 'amount', 1000)))) = 'inv:note_required');
  v_msg := pg_temp.try('adm', format($q$select public.cash_bank_deposit_void(%L, %L, 'Depósito equivocado')$q$, pg_temp.g('A'), v_d2));
  perform pg_temp.ok('No se anula un depósito que respalda un Pago iTam', v_msg = 'inv:has_pago' and
    pg_temp.n('adm', format($q$select 1 from public.cash_bank_deposits where id = %L and voided_at is null$q$, v_d2)) = 1, v_msg);
  perform pg_temp.call('adm', format($q$select public.cash_pago_itam_explain_void(%L, id, 'Era otro depósito') from public.cash_pago_itam_items where bank_deposit_id = %L$q$,
    pg_temp.g('A'), v_d2));
  r := pg_temp.call('adm', format($q$select public.cash_bank_deposit_void(%L, %L, 'Depósito equivocado')$q$, pg_temp.g('A'), v_d2));
  perform pg_temp.ok('Anulada la explicación, el depósito se puede anular', (r->>'voided')::boolean, r::text);
  v_msg := pg_temp.try('adm', format(v_exp, pg_temp.g('A'), jsonb_build_object('aramco_day', pg_temp.g('d2'), 'kind', 'banco',
    'deposits', jsonb_build_array(jsonb_build_object('bank_deposit_id', v_d2, 'amount', 1000)))));
  perform pg_temp.ok('Un depósito anulado no explica pagos', v_msg = 'inv:not_found', v_msg);
  r := pg_temp.call('adm', format(v_exp, pg_temp.g('A'), jsonb_build_object('aramco_day', pg_temp.g('d2'), 'kind', 'banco',
    'deposits', jsonb_build_array(jsonb_build_object('bank_deposit_id', v_d1, 'amount', 50000)))));
  perform pg_temp.ok('Lo que queda de un depósito se puede usar', (r->>'amount')::bigint = 50000, r::text);
  perform pg_temp.ok('Queda en la auditoría con el total y la cantidad de depósitos',
    pg_temp.n('adm', $q$select 1 from public.inv_audit where action = 'cash.pago_itam.explain' and details->>'kind' = 'banco' and (details->>'amount')::bigint = 450000 and (details->>'deposits')::int = 2$q$) = 1);
  v_msg := pg_temp.try('adm', $q$update public.cash_pago_itam_items set bank_deposit_id = null$q$);
  perform pg_temp.ok('Nadie cambia directo las explicaciones', v_msg ilike '%permission denied%', v_msg);
end $$;

-- Migración 20270103120000_cash_banco_enlazar.sql: enlazar sobres a un depósito ya registrado.
do $$
declare r jsonb; v_msg text; v_e1 text; v_e2 text; v_dep text; v_link text := 'select public.cash_bank_deposit_link(%L, %L, %L::jsonb)';
begin
  r := pg_temp.call('adm', format($q$select public.cash_envelope_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('folio', 'L-001', 'employee_id', 'e01', 'operational_date', pg_temp.g('d2'), 'declared', 300000, 'received_on', pg_temp.g('d2'))));
  v_e1 := r->>'id';
  r := pg_temp.call('adm', format($q$select public.cash_envelope_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('folio', 'L-002', 'employee_id', 'e02', 'operational_date', pg_temp.g('d2'), 'declared', 200000, 'received_on', pg_temp.g('d2'))));
  v_e2 := r->>'id';
  r := pg_temp.call('adm', format($q$select public.cash_bank_deposit_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('deposited_on', pg_temp.g('d2'), 'amount', 500000, 'reference', 'SIN-SOBRES')));
  v_dep := r->>'id';
  perform pg_temp.ok('Un depósito se registra sin sobres', (r->>'envelopes')::int = 0 and (r->>'difference')::bigint = 500000, r::text);

  r := pg_temp.call('adm', format(v_link, pg_temp.g('A'), v_dep, jsonb_build_array(jsonb_build_object('envelope_id', v_e1, 'amount', 300000))));
  perform pg_temp.ok('Se le enlaza un sobre después', (r->>'envelopes')::int = 1 and (r->>'difference')::bigint = 200000, r::text);
  r := pg_temp.call('adm', format(v_link, pg_temp.g('A'), v_dep, jsonb_build_array(jsonb_build_object('envelope_id', v_e2, 'amount', 200000))));
  perform pg_temp.ok('Y otro más, hasta calzar', (r->>'difference')::bigint = 0 and
    pg_temp.n('adm', format($q$select 1 from public.cash_bank_links where deposit_id = %L and voided_at is null$q$, v_dep)) = 2, r::text);
  v_msg := pg_temp.try('adm', format(v_link, pg_temp.g('A'), v_dep, jsonb_build_array(jsonb_build_object('envelope_id', v_e1, 'amount', 1))));
  perform pg_temp.ok('Un sobre sin saldo no se enlaza de nuevo', v_msg like 'inv:over_envelope%', v_msg);
  v_msg := pg_temp.try('adm', format(v_link, pg_temp.g('A'), v_dep, '[]'));
  perform pg_temp.ok('Sin sobres se rechaza', v_msg = 'inv:invalid_links', v_msg);
  v_msg := pg_temp.try('adm', format(v_link, pg_temp.g('A'), gen_random_uuid(), jsonb_build_array(jsonb_build_object('envelope_id', v_e1, 'amount', 1))));
  perform pg_temp.ok('Un depósito que no existe se rechaza', v_msg = 'inv:not_found', v_msg);
  v_msg := pg_temp.try('admB', format(v_link, pg_temp.g('B'), v_dep, jsonb_build_array(jsonb_build_object('envelope_id', v_e1, 'amount', 1))));
  perform pg_temp.ok('Otra empresa no ve el depósito', v_msg = 'inv:not_found', v_msg);
  v_msg := pg_temp.try('jt', format(v_link, pg_temp.g('A'), v_dep, jsonb_build_array(jsonb_build_object('envelope_id', v_e1, 'amount', 1))));
  perform pg_temp.ok('Una jefa no enlaza sobres al banco', v_msg <> 'OK' and v_msg not like 'inv:over_envelope%', v_msg);

  r := pg_temp.call('adm', format($q$select public.cash_envelope_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('folio', 'L-003', 'employee_id', 'e01', 'operational_date', pg_temp.g('d2'), 'declared', 50000, 'received_on', pg_temp.g('d2'))));
  r := pg_temp.call('adm', format($q$select public.cash_bank_deposit_create(%L, %L::jsonb)$q$, pg_temp.g('A'),
    jsonb_build_object('deposited_on', pg_temp.g('d1'), 'amount', 50000)));
  v_msg := pg_temp.try('adm', format(v_link, pg_temp.g('A'), r->>'id', jsonb_build_array(jsonb_build_object('envelope_id',
    (select id from public.cash_envelopes where folio = 'L-003'), 'amount', 50000))));
  perform pg_temp.ok('Un sobre de una jornada posterior al depósito se rechaza', v_msg = 'inv:envelope_later', v_msg);
  perform pg_temp.ok('Queda en la auditoría', pg_temp.n('adm', $q$select 1 from public.inv_audit where action = 'cash.bank.link'$q$) = 2);
end $$;

do $$ begin raise notice 'EFECTIVO: TODAS LAS PRUEBAS PASARON'; end $$;
rollback;
