-- Reversión de 20261231120000_conteo_rapido.sql: quita el conteo rápido por turno.
-- OJO: borra los conteos guardados. El stock de Inventarios no cambia (el conteo
-- rápido nunca lo tocó).
begin;
drop function if exists public.worker_portal_quick_count_submit(uuid, jsonb);
drop function if exists public.worker_portal_quick_count();
drop function if exists public.inv_quick_count_config_save(uuid, jsonb);
drop function if exists public.inv_quick_count_submit(uuid, uuid, jsonb);
drop function if exists public.inv_quick_count_today(uuid);
drop function if exists public.sc_quick_count_save(uuid, uuid, jsonb, text, text, uuid, text);
drop function if exists public.sc_quick_count_pick(uuid);
drop function if exists public.sc_quick_count_slot(timestamptz);
drop table if exists public.inv_quick_counts;
drop table if exists public.inv_quick_count_config;
drop function if exists public.sc_quick_count_can_read(uuid);
commit;
