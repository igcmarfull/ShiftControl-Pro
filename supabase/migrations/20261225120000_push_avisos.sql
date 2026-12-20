-- Avisos al celular (notificaciones push).
--
-- Cada equipo (celular o computador) que activa los avisos guarda aquí su
-- suscripción push: la dirección del servicio push del navegador y sus dos
-- claves públicas. No es un secreto de la persona: sirve solo para que la
-- Edge Function notify le mande avisos cifrados a ese equipo.
--
-- Quién se suscribe:
-- - administrador y jefas (membresía activa de la empresa);
-- - trabajadoras con cuenta del portal activa (worker_accounts).
-- La tabla no se lee ni se escribe directo desde la app: todo pasa por
-- push_subscribe, push_unsubscribe y push_devices. La Edge Function notify
-- (service_role) lee la tabla para enviar y borra los equipos que el servicio
-- push da por perdidos.
--
-- Qué avisos se mandan y el horario silencioso se configuran en
-- app_state.data.settings.push (vista «Avisos al celular»).
--
-- No modifica tablas, policies ni funciones existentes.
-- Reversión: supabase/rollback/20261225120000_push_avisos.rollback.sql

begin;

create table public.push_subscriptions (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,32}$'),
  user_agent text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fail_count integer not null default 0
);
create index push_subscriptions_company_user_idx on public.push_subscriptions (company_id, user_id);

alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from public, anon, authenticated;

-- ¿Quien llama pertenece a la empresa (membresía activa o cuenta del portal activa)?
create or replace function public.sc_push_can_join(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.company_memberships m
    where m.company_id = p_company_id and m.user_id = (select auth.uid()) and m.active = true
  ) or exists (
    select 1 from public.worker_accounts w
    join public.companies c on c.id = w.company_id and c.active = true
    where w.company_id = p_company_id and w.user_id = (select auth.uid()) and w.active = true
  );
$$;
revoke all on function public.sc_push_can_join(uuid) from public, anon, authenticated;

-- Guarda (o actualiza) la suscripción de este equipo a nombre de quien llama.
create or replace function public.push_subscribe(
  p_company_id uuid, p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
begin
  if v_uid is null or not public.sc_push_can_join(p_company_id) then
    raise exception 'Sin acceso a esta empresa.' using errcode = '42501';
  end if;
  if coalesce(p_endpoint, '') !~ '^https://' or length(p_endpoint) > 1000 then
    raise exception 'Suscripción no válida.' using errcode = '22023';
  end if;
  if coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{16,32}$' then
    raise exception 'Suscripción no válida.' using errcode = '22023';
  end if;
  -- Un equipo que cambia de cuenta queda a nombre de la nueva.
  insert into public.push_subscriptions (company_id, user_id, endpoint, p256dh, auth, user_agent)
  values (p_company_id, v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 200))
  on conflict (endpoint) do update
    set company_id = excluded.company_id, user_id = excluded.user_id, p256dh = excluded.p256dh,
        auth = excluded.auth, user_agent = excluded.user_agent, fail_count = 0;
  -- Máximo 10 equipos por persona: se quitan los más antiguos.
  delete from public.push_subscriptions s
  where s.user_id = v_uid and s.company_id = p_company_id
    and s.id not in (select id from public.push_subscriptions
                     where user_id = v_uid and company_id = p_company_id
                     order by created_at desc, id desc limit 10);
  select count(*) into v_count from public.push_subscriptions where user_id = v_uid and company_id = p_company_id;
  return jsonb_build_object('ok', true, 'devices', v_count);
end;
$$;
revoke all on function public.push_subscribe(uuid, text, text, text, text) from public, anon;
grant execute on function public.push_subscribe(uuid, text, text, text, text) to authenticated;

-- Quita la suscripción de este equipo (solo si es de quien llama).
create or replace function public.push_unsubscribe(p_endpoint text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.push_subscriptions
    where endpoint = p_endpoint and user_id = (select auth.uid())
    returning 1
  )
  select exists (select 1 from gone);
$$;
revoke all on function public.push_unsubscribe(text) from public, anon;
grant execute on function public.push_unsubscribe(text) to authenticated;

-- Para el administrador: quién tiene avisos activos y en cuántos equipos.
create or replace function public.push_devices(p_company_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'Solo el administrador ve los equipos con avisos.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'userId', x.user_id,
      'label', x.label,
      'kind', x.kind,
      'devices', x.devices,
      'lastOk', x.last_ok,
      'failing', x.failing
    ) order by x.kind, x.label)
    from (
      select s.user_id,
        coalesce(
          (select w.display_name from public.worker_accounts w where w.user_id = s.user_id),
          (select p.display_name from public.profiles p where p.id = s.user_id),
          'Cuenta sin nombre') as label,
        case
          when exists (select 1 from public.company_memberships m where m.user_id = s.user_id and m.company_id = p_company_id and m.role = 'ADMIN') then 'Administración'
          when exists (select 1 from public.company_memberships m where m.user_id = s.user_id and m.company_id = p_company_id) then 'Jefatura'
          else 'Portal'
        end as kind,
        count(*) as devices,
        max(s.last_ok_at) as last_ok,
        count(*) filter (where s.fail_count > 0) as failing
      from public.push_subscriptions s
      where s.company_id = p_company_id
      group by s.user_id
    ) x
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.push_devices(uuid) from public, anon;
grant execute on function public.push_devices(uuid) to authenticated;

commit;
