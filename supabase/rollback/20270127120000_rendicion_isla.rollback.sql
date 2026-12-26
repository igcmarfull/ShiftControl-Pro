-- Reversión de 20270127120000_rendicion_isla.sql: quita las funciones, las policies, la tabla de rendiciones de isla
-- y el bucket. Las fotos del bucket island-cash hay que borrarlas antes desde Storage (Supabase no borra un bucket con archivos).
-- Lo que se pasó a Faltantes de caja o a Incidencias sigue en la app.
drop function if exists public.island_rendicion_review(uuid, uuid, jsonb, text);
drop function if exists public.worker_island_submit(uuid, jsonb);
drop function if exists public.worker_island_info();
drop policy if exists "island_cash_select" on storage.objects;
drop policy if exists "island_cash_insert" on storage.objects;
drop function if exists public.sc_island_photo_ok(text, boolean);
drop table if exists public.island_rendiciones;
delete from storage.buckets where id = 'island-cash';
