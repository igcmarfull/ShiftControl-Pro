-- Rendición de isla desde el portal de la trabajadora.
-- Al cerrar su turno, la atendedora de isla anota el rendible (el efectivo que dice su papel, con foto), los
-- depósitos Brinks (comprobante, monto y foto) y el sobre (número y billetes), más las novedades del turno
-- (se fue sin pagar, surtidor con problema u otra) y un recado para la que entra. La administración lo ve en
-- Finanzas › Rendiciones de isla: diferencia por atendedora, fotos, pasar a Faltantes de caja y crear incidencias.
--
-- Cambio aditivo:
--   1. Bucket privado island-cash (fotos, hasta 5 MB). Ruta: <empresa>/<usuario>/<fecha>/<archivo>.jpg.
--      La trabajadora sube y ve solo sus fotos; la administración de la empresa ve todas.
--   2. public.island_rendiciones: una fila por atendedora y turno. Solo la crea worker_island_submit
--      (security definer), que recalcula los totales en el servidor.
--   3. worker_island_info(): ruta para las fotos y mis últimas rendiciones.
--   4. worker_island_submit(p_request_id, p_data): envía una rendición (no se puede cambiar después).
--   5. island_rendicion_review(p_company_id, p_id, p_patch): la administración la marca revisada y guarda
--      el faltante o las incidencias que creó desde la app.
--
-- No modifica tablas, policies ni funciones existentes. Se puede correr dos veces.
-- Sin esta migración la app funciona igual: el portal no muestra la rendición y la vista avisa que falta.
-- Reversión: supabase/rollback/20270127120000_rendicion_isla.rollback.sql

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('island-cash', 'island-cash', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.island_rendiciones (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  request_id uuid not null unique,
  employee_id text not null check (length(trim(employee_id)) between 1 and 80),
  employee_name text check (employee_name is null or length(employee_name) <= 200),
  user_id uuid references auth.users (id) on delete set null,
  shift_date date not null,
  shift_code text not null check (length(trim(shift_code)) between 1 and 20),
  rendible integer not null check (rendible between 0 and 50000000),
  brinks_total integer not null default 0 check (brinks_total between 0 and 50000000),
  envelope_total integer not null default 0 check (envelope_total between 0 and 50000000),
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
create index if not exists island_rendiciones_company_idx on public.island_rendiciones (company_id, shift_date desc);

alter table public.island_rendiciones enable row level security;
revoke all on table public.island_rendiciones from anon, authenticated;
grant select on table public.island_rendiciones to authenticated;

drop policy if exists "island_rendiciones_select_admin" on public.island_rendiciones;
create policy "island_rendiciones_select_admin"
  on public.island_rendiciones for select to authenticated
using (public.is_company_admin(company_id));

-- Fotos: la administración de la empresa ve todo; la trabajadora, solo su carpeta.
create or replace function public.sc_island_photo_ok(p_name text, p_write boolean)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  f text[] := storage.foldername(p_name);
  v_w public.worker_accounts;
begin
  if f is null or array_length(f, 1) < 2 or f[1] !~* '^[0-9a-f-]{36}$' then
    return false;
  end if;
  if not p_write and public.is_company_admin(f[1]::uuid) then
    return true;
  end if;
  v_w := public.sc_worker_account();
  return v_w.user_id is not null and f[1] = v_w.company_id::text and f[2] = v_w.user_id::text;
end;
$$;
revoke all on function public.sc_island_photo_ok(text, boolean) from public, anon;
grant execute on function public.sc_island_photo_ok(text, boolean) to authenticated;

drop policy if exists "island_cash_select" on storage.objects;
create policy "island_cash_select"
on storage.objects for select to authenticated
using (bucket_id = 'island-cash' and public.sc_island_photo_ok(name, false));
drop policy if exists "island_cash_insert" on storage.objects;
create policy "island_cash_insert"
on storage.objects for insert to authenticated
with check (bucket_id = 'island-cash' and public.sc_island_photo_ok(name, true));

-- ------------------------------------------------------------ trabajadora

create or replace function public.worker_island_info()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_list jsonb;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) into v_list from (
    select jsonb_build_object('id', r.id, 'shift_date', r.shift_date, 'shift_code', r.shift_code, 'rendible', r.rendible,
      'brinks_total', r.brinks_total, 'envelope_total', r.envelope_total, 'difference', r.difference,
      'created_at', r.created_at, 'reviewed_at', r.reviewed_at, 'review_note', r.review_note) x
    from public.island_rendiciones r
    where r.company_id = v_w.company_id and r.employee_id = v_w.employee_id
    order by r.created_at desc limit 8) t;
  return jsonb_build_object('area', coalesce(public.sc_employee_area(v_w.company_id, v_w.employee_id), 'ISLA'),
    'prefix', v_w.company_id::text || '/' || v_w.user_id::text, 'recent', v_list);
end;
$$;

-- p_data: {shift_date, shift_code, rendible, rendible_photo, envelope_number,
--          brinks:[{voucher, amount, time, photo}], envelope:{"20000":1, "1000":2, ...},
--          novedades:[{type: fuga|surtidor|otra, time, plate, amount, pump, text, photo}], note}
create or replace function public.worker_island_submit(p_request_id uuid, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_row public.island_rendiciones;
  v_prefix text;
  v_today date := (now() at time zone 'America/Santiago')::date;
  v_date date;
  v_code text;
  v_rendible bigint;
  v_brinks bigint := 0;
  v_env bigint := 0;
  v_b jsonb;
  v_n jsonb;
  v_k text;
  v_v text;
  v_brinks_list jsonb := '[]'::jsonb;
  v_nov_list jsonb := '[]'::jsonb;
  v_env_obj jsonb := '{}'::jsonb;
  v_photo text;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Falta el identificador de la rendición.' using errcode = '22023';
  end if;
  select * into v_row from public.island_rendiciones r where r.request_id = p_request_id and r.company_id = v_w.company_id;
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

  -- Fotos: solo rutas de su propia carpeta.
  v_photo := nullif(p_data->>'rendible_photo', '');
  if v_photo is not null and (left(v_photo, length(v_prefix)) <> v_prefix or v_photo !~ '^[0-9A-Za-z/_.-]{1,200}$') then
    raise exception 'Foto no válida.' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_data->'brinks', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_data->'brinks', '[]'::jsonb)) > 20 then
    raise exception 'Depósitos no válidos.' using errcode = '22023';
  end if;
  for v_b in select * from jsonb_array_elements(coalesce(p_data->'brinks', '[]'::jsonb)) loop
    if jsonb_typeof(v_b) <> 'object' or coalesce(v_b->>'amount', '') !~ '^\d{1,8}$' or (v_b->>'amount')::bigint < 1 then
      raise exception 'Cada depósito Brinks necesita su monto.' using errcode = '22023';
    end if;
    if nullif(v_b->>'photo', '') is not null and (left(v_b->>'photo', length(v_prefix)) <> v_prefix or (v_b->>'photo') !~ '^[0-9A-Za-z/_.-]{1,200}$') then
      raise exception 'Foto no válida.' using errcode = '22023';
    end if;
    v_brinks := v_brinks + (v_b->>'amount')::bigint;
    v_brinks_list := v_brinks_list || jsonb_build_array(jsonb_build_object(
      'voucher', left(trim(coalesce(v_b->>'voucher', '')), 40), 'amount', (v_b->>'amount')::bigint,
      'time', left(coalesce(v_b->>'time', ''), 5), 'photo', nullif(v_b->>'photo', '')));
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

  if jsonb_typeof(coalesce(p_data->'novedades', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_data->'novedades', '[]'::jsonb)) > 12 then
    raise exception 'Novedades no válidas.' using errcode = '22023';
  end if;
  for v_n in select * from jsonb_array_elements(coalesce(p_data->'novedades', '[]'::jsonb)) loop
    if jsonb_typeof(v_n) <> 'object' or coalesce(v_n->>'type', '') not in ('fuga', 'surtidor', 'otra') then
      raise exception 'Novedad no válida.' using errcode = '22023';
    end if;
    if nullif(v_n->>'amount', '') is not null and (v_n->>'amount') !~ '^\d{1,8}$' then
      raise exception 'Monto de la novedad no válido.' using errcode = '22023';
    end if;
    if nullif(v_n->>'photo', '') is not null and (left(v_n->>'photo', length(v_prefix)) <> v_prefix or (v_n->>'photo') !~ '^[0-9A-Za-z/_.-]{1,200}$') then
      raise exception 'Foto no válida.' using errcode = '22023';
    end if;
    v_nov_list := v_nov_list || jsonb_build_array(jsonb_build_object(
      'type', v_n->>'type', 'time', left(coalesce(v_n->>'time', ''), 5),
      'plate', left(upper(trim(coalesce(v_n->>'plate', ''))), 12), 'amount', nullif(v_n->>'amount', '')::bigint,
      'pump', left(trim(coalesce(v_n->>'pump', '')), 30), 'text', left(trim(coalesce(v_n->>'text', '')), 400),
      'photo', nullif(v_n->>'photo', '')));
  end loop;

  if v_brinks > 50000000 or v_env > 50000000 then
    raise exception 'Los montos no son válidos.' using errcode = '22023';
  end if;

  begin
    insert into public.island_rendiciones (company_id, request_id, employee_id, employee_name, user_id, shift_date, shift_code,
      rendible, brinks_total, envelope_total, difference, envelope_number, data)
    values (v_w.company_id, p_request_id, v_w.employee_id, v_w.display_name, v_w.user_id, v_date, v_code,
      v_rendible, v_brinks, v_env, (v_brinks + v_env - v_rendible)::integer,
      nullif(left(trim(coalesce(p_data->>'envelope_number', '')), 20), ''),
      jsonb_build_object('rendible_photo', v_photo, 'brinks', v_brinks_list, 'envelope', v_env_obj,
        'novedades', v_nov_list, 'note', nullif(left(trim(coalesce(p_data->>'note', '')), 400), '')))
    returning * into v_row;
  exception when unique_violation then
    raise exception 'Ya enviaste la rendición de ese turno.' using errcode = '22023';
  end;
  return jsonb_build_object('id', v_row.id, 'difference', v_row.difference, 'created_at', v_row.created_at, 'already', false);
end;
$$;

-- ------------------------------------------------------------ administración

-- p_patch: {reviewed: true|false, note, shortage_id, incidents: {"<n° de novedad>": "<id incidencia>"}}
create or replace function public.island_rendicion_review(p_company_id uuid, p_id uuid, p_patch jsonb, p_by text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.island_rendiciones;
  v_links jsonb;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo administración.' using errcode = '42501';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or pg_column_size(p_patch) > 3000 then
    raise exception 'Datos no válidos.' using errcode = '22023';
  end if;
  select * into v_row from public.island_rendiciones r where r.id = p_id and r.company_id = p_company_id for update;
  if v_row.id is null then
    raise exception 'No encontré esa rendición.' using errcode = '22023';
  end if;
  v_links := v_row.links;
  if p_patch ? 'shortage_id' then
    v_links := v_links || jsonb_build_object('shortage_id', left(coalesce(p_patch->>'shortage_id', ''), 80));
  end if;
  if jsonb_typeof(p_patch->'incidents') = 'object' then
    v_links := v_links || jsonb_build_object('incidents', coalesce(v_links->'incidents', '{}'::jsonb) || p_patch->'incidents');
  end if;
  update public.island_rendiciones
  set links = v_links,
      reviewed_at = case when p_patch ? 'reviewed' then case when (p_patch->>'reviewed') = 'true' then coalesce(reviewed_at, now()) end else reviewed_at end,
      reviewed_by = case when p_patch ? 'reviewed' then case when (p_patch->>'reviewed') = 'true' then left(coalesce(p_by, ''), 120) end else reviewed_by end,
      review_note = case when p_patch ? 'note' then nullif(left(trim(coalesce(p_patch->>'note', '')), 400), '') else review_note end
  where id = v_row.id
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'reviewed_at', v_row.reviewed_at, 'review_note', v_row.review_note, 'links', v_row.links);
end;
$$;

revoke all on function public.worker_island_info() from public, anon;
revoke all on function public.worker_island_submit(uuid, jsonb) from public, anon;
revoke all on function public.island_rendicion_review(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.worker_island_info() to authenticated;
grant execute on function public.worker_island_submit(uuid, jsonb) to authenticated;
grant execute on function public.island_rendicion_review(uuid, uuid, jsonb, text) to authenticated;
