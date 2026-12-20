-- Reversión de 20261223120000_worker_portal_v2.sql.
-- Quita la anulación desde el portal y deja worker_portal_data como en
-- 20261222120000_worker_portal.sql (sin «range» ni «crew»).

drop function if exists public.worker_portal_cancel_request(text, text);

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
  return jsonb_build_object(
    'today', v_today,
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
        and p->>'date' >= to_char(v_today - 14, 'YYYY-MM-DD')
        and p->>'date' <= to_char(v_today + 42, 'YYYY-MM-DD')), '[]'::jsonb),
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
        and (case when coalesce(o->>'area', '') ~* 'tienda' then 'TIENDA' else 'ISLA' end)
          = (case when coalesce(v_emp->>'area', '') ~* 'tienda' then 'TIENDA' else 'ISLA' end)), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.worker_portal_data(text) from public, anon;
grant execute on function public.worker_portal_data(text) to authenticated;
