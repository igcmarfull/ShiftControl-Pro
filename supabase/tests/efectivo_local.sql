-- Pruebas de las migraciones 20261210120000_cash_control.sql y 20261211120000_cash_aramco.sql (Centro de Control de Efectivo).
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

do $$ begin raise notice 'EFECTIVO: TODAS LAS PRUEBAS PASARON'; end $$;
rollback;
