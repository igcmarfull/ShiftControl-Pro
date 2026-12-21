-- Rondas con QR y reposición antes del peak.
--
-- Rondas: cada punto de la estación (baños, cafetería, exterior…) tiene un cartel con un código QR. Al
-- pasar, la trabajadora lo escanea con el celular: se abre su portal, marca cómo está («Todo bien»,
-- «Falta papel»…) y queda la hora. La administración ve, hora por hora, qué rondas se hicieron a tiempo,
-- cuáles atrasadas y cuáles no; y lo que se reportó. El código es un texto al azar: si un cartel se pierde,
-- se imprime otro y el anterior deja de servir.
--
-- Reposición antes del peak: la administración elige qué productos se reponen en sala y cuánto cabe en
-- la góndola. Cada día se arma la lista con lo que se vende ese mismo día de la semana (promedio de las
-- últimas semanas del POS, sales_history) frente a lo que cabe. La trabajadora de tienda marca en su portal
-- cada producto repuesto; lo que no esté listo a la hora límite se le avisa a la jefa de tienda y a la
-- administración (Edge Function notify, evento «day»).
--
-- Cambio aditivo:
--   1. round_points y round_scans. Los puntos los cambia solo el administrador (round_point_save,
--      round_point_new_code). Los escaneos se crean con worker_portal_round_scan (trabajadora) o
--      round_scan_submit (administración o jefatura). Nadie los cambia ni los borra. Los leen el
--      administrador y las jefas.
--   2. inv_restock_config, inv_restock_items e inv_restock_marks. La configuración la cambia solo el
--      administrador (inv_restock_config_save). Las marcas, worker_portal_restock_mark (trabajadora) o
--      inv_restock_mark (administración o jefa de tienda). Las leen el administrador y la jefa de tienda.
--
-- No modifica tablas, policies ni funciones existentes. Se puede correr dos veces.
-- Reversión: supabase/rollback/20270101120000_rondas_reposicion.rollback.sql

/* ============================================================== rondas */

create table if not exists public.round_points (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  area text not null default 'TODAS' check (area in ('TIENDA', 'ISLA', 'TODAS')),
  every_minutes integer not null default 60 check (every_minutes between 15 and 720),
  start_time time not null default '07:00',
  end_time time not null default '23:00',
  token text not null unique default replace(gen_random_uuid()::text, '-', '') check (token ~ '^[0-9a-f]{32}$'),
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists round_points_company_idx on public.round_points (company_id, sort);

create table if not exists public.round_scans (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  point_id uuid not null references public.round_points (id) on delete cascade,
  request_id uuid not null unique,
  scanned_at timestamptz not null default now(),
  source text not null check (source in ('app', 'portal')),
  employee_id text check (employee_id is null or length(employee_id) <= 80),
  user_id uuid references auth.users (id) on delete set null,
  name text check (name is null or length(name) <= 200),
  status text not null check (status in ('ok', 'papel', 'jabon', 'sucio', 'roto', 'otro')),
  note text check (note is null or length(note) <= 300)
);
create index if not exists round_scans_company_idx on public.round_scans (company_id, scanned_at desc);
create index if not exists round_scans_point_idx on public.round_scans (point_id, scanned_at desc);

-- Lo ven el administrador y las jefas (de isla y de tienda).
create or replace function public.sc_rounds_can_read(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_company_admin(p_company_id)
    or public.sc_caller_chief_area(p_company_id) is not null;
$$;
revoke all on function public.sc_rounds_can_read(uuid) from public, anon;
grant execute on function public.sc_rounds_can_read(uuid) to authenticated;

alter table public.round_points enable row level security;
alter table public.round_scans enable row level security;
revoke all on table public.round_points, public.round_scans from anon, authenticated;
grant select on table public.round_points, public.round_scans to authenticated;

drop policy if exists "round_points_select" on public.round_points;
create policy "round_points_select"
on public.round_points for select to authenticated
using (public.sc_rounds_can_read(company_id));

drop policy if exists "round_scans_select" on public.round_scans;
create policy "round_scans_select"
on public.round_scans for select to authenticated
using (public.sc_rounds_can_read(company_id));

-- p_point: {"id": uuid (opcional), "name", "area", "every_minutes", "start_time": "07:00", "end_time": "23:00", "active", "sort"}
create or replace function public.round_point_save(p_company_id uuid, p_point jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_row public.round_points;
  v_name text := trim(coalesce(p_point->>'name', ''));
  v_area text := upper(coalesce(nullif(p_point->>'area', ''), 'TODAS'));
  v_every text := coalesce(p_point->>'every_minutes', '60');
  v_start text := coalesce(nullif(p_point->>'start_time', ''), '07:00');
  v_end text := coalesce(nullif(p_point->>'end_time', ''), '23:00');
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo el administrador configura las rondas.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_point) is distinct from 'object' then
    raise exception 'Punto no válido.' using errcode = '22023';
  end if;
  if length(v_name) < 1 or length(v_name) > 80 then
    raise exception 'Escribe el nombre del punto (hasta 80 letras).' using errcode = '22023';
  end if;
  if v_area not in ('TIENDA', 'ISLA', 'TODAS') then
    raise exception 'Área no válida.' using errcode = '22023';
  end if;
  if v_every !~ '^\d{1,3}$' or v_every::integer not between 15 and 720 then
    raise exception 'La frecuencia va de 15 minutos a 12 horas.' using errcode = '22023';
  end if;
  if v_start !~ '^([01]\d|2[0-3]):[0-5]\d$' or v_end !~ '^([01]\d|2[0-3]):[0-5]\d$' then
    raise exception 'Hora no válida.' using errcode = '22023';
  end if;
  if coalesce(p_point->>'id', '') <> '' then
    begin
      v_id := (p_point->>'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'Punto no válido.' using errcode = '22023';
    end;
    update public.round_points
    set name = v_name, area = v_area, every_minutes = v_every::integer, start_time = v_start::time, end_time = v_end::time,
        active = coalesce((p_point->>'active')::boolean, active), sort = coalesce((p_point->>'sort')::integer, sort), updated_at = now()
    where id = v_id and company_id = p_company_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'Ese punto no es de esta empresa.' using errcode = '42501';
    end if;
  else
    if (select count(*) from public.round_points where company_id = p_company_id and active) >= 40 then
      raise exception 'Son demasiados puntos de ronda (máximo 40).' using errcode = '22023';
    end if;
    insert into public.round_points (company_id, name, area, every_minutes, start_time, end_time, active, sort)
    values (p_company_id, v_name, v_area, v_every::integer, v_start::time, v_end::time, coalesce((p_point->>'active')::boolean, true),
      coalesce((p_point->>'sort')::integer, (select coalesce(max(sort), 0) + 1 from public.round_points where company_id = p_company_id)))
    returning * into v_row;
  end if;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.round_point_save(uuid, jsonb) from public, anon;
grant execute on function public.round_point_save(uuid, jsonb) to authenticated;

-- Código nuevo para un punto (cartel perdido o roto): el anterior deja de servir.
create or replace function public.round_point_new_code(p_company_id uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.round_points;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo el administrador configura las rondas.' using errcode = '42501';
  end if;
  update public.round_points
  set token = replace(gen_random_uuid()::text, '-', ''), updated_at = now()
  where id = p_id and company_id = p_company_id
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Ese punto no es de esta empresa.' using errcode = '42501';
  end if;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.round_point_new_code(uuid, uuid) from public, anon;
grant execute on function public.round_point_new_code(uuid, uuid) to authenticated;

-- Punto de un código, con su último escaneo. Null si el código no es de la empresa o ya no se usa.
create or replace function public.sc_round_point_info(p_company_id uuid, p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'area', p.area, 'every_minutes', p.every_minutes,
    'start_time', to_char(p.start_time, 'HH24:MI'), 'end_time', to_char(p.end_time, 'HH24:MI'),
    'last', (select jsonb_build_object('at', s.scanned_at, 'name', s.name, 'status', s.status)
             from public.round_scans s where s.point_id = p.id order by s.scanned_at desc limit 1))
  from public.round_points p
  where p.company_id = p_company_id and p.active and p.token = lower(trim(coalesce(p_token, '')));
$$;
revoke all on function public.sc_round_point_info(uuid, text) from public, anon, authenticated;

-- Guarda un escaneo. Repetir el mismo request_id devuelve el ya guardado; un segundo escaneo del mismo
-- punto por la misma persona dentro de 3 minutos tampoco se duplica.
create or replace function public.sc_round_scan_save(
  p_company_id uuid, p_request_id uuid, p_token text, p_status text, p_note text,
  p_source text, p_employee_id text, p_user_id uuid, p_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_point public.round_points;
  v_row public.round_scans;
begin
  if p_request_id is null then
    raise exception 'Falta el identificador del escaneo.' using errcode = '22023';
  end if;
  select * into v_row from public.round_scans where request_id = p_request_id;
  if v_row.id is not null then
    if v_row.company_id <> p_company_id then
      raise exception 'Escaneo no válido.' using errcode = '42501';
    end if;
    return jsonb_build_object('id', v_row.id, 'scanned_at', v_row.scanned_at, 'already', true);
  end if;
  select * into v_point from public.round_points
  where company_id = p_company_id and active and token = lower(trim(coalesce(p_token, '')));
  if v_point.id is null then
    raise exception 'Este código no es de tu estación o ya no se usa.' using errcode = '22023';
  end if;
  if coalesce(p_status, '') not in ('ok', 'papel', 'jabon', 'sucio', 'roto', 'otro') then
    raise exception 'Elige cómo está.' using errcode = '22023';
  end if;
  select * into v_row from public.round_scans
  where point_id = v_point.id and user_id is not distinct from p_user_id and scanned_at > now() - interval '3 minutes'
  order by scanned_at desc limit 1;
  if v_row.id is not null then
    return jsonb_build_object('id', v_row.id, 'scanned_at', v_row.scanned_at, 'already', true, 'point', v_point.name);
  end if;
  insert into public.round_scans (company_id, point_id, request_id, source, employee_id, user_id, name, status, note)
  values (p_company_id, v_point.id, p_request_id, p_source, p_employee_id, p_user_id, left(p_name, 200), p_status,
    nullif(left(trim(coalesce(p_note, '')), 300), ''))
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'scanned_at', v_row.scanned_at, 'already', false, 'point', v_point.name);
end;
$$;
revoke all on function public.sc_round_scan_save(uuid, uuid, text, text, text, text, text, uuid, text) from public, anon, authenticated;

-- Administración o jefatura (cuando escanean con su propia sesión).
create or replace function public.round_point_by_code(p_company_id uuid, p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.sc_rounds_can_read(p_company_id) then
    raise exception 'No tienes acceso a las rondas.' using errcode = '42501';
  end if;
  return public.sc_round_point_info(p_company_id, p_token);
end;
$$;
revoke all on function public.round_point_by_code(uuid, text) from public, anon;
grant execute on function public.round_point_by_code(uuid, text) to authenticated;

create or replace function public.round_scan_submit(p_request_id uuid, p_company_id uuid, p_token text, p_status text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not public.sc_rounds_can_read(p_company_id) then
    raise exception 'No tienes acceso a las rondas.' using errcode = '42501';
  end if;
  return public.sc_round_scan_save(p_company_id, p_request_id, p_token, p_status, p_note, 'app', null, v_uid,
    (select p.display_name from public.profiles p where p.id = v_uid));
end;
$$;
revoke all on function public.round_scan_submit(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.round_scan_submit(uuid, uuid, text, text, text) to authenticated;

-- Portal de la trabajadora.
create or replace function public.worker_portal_round_point(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  return public.sc_round_point_info(v_w.company_id, p_token);
end;
$$;
revoke all on function public.worker_portal_round_point(text) from public, anon;
grant execute on function public.worker_portal_round_point(text) to authenticated;

create or replace function public.worker_portal_round_scan(p_request_id uuid, p_token text, p_status text, p_note text)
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
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  return public.sc_round_scan_save(v_w.company_id, p_request_id, p_token, p_status, p_note, 'portal', v_w.employee_id, v_w.user_id,
    coalesce(v_w.display_name, (select p.display_name from public.profiles p where p.id = v_w.user_id), v_w.email));
end;
$$;
revoke all on function public.worker_portal_round_scan(uuid, text, text, text) from public, anon;
grant execute on function public.worker_portal_round_scan(uuid, text, text, text) to authenticated;

/* ============================================================= reposición */

create table if not exists public.inv_restock_config (
  company_id uuid primary key references public.companies (id) on delete cascade,
  active boolean not null default false,
  ready_by smallint not null default 17 check (ready_by between 0 and 23),
  weeks smallint not null default 6 check (weeks between 2 and 12),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

create table if not exists public.inv_restock_items (
  company_id uuid not null references public.companies (id) on delete cascade,
  product_id uuid not null references public.inv_products (id) on delete cascade,
  capacity integer not null check (capacity between 1 and 9999),
  place text not null default '' check (length(place) <= 60),
  primary key (company_id, product_id)
);

create table if not exists public.inv_restock_marks (
  company_id uuid not null references public.companies (id) on delete cascade,
  day date not null,
  product_id uuid not null references public.inv_products (id) on delete cascade,
  done_at timestamptz not null default now(),
  source text not null check (source in ('app', 'portal')),
  employee_id text check (employee_id is null or length(employee_id) <= 80),
  user_id uuid references auth.users (id) on delete set null,
  name text check (name is null or length(name) <= 200),
  primary key (company_id, day, product_id)
);
create index if not exists inv_restock_marks_day_idx on public.inv_restock_marks (company_id, day desc);

-- Lo ven el administrador y la jefa de tienda.
create or replace function public.sc_restock_can_read(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_company_admin(p_company_id)
    or coalesce(public.sc_caller_chief_area(p_company_id) = 'TIENDA', false);
$$;
revoke all on function public.sc_restock_can_read(uuid) from public, anon;
grant execute on function public.sc_restock_can_read(uuid) to authenticated;

alter table public.inv_restock_config enable row level security;
alter table public.inv_restock_items enable row level security;
alter table public.inv_restock_marks enable row level security;
revoke all on table public.inv_restock_config, public.inv_restock_items, public.inv_restock_marks from anon, authenticated;
grant select on table public.inv_restock_config, public.inv_restock_items, public.inv_restock_marks to authenticated;

drop policy if exists "inv_restock_config_select" on public.inv_restock_config;
create policy "inv_restock_config_select"
on public.inv_restock_config for select to authenticated
using (public.sc_restock_can_read(company_id));

drop policy if exists "inv_restock_items_select" on public.inv_restock_items;
create policy "inv_restock_items_select"
on public.inv_restock_items for select to authenticated
using (public.sc_restock_can_read(company_id));

drop policy if exists "inv_restock_marks_select" on public.inv_restock_marks;
create policy "inv_restock_marks_select"
on public.inv_restock_marks for select to authenticated
using (public.sc_restock_can_read(company_id));

-- Día de hoy en Chile.
create or replace function public.sc_restock_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'America/Santiago')::date;
$$;
revoke all on function public.sc_restock_today() from public, anon;
grant execute on function public.sc_restock_today() to authenticated;

-- Lista del día: por cada producto configurado, lo que se vende en promedio ese día de la semana
-- (las últimas «weeks» semanas con ventas del POS cargadas). Entra a la lista si se vende al menos
-- el 30 % de lo que cabe en sala. También la usa notify (service_role) para el aviso de la hora límite.
create or replace function public.sc_restock_list(p_company_id uuid, p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg public.inv_restock_config;
  v_dates date[];
  v_n integer;
  v_items jsonb;
  v_configured integer;
begin
  select * into v_cfg from public.inv_restock_config where company_id = p_company_id;
  if v_cfg.company_id is null then
    v_cfg.active := false; v_cfg.ready_by := 17; v_cfg.weeks := 6;
  end if;
  select array_agg((p_day - 7 * g)::date) into v_dates from generate_series(1, v_cfg.weeks) g;
  select count(distinct s.sold_on) into v_n
  from public.sales_history s where s.company_id = p_company_id and s.sold_on = any (v_dates);
  select count(*) into v_configured from public.inv_restock_items where company_id = p_company_id;
  select coalesce(jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', x.name, 'code', x.code, 'unit', x.control_unit,
           'place', x.place, 'capacity', x.capacity, 'avg', round(x.avg, 1), 'done_at', x.done_at, 'done_by', x.done_by)
           order by x.place, x.avg / x.capacity desc, x.name), '[]'::jsonb)
    into v_items
  from (
    select i.product_id, i.capacity, i.place, p.name, p.code, p.control_unit, m.done_at, m.name as done_by,
      coalesce((select sum(s.qty) from public.sales_history s
                where s.company_id = p_company_id and s.inventory_id = p.inventory_id and s.pos_code = p.code
                  and s.sold_on = any (v_dates)), 0)::numeric / v_n as avg
    from public.inv_restock_items i
    join public.inv_products p on p.id = i.product_id and p.company_id = p_company_id and p.active
    left join public.inv_restock_marks m on m.company_id = p_company_id and m.day = p_day and m.product_id = i.product_id
    where i.company_id = p_company_id and v_n > 0
  ) x
  where x.avg >= x.capacity * 0.3;
  return jsonb_build_object('active', coalesce(v_cfg.active, false), 'day', p_day, 'dow', extract(dow from p_day)::integer,
    'ready_by', v_cfg.ready_by, 'weeks', v_cfg.weeks, 'days_with_sales', v_n, 'configured', v_configured, 'items', v_items);
end;
$$;
revoke all on function public.sc_restock_list(uuid, date) from public, anon, authenticated;
grant execute on function public.sc_restock_list(uuid, date) to service_role;

-- Marca o desmarca un producto del día de hoy.
create or replace function public.sc_restock_set(
  p_company_id uuid, p_product_id uuid, p_done boolean, p_source text, p_employee_id text, p_user_id uuid, p_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := public.sc_restock_today();
begin
  if not exists (select 1 from public.inv_restock_items i where i.company_id = p_company_id and i.product_id = p_product_id) then
    raise exception 'Ese producto no está en la reposición.' using errcode = '22023';
  end if;
  if coalesce(p_done, true) then
    insert into public.inv_restock_marks (company_id, day, product_id, source, employee_id, user_id, name)
    values (p_company_id, v_day, p_product_id, p_source, p_employee_id, p_user_id, left(p_name, 200))
    on conflict (company_id, day, product_id) do nothing;
  else
    delete from public.inv_restock_marks where company_id = p_company_id and day = v_day and product_id = p_product_id;
  end if;
  return public.sc_restock_list(p_company_id, v_day);
end;
$$;
revoke all on function public.sc_restock_set(uuid, uuid, boolean, text, text, uuid, text) from public, anon, authenticated;

-- Administrador o jefa de tienda: la lista de hoy (y, para el administrador, la configuración).
create or replace function public.inv_restock_today(p_company_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.sc_restock_can_read(p_company_id) then
    raise exception 'No tienes acceso a la reposición.' using errcode = '42501';
  end if;
  return public.sc_restock_list(p_company_id, public.sc_restock_today()) || jsonb_build_object('config_items',
    (select coalesce(jsonb_agg(jsonb_build_object('product_id', i.product_id, 'capacity', i.capacity, 'place', i.place) order by i.place), '[]'::jsonb)
     from public.inv_restock_items i where i.company_id = p_company_id));
end;
$$;
revoke all on function public.inv_restock_today(uuid) from public, anon;
grant execute on function public.inv_restock_today(uuid) to authenticated;

create or replace function public.inv_restock_mark(p_company_id uuid, p_product_id uuid, p_done boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not public.sc_restock_can_read(p_company_id) then
    raise exception 'No tienes acceso a la reposición.' using errcode = '42501';
  end if;
  perform public.sc_restock_set(p_company_id, p_product_id, p_done, 'app', null, v_uid,
    (select p.display_name from public.profiles p where p.id = v_uid));
  return public.inv_restock_today(p_company_id);
end;
$$;
revoke all on function public.inv_restock_mark(uuid, uuid, boolean) from public, anon;
grant execute on function public.inv_restock_mark(uuid, uuid, boolean) to authenticated;

-- p_config: {"active": true, "ready_by": 17, "weeks": 6, "items": [{"product_id": uuid, "capacity": 24, "place": "Bebidas"}]}
create or replace function public.inv_restock_config_save(p_company_id uuid, p_config jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_items jsonb := coalesce(p_config->'items', '[]'::jsonb);
  v_ready text := coalesce(p_config->>'ready_by', '17');
  v_weeks text := coalesce(p_config->>'weeks', '6');
  v_n integer;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo el administrador configura la reposición.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_config) is distinct from 'object' or jsonb_typeof(v_items) <> 'array'
     or v_ready !~ '^\d{1,2}$' or v_ready::integer > 23 or v_weeks !~ '^\d{1,2}$' or v_weeks::integer not between 2 and 12 then
    raise exception 'Configuración no válida.' using errcode = '22023';
  end if;
  if jsonb_array_length(v_items) > 60 then
    raise exception 'Son demasiados productos (máximo 60).' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_items) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e->>'product_id', '') !~ '^[0-9a-fA-F-]{36}$'
       or coalesce(e->>'capacity', '') !~ '^\d{1,4}$' or (e->>'capacity')::integer < 1
       or length(coalesce(e->>'place', '')) > 60
  ) then
    raise exception 'Hay un producto o una capacidad no válida.' using errcode = '22023';
  end if;
  select count(distinct (e->>'product_id')::uuid) into v_n from jsonb_array_elements(v_items) e;
  if v_n <> jsonb_array_length(v_items) then
    raise exception 'Un producto aparece dos veces.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_items) e
             where not exists (select 1 from public.inv_products p where p.id = (e->>'product_id')::uuid and p.company_id = p_company_id)) then
    raise exception 'Hay un producto que no es de esta empresa.' using errcode = '42501';
  end if;
  insert into public.inv_restock_config (company_id, active, ready_by, weeks, updated_at, updated_by)
  values (p_company_id, coalesce((p_config->>'active')::boolean, false), v_ready::smallint, v_weeks::smallint, now(), (select auth.uid()))
  on conflict (company_id) do update
  set active = excluded.active, ready_by = excluded.ready_by, weeks = excluded.weeks, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  delete from public.inv_restock_items i
  where i.company_id = p_company_id
    and not exists (select 1 from jsonb_array_elements(v_items) e where (e->>'product_id')::uuid = i.product_id);
  insert into public.inv_restock_items (company_id, product_id, capacity, place)
  select p_company_id, (e->>'product_id')::uuid, (e->>'capacity')::integer, trim(coalesce(e->>'place', ''))
  from jsonb_array_elements(v_items) e
  on conflict (company_id, product_id) do update set capacity = excluded.capacity, place = excluded.place;
  return public.inv_restock_today(p_company_id);
end;
$$;
revoke all on function public.inv_restock_config_save(uuid, jsonb) from public, anon;
grant execute on function public.inv_restock_config_save(uuid, jsonb) to authenticated;

-- Portal de la trabajadora.
create or replace function public.worker_portal_restock()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  return public.sc_restock_list(v_w.company_id, public.sc_restock_today());
end;
$$;
revoke all on function public.worker_portal_restock() from public, anon;
grant execute on function public.worker_portal_restock() to authenticated;

create or replace function public.worker_portal_restock_mark(p_product_id uuid, p_done boolean)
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
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.inv_restock_config c where c.company_id = v_w.company_id and c.active) then
    raise exception 'La reposición no está activa.' using errcode = '22023';
  end if;
  return public.sc_restock_set(v_w.company_id, p_product_id, p_done, 'portal', v_w.employee_id, v_w.user_id,
    coalesce(v_w.display_name, (select p.display_name from public.profiles p where p.id = v_w.user_id), v_w.email));
end;
$$;
revoke all on function public.worker_portal_restock_mark(uuid, boolean) from public, anon;
grant execute on function public.worker_portal_restock_mark(uuid, boolean) to authenticated;
