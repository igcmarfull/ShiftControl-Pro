-- Reversión de 20270201120000_vista_socio.sql: quita los links y el resumen del socio.
drop function if exists public.partner_view(text);
drop function if exists public.partner_snapshot_publish(uuid, jsonb);
drop function if exists public.partner_link_revoke(uuid, uuid);
drop function if exists public.partner_link_create(uuid, text);
drop table if exists public.partner_snapshots;
drop table if exists public.partner_links;
