-- Reversión de 20270101120000_rondas_reposicion.sql: quita las rondas con QR y la reposición antes del peak.
-- OJO: borra los puntos, los escaneos, la configuración de reposición y sus marcas. El stock de Inventarios
-- no cambia (la reposición nunca lo tocó). Los carteles impresos dejan de servir.
begin;
drop function if exists public.worker_portal_restock_mark(uuid, boolean);
drop function if exists public.worker_portal_restock();
drop function if exists public.inv_restock_config_save(uuid, jsonb);
drop function if exists public.inv_restock_mark(uuid, uuid, boolean);
drop function if exists public.inv_restock_today(uuid);
drop function if exists public.sc_restock_set(uuid, uuid, boolean, text, text, uuid, text);
drop function if exists public.sc_restock_list(uuid, date);
drop function if exists public.sc_restock_today();
drop table if exists public.inv_restock_marks;
drop table if exists public.inv_restock_items;
drop table if exists public.inv_restock_config;
drop function if exists public.sc_restock_can_read(uuid);
drop function if exists public.worker_portal_round_scan(uuid, text, text, text);
drop function if exists public.worker_portal_round_point(text);
drop function if exists public.round_scan_submit(uuid, uuid, text, text, text);
drop function if exists public.round_point_by_code(uuid, text);
drop function if exists public.sc_round_scan_save(uuid, uuid, text, text, text, text, text, uuid, text);
drop function if exists public.sc_round_point_info(uuid, text);
drop function if exists public.round_point_new_code(uuid, uuid);
drop function if exists public.round_point_save(uuid, jsonb);
drop table if exists public.round_scans;
drop table if exists public.round_points;
drop function if exists public.sc_rounds_can_read(uuid);
commit;
