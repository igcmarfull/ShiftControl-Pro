-- Portal de la trabajadora: cada trabajadora entra con su correo y ve solo lo
-- suyo (próximos turnos, solicitudes, saldo de vacaciones) y pide vacaciones,
-- permisos o cambios de turno.
--
-- Aislamiento: las trabajadoras NO entran en company_memberships. Muchas
-- policies y funciones existentes (app_state, combustible, caja, inventarios,
-- proveedores…) dan acceso a cualquier miembro activo de la empresa; con una
-- tabla aparte una cuenta de trabajadora no recibe nada de eso. Todo lo que ve
-- pasa por las funciones de este archivo, que recortan el estado a su persona
-- y nunca devuelven sueldos, RUT, teléfonos ni datos de otras personas.
--
-- Cambio aditivo:
--   1. public.worker_accounts: cuenta de Supabase ↔ trabajador de app_state.
--      Solo la Edge Function invite-worker (service_role) crea filas. El
--      administrador ve las de su empresa y puede activarlas o quitarlas.
--   2. worker_portal_me(): quién soy (empresa y trabajador) si mi cuenta de
--      trabajadora está activa. La app la consulta cuando la cuenta no tiene
--      membresía; sin esta migración la consulta falla y la app sigue igual.
--   3. worker_portal_data(p_key): mis datos recortados del estado.
--   4. worker_portal_request(p_key, p_request): agrega una solicitud
--      pendiente a app_state.requests a mi nombre (como las de la jefa).
--   5. worker_account_set_active(p_user_id, p_active) y
--      worker_account_remove(p_user_id): para el administrador.
--
-- No modifica tablas, policies ni funciones existentes.
-- Reversión: supabase/rollback/20261222120000_worker_portal.rollback.sql

create table public.worker_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  employee_id text not null check (length(trim(employee_id)) > 0 and length(employee_id) <= 80),
  email text not null check (length(trim(email)) > 0 and length(email) <= 254),
  display_name text,
  active boolean not null default true,
  invited_at timestamptz not null default now(),
  invited_by uuid references auth.users (id),
  last_seen_at timestamptz,
  unique (company_id, employee_id)
);
create index worker_accounts_company_idx on public.worker_accounts (company_id);

alter table public.worker_accounts enable row level security;
revoke all on table public.worker_accounts from anon, authenticated;
grant select on table public.worker_accounts to authenticated;

create policy "worker_accounts_select_admin_or_self"
on public.worker_accounts for select to authenticated
using (user_id = (select auth.uid()) or public.is_company_admin(company_id));

-- Cuenta de trabajadora activa de quien llama (o nada).
create or replace function public.sc_worker_account()
returns public.worker_accounts
language sql
stable
security definer
set search_path = ''
as $$
  select w.*
  from public.worker_accounts w
  join public.companies c on c.id = w.company_id and c.active = true
  where w.user_id = (select auth.uid())
    and w.active = true
    -- Una cuenta de administración o jefatura nunca entra como trabajadora.
    and not exists (select 1 from public.company_memberships m where m.user_id = w.user_id)
  limit 1;
$$;
revoke all on function public.sc_worker_account() from public, anon, authenticated;

create or replace function public.worker_portal_me()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    return null;
  end if;
  update public.worker_accounts set last_seen_at = now() where user_id = v_w.user_id;
  return jsonb_build_object(
    'company_id', v_w.company_id,
    'company_name', (select c.name from public.companies c where c.id = v_w.company_id),
    'employee_id', v_w.employee_id,
    'display_name', coalesce(v_w.display_name, (select p.display_name from public.profiles p where p.id = v_w.user_id)),
    'email', v_w.email
  );
end;
$$;

-- Mis datos, recortados: solo los campos de mi ficha que necesito para
-- turnos y vacaciones, mis turnos de 2 semanas atrás a 6 adelante, mis
-- solicitudes y ausencias, y los feriados y horarios de turno.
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

-- Nueva solicitud a mi nombre. El servidor fija la persona, el estado
-- (pendiente), quién la pidió y la fecha; solo acepta los campos conocidos.
create or replace function public.worker_portal_request(p_key text, p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_row public.app_state;
  v_emp jsonb;
  v_type text := p_request->>'type';
  v_from text := p_request->>'from';
  v_to text := coalesce(nullif(p_request->>'to', ''), p_request->>'from');
  v_swap text := nullif(p_request->>'swapWithId', '');
  v_target text := nullif(p_request->>'targetCode', '');
  v_note text := left(coalesce(p_request->>'note', ''), 500);
  v_today date := (now() at time zone 'America/Santiago')::date;
  v_req jsonb;
  v_pending integer;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  if coalesce(v_type, '') not in ('Vacaciones', 'Permiso', 'Cambio de turno') then
    raise exception 'Elige el tipo de solicitud.' using errcode = '22023';
  end if;
  if coalesce(v_from, '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(v_to, '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Indica la fecha.' using errcode = '22023';
  end if;
  if v_from::date < v_today then
    raise exception 'La fecha no puede ser anterior a hoy.' using errcode = '22023';
  end if;
  if v_type = 'Cambio de turno' then
    v_to := v_from;
    if v_swap is null and (v_target is null or v_target not in ('A', 'B', 'C', 'D')) then
      raise exception 'Indica con quién cambias el turno o a qué turno pasas.' using errcode = '22023';
    end if;
    if v_swap = v_w.employee_id then
      raise exception 'Elige a otra persona para el cambio.' using errcode = '22023';
    end if;
  else
    v_swap := null; v_target := null;
    if v_to::date < v_from::date then
      raise exception 'La fecha final no puede ser anterior a la inicial.' using errcode = '22023';
    end if;
    if v_to::date - v_from::date > 61 then
      raise exception 'El período no puede superar 62 días.' using errcode = '22023';
    end if;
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
  if v_swap is not null and not exists (
    select 1 from jsonb_array_elements(coalesce(v_row.data->'employees', '[]'::jsonb)) o
    where o->>'id' = v_swap and coalesce(o->>'active', 'true') <> 'false') then
    raise exception 'Esa compañera no está en la lista.' using errcode = '22023';
  end if;
  -- Límite simple contra envíos repetidos.
  select count(*) into v_pending from jsonb_array_elements(coalesce(v_row.data->'requests', '[]'::jsonb)) r
  where r->>'employeeId' = v_w.employee_id and r->>'status' = 'pendiente';
  if v_pending >= 10 then
    raise exception 'Ya tienes 10 solicitudes pendientes. Espera a que las revisen.' using errcode = '22023';
  end if;

  v_req := jsonb_strip_nulls(jsonb_build_object(
    'id', gen_random_uuid()::text,
    'employeeId', v_w.employee_id,
    'type', v_type,
    'from', v_from,
    'to', v_to,
    'note', v_note,
    'status', 'pendiente',
    'requestedBy', coalesce(v_emp->>'name', v_w.display_name, 'Trabajadora'),
    'requestedAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'area', case when coalesce(v_emp->>'area', '') ~* 'tienda' then 'TIENDA' else 'ISLA' end,
    'source', 'portal',
    'swapWithId', v_swap,
    'targetCode', v_target));

  update public.app_state
  set data = jsonb_set(data, '{requests}', coalesce(data->'requests', '[]'::jsonb) || jsonb_build_array(v_req)),
      updated_at = now()
  where company_id = v_w.company_id and key = p_key;

  return v_req;
end;
$$;

create or replace function public.worker_account_set_active(p_user_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
begin
  select company_id into v_company from public.worker_accounts where user_id = p_user_id;
  if v_company is null or not public.is_company_admin(v_company) then
    raise exception 'Solo el administrador puede cambiar este acceso.' using errcode = '42501';
  end if;
  update public.worker_accounts set active = coalesce(p_active, false) where user_id = p_user_id;
end;
$$;

-- Quita la cuenta del portal (la cuenta de Supabase queda, sin acceso a nada).
create or replace function public.worker_account_remove(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
begin
  select company_id into v_company from public.worker_accounts where user_id = p_user_id;
  if v_company is null or not public.is_company_admin(v_company) then
    raise exception 'Solo el administrador puede quitar este acceso.' using errcode = '42501';
  end if;
  delete from public.worker_accounts where user_id = p_user_id;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'worker_portal_me()', 'worker_portal_data(text)', 'worker_portal_request(text, jsonb)',
    'worker_account_set_active(uuid, boolean)', 'worker_account_remove(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
