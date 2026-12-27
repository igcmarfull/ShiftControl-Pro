-- Reversión de 20270129120000_banco_reemplazos.sql.
-- Borra el banco (relief_pool), los eventos de los turnos publicados y las funciones nuevas, y deja las funciones de
-- Turnos disponibles como estaban en 20261229120000. Los turnos publicados quedan guardados en app_state; los que
-- tenían «la primera que acepta» pasan a funcionar como «tú eliges».

begin;

drop function if exists public.relief_pool_admin_set(uuid, text, boolean, text);
drop function if exists public.worker_portal_decline_shift(text, text);
drop function if exists public.worker_relief_set(boolean, jsonb, text);
drop function if exists public.worker_relief_get();
drop function if exists public.sc_relief_event(uuid, text, text, text);
drop function if exists public.sc_relief_fits(jsonb, date, text);

-- Turnos que la persona ya trabaja entre p_from y p_to: planificación (sin
-- ausencia), reemplazos que cubre y jornadas adicionales.
create or replace function public.sc_worked_shifts(p_data jsonb, p_emp text, p_from date, p_to date)
returns table (day date, code text)
language sql
immutable
set search_path = ''
as $$
  with abs as (
    select coalesce(nullif(a->>'start', ''), nullif(a->>'from', ''), a->>'date') as f,
           coalesce(nullif(a->>'end', ''), nullif(a->>'to', ''), nullif(a->>'start', ''), nullif(a->>'from', ''), a->>'date') as t
    from jsonb_array_elements(coalesce(p_data->'absences', '[]'::jsonb)) a
    where a->>'employeeId' = p_emp
  ), raw as (
    select p->>'date' as d, upper(coalesce(p->>'code', '')) as c
    from jsonb_array_elements(coalesce(p_data->'plans', '[]'::jsonb)) p
    where p->>'employeeId' = p_emp
      and not exists (select 1 from abs where p->>'date' between abs.f and abs.t)
    union
    select x->>'date', upper(coalesce(nullif(x->>'plannedShift', ''), (
      select p->>'code' from jsonb_array_elements(coalesce(p_data->'plans', '[]'::jsonb)) p
      where p->>'employeeId' = x->>'employeeId' and p->>'date' = x->>'date' limit 1), ''))
    from jsonb_array_elements(coalesce(p_data->'executions', '[]'::jsonb)) x
    where x->>'replacementId' = p_emp
    union
    select ad->>'date', upper(coalesce(ad->>'shift', ''))
    from jsonb_array_elements(coalesce(p_data->'additional', '[]'::jsonb)) ad
    where ad->>'employeeId' = p_emp
  )
  select distinct d::date, c from raw
  where c in ('A', 'B', 'C') and d ~ '^\d{4}-\d{2}-\d{2}$'
    and d::date between p_from and p_to;
$$;
revoke all on function public.sc_worked_shifts(jsonb, text, date, date) from public, anon, authenticated;

-- Lo que ve la trabajadora de un turno publicado.
create or replace function public.sc_open_shift_view(p_data jsonb, p_shift jsonb, p_emp text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', p_shift->'id',
    'date', p_shift->'date',
    'code', p_shift->'code',
    'note', p_shift->'note',
    'status', coalesce(p_shift->>'status', 'abierto'),
    'takers', jsonb_array_length(coalesce(p_shift->'takers', '[]'::jsonb)),
    'mine', exists (select 1 from jsonb_array_elements(coalesce(p_shift->'takers', '[]'::jsonb)) t where t->>'employeeId' = p_emp),
    'assignedToMe', p_shift->>'assignedTo' = p_emp,
    'reason', case when coalesce(p_shift->>'status', 'abierto') = 'abierto'
                   then public.sc_open_shift_check(p_data, p_emp, (p_shift->>'date')::date, p_shift->>'code') end));
$$;
revoke all on function public.sc_open_shift_view(jsonb, jsonb, text) from public, anon, authenticated;

create or replace function public.worker_portal_open_shifts(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_data jsonb;
  v_emp jsonb;
  v_today text := to_char((now() at time zone 'America/Santiago')::date, 'YYYY-MM-DD');
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  select s.data into v_data from public.app_state s where s.company_id = v_w.company_id and s.key = p_key;
  if v_data is null then
    return jsonb_build_object('shifts', '[]'::jsonb);
  end if;
  select e into v_emp from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) e
  where e->>'id' = v_w.employee_id limit 1;
  if v_emp is null or coalesce(v_emp->>'active', 'true') = 'false' then
    raise exception 'Tu ficha no está activa. Habla con tu jefatura.' using errcode = '42501';
  end if;
  return jsonb_build_object('shifts', coalesce((
    select jsonb_agg(public.sc_open_shift_view(v_data, o, v_w.employee_id) order by o->>'date', o->>'code')
    from jsonb_array_elements(coalesce(v_data->'openShifts', '[]'::jsonb)) o
    where jsonb_typeof(o) = 'object'
      and coalesce(o->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
      and o->>'date' >= v_today
      and upper(coalesce(nullif(o->>'area', ''), 'ISLA')) = public.sc_area_of(v_emp)
      and (coalesce(o->>'status', 'abierto') = 'abierto'
           or (o->>'status' = 'asignado' and o->>'assignedTo' = v_w.employee_id))), '[]'::jsonb));
end;
$$;
revoke all on function public.worker_portal_open_shifts(text) from public, anon;
grant execute on function public.worker_portal_open_shifts(text) to authenticated;

create or replace function public.worker_portal_take_shift(p_key text, p_id text, p_take boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_row public.app_state;
  v_shift jsonb;
  v_emp jsonb;
  v_reason text;
  v_takers jsonb;
  v_today text := to_char((now() at time zone 'America/Santiago')::date, 'YYYY-MM-DD');
  v_now text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  if p_take is null or coalesce(p_id, '') = '' then
    raise exception 'Falta el turno.' using errcode = '22023';
  end if;
  select * into v_row from public.app_state s where s.company_id = v_w.company_id and s.key = p_key for update;
  if v_row.company_id is null then
    raise exception 'La empresa todavía no tiene datos.' using errcode = '22023';
  end if;
  select e into v_emp from jsonb_array_elements(coalesce(v_row.data->'employees', '[]'::jsonb)) e
  where e->>'id' = v_w.employee_id limit 1;
  if v_emp is null or coalesce(v_emp->>'active', 'true') = 'false' then
    raise exception 'Tu ficha no está activa. Habla con tu jefatura.' using errcode = '42501';
  end if;
  select o into v_shift from jsonb_array_elements(coalesce(v_row.data->'openShifts', '[]'::jsonb)) o
  where o->>'id' = p_id limit 1;
  if v_shift is null or upper(coalesce(nullif(v_shift->>'area', ''), 'ISLA')) <> public.sc_area_of(v_emp) then
    raise exception 'Ese turno no está disponible para ti.' using errcode = '42501';
  end if;
  if coalesce(v_shift->>'status', 'abierto') <> 'abierto' then
    raise exception 'Ese turno ya no está disponible. Actualiza para ver cómo quedó.' using errcode = '22023';
  end if;
  if coalesce(v_shift->>'date', '') < v_today then
    raise exception 'La fecha de ese turno ya pasó.' using errcode = '22023';
  end if;

  v_takers := coalesce((select jsonb_agg(t) from jsonb_array_elements(coalesce(v_shift->'takers', '[]'::jsonb)) t
                        where t->>'employeeId' is distinct from v_w.employee_id), '[]'::jsonb);
  if p_take then
    v_reason := public.sc_open_shift_check(v_row.data, v_w.employee_id, (v_shift->>'date')::date, v_shift->>'code');
    if v_reason is not null then
      raise exception '%', v_reason using errcode = '22023';
    end if;
    v_takers := v_takers || jsonb_build_array(jsonb_build_object(
      'id', v_w.employee_id, 'employeeId', v_w.employee_id,
      'name', coalesce(v_emp->>'name', v_w.display_name), 'at', v_now));
  end if;

  update public.app_state
  set data = jsonb_set(data, '{openShifts}', (
        select jsonb_agg(case when o->>'id' = p_id then o || jsonb_build_object('takers', v_takers) else o end order by t.ord)
        from jsonb_array_elements(data->'openShifts') with ordinality t(o, ord))),
      updated_at = now()
  where company_id = v_w.company_id and key = p_key;

  select s.data into v_row.data from public.app_state s where s.company_id = v_w.company_id and s.key = p_key;
  return public.sc_open_shift_view(v_row.data, v_shift || jsonb_build_object('takers', v_takers), v_w.employee_id);
end;
$$;
revoke all on function public.worker_portal_take_shift(text, text, boolean) from public, anon;
grant execute on function public.worker_portal_take_shift(text, text, boolean) to authenticated;

drop table if exists public.open_shift_events;
drop table if exists public.relief_pool;

commit;
