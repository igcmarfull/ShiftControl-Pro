-- Conteo rápido por turno (Inventarios → Números de tienda).
-- En cada entrega de turno, quien entra cuenta unos pocos productos desde el
-- celular: siempre los mismos (por ejemplo, los cigarrillos) y algunos más que
-- van rotando. No toca el stock: la app compara cada conteo con el anterior,
-- lo que entró y lo que se vendió entremedio, y muestra en qué turno no cuadró.
--
-- Cambio aditivo:
--   1. public.inv_quick_count_config: qué se cuenta (una fila por empresa).
--      Solo la cambia el administrador con inv_quick_count_config_save.
--   2. public.inv_quick_counts: un registro por conteo, con sus líneas. Solo se
--      crea con inv_quick_count_submit (administrador o jefa de tienda) o
--      worker_portal_quick_count_submit (trabajadora con portal). Nadie lo cambia
--      ni lo borra.
--   3. inv_quick_count_today / worker_portal_quick_count: los productos de este
--      turno.
--
-- No modifica tablas, policies ni funciones existentes. Se puede correr dos veces.
-- Reversión: supabase/rollback/20261231120000_conteo_rapido.rollback.sql

create table if not exists public.inv_quick_count_config (
  company_id uuid primary key references public.companies (id) on delete cascade,
  active boolean not null default false,
  fixed_products uuid[] not null default '{}',
  rotate_inventories uuid[] not null default '{}',
  rotate_count integer not null default 4 check (rotate_count between 0 and 15),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  check (coalesce(array_length(fixed_products, 1), 0) <= 15),
  check (coalesce(array_length(rotate_inventories, 1), 0) <= 10)
);

create table if not exists public.inv_quick_counts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  request_id uuid not null unique,
  counted_at timestamptz not null default now(),
  slot text not null check (slot ~ '^\d{4}-\d{2}-\d{2} [MTN]$'),
  source text not null check (source in ('app', 'portal')),
  employee_id text check (employee_id is null or length(employee_id) <= 80),
  counted_by uuid references auth.users (id) on delete set null,
  counted_by_name text check (counted_by_name is null or length(counted_by_name) <= 200),
  lines jsonb not null check (jsonb_typeof(lines) = 'array')
);
create index if not exists inv_quick_counts_company_idx on public.inv_quick_counts (company_id, counted_at desc);

-- Lo ven el administrador y la jefa de tienda.
create or replace function public.sc_quick_count_can_read(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_company_admin(p_company_id)
    or coalesce(public.sc_caller_chief_area(p_company_id) = 'TIENDA', false);
$$;
revoke all on function public.sc_quick_count_can_read(uuid) from public, anon;
grant execute on function public.sc_quick_count_can_read(uuid) to authenticated;

alter table public.inv_quick_count_config enable row level security;
alter table public.inv_quick_counts enable row level security;
revoke all on table public.inv_quick_count_config, public.inv_quick_counts from anon, authenticated;
grant select on table public.inv_quick_count_config, public.inv_quick_counts to authenticated;

drop policy if exists "inv_quick_count_config_select" on public.inv_quick_count_config;
create policy "inv_quick_count_config_select"
on public.inv_quick_count_config for select to authenticated
using (public.sc_quick_count_can_read(company_id));

drop policy if exists "inv_quick_counts_select" on public.inv_quick_counts;
create policy "inv_quick_counts_select"
on public.inv_quick_counts for select to authenticated
using (public.sc_quick_count_can_read(company_id));

-- Turno de una hora (Chile): 23:00–06:59 noche (N, del día en que termina),
-- 07:00–14:59 mañana (M), 15:00–22:59 tarde (T).
create or replace function public.sc_quick_count_slot(p_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when extract(hour from l) >= 23 then to_char((l + interval '1 day')::date, 'YYYY-MM-DD') || ' N'
    when extract(hour from l) < 7 then to_char(l::date, 'YYYY-MM-DD') || ' N'
    when extract(hour from l) < 15 then to_char(l::date, 'YYYY-MM-DD') || ' M'
    else to_char(l::date, 'YYYY-MM-DD') || ' T'
  end
  from (select p_at at time zone 'America/Santiago' as l) x;
$$;
revoke all on function public.sc_quick_count_slot(timestamptz) from public, anon;
grant execute on function public.sc_quick_count_slot(timestamptz) to authenticated;

-- Productos de este turno: los fijos y unos pocos que rotan según el turno.
create or replace function public.sc_quick_count_pick(p_company_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg public.inv_quick_count_config;
  v_slot text := public.sc_quick_count_slot(now());
  v_list jsonb;
begin
  select * into v_cfg from public.inv_quick_count_config where company_id = p_company_id;
  if v_cfg.company_id is null or not v_cfg.active then
    return jsonb_build_object('active', false, 'slot', v_slot, 'products', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'code', x.code, 'name', x.name,
           'unit', x.control_unit, 'inventory', x.inv_name, 'fixed', x.fixed) order by x.ord), '[]'::jsonb)
    into v_list
  from (
    select p.id, p.code, p.name, p.control_unit, i.name as inv_name, true as fixed, f.ord::numeric as ord
    from unnest(v_cfg.fixed_products) with ordinality f(pid, ord)
    join public.inv_products p on p.id = f.pid and p.company_id = p_company_id and p.active
    join public.inv_inventories i on i.id = p.inventory_id and i.active
    union all
    select r.id, r.code, r.name, r.control_unit, r.inv_name, false, 1000 + r.rn
    from (
      select p.id, p.code, p.name, p.control_unit, i.name as inv_name,
             row_number() over (order by md5(p.id::text || v_slot)) as rn
      from public.inv_products p
      join public.inv_inventories i on i.id = p.inventory_id and i.active
      where p.company_id = p_company_id and p.active
        and p.inventory_id = any (v_cfg.rotate_inventories)
        and not (p.id = any (v_cfg.fixed_products))
    ) r
    where r.rn <= v_cfg.rotate_count
  ) x;
  return jsonb_build_object('active', true, 'slot', v_slot, 'products', v_list);
end;
$$;
revoke all on function public.sc_quick_count_pick(uuid) from public, anon, authenticated;

-- Guarda un conteo. Repetir el mismo request_id devuelve el conteo ya guardado.
create or replace function public.sc_quick_count_save(
  p_company_id uuid, p_request_id uuid, p_lines jsonb, p_source text,
  p_employee_id text, p_user_id uuid, p_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.inv_quick_counts;
  v_clean jsonb;
  v_n integer;
begin
  if p_request_id is null then
    raise exception 'Falta el identificador del conteo.' using errcode = '22023';
  end if;
  select * into v_row from public.inv_quick_counts where request_id = p_request_id;
  if v_row.id is not null then
    if v_row.company_id <> p_company_id then
      raise exception 'Conteo no válido.' using errcode = '42501';
    end if;
    return jsonb_build_object('id', v_row.id, 'counted_at', v_row.counted_at, 'slot', v_row.slot, 'already', true);
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'El conteo no tiene productos.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 40 then
    raise exception 'Demasiados productos en un conteo.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e->>'product_id', '') !~ '^[0-9a-fA-F-]{36}$'
       or coalesce(e->>'qty', '') !~ '^\d{1,6}$'
  ) then
    raise exception 'Hay una cantidad no válida.' using errcode = '22023';
  end if;
  select count(distinct (e->>'product_id')::uuid) into v_n from jsonb_array_elements(p_lines) e;
  if v_n <> jsonb_array_length(p_lines) then
    raise exception 'Un producto aparece dos veces.' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('product_id', p.id, 'qty', (e->>'qty')::integer) order by p.name), '[]'::jsonb), count(*)
    into v_clean, v_n
  from jsonb_array_elements(p_lines) e
  join public.inv_products p on p.id = (e->>'product_id')::uuid and p.company_id = p_company_id;
  if v_n <> jsonb_array_length(p_lines) then
    raise exception 'Hay un producto que no es de esta empresa.' using errcode = '42501';
  end if;
  insert into public.inv_quick_counts (company_id, request_id, slot, source, employee_id, counted_by, counted_by_name, lines)
  values (p_company_id, p_request_id, public.sc_quick_count_slot(now()), p_source, p_employee_id, p_user_id, left(p_name, 200), v_clean)
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'counted_at', v_row.counted_at, 'slot', v_row.slot, 'already', false);
end;
$$;
revoke all on function public.sc_quick_count_save(uuid, uuid, jsonb, text, text, uuid, text) from public, anon, authenticated;

-- Administrador o jefa de tienda.
create or replace function public.inv_quick_count_today(p_company_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg public.inv_quick_count_config;
begin
  if not public.sc_quick_count_can_read(p_company_id) then
    raise exception 'No tienes acceso al conteo rápido.' using errcode = '42501';
  end if;
  select * into v_cfg from public.inv_quick_count_config where company_id = p_company_id;
  return public.sc_quick_count_pick(p_company_id) || jsonb_build_object('config', jsonb_build_object(
    'active', coalesce(v_cfg.active, false),
    'fixed_products', to_jsonb(coalesce(v_cfg.fixed_products, '{}'::uuid[])),
    'rotate_inventories', to_jsonb(coalesce(v_cfg.rotate_inventories, '{}'::uuid[])),
    'rotate_count', coalesce(v_cfg.rotate_count, 4)));
end;
$$;
revoke all on function public.inv_quick_count_today(uuid) from public, anon;
grant execute on function public.inv_quick_count_today(uuid) to authenticated;

create or replace function public.inv_quick_count_submit(p_request_id uuid, p_company_id uuid, p_lines jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not public.sc_quick_count_can_read(p_company_id) then
    raise exception 'No tienes acceso al conteo rápido.' using errcode = '42501';
  end if;
  return public.sc_quick_count_save(p_company_id, p_request_id, p_lines, 'app', null, v_uid,
    (select p.display_name from public.profiles p where p.id = v_uid));
end;
$$;
revoke all on function public.inv_quick_count_submit(uuid, uuid, jsonb) from public, anon;
grant execute on function public.inv_quick_count_submit(uuid, uuid, jsonb) to authenticated;

-- p_config: {"active": true, "fixed_products": [uuid...], "rotate_inventories": [uuid...], "rotate_count": 4}
create or replace function public.inv_quick_count_config_save(p_company_id uuid, p_config jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fixed uuid[];
  v_invs uuid[];
  v_count integer;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo el administrador configura el conteo rápido.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_config) is distinct from 'object'
     or jsonb_typeof(coalesce(p_config->'fixed_products', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_config->'rotate_inventories', '[]'::jsonb)) <> 'array'
     or coalesce(p_config->>'rotate_count', '4') !~ '^\d{1,2}$' then
    raise exception 'Configuración no válida.' using errcode = '22023';
  end if;
  begin
    select coalesce(array_agg(x::uuid), '{}') into v_fixed from jsonb_array_elements_text(coalesce(p_config->'fixed_products', '[]'::jsonb)) x;
    select coalesce(array_agg(x::uuid), '{}') into v_invs from jsonb_array_elements_text(coalesce(p_config->'rotate_inventories', '[]'::jsonb)) x;
  exception when invalid_text_representation then
    raise exception 'Configuración no válida.' using errcode = '22023';
  end;
  v_count := (coalesce(p_config->>'rotate_count', '4'))::integer;
  if v_count > 15 or coalesce(array_length(v_fixed, 1), 0) > 15 or coalesce(array_length(v_invs, 1), 0) > 10 then
    raise exception 'Son demasiados productos para un conteo rápido.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_fixed) f where not exists (select 1 from public.inv_products p where p.id = f and p.company_id = p_company_id))
     or exists (select 1 from unnest(v_invs) f where not exists (select 1 from public.inv_inventories i where i.id = f and i.company_id = p_company_id)) then
    raise exception 'Hay un producto o inventario que no es de esta empresa.' using errcode = '42501';
  end if;
  insert into public.inv_quick_count_config (company_id, active, fixed_products, rotate_inventories, rotate_count, updated_at, updated_by)
  values (p_company_id, coalesce((p_config->>'active')::boolean, false), v_fixed, v_invs, v_count, now(), (select auth.uid()))
  on conflict (company_id) do update
  set active = excluded.active, fixed_products = excluded.fixed_products, rotate_inventories = excluded.rotate_inventories,
      rotate_count = excluded.rotate_count, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  return public.inv_quick_count_today(p_company_id);
end;
$$;
revoke all on function public.inv_quick_count_config_save(uuid, jsonb) from public, anon;
grant execute on function public.inv_quick_count_config_save(uuid, jsonb) to authenticated;

-- Portal de la trabajadora.
create or replace function public.worker_portal_quick_count()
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
  return public.sc_quick_count_pick(v_w.company_id);
end;
$$;
revoke all on function public.worker_portal_quick_count() from public, anon;
grant execute on function public.worker_portal_quick_count() to authenticated;

create or replace function public.worker_portal_quick_count_submit(p_request_id uuid, p_lines jsonb)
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
  if not exists (select 1 from public.inv_quick_count_config c where c.company_id = v_w.company_id and c.active) then
    raise exception 'El conteo rápido no está activo.' using errcode = '22023';
  end if;
  return public.sc_quick_count_save(v_w.company_id, p_request_id, p_lines, 'portal', v_w.employee_id, v_w.user_id,
    coalesce(v_w.display_name, (select p.display_name from public.profiles p where p.id = v_w.user_id), v_w.email));
end;
$$;
revoke all on function public.worker_portal_quick_count_submit(uuid, jsonb) from public, anon;
grant execute on function public.worker_portal_quick_count_submit(uuid, jsonb) to authenticated;
