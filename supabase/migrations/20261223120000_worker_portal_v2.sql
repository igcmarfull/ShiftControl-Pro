-- Portal de la trabajadora, segunda parte.
--
--   1. worker_portal_data(p_key) devuelve el mes completo para el calendario
--      (desde el día 1 del mes actual hasta el fin del mes siguiente, más una
--      semana a cada lado), el rango devuelto («range») y, para cada día que
--      trabaja, los nombres de quienes tienen el mismo turno en su misma área
--      («crew»), para mostrar «Contigo en el turno». No agrega otros datos de
--      sus compañeras.
--   2. worker_portal_cancel_request(p_key, p_id): la trabajadora anula una
--      solicitud suya que sigue pendiente. Igual que cuando la anula la jefa
--      en Solicitudes, se borra de app_state.requests.
--
-- Requiere 20261222120000_worker_portal.sql. No modifica tablas ni policies.
-- Sin esta migración el portal sigue funcionando: el calendario muestra lo que
-- llega y el botón «Anular» pide avisar a la jefatura.
-- Reversión: supabase/rollback/20261223120000_worker_portal_v2.rollback.sql

create or replace function public.worker_portal_data(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_data jsonb;
  v_emp jsonb;
  v_today date := (now() at time zone 'America/Santiago')::date;
  v_from date;
  v_to date;
  v_from_s text;
  v_to_s text;
  v_group text;
  v_crew jsonb;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  select s.data into v_data from public.app_state s where s.company_id = v_w.company_id and s.key = p_key;
  if v_data is null then
    return null;
  end if;
  select e into v_emp
  from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) e
  where e->>'id' = v_w.employee_id
  limit 1;
  if v_emp is null or coalesce(v_emp->>'active', 'true') = 'false' then
    raise exception 'Tu ficha no está activa. Habla con tu jefatura.' using errcode = '42501';
  end if;

  v_from := least(date_trunc('month', v_today)::date - 7, v_today - 14);
  v_to := (date_trunc('month', v_today) + interval '2 months')::date + 6;
  v_from_s := to_char(v_from, 'YYYY-MM-DD');
  v_to_s := to_char(v_to, 'YYYY-MM-DD');
  v_group := case when coalesce(v_emp->>'area', '') ~* 'tienda' then 'TIENDA' else 'ISLA' end;

  -- Quién más tiene el mismo turno ese día (solo nombres, misma área).
  with pl as (
    select p->>'employeeId' as emp, p->>'date' as d, upper(coalesce(p->>'code', '')) as c
    from jsonb_array_elements(coalesce(v_data->'plans', '[]'::jsonb)) p
    where p->>'date' >= v_from_s and p->>'date' <= v_to_s
  ), mine as (
    select d, c from pl where emp = v_w.employee_id and c in ('A', 'B', 'C')
  ), mates as (
    select o->>'id' as id, o->>'name' as name
    from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) o
    where o->>'id' <> v_w.employee_id
      and coalesce(o->>'active', 'true') <> 'false'
      and (case when coalesce(o->>'area', '') ~* 'tienda' then 'TIENDA' else 'ISLA' end) = v_group
  )
  select jsonb_object_agg(x.d, x.names) into v_crew
  from (
    select mine.d, jsonb_agg(distinct mates.name) as names
    from mine
    join pl on pl.d = mine.d and pl.c = mine.c and pl.emp <> v_w.employee_id
    join mates on mates.id = pl.emp
    group by mine.d
  ) x;

  return jsonb_build_object(
    'today', v_today,
    'range', jsonb_build_object('from', v_from_s, 'to', v_to_s),
    'company', coalesce(v_data->'settings'->>'company', ''),
    'shifts', jsonb_build_object('A', v_data->'settings'->'A', 'B', v_data->'settings'->'B', 'C', v_data->'settings'->'C'),
    'employee', jsonb_strip_nulls(jsonb_build_object(
      'id', v_emp->'id', 'name', v_emp->'name', 'area', v_emp->'area', 'shift', v_emp->'shift',
      'position', coalesce(v_emp->'position', v_emp->'role'), 'start', v_emp->'start',
      'vacationOpening', v_emp->'vacationOpening', 'priorYears', v_emp->'priorYears')),
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object('date', p->'date', 'code', p->'code') order by p->>'date')
      from jsonb_array_elements(coalesce(v_data->'plans', '[]'::jsonb)) p
      where p->>'employeeId' = v_w.employee_id
        and p->>'date' >= v_from_s
        and p->>'date' <= v_to_s), '[]'::jsonb),
    'crew', coalesce(v_crew, '{}'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', r->'id', 'type', r->'type', 'from', r->'from', 'to', r->'to', 'note', r->'note',
        'status', r->'status', 'requestedAt', r->'requestedAt', 'decidedAt', r->'decidedAt',
        'decisionNote', r->'decisionNote', 'targetCode', r->'targetCode',
        'swapWith', (select o->'name' from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) o where o->>'id' = r->>'swapWithId' limit 1),
        'source', r->'source')) order by r->>'requestedAt' desc)
      from jsonb_array_elements(coalesce(v_data->'requests', '[]'::jsonb)) r
      where r->>'employeeId' = v_w.employee_id
        and coalesce(r->>'requestedAt', r->>'from', '') >= to_char(v_today - 180, 'YYYY-MM-DD')), '[]'::jsonb),
    'absences', coalesce((
      select jsonb_agg(jsonb_build_object('employeeId', a->'employeeId', 'type', a->'type', 'start', coalesce(a->'start', a->'from'), 'end', coalesce(a->'end', a->'to')))
      from jsonb_array_elements(coalesce(v_data->'absences', '[]'::jsonb)) a
      where a->>'employeeId' = v_w.employee_id), '[]'::jsonb),
    'holidays', coalesce(v_data->'holidays', '[]'::jsonb),
    -- Compañeras de la misma área (solo id y nombre) para pedir un cambio de turno.
    'teammates', coalesce((
      select jsonb_agg(jsonb_build_object('id', o->'id', 'name', o->'name') order by o->>'name')
      from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) o
      where o->>'id' <> v_w.employee_id
        and coalesce(o->>'active', 'true') <> 'false'
        and (case when coalesce(o->>'area', '') ~* 'tienda' then 'TIENDA' else 'ISLA' end) = v_group), '[]'::jsonb)
  );
end;
$$;

-- Anular una solicitud propia que sigue pendiente (se borra, como en
-- Solicitudes cuando la anula la jefa).
create or replace function public.worker_portal_cancel_request(p_key text, p_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_row public.app_state;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  if coalesce(p_id, '') = '' then
    raise exception 'Falta la solicitud.' using errcode = '22023';
  end if;
  select * into v_row from public.app_state s where s.company_id = v_w.company_id and s.key = p_key for update;
  if v_row.company_id is null then
    raise exception 'La empresa todavía no tiene datos.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(coalesce(v_row.data->'requests', '[]'::jsonb)) r
    where r->>'id' = p_id
      and r->>'employeeId' = v_w.employee_id
      and coalesce(r->>'status', 'pendiente') = 'pendiente') then
    raise exception 'Esa solicitud ya no está pendiente. Actualiza para ver la respuesta.' using errcode = '22023';
  end if;

  update public.app_state
  set data = jsonb_set(data, '{requests}', coalesce((
        select jsonb_agg(r order by t.ord)
        from jsonb_array_elements(coalesce(data->'requests', '[]'::jsonb)) with ordinality t(r, ord)
        where r->>'id' is distinct from p_id), '[]'::jsonb)),
      updated_at = now()
  where company_id = v_w.company_id and key = p_key;

  return true;
end;
$$;

revoke all on function public.worker_portal_data(text) from public, anon;
grant execute on function public.worker_portal_data(text) to authenticated;
revoke all on function public.worker_portal_cancel_request(text, text) from public, anon;
grant execute on function public.worker_portal_cancel_request(text, text) to authenticated;
