-- Prueba de 20261228120000_portal_mi_mes.sql (pestaña «Mi mes» del portal).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/portal_mi_mes_local.sql

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000d601'::uuid as company_a,
  '00000000-0000-0000-0000-0000000006a1'::uuid as ana,
  '00000000-0000-0000-0000-0000000006b1'::uuid as bea,
  to_char((now() at time zone 'America/Santiago')::date - 5, 'YYYY-MM-DD') as d_recent,
  to_char((now() at time zone 'America/Santiago')::date - 400, 'YYYY-MM-DD') as d_old;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid' from ids, lateral unnest(array[ana, bea]) u;
insert into public.companies (id, name) select company_a, 'Empresa Mi Mes' from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select ana, company_a, 'e1', 'ana@example.invalid', 'Ana Demo' from ids union all
select bea, company_a, 'e2', 'bea@example.invalid', 'Bea Demo' from ids;
insert into public.app_state (company_id, key, data, updated_at)
select company_a, 'main', jsonb_build_object(
  'settings', '{}'::jsonb,
  'employees', jsonb_build_array(
    jsonb_build_object('id', 'e1', 'name', 'Ana Demo', 'area', 'Isla'),
    jsonb_build_object('id', 'e2', 'name', 'Bea Demo', 'area', 'Isla')),
  'evaluations', jsonb_build_array(
    jsonb_build_object('id', 'v1', 'employeeId', 'e1', 'period', '2026-10', 'status', 'approved', 'evaluator', 'Jefa Demo',
      'scores', jsonb_build_object('Puntualidad', 'green', 'Respeto', 'yellow'), 'strengths', 'Amable', 'improvements', 'Ofrecer tienda', 'goal', 'Protocolo'),
    jsonb_build_object('id', 'v2', 'employeeId', 'e1', 'period', '2026-11', 'status', 'approved', 'evaluator', 'Jefa Demo',
      'scores', jsonb_build_object('Puntualidad', 'green')),
    jsonb_build_object('id', 'v3', 'employeeId', 'e1', 'period', '2026-12', 'status', 'draft', 'scores', '{}'::jsonb),
    jsonb_build_object('id', 'v4', 'employeeId', 'e1', 'period', '2026-09', 'status', 'submitted', 'scores', '{}'::jsonb),
    jsonb_build_object('id', 'v5', 'employeeId', 'e2', 'period', '2026-11', 'status', 'approved', 'scores', '{}'::jsonb)),
  'cashShortages', jsonb_build_array(
    jsonb_build_object('id', 's1', 'employeeId', 'e1', 'date', d_recent, 'shift', 'B', 'amount', 4500, 'status', 'Pendiente',
      'reason', 'Diferencia de efectivo', 'notes', 'NOTA INTERNA', 'fileName', 'respaldo.pdf'),
    jsonb_build_object('id', 's2', 'employeeId', 'e1', 'date', d_recent, 'shift', 'A', 'amount', -2000, 'status', 'Recuperado'),
    jsonb_build_object('id', 's3', 'employeeId', 'e1', 'date', d_recent, 'shift', 'A', 'amount', 900, 'status', 'Rechazado'),
    jsonb_build_object('id', 's4', 'employeeId', 'e1', 'date', d_old, 'shift', 'A', 'amount', 700, 'status', 'Pendiente'),
    jsonb_build_object('id', 's5', 'employeeId', 'e2', 'date', d_recent, 'shift', 'C', 'amount', 1000, 'status', 'Pendiente'))
), now() from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;

-- 1. Solo lo suyo: evaluaciones aprobadas, faltantes sin rechazados ni viejos, sin notas internas.
do $$
declare ids record; r jsonb;
begin
  select * into ids from pg_temp.ids;
  perform pg_temp.as_user(ids.ana);
  r := public.worker_portal_my_month('main');
  reset role;
  if jsonb_array_length(r->'evaluations') <> 2 then raise exception 'FAIL evaluaciones: %', r->'evaluations'; end if;
  if r->'evaluations'->0->>'period' <> '2026-11' then raise exception 'FAIL orden de evaluaciones: %', r->'evaluations'; end if;
  if r->'evaluations'->1->>'strengths' <> 'Amable' or r->'evaluations'->1->'scores'->>'Respeto' <> 'yellow' then
    raise exception 'FAIL detalle de evaluación: %', r->'evaluations'->1; end if;
  if jsonb_array_length(r->'shortages') <> 2 then raise exception 'FAIL faltantes: %', r->'shortages'; end if;
  if r::text like '%NOTA INTERNA%' or r::text like '%respaldo.pdf%' then raise exception 'FAIL se filtraron notas o archivos: %', r; end if;
  if (select sum((x->>'amount')::numeric) from jsonb_array_elements(r->'shortages') x) <> 6500 then
    raise exception 'FAIL montos (deben ir en positivo): %', r->'shortages'; end if;
  if r::text like '%v5%' or r::text like '%s5%' then raise exception 'FAIL se ven datos de otra trabajadora: %', r; end if;
  raise notice 'PASS mi mes: solo lo suyo, aprobadas, sin rechazados ni notas internas';
end $$;

-- 2. Sin cuenta de portal o como anon: no.
do $$
declare ids record;
begin
  select * into ids from pg_temp.ids;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000006ff', true);
  set local role authenticated;
  begin
    perform public.worker_portal_my_month('main');
    raise exception 'FAIL permitió a quien no tiene cuenta de portal';
  exception when insufficient_privilege then null; end;
  reset role;
  if has_function_privilege('anon', 'public.worker_portal_my_month(text)', 'execute') then
    raise exception 'FAIL anon puede ejecutar worker_portal_my_month'; end if;
  raise notice 'PASS mi mes: sin cuenta de portal ni anon';
end $$;

rollback;
