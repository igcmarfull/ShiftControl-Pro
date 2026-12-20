-- Edición en vivo: canal privado de Supabase Realtime por empresa ("sc-live:<company_id>").
-- Por ese canal se avisa quién está conectado (presencia) y "guardé cambios" (broadcast), para que
-- los demás traigan el estado al tiro en vez de esperar la consulta cada 15 segundos.
-- No viajan datos de la empresa por el canal: solo nombre, vista abierta y la hora del guardado.
--
-- Solo entran administradores y jefas activos de esa empresa (no el portal de trabajadoras).
-- Si esta migración no está aplicada, la app sigue igual que antes (consulta cada 15 s).
-- Rollback: supabase/rollback/20261227120000_edicion_en_vivo.rollback.sql

create or replace function public.sc_live_can_join(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_company uuid;
begin
  if p_topic is null or p_topic !~ '^sc-live:[0-9a-fA-F-]{36}$' then
    return false;
  end if;
  v_company := split_part(p_topic, ':', 2)::uuid;
  return exists (
    select 1 from public.company_memberships m
    where m.company_id = v_company
      and m.user_id = (select auth.uid())
      and m.active = true
      and upper(coalesce(m.role, '')) in ('ADMIN', 'CHIEF', 'CHIEF_TIENDA')
  );
end;
$$;
revoke all on function public.sc_live_can_join(text) from public, anon;
grant execute on function public.sc_live_can_join(text) to authenticated;

drop policy if exists sc_live_receive on realtime.messages;
create policy sc_live_receive on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and realtime.messages.topic = (select realtime.topic())
    and (select public.sc_live_can_join(realtime.topic()))
  );

drop policy if exists sc_live_send on realtime.messages;
create policy sc_live_send on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and realtime.messages.topic = (select realtime.topic())
    and (select public.sc_live_can_join(realtime.topic()))
  );
