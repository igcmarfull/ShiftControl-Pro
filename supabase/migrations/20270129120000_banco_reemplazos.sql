-- Banco de reemplazos (sobre Turnos disponibles).
-- Las trabajadoras de la dotación que quieren turnos extra se anotan en el banco desde su portal y marcan qué días y
-- turnos pueden. La administración publica un turno sin cubrir con un monto (por área) y elige si se lo queda la
-- primera que acepta o si lo asigna ella. En el portal, cada trabajadora toca «Tomo el turno» o «Esta vez no puedo»;
-- la administración ve quién lo vio, quién no puede y quién lo tomó.
--
-- Cambio aditivo:
--   1. public.relief_pool: quién está en el banco y qué días y turnos puede (la escribe la trabajadora con
--      worker_relief_set; la administración la lee y puede sacarla del banco o dejarle una nota).
--   2. public.open_shift_events: quién vio, no puede, tomó o se retiró de cada turno publicado.
--   3. worker_relief_get() / worker_relief_set(p_active, p_days, p_note).
--   4. worker_portal_decline_shift(p_key, p_id): «Esta vez no puedo».
--   5. relief_pool_admin_set(p_company_id, p_employee_id, p_active, p_admin_note).
--   Reemplaza (misma firma, mismo comportamiento de antes más lo nuevo):
--   6. sc_worked_shifts: también cuenta los turnos publicados que ya tiene asignados (aunque la app todavía no los
--      haya puesto en la planificación), para que las reglas de descanso y jornada los vean.
--   7. sc_open_shift_view: agrega monto (amount) y modo (mode) del turno.
--   8. worker_portal_open_shifts: agrega si no puede (declined) y si le calza según el banco (fits), y anota que lo vio.
--   9. worker_portal_take_shift: anota el evento y, si el turno es «la primera que acepta» (mode = 'first'), se lo
--      asigna al tiro (status 'asignado', autoAssigned). La app de la administración lo pone después en la
--      planificación y anota la jornada adicional con el monto.
--
-- Requiere 20261229120000_turnos_disponibles.sql. Se puede correr dos veces. Sin esta migración la app funciona igual:
-- el portal no muestra el banco y los turnos disponibles siguen como antes.
-- Reversión: supabase/rollback/20270129120000_banco_reemplazos.rollback.sql

begin;

create table if not exists public.relief_pool (
  company_id uuid not null references public.companies (id) on delete cascade,
  employee_id text not null check (length(trim(employee_id)) between 1 and 80),
  active boolean not null default true,
  days jsonb not null default '{}'::jsonb check (jsonb_typeof(days) = 'object' and pg_column_size(days) <= 2000),
  note text check (note is null or length(note) <= 200),
  admin_note text check (admin_note is null or length(admin_note) <= 200),
  updated_at timestamptz not null default now(),
  primary key (company_id, employee_id)
);
alter table public.relief_pool enable row level security;
revoke all on table public.relief_pool from anon, authenticated;
grant select on table public.relief_pool to authenticated;
drop policy if exists "relief_pool_select_admin" on public.relief_pool;
create policy "relief_pool_select_admin"
  on public.relief_pool for select to authenticated
using (public.is_company_admin(company_id));

create table if not exists public.open_shift_events (
  company_id uuid not null references public.companies (id) on delete cascade,
  shift_id text not null check (length(trim(shift_id)) between 1 and 80),
  employee_id text not null check (length(trim(employee_id)) between 1 and 80),
  kind text not null check (kind in ('seen', 'declined', 'taken', 'withdrawn')),
  at timestamptz not null default now(),
  primary key (company_id, shift_id, employee_id, kind)
);
create index if not exists open_shift_events_at_idx on public.open_shift_events (company_id, at desc);
alter table public.open_shift_events enable row level security;
revoke all on table public.open_shift_events from anon, authenticated;
grant select on table public.open_shift_events to authenticated;
drop policy if exists "open_shift_events_select_admin" on public.open_shift_events;
create policy "open_shift_events_select_admin"
  on public.open_shift_events for select to authenticated
using (public.is_company_admin(company_id));

-- ------------------------------------------------------------ ayudas internas

-- ¿El banco dice que puede ese día y turno? p_days = {"1":["B","C"], ...} (1 = lunes … 7 = domingo).
create or replace function public.sc_relief_fits(p_days jsonb, p_date date, p_code text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_days -> extract(isodow from p_date)::int::text ? upper(coalesce(p_code, '')), false);
$$;
revoke all on function public.sc_relief_fits(jsonb, date, text) from public, anon, authenticated;

create or replace function public.sc_relief_event(p_company uuid, p_shift text, p_emp text, p_kind text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.open_shift_events (company_id, shift_id, employee_id, kind, at)
  values (p_company, p_shift, p_emp, p_kind, now())
  on conflict (company_id, shift_id, employee_id, kind)
  do update set at = case when excluded.kind = 'seen' then public.open_shift_events.at else excluded.at end;
$$;
revoke all on function public.sc_relief_event(uuid, text, text, text) from public, anon, authenticated;

-- Igual que en 20261229120000, más los turnos publicados que ya tiene asignados.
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
    union
    select o->>'date', upper(coalesce(o->>'code', ''))
    from jsonb_array_elements(coalesce(p_data->'openShifts', '[]'::jsonb)) o
    where jsonb_typeof(o) = 'object' and o->>'status' = 'asignado' and o->>'assignedTo' = p_emp
  )
  select distinct d::date, c from raw
  where c in ('A', 'B', 'C') and d ~ '^\d{4}-\d{2}-\d{2}$'
    and d::date between p_from and p_to;
$$;
revoke all on function public.sc_worked_shifts(jsonb, text, date, date) from public, anon, authenticated;

-- Igual que en 20261229120000, más monto, modo y si se asignó solo.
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
    'amount', case when coalesce(p_shift->>'amount', '') ~ '^\d{1,7}$' and (p_shift->>'amount')::int > 0 then (p_shift->>'amount')::int end,
    'mode', case when p_shift->>'mode' = 'first' then 'first' else 'choose' end,
    'takers', jsonb_array_length(coalesce(p_shift->'takers', '[]'::jsonb)),
    'mine', exists (select 1 from jsonb_array_elements(coalesce(p_shift->'takers', '[]'::jsonb)) t where t->>'employeeId' = p_emp),
    'assignedToMe', p_shift->>'assignedTo' = p_emp,
    'auto', case when p_shift->>'assignedTo' = p_emp and coalesce((p_shift->>'autoAssigned')::boolean, false) then true end,
    'reason', case when coalesce(p_shift->>'status', 'abierto') = 'abierto'
                   then public.sc_open_shift_check(p_data, p_emp, (p_shift->>'date')::date, p_shift->>'code') end));
$$;
revoke all on function public.sc_open_shift_view(jsonb, jsonb, text) from public, anon, authenticated;

-- ------------------------------------------------------------ trabajadora

create or replace function public.worker_relief_get()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_data jsonb;
  v_emp jsonb;
  v_row public.relief_pool;
  v_month text := to_char((now() at time zone 'America/Santiago')::date, 'YYYY-MM');
  v_month_n int := 0;
  v_total int := 0;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  select s.data into v_data from public.app_state s where s.company_id = v_w.company_id
  order by (s.key = 'main') desc limit 1;
  select e into v_emp from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) e
  where e->>'id' = v_w.employee_id limit 1;
  select * into v_row from public.relief_pool r where r.company_id = v_w.company_id and r.employee_id = v_w.employee_id;
  select count(*) filter (where left(o->>'date', 7) = v_month), count(*) into v_month_n, v_total
  from jsonb_array_elements(coalesce(v_data->'openShifts', '[]'::jsonb)) o
  where jsonb_typeof(o) = 'object' and o->>'status' = 'asignado' and o->>'assignedTo' = v_w.employee_id;
  return jsonb_strip_nulls(jsonb_build_object(
    'area', public.sc_area_of(coalesce(v_emp, '{}'::jsonb)),
    'inPool', v_row.employee_id is not null and v_row.active,
    'days', coalesce(v_row.days, '{}'::jsonb),
    'note', v_row.note,
    'adminNote', v_row.admin_note,
    'updatedAt', v_row.updated_at,
    'coveredMonth', v_month_n,
    'covered', v_total));
end;
$$;
revoke all on function public.worker_relief_get() from public, anon;
grant execute on function public.worker_relief_get() to authenticated;

create or replace function public.worker_relief_set(p_active boolean, p_days jsonb, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_data jsonb;
  v_emp jsonb;
  v_days jsonb := '{}'::jsonb;
  v_key text;
  v_val jsonb;
  v_codes jsonb;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  select s.data into v_data from public.app_state s where s.company_id = v_w.company_id
  order by (s.key = 'main') desc limit 1;
  select e into v_emp from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) e
  where e->>'id' = v_w.employee_id limit 1;
  if v_emp is null or coalesce(v_emp->>'active', 'true') = 'false' then
    raise exception 'Tu ficha no está activa. Habla con tu jefatura.' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'Falta decir si quieres estar en el banco.' using errcode = '22023';
  end if;
  if p_days is not null and jsonb_typeof(p_days) <> 'object' then
    raise exception 'Los días no vienen bien.' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(coalesce(p_days, '{}'::jsonb)) loop
    if v_key !~ '^[1-7]$' or jsonb_typeof(v_val) <> 'array' then
      raise exception 'Los días no vienen bien.' using errcode = '22023';
    end if;
    select coalesce(jsonb_agg(distinct upper(c) order by upper(c)), '[]'::jsonb) into v_codes
    from jsonb_array_elements_text(v_val) c;
    if exists (select 1 from jsonb_array_elements_text(v_codes) c where c not in ('A', 'B', 'C')) then
      raise exception 'Los turnos son A, B o C.' using errcode = '22023';
    end if;
    if jsonb_array_length(v_codes) > 0 then v_days := v_days || jsonb_build_object(v_key, v_codes); end if;
  end loop;
  if p_active and v_days = '{}'::jsonb then
    raise exception 'Marca al menos un día y turno que puedas.' using errcode = '22023';
  end if;
  insert into public.relief_pool (company_id, employee_id, active, days, note, updated_at)
  values (v_w.company_id, v_w.employee_id, p_active, v_days, nullif(left(trim(coalesce(p_note, '')), 200), ''), now())
  on conflict (company_id, employee_id) do update
    set active = excluded.active, days = excluded.days, note = excluded.note, updated_at = now();
  return public.worker_relief_get();
end;
$$;
revoke all on function public.worker_relief_set(boolean, jsonb, text) from public, anon;
grant execute on function public.worker_relief_set(boolean, jsonb, text) to authenticated;

-- Igual que en 20261229120000, más declined, fits y la marca de que lo vio.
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
  v_pool public.relief_pool;
  v_list jsonb;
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
  select * into v_pool from public.relief_pool r where r.company_id = v_w.company_id and r.employee_id = v_w.employee_id and r.active;
  select coalesce(jsonb_agg(public.sc_open_shift_view(v_data, o, v_w.employee_id)
           || jsonb_strip_nulls(jsonb_build_object(
                'declined', case when exists (select 1 from public.open_shift_events ev where ev.company_id = v_w.company_id
                                and ev.shift_id = o->>'id' and ev.employee_id = v_w.employee_id and ev.kind = 'declined') then true end,
                'fits', case when v_pool.employee_id is not null and public.sc_relief_fits(v_pool.days, (o->>'date')::date, o->>'code') then true end))
           order by o->>'date', o->>'code'), '[]'::jsonb)
  into v_list
  from jsonb_array_elements(coalesce(v_data->'openShifts', '[]'::jsonb)) o
  where jsonb_typeof(o) = 'object'
    and coalesce(o->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
    and o->>'date' >= v_today
    and upper(coalesce(nullif(o->>'area', ''), 'ISLA')) = public.sc_area_of(v_emp)
    and (coalesce(o->>'status', 'abierto') = 'abierto'
         or (o->>'status' = 'asignado' and o->>'assignedTo' = v_w.employee_id));
  perform public.sc_relief_event(v_w.company_id, x->>'id', v_w.employee_id, 'seen')
  from jsonb_array_elements(v_list) x where x->>'status' = 'abierto' and coalesce(x->>'id', '') <> '';
  return jsonb_build_object('shifts', v_list, 'pool', v_pool.employee_id is not null);
end;
$$;
revoke all on function public.worker_portal_open_shifts(text) from public, anon;
grant execute on function public.worker_portal_open_shifts(text) to authenticated;

-- Igual que en 20261229120000, más el evento y la asignación al tiro en los turnos «la primera que acepta».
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
  v_patch jsonb;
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
  v_patch := jsonb_build_object('takers', v_takers);
  if p_take and v_shift->>'mode' = 'first' then
    v_patch := v_patch || jsonb_build_object('status', 'asignado', 'assignedTo', v_w.employee_id, 'assignedAt', v_now,
      'assignedBy', 'Portal · la primera que aceptó', 'autoAssigned', true);
  end if;

  update public.app_state
  set data = jsonb_set(data, '{openShifts}', (
        select jsonb_agg(case when o->>'id' = p_id then o || v_patch else o end order by t.ord)
        from jsonb_array_elements(data->'openShifts') with ordinality t(o, ord))),
      updated_at = now()
  where company_id = v_w.company_id and key = p_key;

  perform public.sc_relief_event(v_w.company_id, p_id, v_w.employee_id, case when p_take then 'taken' else 'withdrawn' end);
  if p_take then
    delete from public.open_shift_events ev where ev.company_id = v_w.company_id and ev.shift_id = p_id
      and ev.employee_id = v_w.employee_id and ev.kind in ('declined', 'withdrawn');
  end if;

  select s.data into v_row.data from public.app_state s where s.company_id = v_w.company_id and s.key = p_key;
  return public.sc_open_shift_view(v_row.data, v_shift || v_patch, v_w.employee_id);
end;
$$;
revoke all on function public.worker_portal_take_shift(text, text, boolean) from public, anon;
grant execute on function public.worker_portal_take_shift(text, text, boolean) to authenticated;

create or replace function public.worker_portal_decline_shift(p_key text, p_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_data jsonb;
  v_emp jsonb;
  v_shift jsonb;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  select s.data into v_data from public.app_state s where s.company_id = v_w.company_id and s.key = p_key;
  select e into v_emp from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) e
  where e->>'id' = v_w.employee_id limit 1;
  if v_emp is null or coalesce(v_emp->>'active', 'true') = 'false' then
    raise exception 'Tu ficha no está activa. Habla con tu jefatura.' using errcode = '42501';
  end if;
  select o into v_shift from jsonb_array_elements(coalesce(v_data->'openShifts', '[]'::jsonb)) o
  where o->>'id' = p_id limit 1;
  if v_shift is null or upper(coalesce(nullif(v_shift->>'area', ''), 'ISLA')) <> public.sc_area_of(v_emp) then
    raise exception 'Ese turno no está disponible para ti.' using errcode = '42501';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(v_shift->'takers', '[]'::jsonb)) t where t->>'employeeId' = v_w.employee_id) then
    raise exception 'Ya te ofreciste para ese turno. Si no puedes, retírate primero.' using errcode = '22023';
  end if;
  perform public.sc_relief_event(v_w.company_id, p_id, v_w.employee_id, 'declined');
  return public.sc_open_shift_view(v_data, v_shift, v_w.employee_id) || jsonb_build_object('declined', true);
end;
$$;
revoke all on function public.worker_portal_decline_shift(text, text) from public, anon;
grant execute on function public.worker_portal_decline_shift(text, text) to authenticated;

-- ------------------------------------------------------------ administración

create or replace function public.relief_pool_admin_set(p_company_id uuid, p_employee_id text, p_active boolean, p_admin_note text default null)
returns public.relief_pool
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.relief_pool;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo la administración.' using errcode = '42501';
  end if;
  if coalesce(trim(p_employee_id), '') = '' or p_active is null then
    raise exception 'Faltan datos.' using errcode = '22023';
  end if;
  insert into public.relief_pool (company_id, employee_id, active, admin_note, updated_at)
  values (p_company_id, p_employee_id, p_active, nullif(left(trim(coalesce(p_admin_note, '')), 200), ''), now())
  on conflict (company_id, employee_id) do update
    set active = excluded.active, admin_note = excluded.admin_note, updated_at = now()
  returning * into v_row;
  return v_row;
end;
$$;
revoke all on function public.relief_pool_admin_set(uuid, text, boolean, text) from public, anon;
grant execute on function public.relief_pool_admin_set(uuid, text, boolean, text) to authenticated;

commit;
