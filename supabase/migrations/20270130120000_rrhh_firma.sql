-- Gestión de personas: contratos, anexos y amonestaciones que la trabajadora firma (o recibe) desde su portal.
--
-- Usa los avisos del portal (portal_items / portal_acks de 20270102120000_portal_operacion.sql) con tres tipos nuevos,
-- dirigidos a una sola persona (employee_id):
--   contract: contrato de trabajo  · «Firmo el contrato»
--   annex:    anexo de contrato    · «Firmo el anexo»
--   warning:  amonestación escrita · «Recibí copia» (firmar es acusar recibo, no aceptar los hechos)
-- La firma es la confirmación del portal: queda la hora del servidor, la persona y su usuario (portal_acks). El texto
-- completo va en data.text con su huella SHA-256 (data.sha256).
--
-- Cambios:
--   1. portal_items acepta los tipos contract, annex y warning, y data hasta 60 KB (un contrato completo).
--   2. portal_item_save acepta los tipos nuevos y no deja cambiar el texto de un documento que ya se firmó
--      (solo archivarlo). Para corregirlo se hace un anexo o un documento nuevo.
--
-- Requiere 20270102120000_portal_operacion.sql. Se puede correr dos veces.
-- Reversión: supabase/rollback/20270130120000_rrhh_firma.rollback.sql

alter table public.portal_items drop constraint if exists portal_items_kind_check;
alter table public.portal_items add constraint portal_items_kind_check
  check (kind in ('notice', 'uniform', 'advance', 'induction', 'production', 'contract', 'annex', 'warning'));

alter table public.portal_items drop constraint if exists portal_items_data_check;
alter table public.portal_items add constraint portal_items_data_check
  check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 60000);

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
revoke all on function public.portal_item_save(uuid, jsonb) from public, anon;
grant execute on function public.portal_item_save(uuid, jsonb) to authenticated;
