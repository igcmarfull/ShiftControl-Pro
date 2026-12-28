-- Reversión de 20270131120000_tienda_incognito.sql.
-- OJO: borra los links y visitas de cliente incógnito, y las listas y registros de temperaturas e insumos del portal
-- que no hayan pasado todavía a la app. Lo que ya está en la app (state.fridgeTemps, state.supplies, state.mystery) queda.

drop function if exists public.mystery_submit(text, jsonb);
drop function if exists public.mystery_form(text);
drop function if exists public.mystery_link_revoke(uuid, uuid);
drop function if exists public.mystery_link_create(uuid, text, jsonb, integer);
drop table if exists public.mystery_visits;
drop table if exists public.mystery_links;

delete from public.portal_items where kind in ('fridges', 'supplies');
delete from public.portal_reports where kind in ('temperature', 'supply');

alter table public.portal_items drop constraint if exists portal_items_kind_check;
alter table public.portal_items add constraint portal_items_kind_check
  check (kind in ('notice', 'uniform', 'advance', 'induction', 'production', 'contract', 'annex', 'warning'));

alter table public.portal_reports drop constraint if exists portal_reports_kind_check;
alter table public.portal_reports add constraint portal_reports_kind_check
  check (kind in ('spill', 'expiry', 'production'));

-- Como en 20270130120000_rrhh_firma.sql.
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
  if coalesce(v_kind, '') not in ('notice', 'uniform', 'advance', 'induction', 'production', 'contract', 'annex', 'warning') then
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

-- Como en 20270102120000_portal_operacion.sql.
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

-- Como en 20270102120000_portal_operacion.sql.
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

revoke all on function public.portal_item_save(uuid, jsonb) from public, anon;
revoke all on function public.worker_portal_report(uuid, text, jsonb) from public, anon;
revoke all on function public.worker_portal_items() from public, anon;
grant execute on function public.portal_item_save(uuid, jsonb) to authenticated;
grant execute on function public.worker_portal_report(uuid, text, jsonb) to authenticated;
grant execute on function public.worker_portal_items() to authenticated;
