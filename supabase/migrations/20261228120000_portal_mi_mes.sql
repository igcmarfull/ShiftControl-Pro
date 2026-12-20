-- Portal de la trabajadora: pestaña «Mi mes» (su evaluación y sus faltantes de caja).
--
-- worker_portal_my_month(p_key) devuelve SOLO lo de la trabajadora que llama:
--   evaluations: sus evaluaciones APROBADAS (no borradores ni en revisión), las
--                últimas 12, con puntos, fortalezas, a mejorar, meta y quién evaluó.
--   shortages:   sus faltantes de caja de los últimos 12 meses, sin los
--                rechazados. Solo fecha, turno, monto, estado y motivo: no van
--                las notas internas ni el archivo adjunto.
--
-- Es una función nueva: no cambia worker_portal_data, tablas ni policies.
-- Sin esta migración el portal sigue funcionando y la pestaña «Mi mes» dice
-- que todavía no está disponible.
-- Requiere 20261222120000_worker_portal.sql.
-- Reversión: supabase/rollback/20261228120000_portal_mi_mes.rollback.sql

create or replace function public.worker_portal_my_month(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_data jsonb;
  v_emp jsonb;
  v_since text := to_char((now() at time zone 'America/Santiago')::date - 366, 'YYYY-MM-DD');
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  select s.data into v_data from public.app_state s where s.company_id = v_w.company_id and s.key = p_key;
  if v_data is null then
    return null;
  end if;
  select e into v_emp
  from jsonb_array_elements(coalesce(v_data->'employees', '[]'::jsonb)) e
  where e->>'id' = v_w.employee_id
  limit 1;
  if v_emp is null or coalesce(v_emp->>'active', 'true') = 'false' then
    raise exception 'Tu ficha no está activa. Habla con tu jefatura.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'evaluations', coalesce((
      select jsonb_agg(x.v order by x.period desc)
      from (
        select ev->>'period' as period, jsonb_strip_nulls(jsonb_build_object(
          'period', ev->'period',
          'evaluator', ev->'evaluator',
          'scores', case when jsonb_typeof(ev->'scores') = 'object' then ev->'scores' else '{}'::jsonb end,
          'strengths', ev->'strengths',
          'improvements', ev->'improvements',
          'goal', ev->'goal',
          'updatedAt', ev->'updatedAt')) as v
        from jsonb_array_elements(coalesce(v_data->'evaluations', '[]'::jsonb)) ev
        where ev->>'employeeId' = v_w.employee_id
          and ev->>'status' = 'approved'
          and coalesce(ev->>'period', '') ~ '^\d{4}-\d{2}'
        order by ev->>'period' desc
        limit 12
      ) x), '[]'::jsonb),
    'shortages', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', sh->'id',
        'date', sh->'date',
        'shift', sh->'shift',
        'amount', case when coalesce(sh->>'amount', '') ~ '^-?\d+(\.\d+)?$' then abs((sh->>'amount')::numeric) else 0 end,
        'status', coalesce(nullif(sh->>'status', ''), 'Pendiente'),
        'reason', sh->'reason')) order by sh->>'date' desc)
      from jsonb_array_elements(coalesce(v_data->'cashShortages', '[]'::jsonb)) sh
      where sh->>'employeeId' = v_w.employee_id
        and coalesce(sh->>'status', '') <> 'Rechazado'
        and coalesce(sh->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
        and sh->>'date' >= v_since), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.worker_portal_my_month(text) from public, anon;
grant execute on function public.worker_portal_my_month(text) to authenticated;
