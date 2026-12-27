-- Planilla de tienda desde el portal de la trabajadora.
-- Al cerrar su turno, la cajera de tienda anota el saldo de cada cigarro y vaper de la vitrina (la app le muestra
-- lo que había y lo que le repusieron), el consumo interno de cada trabajadora, las compras pagadas a proveedores
-- con plata de la caja (con foto de la factura) y la caja como en isla: el rendible de su papel (con foto), los
-- depósitos Brinks y el sobre. Diferencia = Brinks + sobre + compras − rendible. El consumo interno solo se anota.
-- La administración lo ve en Finanzas › Planillas de tienda.
--
-- Cambio aditivo:
--   1. public.tienda_planillas: una fila por cajera y turno. Solo la crea worker_tienda_submit (security definer),
--      que recalcula los totales en el servidor.
--   2. worker_tienda_info(): productos de la vitrina (inventario Cigarrillos, en el orden de la planilla), el último
--      saldo, lo repuesto desde entonces, las trabajadoras (para el consumo interno) y mis últimas planillas.
--   3. worker_tienda_submit(p_request_id, p_data): envía la planilla (no se puede cambiar después).
--   4. tienda_planilla_review(p_company_id, p_id, p_patch, p_by): la administración la marca revisada y guarda el
--      faltante o el conteo de cigarros que creó desde la app.
--   Las fotos van al bucket island-cash (de la migración 20270127120000_rendicion_isla), con sus mismas reglas.
--
-- Requiere 20270127120000_rendicion_isla.sql. No modifica tablas, policies ni funciones existentes. Se puede correr
-- dos veces. Sin esta migración la app funciona igual: el portal no muestra la planilla y la vista avisa que falta.
-- Reversión: supabase/rollback/20270128120000_planilla_tienda.rollback.sql

create table if not exists public.tienda_planillas (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  request_id uuid not null unique,
  employee_id text not null check (length(trim(employee_id)) between 1 and 80),
  employee_name text check (employee_name is null or length(employee_name) <= 200),
  user_id uuid references auth.users (id) on delete set null,
  shift_date date not null,
  shift_code text not null check (length(trim(shift_code)) between 1 and 20),
  counts jsonb not null default '{}'::jsonb check (jsonb_typeof(counts) = 'object' and pg_column_size(counts) <= 20000),
  rendible integer not null check (rendible between 0 and 50000000),
  brinks_total integer not null default 0 check (brinks_total between 0 and 50000000),
  envelope_total integer not null default 0 check (envelope_total between 0 and 50000000),
  purchases_total integer not null default 0 check (purchases_total between 0 and 50000000),
  consumption_total integer not null default 0 check (consumption_total between 0 and 50000000),
  difference integer not null default 0,
  envelope_number text check (envelope_number is null or length(envelope_number) <= 20),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 30000),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text check (reviewed_by is null or length(reviewed_by) <= 120),
  review_note text check (review_note is null or length(review_note) <= 400),
  links jsonb not null default '{}'::jsonb check (jsonb_typeof(links) = 'object' and pg_column_size(links) <= 4000),
  unique (company_id, employee_id, shift_date, shift_code)
);
create index if not exists tienda_planillas_company_idx on public.tienda_planillas (company_id, shift_date desc);
create index if not exists tienda_planillas_created_idx on public.tienda_planillas (company_id, created_at desc);

alter table public.tienda_planillas enable row level security;
revoke all on table public.tienda_planillas from anon, authenticated;
grant select on table public.tienda_planillas to authenticated;

drop policy if exists "tienda_planillas_select_admin" on public.tienda_planillas;
create policy "tienda_planillas_select_admin"
  on public.tienda_planillas for select to authenticated
using (public.is_company_admin(company_id));

-- ------------------------------------------------------------ trabajadora

create or replace function public.worker_tienda_info()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_state jsonb;
  v_prev public.tienda_planillas;
  v_prev_counts jsonb := '{}'::jsonb;
  v_prev_stamp text := '';
  v_prev_src text := '';
  v_prev_by text := '';
  v_count jsonb;
  v_products jsonb;
  v_deliveries jsonb;
  v_people jsonb;
  v_list jsonb;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  select s.data into v_state from public.app_state s where s.company_id = v_w.company_id
  order by (s.key = 'main') desc limit 1;
  v_state := coalesce(v_state, '{}'::jsonb);

  -- Productos activos del inventario Cigarrillos; el orden de la planilla de papel (cigOrder) va primero.
  select coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name, 'factor', p.receive_factor,
      'vaper', (p.category || ' ' || p.name || ' ' || p.brand) ~* '(vape|vaper|puff)',
      'order', o.ord) order by o.ord nulls last, p.name), '[]'::jsonb)
  into v_products
  from public.inv_products p
  join public.inv_inventories i on i.id = p.inventory_id and i.company_id = p.company_id
  left join lateral (
    select min(x.ord) as ord
    from jsonb_array_elements_text(case when jsonb_typeof(v_state->'cigOrder') = 'array' then v_state->'cigOrder' else '[]'::jsonb end)
      with ordinality as x(code, ord)
    where x.code = p.code) o on true
  where p.company_id = v_w.company_id and i.code = 'cigarrillos' and p.active;

  -- Lo que había: la última planilla de tienda de la empresa o, si no hay, el último conteo de la vitrina.
  select * into v_prev from public.tienda_planillas t where t.company_id = v_w.company_id order by t.created_at desc limit 1;
  if v_prev.id is not null then
    v_prev_counts := v_prev.counts;
    v_prev_stamp := to_char(v_prev.created_at at time zone 'America/Santiago', 'YYYY-MM-DD"T"HH24:MI');
    v_prev_src := 'planilla';
    v_prev_by := coalesce(v_prev.employee_name, '') || ' · turno ' || v_prev.shift_code;
  else
    select c into v_count
    from jsonb_array_elements(case when jsonb_typeof(v_state->'cigCounts') = 'array' then v_state->'cigCounts' else '[]'::jsonb end) c
    where coalesce(c->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
    order by (c->>'date') || 'T' || coalesce(nullif(c->>'time', ''), '00:00') desc limit 1;
    if v_count is not null then
      v_prev_counts := case when jsonb_typeof(v_count->'counts') = 'object' then v_count->'counts' else '{}'::jsonb end;
      v_prev_stamp := (v_count->>'date') || 'T' || coalesce(nullif(v_count->>'time', ''), '00:00');
      v_prev_src := 'conteo';
    end if;
  end if;

  -- Entregas a la vitrina después de ese saldo (máximo 40).
  select coalesce(jsonb_agg(jsonb_build_object('date', d->>'date', 'time', coalesce(d->>'time', ''), 'items', d->'items')
      order by (d->>'date') || 'T' || coalesce(nullif(d->>'time', ''), '00:00')), '[]'::jsonb)
  into v_deliveries
  from (
    select d from jsonb_array_elements(case when jsonb_typeof(v_state->'cigDeliveries') = 'array' then v_state->'cigDeliveries' else '[]'::jsonb end) d
    where coalesce(d->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$' and jsonb_typeof(d->'items') = 'array'
      and (d->>'date') || 'T' || coalesce(nullif(d->>'time', ''), '00:00') > v_prev_stamp
    order by (d->>'date') || 'T' || coalesce(nullif(d->>'time', ''), '00:00') desc limit 40) t;

  -- Trabajadoras activas, para el consumo interno.
  select coalesce(jsonb_agg(jsonb_build_object('id', e->>'id', 'name', e->>'name') order by e->>'name'), '[]'::jsonb)
  into v_people
  from jsonb_array_elements(case when jsonb_typeof(v_state->'employees') = 'array' then v_state->'employees' else '[]'::jsonb end) e
  where coalesce(e->>'id', '') <> '' and coalesce(e->>'name', '') <> '' and coalesce(e->>'active', 'true') <> 'false';

  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) into v_list from (
    select jsonb_build_object('id', r.id, 'shift_date', r.shift_date, 'shift_code', r.shift_code, 'rendible', r.rendible,
      'difference', r.difference, 'created_at', r.created_at, 'reviewed_at', r.reviewed_at, 'review_note', r.review_note) x
    from public.tienda_planillas r
    where r.company_id = v_w.company_id and r.employee_id = v_w.employee_id
    order by r.created_at desc limit 8) t;

  return jsonb_build_object('area', coalesce(public.sc_employee_area(v_w.company_id, v_w.employee_id), 'ISLA'),
    'prefix', v_w.company_id::text || '/' || v_w.user_id::text,
    'products', v_products, 'prev', jsonb_build_object('counts', v_prev_counts, 'at', nullif(v_prev_stamp, ''), 'source', nullif(v_prev_src, ''), 'by', nullif(v_prev_by, '')),
    'deliveries', v_deliveries, 'people', v_people, 'recent', v_list);
end;
$$;

-- p_data: {shift_date, shift_code, counts:{"<código>": saldo}, rendible, rendible_photo, envelope_number,
--          brinks:[{voucher, amount, time, photo}], envelope:{"20000":1, ...},
--          consumos:[{employee_id, amount, detail}], compras:[{supplier, invoice, amount, photo}], note}
create or replace function public.worker_tienda_submit(p_request_id uuid, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_row public.tienda_planillas;
  v_state jsonb;
  v_prefix text;
  v_today date := (now() at time zone 'America/Santiago')::date;
  v_date date;
  v_code text;
  v_rendible bigint;
  v_brinks bigint := 0;
  v_env bigint := 0;
  v_buy bigint := 0;
  v_use bigint := 0;
  v_x jsonb;
  v_k text;
  v_v text;
  v_name text;
  v_counts jsonb := '{}'::jsonb;
  v_brinks_list jsonb := '[]'::jsonb;
  v_buy_list jsonb := '[]'::jsonb;
  v_use_list jsonb := '[]'::jsonb;
  v_env_obj jsonb := '{}'::jsonb;
  v_photo text;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Falta el identificador de la planilla.' using errcode = '22023';
  end if;
  select * into v_row from public.tienda_planillas r where r.request_id = p_request_id and r.company_id = v_w.company_id;
  if v_row.id is not null then
    return jsonb_build_object('id', v_row.id, 'difference', v_row.difference, 'created_at', v_row.created_at, 'already', true);
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or pg_column_size(p_data) > 30000 then
    raise exception 'Datos no válidos.' using errcode = '22023';
  end if;
  v_prefix := v_w.company_id::text || '/' || v_w.user_id::text || '/';

  if coalesce(p_data->>'shift_date', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Falta la fecha del turno.' using errcode = '22023';
  end if;
  v_date := (p_data->>'shift_date')::date;
  if v_date < v_today - 3 or v_date > v_today + 1 then
    raise exception 'La fecha del turno no es válida.' using errcode = '22023';
  end if;
  v_code := left(trim(coalesce(p_data->>'shift_code', '')), 20);
  if v_code = '' then
    raise exception 'Falta el turno.' using errcode = '22023';
  end if;
  if coalesce(p_data->>'rendible', '') !~ '^\d{1,8}$' then
    raise exception 'Anota el rendible que dice tu papel.' using errcode = '22023';
  end if;
  v_rendible := (p_data->>'rendible')::bigint;

  -- Saldo de la vitrina: código → cajetillas (o unidades).
  if jsonb_typeof(coalesce(p_data->'counts', '{}'::jsonb)) <> 'object' then
    raise exception 'Saldos no válidos.' using errcode = '22023';
  end if;
  for v_k, v_v in select * from jsonb_each_text(coalesce(p_data->'counts', '{}'::jsonb)) loop
    if v_k !~ '^[0-9A-Za-z._/-]{1,40}$' or coalesce(v_v, '') !~ '^\d{1,4}$' then
      raise exception 'Saldos no válidos.' using errcode = '22023';
    end if;
    v_counts := v_counts || jsonb_build_object(v_k, v_v::integer);
  end loop;
  if (select count(*) from jsonb_object_keys(v_counts)) > 400 then
    raise exception 'Demasiados productos.' using errcode = '22023';
  end if;

  v_photo := nullif(p_data->>'rendible_photo', '');
  if v_photo is not null and (left(v_photo, length(v_prefix)) <> v_prefix or v_photo !~ '^[0-9A-Za-z/_.-]{1,200}$') then
    raise exception 'Foto no válida.' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_data->'brinks', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_data->'brinks', '[]'::jsonb)) > 20 then
    raise exception 'Depósitos no válidos.' using errcode = '22023';
  end if;
  for v_x in select * from jsonb_array_elements(coalesce(p_data->'brinks', '[]'::jsonb)) loop
    if jsonb_typeof(v_x) <> 'object' or coalesce(v_x->>'amount', '') !~ '^\d{1,8}$' or (v_x->>'amount')::bigint < 1 then
      raise exception 'Cada depósito Brinks necesita su monto.' using errcode = '22023';
    end if;
    if nullif(v_x->>'photo', '') is not null and (left(v_x->>'photo', length(v_prefix)) <> v_prefix or (v_x->>'photo') !~ '^[0-9A-Za-z/_.-]{1,200}$') then
      raise exception 'Foto no válida.' using errcode = '22023';
    end if;
    v_brinks := v_brinks + (v_x->>'amount')::bigint;
    v_brinks_list := v_brinks_list || jsonb_build_array(jsonb_build_object(
      'voucher', left(trim(coalesce(v_x->>'voucher', '')), 40), 'amount', (v_x->>'amount')::bigint,
      'time', left(coalesce(v_x->>'time', ''), 5), 'photo', nullif(v_x->>'photo', '')));
  end loop;

  if jsonb_typeof(coalesce(p_data->'envelope', '{}'::jsonb)) <> 'object' then
    raise exception 'Sobre no válido.' using errcode = '22023';
  end if;
  for v_k, v_v in select * from jsonb_each_text(coalesce(p_data->'envelope', '{}'::jsonb)) loop
    if v_k not in ('20000', '10000', '5000', '2000', '1000', '500', '100', '50', '10') or coalesce(v_v, '') !~ '^\d{1,5}$' then
      raise exception 'Billetes del sobre no válidos.' using errcode = '22023';
    end if;
    if v_v::integer > 0 then
      v_env := v_env + v_k::bigint * v_v::bigint;
      v_env_obj := v_env_obj || jsonb_build_object(v_k, v_v::integer);
    end if;
  end loop;

  -- Compras pagadas con plata de la caja.
  if jsonb_typeof(coalesce(p_data->'compras', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_data->'compras', '[]'::jsonb)) > 10 then
    raise exception 'Compras no válidas.' using errcode = '22023';
  end if;
  for v_x in select * from jsonb_array_elements(coalesce(p_data->'compras', '[]'::jsonb)) loop
    if jsonb_typeof(v_x) <> 'object' or length(trim(coalesce(v_x->>'supplier', ''))) < 1 then
      raise exception 'Cada compra necesita el proveedor.' using errcode = '22023';
    end if;
    if coalesce(v_x->>'amount', '') !~ '^\d{1,8}$' or (v_x->>'amount')::bigint < 1 then
      raise exception 'Cada compra necesita su monto.' using errcode = '22023';
    end if;
    if nullif(v_x->>'photo', '') is not null and (left(v_x->>'photo', length(v_prefix)) <> v_prefix or (v_x->>'photo') !~ '^[0-9A-Za-z/_.-]{1,200}$') then
      raise exception 'Foto no válida.' using errcode = '22023';
    end if;
    v_buy := v_buy + (v_x->>'amount')::bigint;
    v_buy_list := v_buy_list || jsonb_build_array(jsonb_build_object(
      'supplier', left(trim(v_x->>'supplier'), 80), 'invoice', left(trim(coalesce(v_x->>'invoice', '')), 40),
      'amount', (v_x->>'amount')::bigint, 'photo', nullif(v_x->>'photo', '')));
  end loop;

  -- Consumo interno: solo trabajadoras de la empresa (el nombre sale de la ficha).
  if jsonb_typeof(coalesce(p_data->'consumos', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_data->'consumos', '[]'::jsonb)) > 20 then
    raise exception 'Consumo interno no válido.' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p_data->'consumos', '[]'::jsonb)) > 0 then
    select s.data into v_state from public.app_state s where s.company_id = v_w.company_id order by (s.key = 'main') desc limit 1;
  end if;
  for v_x in select * from jsonb_array_elements(coalesce(p_data->'consumos', '[]'::jsonb)) loop
    if jsonb_typeof(v_x) <> 'object' or coalesce(v_x->>'amount', '') !~ '^\d{1,7}$' or (v_x->>'amount')::bigint < 1 then
      raise exception 'Cada consumo necesita su monto.' using errcode = '22023';
    end if;
    select e->>'name' into v_name
    from jsonb_array_elements(case when jsonb_typeof(v_state->'employees') = 'array' then v_state->'employees' else '[]'::jsonb end) e
    where e->>'id' = v_x->>'employee_id' limit 1;
    if v_name is null then
      raise exception 'Elige a la trabajadora de cada consumo.' using errcode = '22023';
    end if;
    v_use := v_use + (v_x->>'amount')::bigint;
    v_use_list := v_use_list || jsonb_build_array(jsonb_build_object(
      'employee_id', v_x->>'employee_id', 'name', left(v_name, 200), 'amount', (v_x->>'amount')::bigint,
      'detail', left(trim(coalesce(v_x->>'detail', '')), 120)));
  end loop;

  if v_brinks > 50000000 or v_env > 50000000 or v_buy > 50000000 or v_use > 50000000 then
    raise exception 'Los montos no son válidos.' using errcode = '22023';
  end if;

  begin
    insert into public.tienda_planillas (company_id, request_id, employee_id, employee_name, user_id, shift_date, shift_code,
      counts, rendible, brinks_total, envelope_total, purchases_total, consumption_total, difference, envelope_number, data)
    values (v_w.company_id, p_request_id, v_w.employee_id, v_w.display_name, v_w.user_id, v_date, v_code,
      v_counts, v_rendible, v_brinks, v_env, v_buy, v_use, (v_brinks + v_env + v_buy - v_rendible)::integer,
      nullif(left(trim(coalesce(p_data->>'envelope_number', '')), 20), ''),
      jsonb_build_object('rendible_photo', v_photo, 'brinks', v_brinks_list, 'envelope', v_env_obj,
        'compras', v_buy_list, 'consumos', v_use_list, 'note', nullif(left(trim(coalesce(p_data->>'note', '')), 400), '')))
    returning * into v_row;
  exception when unique_violation then
    raise exception 'Ya enviaste la planilla de ese turno.' using errcode = '22023';
  end;
  return jsonb_build_object('id', v_row.id, 'difference', v_row.difference, 'created_at', v_row.created_at, 'already', false);
end;
$$;

-- ------------------------------------------------------------ administración

-- p_patch: {reviewed: true|false, note, shortage_id, count_id}
create or replace function public.tienda_planilla_review(p_company_id uuid, p_id uuid, p_patch jsonb, p_by text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.tienda_planillas;
  v_links jsonb;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo administración.' using errcode = '42501';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or pg_column_size(p_patch) > 3000 then
    raise exception 'Datos no válidos.' using errcode = '22023';
  end if;
  select * into v_row from public.tienda_planillas r where r.id = p_id and r.company_id = p_company_id for update;
  if v_row.id is null then
    raise exception 'No encontré esa planilla.' using errcode = '22023';
  end if;
  v_links := v_row.links;
  if p_patch ? 'shortage_id' then
    v_links := v_links || jsonb_build_object('shortage_id', left(coalesce(p_patch->>'shortage_id', ''), 80));
  end if;
  if p_patch ? 'count_id' then
    v_links := v_links || jsonb_build_object('count_id', left(coalesce(p_patch->>'count_id', ''), 80));
  end if;
  update public.tienda_planillas
  set links = v_links,
      reviewed_at = case when p_patch ? 'reviewed' then case when (p_patch->>'reviewed') = 'true' then coalesce(reviewed_at, now()) end else reviewed_at end,
      reviewed_by = case when p_patch ? 'reviewed' then case when (p_patch->>'reviewed') = 'true' then left(coalesce(p_by, ''), 120) end else reviewed_by end,
      review_note = case when p_patch ? 'note' then nullif(left(trim(coalesce(p_patch->>'note', '')), 400), '') else review_note end
  where id = v_row.id
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'reviewed_at', v_row.reviewed_at, 'review_note', v_row.review_note, 'links', v_row.links);
end;
$$;

revoke all on function public.worker_tienda_info() from public, anon;
revoke all on function public.worker_tienda_submit(uuid, jsonb) from public, anon;
revoke all on function public.tienda_planilla_review(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.worker_tienda_info() to authenticated;
grant execute on function public.worker_tienda_submit(uuid, jsonb) to authenticated;
grant execute on function public.tienda_planilla_review(uuid, uuid, jsonb, text) to authenticated;
