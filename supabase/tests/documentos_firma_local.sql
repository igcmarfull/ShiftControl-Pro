-- Prueba de 20261230120000_documentos_firma.sql (documentos para leer y firmar).
--
-- SOLO PARA UNA BASE LOCAL DESECHABLE con todas las migraciones aplicadas.
-- Crea datos ficticios dentro de una transacción que termina en ROLLBACK.
--
-- Uso:
--   psql -d <base_local> -v ON_ERROR_STOP=1 -f supabase/tests/documentos_firma_local.sql

begin;

create temp table ids as select
  '00000000-0000-0000-0000-00000000f001'::uuid as company_a,
  '00000000-0000-0000-0000-00000000f002'::uuid as company_b,
  '00000000-0000-0000-0000-0000000f00a1'::uuid as admin_a,
  '00000000-0000-0000-0000-0000000f00c1'::uuid as chief_a,
  '00000000-0000-0000-0000-0000000f00b1'::uuid as admin_b,
  '00000000-0000-0000-0000-0000000f0101'::uuid as ana,
  '00000000-0000-0000-0000-0000000f0102'::uuid as bea,
  '00000000-0000-0000-0000-0000000f0201'::uuid as zoe,
  '00000000-0000-0000-0000-00000000d0c1'::uuid as doc1,
  '00000000-0000-0000-0000-00000000d0c2'::uuid as doc2;
grant select on ids to authenticated, anon;

insert into auth.users (id, email)
select u, u::text || '@example.invalid' from ids, lateral unnest(array[admin_a, chief_a, admin_b, ana, bea, zoe]) u;
insert into public.companies (id, name) select company_a, 'Empresa Firma A' from ids union all select company_b, 'Empresa Firma B' from ids;
insert into public.company_memberships (company_id, user_id, role, area, active)
select company_a, admin_a, 'ADMIN', null, true from ids union all
select company_a, chief_a, 'CHIEF', 'TIENDA', true from ids union all
select company_b, admin_b, 'ADMIN', null, true from ids;
insert into public.worker_accounts (user_id, company_id, employee_id, email, display_name)
select ana, company_a, 'e1', 'ana@example.invalid', 'Ana Demo' from ids union all
select bea, company_a, 'e2', 'bea@example.invalid', 'Bea Demo' from ids union all
select zoe, company_b, 'e1', 'zoe@example.invalid', 'Zoe Demo' from ids;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end $$;
create function pg_temp.fails(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end $$;

-- 1. El administrador crea documentos y sube su PDF; la jefa y otra empresa no.
do $$
declare i record; v_err text; v_n int;
begin
  select * into i from ids;
  perform pg_temp.as_user(i.admin_a);
  insert into public.sign_documents (id, company_id, title, description, file_path, file_name, file_sha256, created_by)
  values (i.doc1, i.company_a, 'Reglamento interno', 'Léelo completo', i.company_a || '/' || i.doc1 || '.pdf', 'reglamento.pdf', repeat('a', 64), i.admin_a),
         (i.doc2, i.company_a, 'Protocolo Ley Karin', null, i.company_a || '/' || i.doc2 || '.pdf', 'karin.pdf', repeat('b', 64), i.admin_a);
  insert into storage.objects (bucket_id, name) values ('sign-documents', i.company_a || '/' || i.doc1 || '.pdf'), ('sign-documents', i.company_a || '/' || i.doc2 || '.pdf');
  v_err := pg_temp.fails(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'sign-documents', i.company_a || '/../x.pdf'));
  if v_err is null then raise exception 'FAIL: ruta rara aceptada'; end if;
  reset role;

  perform pg_temp.as_user(i.chief_a);
  select count(*) into v_n from public.sign_documents;
  if v_n <> 0 then raise exception 'FAIL: la jefa ve documentos'; end if;
  v_err := pg_temp.fails(format('insert into public.sign_documents (company_id, title, file_path) values (%L, %L, %L)', i.company_a, 'X', i.company_a || '/x.pdf'));
  if v_err is null then raise exception 'FAIL: la jefa crea documentos'; end if;
  v_err := pg_temp.fails(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'sign-documents', i.company_a || '/y.pdf'));
  if v_err is null then raise exception 'FAIL: la jefa sube archivos'; end if;
  reset role;

  perform pg_temp.as_user(i.admin_b);
  select count(*) into v_n from public.sign_documents;
  if v_n <> 0 then raise exception 'FAIL: otra empresa ve documentos'; end if;
  v_err := pg_temp.fails(format('insert into public.sign_documents (company_id, title, file_path) values (%L, %L, %L)', i.company_b, 'X', i.company_a || '/z.pdf'));
  if v_err is null then raise exception 'FAIL: ruta de otra empresa aceptada'; end if;
  reset role;
  raise notice 'PASS administrador crea documentos; jefa y otra empresa no';
end $$;

-- 2. La trabajadora ve los de su empresa, lee el PDF y firma una sola vez.
do $$
declare i record; v jsonb; v2 jsonb; v_n int; v_err text;
begin
  select * into i from ids;
  perform pg_temp.as_user(i.ana);
  v := public.worker_portal_sign_docs();
  if jsonb_array_length(v->'docs') <> 2 then raise exception 'FAIL: esperaba 2 documentos, vino %', v; end if;
  select count(*) into v_n from storage.objects where bucket_id = 'sign-documents';
  if v_n <> 2 then raise exception 'FAIL: la trabajadora no puede leer los PDF (%)', v_n; end if;
  v := public.worker_portal_sign_doc(i.doc1);
  if (v->>'already')::boolean then raise exception 'FAIL: primera firma marcada como repetida'; end if;
  v2 := public.worker_portal_sign_doc(i.doc1);
  if not (v2->>'already')::boolean or v2->>'signed_at' <> v->>'signed_at' then raise exception 'FAIL: segunda firma cambió la fecha'; end if;
  select count(*) into v_n from public.sign_records;
  if v_n <> 0 then raise exception 'FAIL: la trabajadora lee el registro directo'; end if;
  v_err := pg_temp.fails(format('insert into public.sign_records (document_id, company_id, employee_id) values (%L, %L, %L)', i.doc2, i.company_a, 'e1'));
  if v_err is null then raise exception 'FAIL: la trabajadora escribe el registro directo'; end if;
  v_err := pg_temp.fails(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'sign-documents', i.company_a || '/w.pdf'));
  if v_err is null then raise exception 'FAIL: la trabajadora sube archivos'; end if;
  reset role;

  perform pg_temp.as_user(i.zoe);
  v := public.worker_portal_sign_docs();
  if jsonb_array_length(v->'docs') <> 0 then raise exception 'FAIL: otra empresa ve documentos'; end if;
  v_err := pg_temp.fails(format('select public.worker_portal_sign_doc(%L)', i.doc2));
  if v_err is null or v_err not like 'No encontré%' then raise exception 'FAIL: firma de otra empresa: %', v_err; end if;
  select count(*) into v_n from storage.objects where bucket_id = 'sign-documents';
  if v_n <> 0 then raise exception 'FAIL: otra empresa lee los PDF'; end if;
  reset role;
  raise notice 'PASS trabajadora ve, lee y firma una vez; otra empresa no';
end $$;

-- 3. El administrador ve el registro; al archivar, el PDF ya no se lee y no se firma, pero la firma sigue.
do $$
declare i record; v jsonb; v_n int; v_err text;
begin
  select * into i from ids;
  perform pg_temp.as_user(i.admin_a);
  select count(*) into v_n from public.sign_records where employee_id = 'e1' and employee_name = 'Ana Demo' and file_sha256 = repeat('a', 64);
  if v_n <> 1 then raise exception 'FAIL: el administrador no ve la firma'; end if;
  update public.sign_documents set active = false where id = i.doc1;
  if (select archived_at from public.sign_documents where id = i.doc1) is null then raise exception 'FAIL: sin fecha de archivo'; end if;
  v_err := pg_temp.fails(format('update public.sign_documents set file_path = %L where id = %L', i.company_a || '/otro.pdf', i.doc2));
  if v_err is null then raise exception 'FAIL: se cambió el archivo de un documento'; end if;
  v_err := pg_temp.fails(format('delete from public.sign_documents where id = %L', i.doc1));
  select count(*) into v_n from public.sign_documents where id = i.doc1;
  if v_n <> 1 then raise exception 'FAIL: se borró un documento firmado'; end if;
  reset role;

  perform pg_temp.as_user(i.bea);
  v := public.worker_portal_sign_docs();
  if jsonb_array_length(v->'docs') <> 1 or v->'docs'->0->>'title' <> 'Protocolo Ley Karin' then raise exception 'FAIL: Bea ve archivados sin firmar: %', v; end if;
  v_err := pg_temp.fails(format('select public.worker_portal_sign_doc(%L)', i.doc1));
  if v_err is null or v_err not like '%ya no está vigente%' then raise exception 'FAIL: firma de archivado: %', v_err; end if;
  select count(*) into v_n from storage.objects where bucket_id = 'sign-documents';
  if v_n <> 1 then raise exception 'FAIL: Bea lee el PDF archivado (%)', v_n; end if;
  reset role;

  perform pg_temp.as_user(i.ana);
  v := public.worker_portal_sign_docs();
  if jsonb_array_length(v->'docs') <> 2 then raise exception 'FAIL: Ana no ve su firma archivada'; end if;
  if (select count(*) from jsonb_array_elements(v->'docs') d where d->>'signed_at' is not null and d->>'file_path' is null) <> 1 then
    raise exception 'FAIL: el archivado firmado no debería traer ruta: %', v;
  end if;
  reset role;
  raise notice 'PASS registro, archivo y firma conservada';
end $$;

rollback;
