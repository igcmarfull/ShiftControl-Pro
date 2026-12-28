-- Tienda: temperaturas de refrigeradores e insumos desde el portal, y visitas de cliente incógnito con un link.
--
-- 1. Portal (usa portal_items / portal_reports de 20270102120000_portal_operacion.sql):
--    portal_items  «fridges»:  la lista de refrigeradores con su rango (la publica la administración).
--    portal_items  «supplies»: la lista de insumos de la tienda (vasos, café, servilletas…).
--    portal_reports «temperature»: la trabajadora anota las temperaturas de la mañana o de la tarde.
--    portal_reports «supply»:      la trabajadora avisa que un insumo se está acabando o se acabó.
--    worker_portal_items devuelve además temps_today: qué registros de temperatura ya se hicieron hoy.
-- 2. Cliente incógnito:
--    mystery_links:  un link de un solo uso (token secreto de 64 caracteres) con el checklist de la visita.
--    mystery_visits: lo que respondió la persona.
--    mystery_link_create / mystery_link_revoke: solo administración.
--    mystery_form / mystery_submit: las usa la página pública incognito.html, sin cuenta (anon). Solo con el token.
--
-- Mantiene los tipos de 20270130120000_rrhh_firma.sql. Se puede correr dos veces.
-- Requiere 20270102120000_portal_operacion.sql y 20270130120000_rrhh_firma.sql.
-- Reversión: supabase/rollback/20270131120000_tienda_incognito.rollback.sql

-- ------------------------------------------------------------ portal: tipos nuevos

alter table public.portal_items drop constraint if exists portal_items_kind_check;
alter table public.portal_items add constraint portal_items_kind_check
  check (kind in ('notice', 'uniform', 'advance', 'induction', 'production', 'contract', 'annex', 'warning', 'fridges', 'supplies'));

alter table public.portal_reports drop constraint if exists portal_reports_kind_check;
alter table public.portal_reports add constraint portal_reports_kind_check
  check (kind in ('spill', 'expiry', 'production', 'temperature', 'supply'));

-- Igual que en 20270130120000_rrhh_firma.sql, con «fridges» y «supplies».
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
  v_old public.portal_items;
  v_id uuid;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo administración.' using errcode = '42501';
  end if;
  if coalesce(v_kind, '') not in ('notice', 'uniform', 'advance', 'induction', 'production', 'contract', 'annex', 'warning', 'fridges', 'supplies') then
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
  if v_kind in ('contract', 'annex', 'warning') then
    if v_emp is null then
      raise exception 'Falta la trabajadora.' using errcode = '22023';
    end if;
    if v_ref is null then
      raise exception 'Falta la referencia del documento.' using errcode = '22023';
    end if;
    select * into v_old from public.portal_items i where i.company_id = p_company_id and i.kind = v_kind and i.ref = v_ref;
    if v_old.id is not null and exists (select 1 from public.portal_acks a where a.item_id = v_old.id) and (
         v_old.employee_id is distinct from v_emp
      or v_old.title is distinct from left(trim(p_item->>'title'), 160)
      or v_old.data->>'text' is distinct from v_data->>'text') then
      raise exception 'Este documento ya está firmado: no se puede cambiar. Haz un anexo o un documento nuevo.' using errcode = '22023';
    end if;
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

-- Igual que en 20270102120000_portal_operacion.sql, con «temperature» y «supply».
-- temperature: {"date", "slot": "am"|"pm", "readings": [{"id", "name", "temp"}], "note"}
-- supply:      {"id", "name", "level": "poco"|"agotado"}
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
  if coalesce(p_kind, '') not in ('spill', 'expiry', 'production', 'temperature', 'supply') then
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
  if p_kind = 'temperature' then
    if coalesce(p_data->>'slot', '') not in ('am', 'pm') then
      raise exception 'Indica si es el registro de la mañana o de la tarde.' using errcode = '22023';
    end if;
    if jsonb_typeof(p_data->'readings') is distinct from 'array' or jsonb_array_length(p_data->'readings') = 0
       or jsonb_array_length(p_data->'readings') > 30
       or exists (select 1 from jsonb_array_elements(p_data->'readings') x
                  where jsonb_typeof(x) <> 'object' or coalesce(x->>'temp', '') !~ '^-?\d{1,2}([.,]\d)?$') then
      raise exception 'Anota la temperatura de cada equipo (por ejemplo 4 o -18).' using errcode = '22023';
    end if;
  end if;
  if p_kind = 'supply' and (length(trim(coalesce(p_data->>'name', ''))) = 0 or coalesce(p_data->>'level', '') not in ('poco', 'agotado')) then
    raise exception 'Indica qué insumo y si queda poco o se acabó.' using errcode = '22023';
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

-- Igual que en 20270102120000_portal_operacion.sql, más temps_today: los registros de temperatura de hoy
-- (mañana o tarde, quién y a qué hora), para que el portal muestre si ya se hizo.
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
        and (r.created_at at time zone 'America/Santiago')::date = v_today), '[]'::jsonb) else '[]'::jsonb end,
    'temps_today', coalesce((
      select jsonb_agg(jsonb_build_object('slot', r.data->>'slot', 'name', r.employee_name, 'at', r.created_at) order by r.created_at)
      from public.portal_reports r
      where r.company_id = v_w.company_id and r.kind = 'temperature'
        and (r.created_at at time zone 'America/Santiago')::date = v_today), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.portal_item_save(uuid, jsonb) from public, anon;
revoke all on function public.worker_portal_report(uuid, text, jsonb) from public, anon;
revoke all on function public.worker_portal_items() from public, anon;
grant execute on function public.portal_item_save(uuid, jsonb) to authenticated;
grant execute on function public.worker_portal_report(uuid, text, jsonb) to authenticated;
grant execute on function public.worker_portal_items() to authenticated;

-- ------------------------------------------------------------ cliente incógnito

-- form: {"title", "intro", "questions": [{"id", "section", "text", "type": "yesno"|"score"|"text"}]}
create table if not exists public.mystery_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  label text check (label is null or length(label) <= 120),
  form jsonb not null check (jsonb_typeof(form) = 'object' and pg_column_size(form) <= 20000),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);
create index if not exists mystery_links_company_idx on public.mystery_links (company_id, created_at desc);

-- answers: {"<id de la pregunta>": "si"|"no"|"na"|1..5|"texto"}
create table if not exists public.mystery_visits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  link_id uuid not null unique references public.mystery_links (id) on delete cascade,
  visitor text check (visitor is null or length(visitor) <= 120),
  visited_on date,
  visited_time text check (visited_time is null or visited_time ~ '^\d{2}:\d{2}$'),
  answers jsonb not null check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) <= 20000),
  comment text check (comment is null or length(comment) <= 3000),
  created_at timestamptz not null default now()
);
create index if not exists mystery_visits_company_idx on public.mystery_visits (company_id, created_at desc);

alter table public.mystery_links enable row level security;
alter table public.mystery_visits enable row level security;
revoke all on table public.mystery_links, public.mystery_visits from anon, authenticated;
grant select on table public.mystery_links, public.mystery_visits to authenticated;

drop policy if exists "mystery_links_select_admin" on public.mystery_links;
create policy "mystery_links_select_admin"
  on public.mystery_links for select to authenticated
using (public.is_company_admin(company_id));

drop policy if exists "mystery_visits_select_admin" on public.mystery_visits;
create policy "mystery_visits_select_admin"
  on public.mystery_visits for select to authenticated
using (public.is_company_admin(company_id));

-- Crea un link de un solo uso. Devuelve el token (va en la dirección: incognito.html?t=<token>).
create or replace function public.mystery_link_create(p_company_id uuid, p_label text, p_form jsonb, p_days integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_row public.mystery_links;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo administración.' using errcode = '42501';
  end if;
  if p_form is null or jsonb_typeof(p_form) <> 'object' or jsonb_typeof(p_form->'questions') is distinct from 'array'
     or jsonb_array_length(p_form->'questions') = 0 or jsonb_array_length(p_form->'questions') > 60 then
    raise exception 'El checklist necesita entre 1 y 60 preguntas.' using errcode = '22023';
  end if;
  if (select count(*) from public.mystery_links l where l.company_id = p_company_id and l.used_at is null and l.revoked_at is null and l.expires_at > now()) >= 20 then
    raise exception 'Hay demasiados links abiertos. Anula alguno antes de crear otro.' using errcode = '22023';
  end if;
  insert into public.mystery_links (company_id, token, label, form, expires_at, created_by)
  values (p_company_id, v_token, left(nullif(trim(coalesce(p_label, '')), ''), 120), p_form,
          now() + make_interval(days => least(greatest(coalesce(p_days, 30), 1), 90)), (select auth.uid()))
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'token', v_row.token, 'expires_at', v_row.expires_at);
end;
$$;

create or replace function public.mystery_link_revoke(p_company_id uuid, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo administración.' using errcode = '42501';
  end if;
  update public.mystery_links set revoked_at = now()
  where company_id = p_company_id and id = p_id and used_at is null and revoked_at is null;
  return found;
end;
$$;

-- Para la página pública: el checklist del link, si sigue abierto. No devuelve nada de la empresa.
create or replace function public.mystery_form(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_l public.mystery_links;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Este link no es válido.' using errcode = 'P0002';
  end if;
  select * into v_l from public.mystery_links l where l.token = p_token;
  if v_l.id is null then
    raise exception 'Este link no es válido.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'status', case when v_l.used_at is not null then 'used' when v_l.revoked_at is not null or v_l.expires_at <= now() then 'closed' else 'open' end,
    'form', case when v_l.used_at is null and v_l.revoked_at is null and v_l.expires_at > now() then v_l.form else null end,
    'expires_at', v_l.expires_at);
end;
$$;

-- Para la página pública: guarda las respuestas una sola vez.
-- p_data: {"visitor", "visited_on", "visited_time", "answers": {...}, "comment"}
create or replace function public.mystery_submit(p_token text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_l public.mystery_links;
  v_on date;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Este link no es válido.' using errcode = 'P0002';
  end if;
  select * into v_l from public.mystery_links l where l.token = p_token for update;
  if v_l.id is null then
    raise exception 'Este link no es válido.' using errcode = 'P0002';
  end if;
  if v_l.used_at is not null then
    raise exception 'Esta visita ya fue enviada. ¡Gracias!' using errcode = '22023';
  end if;
  if v_l.revoked_at is not null or v_l.expires_at <= now() then
    raise exception 'Este link ya no está disponible.' using errcode = '22023';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or pg_column_size(p_data) > 24000
     or jsonb_typeof(p_data->'answers') is distinct from 'object' then
    raise exception 'Respuestas no válidas.' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_data->'answers')) = 0 then
    raise exception 'Responde al menos una pregunta.' using errcode = '22023';
  end if;
  if coalesce(p_data->>'visited_on', '') ~ '^\d{4}-\d{2}-\d{2}$' then
    v_on := (p_data->>'visited_on')::date;
    if v_on > (now() at time zone 'America/Santiago')::date or v_on < v_l.created_at::date - 1 then
      raise exception 'La fecha de la visita no es válida.' using errcode = '22023';
    end if;
  end if;
  insert into public.mystery_visits (company_id, link_id, visitor, visited_on, visited_time, answers, comment)
  values (v_l.company_id, v_l.id, left(nullif(trim(coalesce(p_data->>'visitor', '')), ''), 120), v_on,
          case when coalesce(p_data->>'visited_time', '') ~ '^\d{2}:\d{2}$' then p_data->>'visited_time' end,
          p_data->'answers', left(nullif(trim(coalesce(p_data->>'comment', '')), ''), 3000));
  update public.mystery_links set used_at = now() where id = v_l.id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.mystery_link_create(uuid, text, jsonb, integer) from public, anon;
revoke all on function public.mystery_link_revoke(uuid, uuid) from public, anon;
revoke all on function public.mystery_form(text) from public;
revoke all on function public.mystery_submit(text, jsonb) from public;
grant execute on function public.mystery_link_create(uuid, text, jsonb, integer) to authenticated;
grant execute on function public.mystery_link_revoke(uuid, uuid) to authenticated;
grant execute on function public.mystery_form(text) to anon, authenticated;
grant execute on function public.mystery_submit(text, jsonb) to anon, authenticated;
