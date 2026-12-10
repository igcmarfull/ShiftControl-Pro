-- Revierte 20261210120000_cash_control.sql. BORRA las importaciones, sobres, custodia, ajustes y cierres de efectivo.
-- Antes de ejecutarlo en producción, respalda las tablas cash_*. Las entradas de inv_audit se conservan.
-- Los registros antiguos de app_state (Depósitos y arqueo) no dependen de esto y no se tocan.
drop function if exists public.cash_day_set(uuid, date, text, text, jsonb);
drop function if exists public.cash_adjustment_decide(uuid, uuid, text, text);
drop function if exists public.cash_adjustment_request(uuid, jsonb);
drop function if exists public.cash_custody_link_void(uuid, uuid, text);
drop function if exists public.cash_custody_link(uuid, uuid, uuid, bigint);
drop function if exists public.cash_custody_move_void(uuid, uuid, text);
drop function if exists public.cash_custody_move(uuid, text, date, bigint, text);
drop function if exists public.cash_envelope_void(uuid, uuid, text);
drop function if exists public.cash_envelope_verify(uuid, uuid, bigint, text);
drop function if exists public.cash_envelope_create(uuid, jsonb);
drop function if exists public.cash_itam_identify(uuid, uuid, text, text);
drop function if exists public.cash_alias_save(uuid, text, text, text, boolean);
drop function if exists public.cash_brinks_attribute(uuid, uuid, text, text, date, text, text);
drop function if exists public.cash_import_void(uuid, uuid, text);
drop function if exists public.cash_import_brinks(uuid, jsonb, jsonb);
drop function if exists public.cash_import_itam(uuid, jsonb, jsonb);
drop function if exists public.cash_valid_date(date);
drop function if exists public.cash_day_check(uuid, date);
drop function if exists public.cash_admin(uuid);
-- Las tablas tienen un trigger que impide borrar filas; drop table no lo activa.
drop table if exists public.cash_days;
drop table if exists public.cash_adjustments;
drop table if exists public.cash_custody_links;
drop table if exists public.cash_custody_moves;
drop table if exists public.cash_envelopes;
drop table if exists public.cash_aliases;
drop table if exists public.cash_brinks_tx;
drop table if exists public.cash_itam_lines;
drop table if exists public.cash_imports;
