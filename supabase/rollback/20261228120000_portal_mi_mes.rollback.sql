-- Reversión de 20261228120000_portal_mi_mes.sql: quita la función de la pestaña «Mi mes».
-- El portal sigue funcionando; la pestaña dice que todavía no está disponible.
drop function if exists public.worker_portal_my_month(text);
