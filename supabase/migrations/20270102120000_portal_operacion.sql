-- Portal: comunicados, entregas de uniforme, préstamos, inducción, producción
-- del día y registros desde el celular (derrames y productos por vencer).
--
-- El administrador publica «avisos» para el portal (portal_items): un
-- comunicado para todas o para un área, la entrega de una prenda o un
-- préstamo para una persona, su plan de inducción o la producción del día de
-- la tienda. La trabajadora los ve en su portal y, cuando se pide, confirma
-- con un toque (portal_acks: «Entendido», «Confirmo que la recibí», «Acepto el
-- préstamo», «Firmo el término de la inducción»). La confirmación guarda la
-- hora del servidor y no se cambia ni se borra.
-- Desde el portal también se registran derrames, productos por vencer y la
-- producción preparada (portal_reports). La administración los lee y los pasa
-- a su pantalla; al hacerlo los marca como recibidos.
--
-- Cambio aditivo:
--   1. public.portal_items: avisos publicados por el administrador.
--   2. public.portal_acks: una confirmación por aviso y persona.
--   3. public.portal_reports: registros enviados desde el portal.
--   4. portal_item_save / portal_report_handle: para el administrador.
--   5. worker_portal_items / worker_portal_ack / worker_portal_report: para la
--      trabajadora (security definer; el servidor fija la persona y la hora).
--
-- No modifica tablas, policies ni funciones existentes. Se puede correr dos veces.
-- Reversión: supabase/rollback/20270102120000_portal_operacion.rollback.sql

create table if not exists public.portal_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('notice', 'uniform', 'advance', 'induction', 'production')),
  ref text check (ref is null or length(ref) between 1 and 120),
  employee_id text check (employee_id is null or length(trim(employee_id)) between 1 and 80),
  area text check (area is null or area in ('ISLA', 'TIENDA')),
  title text not null check (length(trim(title)) between 1 and 160),
  body text check (body is null or length(body) <= 2000),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 20000),
  ack_required boolean not null default true,
  active boolean not null default true,
  author text check (author is null or length(author) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  unique (company_id, kind, ref)
);
create index if not exists portal_items_company_idx on public.portal_items (company_id, active, created_at desc);

create table if not exists public.portal_acks (
  item_id uuid not null references public.portal_items (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  employee_id text not null check (length(trim(employee_id)) between 1 and 80),
  employee_name text check (employee_name is null or length(employee_name) <= 200),
  user_id uuid references auth.users (id) on delete set null,
  acked_at timestamptz not null default now(),
  primary key (item_id, employee_id)
);
create index if not exists portal_acks_company_idx on public.portal_acks (company_id, acked_at desc);

create table if not exists public.portal_reports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  request_id uuid not null unique,
  kind text not null check (kind in ('spill', 'expiry', 'production')),
  employee_id text not null check (length(trim(employee_id)) between 1 and 80),
  employee_name text check (employee_name is null or length(employee_name) <= 200),
  user_id uuid references auth.users (id) on delete set null,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 8000),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create index if not exists portal_reports_company_idx on public.portal_reports (company_id, created_at desc);

alter table public.portal_items enable row level security;
alter table public.portal_acks enable row level security;
alter table public.portal_reports enable row level security;
revoke all on table public.portal_items, public.portal_acks, public.portal_reports from anon, authenticated;
grant select on table public.portal_items, public.portal_acks, public.portal_reports to authenticated;

drop policy if exists "portal_items_select_admin" on public.portal_items;
create policy "portal_items_select_admin"
  on public.portal_items for select to authenticated
using (public.is_company_admin(company_id));

drop policy if exists "portal_acks_select_admin" on public.portal_acks;
create policy "portal_acks_select_admin"
  on public.portal_acks for select to authenticated
using (public.is_company_admin(company_id));

drop policy if exists "portal_reports_select_admin" on public.portal_reports;
create policy "portal_reports_select_admin"
  on public.portal_reports for select to authenticated
using (public.is_company_admin(company_id));

-- Área de una persona según su ficha (ISLA o TIENDA).
create or replace function public.sc_employee_area(p_company_id uuid, p_employee_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when coalesce(e->>'area', '') ~* 'tienda' then 'TIENDA' else 'ISLA' end
  from public.app_state s, jsonb_array_elements(coalesce(s.data->'employees', '[]'::jsonb)) e
  where s.company_id = p_company_id and e->>'id' = p_employee_id
  order by (s.key = 'main') desc
  limit 1;
$$;
revoke all on function public.sc_employee_area(uuid, text) from public, anon, authenticated;

-- ------------------------------------------------------------ administrador

-- Publica o actualiza un aviso. Con «ref» (el id del registro en la app) se
-- actualiza el mismo aviso en vez de crear otro.
-- p_item: {"kind", "ref", "employee_id", "area", "title", "body", "data", "ack_required", "active", "author"}
create or replace function public.portal_item_save(p_company_id uuid, p_item jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := p_item->>'kind';
  v_ref text := nullif(trim(coalesce(p_item->>'ref', '')), '');
  v_area text := nullif(upper(coalesce(p_item->>'area', '')), '');
  v_emp text := nullif(trim(coalesce(p_item->>'employee_id', '')), '');
  v_data jsonb := coalesce(p_item->'data', '{}'::jsonb);
  v_id uuid;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo administración.' using errcode = '42501';
  end if;
  if coalesce(v_kind, '') not in ('notice', 'uniform', 'advance', 'induction', 'production') then
    raise exception 'Tipo de aviso no válido.' using errcode = '22023';
  end if;
  if v_area = 'TODAS' then v_area := null; end if;
  if v_area is not null and v_area not in ('ISLA', 'TIENDA') then
    raise exception 'Área no válida.' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_item->>'title', ''))) = 0 then
    raise exception 'Falta el título.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_data) <> 'object' then
    raise exception 'Datos no válidos.' using errcode = '22023';
  end if;
  insert into public.portal_items as i (company_id, kind, ref, employee_id, area, title, body, data, ack_required, active, author, created_by)
  values (p_company_id, v_kind, v_ref, v_emp, v_area, left(trim(p_item->>'title'), 160), left(nullif(p_item->>'body', ''), 2000), v_data,
          coalesce((p_item->>'ack_required')::boolean, true), coalesce((p_item->>'active')::boolean, true),
          left(nullif(p_item->>'author', ''), 120), (select auth.uid()))
  on conflict (company_id, kind, ref) do update
    set employee_id = excluded.employee_id, area = excluded.area, title = excluded.title, body = excluded.body,
        data = excluded.data, ack_required = excluded.ack_required, active = excluded.active,
        author = coalesce(excluded.author, i.author), updated_at = now()
  returning i.id into v_id;
  return v_id;
end;
$$;

-- Marca registros del portal como recibidos (ya pasaron a la pantalla).
create or replace function public.portal_report_handle(p_company_id uuid, p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo administración.' using errcode = '42501';
  end if;
  update public.portal_reports set handled_at = now()
  where company_id = p_company_id and id = any(coalesce(p_ids, '{}')) and handled_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ------------------------------------------------------------ trabajadora

-- Mis avisos: los activos para mí o para mi área (y los comunicados de los
-- últimos 60 días que ya leí), con mi confirmación. También lo preparado hoy
-- en la tienda, para la hoja «Producción».
create or replace function public.worker_portal_items()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_area text;
  v_today date := (now() at time zone 'America/Santiago')::date;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  v_area := coalesce(public.sc_employee_area(v_w.company_id, v_w.employee_id), 'ISLA');
  return jsonb_build_object(
    'area', v_area,
    'items', coalesce((
      select jsonb_agg(x.j order by x.created_at desc)
      from (
        select i.created_at, jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title, 'body', i.body, 'data', i.data,
          'ack_required', i.ack_required, 'active', i.active, 'author', i.author, 'created_at', i.created_at,
          'acked_at', a.acked_at) as j
        from public.portal_items i
        left join public.portal_acks a on a.item_id = i.id and a.employee_id = v_w.employee_id
        where i.company_id = v_w.company_id
          and (i.employee_id = v_w.employee_id or (i.employee_id is null and (i.area is null or i.area = v_area)))
          and (i.active or (a.acked_at is not null and i.kind = 'notice'))
          and (i.kind <> 'notice' or i.created_at >= now() - interval '60 days')
        order by i.created_at desc
        limit 60
      ) x), '[]'::jsonb),
    'production_today', case when v_area = 'TIENDA' then coalesce((
      select jsonb_agg(jsonb_build_object('tramo', r.data->>'tramo', 'name', r.employee_name, 'at', r.created_at) order by r.created_at)
      from public.portal_reports r
      where r.company_id = v_w.company_id and r.kind = 'production'
        and (r.created_at at time zone 'America/Santiago')::date = v_today), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

-- Confirmo un aviso. Queda la hora del servidor; si ya estaba, devuelve la misma.
create or replace function public.worker_portal_ack(p_item_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_area text;
  v_item public.portal_items;
  v_at timestamptz;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  v_area := coalesce(public.sc_employee_area(v_w.company_id, v_w.employee_id), 'ISLA');
  select * into v_item from public.portal_items i
  where i.id = p_item_id and i.company_id = v_w.company_id and i.active
    and (i.employee_id = v_w.employee_id or (i.employee_id is null and (i.area is null or i.area = v_area)));
  if v_item.id is null then
    raise exception 'Este aviso ya no está disponible.' using errcode = 'P0002';
  end if;
  if not v_item.ack_required then
    raise exception 'Este aviso no pide confirmación.' using errcode = '22023';
  end if;
  insert into public.portal_acks (item_id, company_id, employee_id, employee_name, user_id)
  values (v_item.id, v_w.company_id, v_w.employee_id, v_w.display_name, v_w.user_id)
  on conflict (item_id, employee_id) do nothing;
  select a.acked_at into v_at from public.portal_acks a where a.item_id = v_item.id and a.employee_id = v_w.employee_id;
  return jsonb_build_object('item_id', v_item.id, 'acked_at', v_at);
end;
$$;

-- Registro desde el portal: derrame, producto por vencer o producción
-- preparada. p_request_id evita duplicados si se reintenta.
create or replace function public.worker_portal_report(p_request_id uuid, p_kind text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_row public.portal_reports;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Falta el identificador del registro.' using errcode = '22023';
  end if;
  if coalesce(p_kind, '') not in ('spill', 'expiry', 'production') then
    raise exception 'Tipo de registro no válido.' using errcode = '22023';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or pg_column_size(p_data) > 8000 then
    raise exception 'Datos no válidos.' using errcode = '22023';
  end if;
  if p_kind = 'spill' and coalesce(nullif(p_data->>'liters', ''), 'x') !~ '^\d{1,4}([.,]\d{1,2})?$' then
    raise exception 'Indica los litros aproximados.' using errcode = '22023';
  end if;
  if p_kind = 'expiry' and (length(trim(coalesce(p_data->>'product', ''))) = 0 or coalesce(p_data->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$') then
    raise exception 'Indica el producto y la fecha de vencimiento.' using errcode = '22023';
  end if;
  if p_kind = 'production' and length(trim(coalesce(p_data->>'tramo', ''))) = 0 then
    raise exception 'Falta el tramo.' using errcode = '22023';
  end if;
  insert into public.portal_reports (company_id, request_id, kind, employee_id, employee_name, user_id, data)
  values (v_w.company_id, p_request_id, p_kind, v_w.employee_id, v_w.display_name, v_w.user_id, p_data)
  on conflict (request_id) do nothing;
  select * into v_row from public.portal_reports r where r.request_id = p_request_id and r.company_id = v_w.company_id;
  if v_row.id is null then
    raise exception 'No se pudo guardar.' using errcode = '42501';
  end if;
  return jsonb_build_object('id', v_row.id, 'created_at', v_row.created_at);
end;
$$;

revoke all on function public.portal_item_save(uuid, jsonb) from public, anon;
revoke all on function public.portal_report_handle(uuid, uuid[]) from public, anon;
revoke all on function public.worker_portal_items() from public, anon;
revoke all on function public.worker_portal_ack(uuid) from public, anon;
revoke all on function public.worker_portal_report(uuid, text, jsonb) from public, anon;
grant execute on function public.portal_item_save(uuid, jsonb) to authenticated;
grant execute on function public.portal_report_handle(uuid, uuid[]) to authenticated;
grant execute on function public.worker_portal_items() to authenticated;
grant execute on function public.worker_portal_ack(uuid) to authenticated;
grant execute on function public.worker_portal_report(uuid, text, jsonb) to authenticated;
