-- Turnos disponibles: la administración publica un turno sin cubrir y las
-- trabajadoras de esa área lo ven en su portal y se ofrecen para tomarlo.
--
-- Datos: app_state.data.openShifts (los escribe el administrador desde la app):
--   { id, date, code (A/B/C), area (ISLA/TIENDA), note, status
--     ('abierto' | 'asignado' | 'cancelado'), createdAt, createdBy,
--     executionId / absenceId / replacedEmployeeId (si viene de una licencia),
--     takers: [{ id, employeeId, name, at }], assignedTo, assignedAt }
-- Convención de la planificación: A es la noche (23:00–07:00) y su fecha es la
-- del día en que TERMINA.
--
-- Funciones nuevas para el portal (no cambian worker_portal_data, tablas ni
-- policies):
--   worker_portal_open_shifts(p_key): los turnos abiertos de MI área desde hoy
--     (y los que me asignaron), cada uno con «puedes tomarlo» o el motivo por
--     el que no.
--   worker_portal_take_shift(p_key, p_id, p_take): me ofrezco (p_take = true)
--     o me retiro (false). El servidor vuelve a revisar que pueda tomarlo.
-- Quién puede tomarlo (sc_open_shift_check), con sus turnos planificados, los
-- reemplazos y jornadas adicionales que ya tiene:
--   - ficha activa, de la misma área, sin ausencia ese día y sin otro turno ese día;
--   - 12 horas de descanso con el turno del día anterior y del siguiente;
--   - sin pasar su jornada semanal (lunes a domingo): employees.weeklyHours,
--     o 42 si no está; cada turno cuenta su duración menos 30 minutos de
--     colación si dura más de 6 horas (8 h → 7,5 h);
--   - no más de 6 días seguidos;
--   - si es domingo y su jornada es de más de 20 horas: que le queden al menos
--     2 domingos libres en el mes.
-- Es un turno dentro de su jornada ordinaria, no una hora extra. La
-- administración aprueba a quién se lo da (en la app, Solicitudes → Turnos
-- disponibles).
-- Requiere 20261222120000_worker_portal.sql y 20261226120000_cambio_entre_companeras.sql (sc_area_of).
-- Reversión: supabase/rollback/20261229120000_turnos_disponibles.rollback.sql

begin;

-- Inicio y término del turno p_code con fecha de planificación p_date.
create or replace function public.sc_shift_bounds(p_settings jsonb, p_code text, p_date date,
                                                  out starts_at timestamp, out ends_at timestamp, out hours numeric)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_m text[];
  v_start int;
  v_end int;
  v_min int;
begin
  v_m := regexp_match(coalesce(p_settings->>p_code, ''), '(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})');
  if v_m is null then
    v_m := regexp_match(case p_code when 'A' then '23:00–07:00' when 'B' then '07:00–15:00' when 'C' then '15:00–23:00' else '' end,
                        '(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})');
  end if;
  if v_m is null then
    return;
  end if;
  v_start := v_m[1]::int * 60 + v_m[2]::int;
  v_end := v_m[3]::int * 60 + v_m[4]::int;
  v_min := case when v_end <= v_start then v_end + 1440 - v_start else v_end - v_start end;
  starts_at := (case when v_end <= v_start then p_date - 1 else p_date end)::timestamp + make_interval(mins => v_start);
  ends_at := starts_at + make_interval(mins => v_min);
  hours := round((v_min - case when v_min > 360 then 30 else 0 end) / 60.0, 2);
end;
$$;
revoke all on function public.sc_shift_bounds(jsonb, text, date) from public, anon, authenticated;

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

-- null si la persona p_emp puede tomar el turno p_code del día p_date; si no, el motivo.
create or replace function public.sc_open_shift_check(p_data jsonb, p_emp text, p_date date, p_code text, p_area text default null)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_emp jsonb;
  v_cap numeric;
  v_new record;
  v_w record;
  v_b record;
  v_hours numeric := 0;
  v_monday date := p_date - (extract(isodow from p_date)::int - 1);
  v_run int := 0;
  v_d date;
  v_free int := 0;
  v_days date[];
begin
  select e into v_emp from jsonb_array_elements(coalesce(p_data->'employees', '[]'::jsonb)) e
  where e->>'id' = p_emp limit 1;
  if v_emp is null or coalesce(v_emp->>'active', 'true') = 'false' then
    return 'Tu ficha no está activa.';
  end if;
  if p_area is not null and public.sc_area_of(v_emp) <> upper(p_area) then
    return 'Es de otra área.';
  end if;
  if upper(coalesce(p_code, '')) not in ('A', 'B', 'C') then
    return 'Turno no válido.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_data->'absences', '[]'::jsonb)) a
    where a->>'employeeId' = p_emp
      and to_char(p_date, 'YYYY-MM-DD') between coalesce(nullif(a->>'start', ''), nullif(a->>'from', ''), a->>'date')
          and coalesce(nullif(a->>'end', ''), nullif(a->>'to', ''), nullif(a->>'start', ''), nullif(a->>'from', ''), a->>'date')) then
    return 'Ese día tienes una ausencia registrada.';
  end if;

  select coalesce(array_agg(w.day), '{}') into v_days from public.sc_worked_shifts(p_data, p_emp, p_date - 40, p_date + 40) w;
  if p_date = any(v_days) then
    return 'Ese día ya tienes turno.';
  end if;

  select * into v_new from public.sc_shift_bounds(p_data->'settings', upper(p_code), p_date);
  for v_w in select * from public.sc_worked_shifts(p_data, p_emp, p_date - 1, p_date + 1) loop
    select * into v_b from public.sc_shift_bounds(p_data->'settings', v_w.code, v_w.day);
    if greatest(v_new.starts_at - v_b.ends_at, v_b.starts_at - v_new.ends_at) < interval '12 hours' then
      return 'Quedarías con menos de 12 horas de descanso entre turnos.';
    end if;
  end loop;

  v_cap := case when coalesce(v_emp->>'weeklyHours', '') ~ '^\d+(\.\d+)?$' then (v_emp->>'weeklyHours')::numeric else 42 end;
  select coalesce(sum((public.sc_shift_bounds(p_data->'settings', w.code, w.day)).hours), 0) into v_hours
  from public.sc_worked_shifts(p_data, p_emp, v_monday, v_monday + 6) w;
  if v_hours + v_new.hours > v_cap then
    return format('Pasarías tus %s horas semanales.', trim(to_char(v_cap, 'FM999990.##')));
  end if;

  v_d := p_date - 1;
  while v_d = any(v_days) loop v_run := v_run + 1; v_d := v_d - 1; end loop;
  v_d := p_date + 1;
  while v_d = any(v_days) loop v_run := v_run + 1; v_d := v_d + 1; end loop;
  if v_run + 1 > 6 then
    return 'Serían más de 6 días seguidos sin descanso.';
  end if;

  if extract(isodow from p_date) = 7 and v_cap > 20 then
    select count(*) into v_free
    from generate_series(date_trunc('month', p_date)::date, (date_trunc('month', p_date) + interval '1 month - 1 day')::date, interval '1 day') g(d)
    where extract(isodow from g.d) = 7 and g.d::date <> p_date
      and not (g.d::date = any(v_days));
    if v_free < 2 then
      return 'Te quedarías con menos de 2 domingos libres este mes.';
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.sc_open_shift_check(jsonb, text, date, text, text) from public, anon, authenticated;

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

commit;
