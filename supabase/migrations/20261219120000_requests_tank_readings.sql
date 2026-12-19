-- Solicitudes de las jefas y varillajes de estanques (mismo aislamiento por
-- área que 20261014021748_area_app_state_rpc.sql).
--
-- Agrega dos colecciones de app_state que las jefaturas pueden escribir con
-- save_area_app_state:
--
-- - requests: vacaciones, permisos y cambios de turno pedidos por la jefa.
--   Pertenecen al área por employeeId, como absences. La jefa crea y corrige
--   solicitudes pendientes; el servidor las deja siempre en «pendiente» y
--   guarda quién la pidió. Una solicitud aprobada o rechazada queda bloqueada:
--   solo el administrador aprueba o rechaza.
-- - tankReadings: varillajes y recepciones de combustible. Pertenecen al área
--   por el campo area (sin área = ISLA), como incidents.
--
-- Además, los certificados de Mantenciones se suben al bucket de evidencia en
-- <empresa>/maintenance/GENERAL/...: can_access_evidence_path acepta esa
-- carpeta, solo para el administrador.
--
-- Sin esta migración la app funciona igual para el administrador (salvo subir
-- certificados); lo que una jefa registre en estas dos colecciones no se
-- guarda en el servidor.
--
-- Solo redefine funciones (create or replace conserva permisos y dueño).
-- Reversión: volver a ejecutar las definiciones de 20261014021748 y
-- 20261014013820 (can_access_evidence_path).

create or replace function public.sc_in_scope(p_kind text, p_item jsonb, p_ids text[], p_area text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  -- Siempre devuelve true o false (nunca null): un null haría que un registro
  -- de otra área se tratara como propio en las comparaciones.
  select coalesce(case
    when p_kind in ('employees') then (p_item->>'id') = any(p_ids)
    when p_kind in ('plans', 'executions', 'absences', 'additional', 'evaluations', 'requests')
      then (p_item->>'employeeId') = any(p_ids)
    when p_kind in ('incidents', 'handoffs', 'tankReadings')
      then coalesce(public.sc_norm_area(p_item->>'area'), 'ISLA') = p_area
    when p_kind = 'invoices' then public.sc_norm_area(p_item->>'area') = p_area
    else false
  end, false);
$$;

create or replace function public.sc_locked(p_kind text, p_item jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'invoices' then coalesce(p_item->>'aprobacion', 'aprobada') = 'aprobada'
    when 'evaluations' then p_item->>'status' = 'approved'
    when 'additional' then coalesce(p_item->>'paid', '') in ('Pagado', 'Aprobado para pago')
    when 'incidents' then p_item->>'status' = 'resolved' or coalesce((p_item->>'archived')::boolean, false)
    when 'requests' then coalesce(p_item->>'status', 'pendiente') in ('aprobada', 'rechazada')
    else false
  end;
$$;

create or replace function public.sc_protect(p_kind text, p_item jsonb, p_remote jsonb, p_actor text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_kind = 'invoices' then
    if p_remote is not null and p_item = p_remote then
      return p_remote;
    end if;
    return (p_item - 'aprobadaPor' - 'aprobadaAt' - 'rechazadaPor' - 'rechazadaAt')
      || jsonb_build_object(
        'aprobacion', 'pendiente_aprobacion',
        'estado', 'pendiente',
        'enviadaPor', p_actor,
        'enviadaAt', to_jsonb(now())
      );
  elsif p_kind = 'evaluations' then
    return (p_item - 'approvedAt' - 'approvedBy' - 'returnNote' - 'returnedAt' - 'returnedBy')
      || jsonb_strip_nulls(jsonb_build_object(
        'returnNote', p_remote->'returnNote',
        'returnedAt', p_remote->'returnedAt',
        'returnedBy', p_remote->'returnedBy'
      ))
      || jsonb_build_object('status',
        case when p_item->>'status' in ('draft', 'submitted') then p_item->>'status'
             else coalesce(p_remote->>'status', 'draft') end);
  elsif p_kind = 'additional' then
    if p_remote is not null then
      return (p_item - 'paid' - 'paidDate' - 'approvedForPaymentAt' - 'amount')
        || jsonb_strip_nulls(jsonb_build_object(
          'paid', p_remote->'paid',
          'paidDate', p_remote->'paidDate',
          'approvedForPaymentAt', p_remote->'approvedForPaymentAt',
          'amount', p_remote->'amount'
        ));
    end if;
    return (p_item - 'paidDate' - 'approvedForPaymentAt')
      || jsonb_build_object('paid', 'Pendiente');
  elsif p_kind = 'incidents' then
    return p_item || jsonb_build_object(
      'status', case when p_item->>'status' in ('open', 'review') then p_item->>'status'
                     else coalesce(p_remote->>'status', 'open') end,
      'archived', coalesce(p_remote->'archived', 'false'::jsonb)
    );
  elsif p_kind = 'requests' then
    -- La jefa pide; solo el administrador aprueba o rechaza.
    return (p_item - 'decidedBy' - 'decidedAt' - 'decisionNote' - 'appliedAbsenceId')
      || jsonb_build_object(
        'status', 'pendiente',
        'requestedBy', coalesce(p_remote->'requestedBy', to_jsonb(p_actor)),
        'requestedAt', coalesce(p_remote->'requestedAt', to_jsonb(now()))
      );
  end if;
  return p_item;
end;
$$;

create or replace function public.sc_merge_slice(
  p_kind text,
  p_remote jsonb,
  p_submitted jsonb,
  p_ids text[],
  p_area text,
  p_actor text
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with remote as (
    select
      list.item,
      list.position,
      case when jsonb_typeof(list.item) = 'object' then list.item->>'id' end as id,
      coalesce(jsonb_typeof(list.item) = 'object'
        and list.item ? 'id'
        and public.sc_in_scope(p_kind, list.item, p_ids, p_area), false) as in_scope
    from jsonb_array_elements(public.sc_json_array(p_remote)) with ordinality as list(item, position)
  ),
  submitted as (
    select distinct on (list.item->>'id') list.item, list.position, list.item->>'id' as id
    from jsonb_array_elements(public.sc_json_array(p_submitted)) with ordinality as list(item, position)
    where jsonb_typeof(list.item) = 'object' and list.item ? 'id'
    order by list.item->>'id', list.position
  ),
  candidates as (
    select
      sent.id,
      sent.position,
      sent.item,
      previous.item as previous,
      case when p_kind in ('incidents', 'handoffs', 'invoices', 'tankReadings')
        then sent.item || jsonb_build_object('area', p_area)
        else sent.item end as forced
    from submitted sent
    left join remote previous on previous.id = sent.id and previous.in_scope
    -- Un id que pertenece a otra área nunca se acepta.
    where not exists (
      select 1 from remote other where other.id = sent.id and not other.in_scope
    )
  ),
  accepted as (
    select id, position, previous,
      case
        -- Sin cambios: se conserva tal cual.
        when previous is not null and item = previous then previous
        when not public.sc_in_scope(p_kind, forced, p_ids, p_area) then null
        when previous is not null and public.sc_locked(p_kind, previous) then previous
        else public.sc_protect(p_kind, forced, previous, p_actor)
      end as item
    from candidates
  ),
  result as (
    -- Se conserva el orden: lo del área queda en su posición; si no se
    -- envió, se elimina salvo que esté bloqueado.
    select 0 as part, remote.position,
      case
        when not remote.in_scope then remote.item
        when accepted.item is not null then accepted.item
        when public.sc_locked(p_kind, remote.item) then remote.item
      end as item
    from remote
    left join accepted on remote.in_scope and accepted.id = remote.id
    union all
    -- Lo nuevo se agrega al final.
    select 1, accepted.position, accepted.item
    from accepted
    where accepted.item is not null
      and not exists (select 1 from remote where remote.in_scope and remote.id = accepted.id)
  )
  select coalesce(jsonb_agg(item order by part, position), '[]'::jsonb)
  from result
  where item is not null;
$$;

create or replace function public.sc_scope_app_state(p_state jsonb, p_area text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_ids text[] := public.sc_area_employee_ids(p_state, p_area);
  v_result jsonb := '{}'::jsonb;
  v_key text;
  v_value jsonb;
  v_filtered jsonb;
begin
  for v_key, v_value in select key, value from jsonb_each(coalesce(p_state, '{}'::jsonb)) loop
    if v_key in ('employees', 'plans', 'executions', 'absences', 'additional', 'evaluations',
                 'incidents', 'handoffs', 'invoices', 'requests', 'tankReadings') then
      select coalesce(jsonb_agg(item order by position), '[]'::jsonb)
      into v_filtered
      from jsonb_array_elements(public.sc_json_array(v_value)) with ordinality as list(item, position)
      where jsonb_typeof(item) = 'object'
        and public.sc_in_scope(v_key, item, v_ids, p_area);
      v_result := v_result || jsonb_build_object(v_key, v_filtered);
    elsif v_key = 'checklists' then
      select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
      into v_filtered
      from jsonb_each(case when jsonb_typeof(v_value) = 'object' then v_value else '{}'::jsonb end)
      where public.sc_checklist_area(key, value) = p_area;
      v_result := v_result || jsonb_build_object(v_key, v_filtered);
    elsif v_key in ('settings', 'holidays', 'closedMonths', 'dailyClosures') then
      v_result := v_result || jsonb_build_object(v_key, v_value);
    elsif jsonb_typeof(v_value) = 'array' then
      v_result := v_result || jsonb_build_object(v_key, '[]'::jsonb);
    elsif jsonb_typeof(v_value) = 'object' then
      v_result := v_result || jsonb_build_object(v_key, '{}'::jsonb);
    else
      v_result := v_result || jsonb_build_object(v_key, v_value);
    end if;
  end loop;
  return v_result;
end;
$$;

create or replace function public.save_area_app_state(
  p_company_id uuid,
  p_key text,
  p_expected_updated_at timestamptz,
  p_data jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_area text := public.sc_caller_chief_area(p_company_id);
  v_actor text;
  v_state record;
  v_remote jsonb;
  v_result jsonb;
  v_ids text[];
  v_fallback boolean;
  v_employees jsonb[] := '{}';
  v_accepted_employees jsonb := '{}'::jsonb;
  v_new_ids text[] := '{}';
  v_item jsonb;
  v_previous jsonb;
  v_remote_ids text[];
  v_kind text;
  v_audit_ids text[];
  v_new_audit jsonb[] := '{}';
  v_now timestamptz := now();
begin
  if v_area is null then
    raise exception 'Solo una jefatura activa de la empresa puede guardar su área.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'Estado inválido.' using errcode = '22023';
  end if;

  select profile.display_name into v_actor
  from public.profiles profile where profile.id = (select auth.uid());

  select state.data, state.updated_at into v_state
  from public.app_state state
  where state.company_id = p_company_id and state.key = p_key
  for update;
  if not found then
    raise exception 'La empresa no tiene un estado operacional inicializado.' using errcode = 'P0002';
  end if;
  if v_state.updated_at is distinct from p_expected_updated_at then
    raise exception 'Otro usuario guardó cambios; vuelve a cargar y combinar.' using errcode = '40001';
  end if;

  v_remote := v_state.data;
  v_result := v_remote;
  v_ids := public.sc_area_employee_ids(v_remote, v_area);
  v_fallback := v_area = 'ISLA' and not exists (
    select 1 from jsonb_array_elements(public.sc_json_array(v_remote->'employees')) item
    where public.sc_norm_area(item->>'area') = 'ISLA'
  );

  -- Trabajadores: la jefa edita o crea personal de su área; no cambia el área.
  -- Si no se envía la lista de trabajadores, se conserva la actual.
  if jsonb_typeof(p_data->'employees') is distinct from 'array' then
    p_data := p_data || jsonb_build_object('employees',
      public.sc_scope_app_state(v_remote, v_area)->'employees');
  end if;
  select coalesce(array_agg(item->>'id'), '{}') into v_remote_ids
  from jsonb_array_elements(public.sc_json_array(v_remote->'employees')) item
  where item ? 'id';

  -- Lo enviado, ya validado, indexado por id.
  for v_item in select value from jsonb_array_elements(public.sc_json_array(p_data->'employees')) loop
    continue when jsonb_typeof(v_item) <> 'object' or not (v_item ? 'id');
    continue when v_accepted_employees ? (v_item->>'id');
    if (v_item->>'id') = any(v_ids) then
      select item into v_previous
      from jsonb_array_elements(public.sc_json_array(v_remote->'employees')) item
      where item->>'id' = v_item->>'id'
      limit 1;
      v_item := (v_item - 'area')
        || jsonb_strip_nulls(jsonb_build_object('area', v_previous->'area'));
    elsif (v_item->>'id') = any(v_remote_ids) then
      continue;
    elsif not (
      public.sc_norm_area(v_item->>'area') = v_area
      or (v_fallback and public.sc_norm_area(v_item->>'area') is distinct from 'TIENDA')
    ) then
      continue;
    else
      v_new_ids := array_append(v_new_ids, v_item->>'id');
    end if;
    v_accepted_employees := v_accepted_employees || jsonb_build_object(v_item->>'id', v_item);
  end loop;

  -- Se conserva el orden: cada trabajadora del área queda en su posición.
  for v_item in select value from jsonb_array_elements(public.sc_json_array(v_remote->'employees')) loop
    if (v_item->>'id') = any(v_ids) then
      if v_accepted_employees ? (v_item->>'id') then
        v_employees := array_append(v_employees, v_accepted_employees -> (v_item->>'id'));
      end if;
    else
      v_employees := array_append(v_employees, v_item);
    end if;
  end loop;
  foreach v_kind in array v_new_ids loop
    v_employees := array_append(v_employees, v_accepted_employees -> v_kind);
  end loop;

  v_result := jsonb_set(v_result, '{employees}', to_jsonb(v_employees));
  -- Registros del personal recién creado por la jefa también son de su área.
  v_ids := v_ids || v_new_ids;

  -- Una colección ausente o mal formada en lo enviado no se modifica: así un
  -- error del cliente nunca borra registros.
  foreach v_kind in array array['plans', 'executions', 'absences', 'additional', 'evaluations',
                                'incidents', 'handoffs', 'invoices', 'requests', 'tankReadings'] loop
    if jsonb_typeof(p_data->v_kind) = 'array' then
      v_result := jsonb_set(v_result, array[v_kind], public.sc_merge_slice(
        v_kind, v_remote->v_kind, p_data->v_kind, v_ids, v_area, coalesce(v_actor, 'Jefatura')
      ));
    end if;
  end loop;

  if jsonb_typeof(p_data->'checklists') = 'object' then
    v_result := jsonb_set(v_result, '{checklists}',
      public.sc_merge_checklists(v_remote->'checklists', p_data->'checklists', v_area));
  end if;

  -- Historial: la jefa solo agrega entradas nuevas.
  select coalesce(array_agg(item->>'id'), '{}') into v_audit_ids
  from jsonb_array_elements(public.sc_json_array(v_remote->'audit')) item;
  for v_item in select value from jsonb_array_elements(public.sc_json_array(p_data->'audit')) loop
    continue when jsonb_typeof(v_item) <> 'object' or not (v_item ? 'id');
    continue when (v_item->>'id') = any(v_audit_ids);
    v_new_audit := array_append(v_new_audit, v_item);
    exit when array_length(v_new_audit, 1) >= 200;
  end loop;
  if array_length(v_new_audit, 1) > 0 then
    v_result := jsonb_set(v_result, '{audit}',
      to_jsonb(v_new_audit) || public.sc_json_array(v_remote->'audit'));
  end if;

  update public.app_state state
  set data = v_result, updated_at = v_now
  where state.company_id = p_company_id and state.key = p_key;

  return jsonb_build_object(
    'area', v_area,
    'updated_at', v_now,
    'data', public.sc_scope_app_state(v_result, v_area)
  );
end;
$$;

-- Evidencia: checklists e invoices como antes; maintenance solo el administrador.
create or replace function public.can_access_evidence_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.company_memberships membership
    cross join lateral (select storage.foldername(p_name) as folders) path
    where membership.user_id = (select auth.uid())
      and membership.active = true
      and membership.company_id::text = path.folders[1]
      and (
        (
          path.folders[2] in ('checklists', 'invoices')
          and (
            membership.role = 'ADMIN'
            or (
              membership.role = 'CHIEF'
              and path.folders[3] = case when membership.area = 'TIENDA' then 'TIENDA' else 'ISLA' end
            )
          )
        )
        or (path.folders[2] = 'maintenance' and membership.role = 'ADMIN')
      )
  );
$$;
