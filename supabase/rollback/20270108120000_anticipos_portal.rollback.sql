-- Reversión de 20270108120000_anticipos_portal.sql: quita las funciones y la tabla de pedidos de anticipo.
-- Los anticipos ya aprobados siguen en app_state (advances); solo se pierde el registro de lo pedido desde el portal.
drop function if exists public.advance_request_decide(uuid, uuid, text, text, text, integer, text);
drop function if exists public.worker_advance_cancel(uuid);
drop function if exists public.worker_advance_request(text, uuid, integer, text);
drop function if exists public.worker_advance_info(text);
drop function if exists public.sc_advance_limit(uuid, text, text);
drop function if exists public.sc_rule_num(text);
drop table if exists public.advance_requests;
