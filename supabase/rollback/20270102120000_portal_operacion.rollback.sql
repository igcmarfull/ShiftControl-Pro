-- Reversión de 20270102120000_portal_operacion.sql: quita los avisos del portal, sus confirmaciones y los registros
-- enviados desde el celular. OJO: borra quién leyó cada comunicado y quién confirmó cada entrega o préstamo.
-- Lo que la administración ya pasó a sus pantallas (derrames, vencimientos, firmas copiadas) queda en la app.
begin;
drop function if exists public.worker_portal_report(uuid, text, jsonb);
drop function if exists public.worker_portal_ack(uuid);
drop function if exists public.worker_portal_items();
drop function if exists public.portal_report_handle(uuid, uuid[]);
drop function if exists public.portal_item_save(uuid, jsonb);
drop function if exists public.sc_employee_area(uuid, text);
drop table if exists public.portal_reports;
drop table if exists public.portal_acks;
drop table if exists public.portal_items;
commit;
