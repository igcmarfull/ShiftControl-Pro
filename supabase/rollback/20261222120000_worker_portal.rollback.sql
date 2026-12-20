-- Reversión de 20261222120000_worker_portal.sql.
-- Quita el portal de la trabajadora. Las solicitudes que ya enviaron quedan en
-- app_state.requests (son solicitudes normales con source = 'portal').
-- Las cuentas de Supabase de las trabajadoras no se borran: quedan sin acceso
-- a nada porque no tienen membresía.

drop function if exists public.worker_account_remove(uuid);
drop function if exists public.worker_account_set_active(uuid, boolean);
drop function if exists public.worker_portal_request(text, jsonb);
drop function if exists public.worker_portal_data(text);
drop function if exists public.worker_portal_me();
drop function if exists public.sc_worker_account();
drop table if exists public.worker_accounts;
