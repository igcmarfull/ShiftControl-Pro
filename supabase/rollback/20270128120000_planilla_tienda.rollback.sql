-- Reversión de 20270128120000_planilla_tienda.sql. Borra las planillas de tienda enviadas desde el portal.
-- Las fotos quedan en el bucket island-cash (se borran con la reversión de la rendición de isla).
drop function if exists public.tienda_planilla_review(uuid, uuid, jsonb, text);
drop function if exists public.worker_tienda_submit(uuid, jsonb);
drop function if exists public.worker_tienda_info();
drop table if exists public.tienda_planillas;
