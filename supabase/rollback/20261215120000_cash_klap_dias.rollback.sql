-- Reversión de 20261215120000_cash_klap_dias.sql. Antes de aplicarla, volver a una versión de la pantalla que no use
-- cash_klap_days. No toca datos.
drop function if exists public.cash_klap_days(uuid, date, date);
