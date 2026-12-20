-- Reversión de 20261226120000_cambio_entre_companeras.sql: vuelve a las
-- funciones del portal anteriores. Las solicitudes ya guardadas conservan sus
-- campos peerStatus/swapDate (la app los ignora sin esta migración).
begin;
drop function if exists public.worker_portal_swap_answer(text, text, boolean);
drop function if exists public.worker_portal_data(text);
drop function if exists public.worker_portal_request(text, jsonb);
alter function public.sc_worker_portal_data_base(text) rename to worker_portal_data;
alter function public.sc_worker_portal_request_base(text, jsonb) rename to worker_portal_request;
revoke all on function public.worker_portal_data(text) from public, anon;
grant execute on function public.worker_portal_data(text) to authenticated;
revoke all on function public.worker_portal_request(text, jsonb) from public, anon;
grant execute on function public.worker_portal_request(text, jsonb) to authenticated;
drop function if exists public.sc_area_of(jsonb);
commit;
