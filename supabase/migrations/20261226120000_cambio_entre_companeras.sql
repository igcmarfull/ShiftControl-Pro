-- Cambio de turno entre compañeras.
--
-- Hoy una trabajadora pide «cambiar mi turno con X» y la jefatura aprueba sin
-- saber si X está de acuerdo. Con esta migración:
--   1. Al pedir un cambio con una compañera desde el portal, la solicitud
--      queda «esperando» la respuesta de ella (peerStatus = 'esperando').
--      Solo se puede pedir con compañeras de la misma área.
--   2. La compañera ve el ofrecimiento en su portal («offers» en
--      worker_portal_data) con los dos turnos de ese día, y lo acepta o no
--      con worker_portal_swap_answer. Si no acepta, la solicitud queda
--      rechazada. Si acepta, sigue pendiente para la jefatura, que ve
--      «Valentina aceptó» en Solicitudes y aprueba como siempre (la
--      planificación se cambia al aprobar).
--   3. worker_portal_data devuelve además el estado de la respuesta de mis
--      propios cambios («swapStatus»).
--
-- Cómo: las funciones actuales worker_portal_data y worker_portal_request
-- se renombran (sc_worker_portal_data_base, sc_worker_portal_request_base) y
-- las nuevas las llaman y agregan lo anterior. No modifica tablas ni policies.
-- Requiere 20261222120000_worker_portal.sql (y conviene 20261223120000_worker_portal_v2.sql antes).
-- Reversión: supabase/rollback/20261226120000_cambio_entre_companeras.rollback.sql

begin;

alter function public.worker_portal_data(text) rename to sc_worker_portal_data_base;
revoke all on function public.sc_worker_portal_data_base(text) from public, anon, authenticated;
alter function public.worker_portal_request(text, jsonb) rename to sc_worker_portal_request_base;
revoke all on function public.sc_worker_portal_request_base(text, jsonb) from public, anon, authenticated;

create or replace function public.sc_area_of(p_emp jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when coalesce(p_emp->>'area', '') ~* 'tienda' then 'TIENDA' else 'ISLA' end;
$$;
revoke all on function public.sc_area_of(jsonb) from public, anon, authenticated;

create or replace function public.worker_portal_data(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_base jsonb;
  v_data jsonb;
  v_today text := to_char((now() at time zone 'America/Santiago')::date, 'YYYY-MM-DD');
begin
  v_base := public.sc_worker_portal_data_base(p_key);
  if v_base is null then
    return null;
  end if;
  v_w := public.sc_worker_account();
  select s.data into v_data from public.app_state s where s.company_id = v_w.company_id and s.key = p_key;
  return v_base || jsonb_build_object(
    -- Respuesta de la compañera a mis cambios de turno.
    'swapStatus', coalesce((
      select jsonb_object_agg(r->>'id', jsonb_strip_nulls(jsonb_build_object(
        'peerStatus', r->'peerStatus', 'peerAnsweredAt', r->'peerAnsweredAt')))
      from jsonb_array_elements(coalesce(v_data->'requests', '[]'::jsonb)) r
      where r->>'employeeId' = v_w.employee_id and r ? 'peerStatus'), '{}'::jsonb),
    -- Cambios que me ofrecen a mí: pendientes, desde hoy.
    'offers', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', r->'id',
        'date', coalesce(r->'swapDate', r->'from'),
        'from', (select o->'name' from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) o
                 where o->>'id' = r->>'employeeId' limit 1),
        'theirCode', (select p->'code' from jsonb_array_elements(coalesce(v_data->'plans', '[]'::jsonb)) p
                      where p->>'employeeId' = r->>'employeeId' and p->>'date' = coalesce(r->>'swapDate', r->>'from') limit 1),
        'myCode', (select p->'code' from jsonb_array_elements(coalesce(v_data->'plans', '[]'::jsonb)) p
                   where p->>'employeeId' = v_w.employee_id and p->>'date' = coalesce(r->>'swapDate', r->>'from') limit 1),
        'note', r->'note',
        'peerStatus', r->'peerStatus',
        'requestedAt', r->'requestedAt')) order by r->>'from')
      from jsonb_array_elements(coalesce(v_data->'requests', '[]'::jsonb)) r
      where r->>'swapWithId' = v_w.employee_id
        and coalesce(r->>'status', 'pendiente') = 'pendiente'
        and r->>'peerStatus' in ('esperando', 'aceptado')
        and coalesce(r->>'swapDate', r->>'from') >= v_today), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.worker_portal_data(text) from public, anon;
grant execute on function public.worker_portal_data(text) to authenticated;

create or replace function public.worker_portal_request(p_key text, p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_data jsonb;
  v_swap text := nullif(p_request->>'swapWithId', '');
  v_req jsonb;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  if p_request->>'type' = 'Cambio de turno' and v_swap is not null then
    select s.data into v_data from public.app_state s where s.company_id = v_w.company_id and s.key = p_key;
    if not exists (
      select 1
      from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) me,
           jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) o
      where me->>'id' = v_w.employee_id and o->>'id' = v_swap
        and public.sc_area_of(me) = public.sc_area_of(o)) then
      raise exception 'Solo puedes cambiar el turno con alguien de tu misma área.' using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_array_elements(coalesce(v_data->'requests', '[]'::jsonb)) r
      where r->>'employeeId' = v_w.employee_id and r->>'swapWithId' = v_swap
        and r->>'from' = p_request->>'from' and coalesce(r->>'status', 'pendiente') = 'pendiente') then
      raise exception 'Ya le pediste ese cambio. Espera su respuesta.' using errcode = '22023';
    end if;
  end if;

  v_req := public.sc_worker_portal_request_base(p_key, p_request);

  if v_req->>'swapWithId' is not null then
    update public.app_state
    set data = jsonb_set(data, '{requests}', (
          select jsonb_agg(case when r->>'id' = v_req->>'id'
                                then r || jsonb_build_object('peerStatus', 'esperando', 'swapDate', r->'from')
                                else r end order by t.ord)
          from jsonb_array_elements(data->'requests') with ordinality t(r, ord))),
        updated_at = now()
    where company_id = v_w.company_id and key = p_key;
    v_req := v_req || jsonb_build_object('peerStatus', 'esperando', 'swapDate', v_req->'from');
  end if;
  return v_req;
end;
$$;
revoke all on function public.worker_portal_request(text, jsonb) from public, anon;
grant execute on function public.worker_portal_request(text, jsonb) to authenticated;

-- La compañera responde. p_accept = false deja la solicitud rechazada.
create or replace function public.worker_portal_swap_answer(p_key text, p_id text, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_row public.app_state;
  v_req jsonb;
  v_me jsonb;
  v_now text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_today text := to_char((now() at time zone 'America/Santiago')::date, 'YYYY-MM-DD');
  v_patch jsonb;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  if p_accept is null or coalesce(p_id, '') = '' then
    raise exception 'Falta la respuesta.' using errcode = '22023';
  end if;
  select * into v_row from public.app_state s where s.company_id = v_w.company_id and s.key = p_key for update;
  if v_row.company_id is null then
    raise exception 'La empresa todavía no tiene datos.' using errcode = '22023';
  end if;
  select r into v_req from jsonb_array_elements(coalesce(v_row.data->'requests', '[]'::jsonb)) r
  where r->>'id' = p_id limit 1;
  if v_req is null or v_req->>'swapWithId' is distinct from v_w.employee_id then
    raise exception 'Ese cambio no es para ti.' using errcode = '42501';
  end if;
  if coalesce(v_req->>'status', 'pendiente') <> 'pendiente' or v_req->>'peerStatus' is distinct from 'esperando' then
    raise exception 'Ese cambio ya fue respondido. Actualiza para ver cómo quedó.' using errcode = '22023';
  end if;
  if coalesce(v_req->>'swapDate', v_req->>'from') < v_today then
    raise exception 'La fecha de ese cambio ya pasó.' using errcode = '22023';
  end if;
  select e into v_me from jsonb_array_elements(coalesce(v_row.data->'employees', '[]'::jsonb)) e
  where e->>'id' = v_w.employee_id limit 1;

  v_patch := jsonb_build_object('peerStatus', case when p_accept then 'aceptado' else 'rechazado' end, 'peerAnsweredAt', v_now);
  if not p_accept then
    v_patch := v_patch || jsonb_build_object(
      'status', 'rechazada', 'decidedAt', v_now,
      'decidedBy', coalesce(v_me->>'name', v_w.display_name, 'La compañera'),
      'decisionNote', coalesce(v_me->>'name', 'La compañera') || ' no aceptó el cambio.');
  end if;

  update public.app_state
  set data = jsonb_set(data, '{requests}', (
        select jsonb_agg(case when r->>'id' = p_id then r || v_patch else r end order by t.ord)
        from jsonb_array_elements(data->'requests') with ordinality t(r, ord))),
      updated_at = now()
  where company_id = v_w.company_id and key = p_key;

  return v_req || v_patch;
end;
$$;
revoke all on function public.worker_portal_swap_answer(text, text, boolean) from public, anon;
grant execute on function public.worker_portal_swap_answer(text, text, boolean) to authenticated;

commit;
