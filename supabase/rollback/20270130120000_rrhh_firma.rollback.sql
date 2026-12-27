-- Reversión de 20270130120000_rrhh_firma.sql.
-- OJO: borra los contratos, anexos y amonestaciones enviados al portal (y sus firmas). Lo guardado en la app
-- (state.hrDocs) queda, con su fecha de firma.

delete from public.portal_items where kind in ('contract', 'annex', 'warning');

alter table public.portal_items drop constraint if exists portal_items_kind_check;
alter table public.portal_items add constraint portal_items_kind_check
  check (kind in ('notice', 'uniform', 'advance', 'induction', 'production'));

alter table public.portal_items drop constraint if exists portal_items_data_check;
alter table public.portal_items add constraint portal_items_data_check
  check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 20000);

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
revoke all on function public.portal_item_save(uuid, jsonb) from public, anon;
grant execute on function public.portal_item_save(uuid, jsonb) to authenticated;
