-- Reversión de 20261230120000_documentos_firma.sql: quita «Documentos para leer y firmar».
-- OJO: borra el registro de firmas. Antes de correrla, descarga el registro
-- desde la app (Documentos para firmar → Registro) si lo necesitas como prueba.
-- Los PDF quedan en el bucket sign-documents: bórralos desde Storage si ya no sirven.
begin;
drop policy if exists "sign_documents_files_select" on storage.objects;
drop policy if exists "sign_documents_files_insert" on storage.objects;
drop function if exists public.worker_portal_sign_doc(uuid);
drop function if exists public.worker_portal_sign_docs();
drop table if exists public.sign_records;
drop table if exists public.sign_documents;
drop function if exists public.sc_sign_file_access(text, boolean);
drop function if exists public.sc_sign_documents_guard();
commit;
