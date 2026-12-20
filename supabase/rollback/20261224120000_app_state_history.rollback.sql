-- Reversión de 20261224120000_app_state_history.sql.
-- Quita el historial: el disparador, las funciones y la tabla de copias
-- (las copias guardadas se pierden). No toca public.app_state.

begin;
drop trigger if exists app_state_keep_version on public.app_state;
drop function if exists public.app_state_restore(uuid, text, bigint);
drop function if exists public.app_state_version(uuid, bigint);
drop function if exists public.app_state_history(uuid, text);
drop function if exists public.sc_user_label(uuid, uuid);
drop function if exists public.sc_app_state_keep_version();
drop function if exists public.sc_prune_app_state_versions(uuid, text);
drop function if exists public.sc_state_deletes(jsonb, jsonb);
drop function if exists public.sc_state_stats(jsonb);
drop table if exists public.app_state_versions;
commit;
