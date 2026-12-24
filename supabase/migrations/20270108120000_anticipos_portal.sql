-- Anticipos pedidos desde el portal de la trabajadora.
-- La trabajadora pide un monto (con tope); la administración lo aprueba o lo rechaza en Anticipos y préstamos.
-- Al aprobarlo, la app crea el anticipo en state.advances como siempre (se descuenta entero en su mes).
-- Las reglas viven en app_state.data->'advanceRules' (las guarda la administración desde la app):
--   {enabled, maxAmount, pct, dayFrom, dayTo, perMonth, salaries:{employeeId: sueldo líquido aprox.}}
-- Tope del mes = el menor entre maxAmount y (sueldo × pct % × día del mes / días del mes), menos lo ya pedido o
-- entregado como anticipo en el mes. Se calcula aquí, en el servidor, para que no se pueda saltar desde el teléfono.
-- No toca otras tablas. Sin esta migración la app funciona igual: el portal no muestra «Pedir anticipo».

create table if not exists public.advance_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  request_id uuid not null unique,
  employee_id text not null check (length(trim(employee_id)) between 1 and 80),
  employee_name text check (employee_name is null or length(employee_name) <= 200),
  user_id uuid references auth.users (id) on delete set null,
  amount integer not null check (amount between 1000 and 2000000),
  note text check (note is null or length(note) <= 300),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  status text not null default 'pendiente' check (status in ('pendiente', 'aprobado', 'rechazado', 'anulado')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by text check (decided_by is null or length(decided_by) <= 120),
  decision_note text check (decision_note is null or length(decision_note) <= 300),
  advance_id text check (advance_id is null or length(advance_id) <= 80)
);
create index if not exists advance_requests_company_idx on public.advance_requests (company_id, created_at desc);
create index if not exists advance_requests_employee_idx on public.advance_requests (company_id, employee_id, month);

alter table public.advance_requests enable row level security;
revoke all on table public.advance_requests from anon, authenticated;
grant select on table public.advance_requests to authenticated;

drop policy if exists "advance_requests_select_admin" on public.advance_requests;
create policy "advance_requests_select_admin"
  on public.advance_requests for select to authenticated
using (public.is_company_admin(company_id));

-- Número de las reglas (texto → número), o null si no es un número.
create or replace function public.sc_rule_num(p_value text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when coalesce(p_value, '') ~ '^\d{1,9}(\.\d+)?$' then p_value::numeric end;
$$;

-- Cuánto puede pedir una persona hoy.
create or replace function public.sc_advance_limit(p_company_id uuid, p_key text, p_employee_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_data jsonb;
  v_rules jsonb;
  v_emp jsonb;
  v_today date := (now() at time zone 'America/Santiago')::date;
  v_month text := to_char((now() at time zone 'America/Santiago')::date, 'YYYY-MM');
  v_day integer := extract(day from (now() at time zone 'America/Santiago')::date)::integer;
  v_days integer;
  v_max numeric;
  v_pct numeric;
  v_salary numeric;
  v_from integer;
  v_to integer;
  v_per integer;
  v_cap numeric;
  v_used numeric;
  v_used_n integer;
  v_pend numeric;
  v_pend_n integer;
  v_avail numeric;
begin
  select s.data into v_data from public.app_state s where s.company_id = p_company_id and s.key = p_key;
  v_rules := coalesce(v_data->'advanceRules', '{}'::jsonb);
  if jsonb_typeof(v_rules) <> 'object' or coalesce(v_rules->>'enabled', 'false') <> 'true' then
    return jsonb_build_object('enabled', false);
  end if;
  select e into v_emp from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) e
  where e->>'id' = p_employee_id limit 1;
  if v_emp is null or coalesce(v_emp->>'active', 'true') = 'false' then
    return jsonb_build_object('enabled', false, 'reason', 'Tu ficha no está activa.');
  end if;

  v_days := extract(day from (date_trunc('month', v_today) + interval '1 month - 1 day'))::integer;
  v_max := least(2000000, greatest(0, coalesce(public.sc_rule_num(v_rules->>'maxAmount'), 100000)));
  v_pct := least(100, greatest(1, coalesce(public.sc_rule_num(v_rules->>'pct'), 50)));
  v_salary := coalesce(public.sc_rule_num(v_rules->'salaries'->>p_employee_id), 0);
  v_from := least(31, greatest(1, coalesce(public.sc_rule_num(v_rules->>'dayFrom'), 1)::integer));
  v_to := least(31, greatest(v_from, coalesce(public.sc_rule_num(v_rules->>'dayTo'), 31)::integer));
  v_per := least(4, greatest(1, coalesce(public.sc_rule_num(v_rules->>'perMonth'), 1)::integer));

  v_cap := v_max;
  if v_salary > 0 then
    v_cap := least(v_max, floor(v_salary * v_pct / 100 * v_day / v_days));
  end if;

  -- Anticipos ya entregados este mes (en la app) y pedidos pendientes (aquí).
  select coalesce(sum(public.sc_rule_num(a->>'amount')), 0), count(*) into v_used, v_used_n
  from jsonb_array_elements(coalesce(v_data->'advances', '[]'::jsonb)) a
  where a->>'employeeId' = p_employee_id and coalesce(a->>'type', '') = 'anticipo'
    and a->>'cancelledAt' is null
    and coalesce(nullif(a->>'startMonth', ''), left(coalesce(a->>'date', ''), 7)) = v_month;
  select coalesce(sum(r.amount), 0), count(*) into v_pend, v_pend_n
  from public.advance_requests r
  where r.company_id = p_company_id and r.employee_id = p_employee_id and r.month = v_month and r.status = 'pendiente';

  v_avail := greatest(0, floor((v_cap - v_used - v_pend) / 1000) * 1000);
  return jsonb_build_object(
    'enabled', true, 'month', v_month, 'day', v_day, 'days', v_days,
    'max', v_max, 'pct', v_pct, 'by_salary', v_salary > 0, 'cap', v_cap,
    'used', v_used, 'pending', v_pend, 'count', v_used_n + v_pend_n, 'per_month', v_per,
    'available', v_avail, 'day_from', v_from, 'day_to', v_to, 'open', v_day between v_from and v_to);
end;
$$;

-- ------------------------------------------------------------ trabajadora

create or replace function public.worker_advance_info(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_info jsonb;
  v_list jsonb;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  v_info := public.sc_advance_limit(v_w.company_id, p_key, v_w.employee_id);
  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) into v_list from (
    select jsonb_build_object('id', r.id, 'amount', r.amount, 'note', r.note, 'status', r.status, 'month', r.month,
      'created_at', r.created_at, 'decided_at', r.decided_at, 'decision_note', r.decision_note) x
    from public.advance_requests r
    where r.company_id = v_w.company_id and r.employee_id = v_w.employee_id
    order by r.created_at desc limit 6) t;
  return v_info || jsonb_build_object('requests', v_list);
end;
$$;

create or replace function public.worker_advance_request(p_key text, p_request_id uuid, p_amount integer, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_info jsonb;
  v_row public.advance_requests;
  v_money text;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Falta el identificador del pedido.' using errcode = '22023';
  end if;
  select * into v_row from public.advance_requests r where r.request_id = p_request_id and r.company_id = v_w.company_id;
  if v_row.id is not null then
    return jsonb_build_object('id', v_row.id, 'amount', v_row.amount, 'status', v_row.status, 'created_at', v_row.created_at);
  end if;
  -- Un pedido a la vez por persona.
  perform pg_advisory_xact_lock(hashtext(v_w.company_id::text || ':' || v_w.employee_id));
  v_info := public.sc_advance_limit(v_w.company_id, p_key, v_w.employee_id);
  if coalesce(v_info->>'enabled', 'false') <> 'true' then
    raise exception 'Los anticipos desde el portal no están activados. Habla con tu jefatura.' using errcode = '22023';
  end if;
  if coalesce(v_info->>'open', 'false') <> 'true' then
    raise exception 'Los anticipos se piden del % al % de cada mes.', v_info->>'day_from', v_info->>'day_to' using errcode = '22023';
  end if;
  if (v_info->>'count')::integer >= (v_info->>'per_month')::integer then
    raise exception 'Ya pediste tu anticipo de este mes.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 1000 then
    raise exception 'Indica el monto (mínimo $1.000).' using errcode = '22023';
  end if;
  if p_amount > (v_info->>'available')::numeric then
    v_money := replace(to_char((v_info->>'available')::numeric, 'FM999,999,999'), ',', '.');
    raise exception 'Hoy puedes pedir hasta $%.', v_money using errcode = '22023';
  end if;
  insert into public.advance_requests (company_id, request_id, employee_id, employee_name, user_id, amount, note, month)
  values (v_w.company_id, p_request_id, v_w.employee_id, v_w.display_name, v_w.user_id, p_amount,
    nullif(left(trim(coalesce(p_note, '')), 300), ''), v_info->>'month')
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'amount', v_row.amount, 'status', v_row.status, 'created_at', v_row.created_at);
end;
$$;

create or replace function public.worker_advance_cancel(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_n integer;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  update public.advance_requests set status = 'anulado', decided_at = now(), decided_by = 'La trabajadora'
  where id = p_id and company_id = v_w.company_id and employee_id = v_w.employee_id and status = 'pendiente';
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'Ese pedido ya fue revisado.' using errcode = '22023';
  end if;
  return true;
end;
$$;

-- ------------------------------------------------------------ administración

create or replace function public.advance_request_decide(p_company_id uuid, p_id uuid, p_status text, p_note text, p_advance_id text, p_amount integer, p_by text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.advance_requests;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo administración.' using errcode = '42501';
  end if;
  if coalesce(p_status, '') not in ('aprobado', 'rechazado') then
    raise exception 'Estado no válido.' using errcode = '22023';
  end if;
  if p_amount is not null and (p_amount < 1000 or p_amount > 2000000) then
    raise exception 'Monto no válido.' using errcode = '22023';
  end if;
  update public.advance_requests
  set status = p_status, decided_at = now(), decided_by = left(coalesce(p_by, ''), 120),
      decision_note = nullif(left(trim(coalesce(p_note, '')), 300), ''),
      advance_id = case when p_status = 'aprobado' then left(p_advance_id, 80) end,
      amount = case when p_status = 'aprobado' and p_amount is not null then p_amount else amount end
  where id = p_id and company_id = p_company_id and status = 'pendiente'
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Ese pedido ya fue revisado o anulado.' using errcode = '22023';
  end if;
  return jsonb_build_object('id', v_row.id, 'status', v_row.status, 'amount', v_row.amount, 'decided_at', v_row.decided_at);
end;
$$;

revoke all on function public.sc_rule_num(text) from public, anon;
revoke all on function public.sc_advance_limit(uuid, text, text) from public, anon, authenticated;
revoke all on function public.worker_advance_info(text) from public, anon;
revoke all on function public.worker_advance_request(text, uuid, integer, text) from public, anon;
revoke all on function public.worker_advance_cancel(uuid) from public, anon;
revoke all on function public.advance_request_decide(uuid, uuid, text, text, text, integer, text) from public, anon;
grant execute on function public.sc_rule_num(text) to authenticated;
grant execute on function public.worker_advance_info(text) to authenticated;
grant execute on function public.worker_advance_request(text, uuid, integer, text) to authenticated;
grant execute on function public.worker_advance_cancel(uuid) to authenticated;
grant execute on function public.advance_request_decide(uuid, uuid, text, text, text, integer, text) to authenticated;
