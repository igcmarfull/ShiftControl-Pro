-- Reversión de 20261225120000_push_avisos.sql: quita los avisos al celular.
-- Los equipos suscritos dejan de recibir avisos (la Edge Function notify ya no
-- encuentra a quién mandar). No toca app_state.
begin;
drop function if exists public.push_devices(uuid);
drop function if exists public.push_unsubscribe(text);
drop function if exists public.push_subscribe(uuid, text, text, text, text);
drop function if exists public.sc_push_can_join(uuid);
drop table if exists public.push_subscriptions;
commit;
