-- Revierte 20261211120000_cash_aramco.sql. BORRA los días importados del resumen de estación de Aramco.
-- Antes de ejecutarlo en producción, respalda cash_aramco_days y las filas kind = 'aramco' de cash_imports.
-- Las importaciones de Aramco quedan en cash_imports solo si se respaldan: la restricción original no las admite,
-- así que se borran aquí (el trigger que impide borrar se desactiva solo para eso). Las entradas de inv_audit se conservan.
drop function if exists public.cash_import_aramco(uuid, jsonb, jsonb);
drop table if exists public.cash_aramco_days;
alter table public.cash_imports disable trigger cash_imports_no_delete;
delete from public.cash_imports where kind = 'aramco';
alter table public.cash_imports enable trigger cash_imports_no_delete;
alter table public.cash_imports drop constraint cash_imports_kind_check;
alter table public.cash_imports add constraint cash_imports_kind_check check (kind in ('itam', 'brinks'));
