-- Documentos para leer y firmar en el portal (reglamento interno, protocolo
-- de la Ley Karin u otros procedimientos). El administrador sube un PDF; cada
-- trabajadora lo abre en su portal y toca «Leí y acepto». Queda el registro
-- de quién lo aceptó y cuándo, con la hora del servidor y la huella (SHA-256)
-- del archivo que aceptó.
--
-- Cambio aditivo:
--   1. Bucket privado sign-documents (solo PDF, hasta 10 MB). Ruta:
--      <empresa>/<documento>.pdf. Sube y lee el administrador de la empresa;
--      una trabajadora solo lee el PDF de un documento activo de su empresa.
--   2. public.sign_documents: los documentos. El administrador los crea y los
--      archiva (active = false). No se borran: las firmas apuntan a ellos.
--   3. public.sign_records: una fila por documento y trabajadora. Solo la crea
--      worker_portal_sign_doc (security definer). Nadie la cambia ni la borra.
--   4. worker_portal_sign_docs(): mis documentos (activos o ya firmados).
--   5. worker_portal_sign_doc(p_id): acepto un documento.
--
-- No modifica tablas, policies ni funciones existentes. Se puede correr dos veces.
-- Reversión: supabase/rollback/20261230120000_documentos_firma.rollback.sql

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sign-documents', 'sign-documents', false, 10485760, array['application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.sign_documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 160),
  description text check (description is null or length(description) <= 2000),
  file_path text not null check (length(file_path) between 3 and 300),
  file_name text check (file_name is null or length(file_name) <= 200),
  file_sha256 text check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  file_size integer check (file_size is null or file_size between 0 and 10485760),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  archived_at timestamptz,
  unique (file_path)
);
create index if not exists sign_documents_company_idx on public.sign_documents (company_id, created_at desc);

create table if not exists public.sign_records (
  document_id uuid not null references public.sign_documents (id) on delete restrict,
  company_id uuid not null references public.companies (id) on delete cascade,
  employee_id text not null check (length(trim(employee_id)) between 1 and 80),
  employee_name text check (employee_name is null or length(employee_name) <= 200),
  user_id uuid references auth.users (id) on delete set null,
  signed_at timestamptz not null default now(),
  file_sha256 text,
  primary key (document_id, employee_id)
);
create index if not exists sign_records_company_idx on public.sign_records (company_id);

alter table public.sign_documents enable row level security;
alter table public.sign_records enable row level security;
revoke all on table public.sign_documents, public.sign_records from anon, authenticated;
grant select, insert, update on table public.sign_documents to authenticated;
grant select on table public.sign_records to authenticated;

drop policy if exists "sign_documents_select_admin" on public.sign_documents;
create policy "sign_documents_select_admin"
  on public.sign_documents for select to authenticated
using (public.is_company_admin(company_id));

drop policy if exists "sign_documents_insert_admin" on public.sign_documents;
create policy "sign_documents_insert_admin"
  on public.sign_documents for insert to authenticated
with check (public.is_company_admin(company_id) and split_part(file_path, '/', 1) = company_id::text);

drop policy if exists "sign_documents_update_admin" on public.sign_documents;
create policy "sign_documents_update_admin"
  on public.sign_documents for update to authenticated
using (public.is_company_admin(company_id))
with check (public.is_company_admin(company_id) and split_part(file_path, '/', 1) = company_id::text);

drop policy if exists "sign_records_select_admin" on public.sign_records;
create policy "sign_records_select_admin"
  on public.sign_records for select to authenticated
using (public.is_company_admin(company_id));

-- Solo se puede archivar o cambiar título y descripción: el archivo y la
-- empresa de un documento no cambian (las firmas se hicieron sobre ese PDF).
create or replace function public.sc_sign_documents_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.company_id <> old.company_id or new.file_path <> old.file_path
     or new.file_sha256 is distinct from old.file_sha256 or new.created_at <> old.created_at then
    raise exception 'El archivo de un documento no se puede cambiar: sube uno nuevo.' using errcode = '22023';
  end if;
  if new.active = false and old.active = true then
    new.archived_at := now();
  elsif new.active = true then
    new.archived_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists sign_documents_guard on public.sign_documents;
create trigger sign_documents_guard before update on public.sign_documents
for each row execute function public.sc_sign_documents_guard();

-- Archivos: <empresa>/<algo>.pdf. Sube el administrador; lee el administrador
-- o una trabajadora activa de esa empresa si el archivo es de un documento activo.
create or replace function public.sc_sign_file_access(p_name text, p_write boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_name is null or p_name !~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}\.pdf$' then false
    when exists (
      select 1 from public.company_memberships m
      where m.user_id = (select auth.uid()) and m.active = true and m.role = 'ADMIN'
        and m.company_id::text = split_part(p_name, '/', 1)) then true
    when p_write then false
    else exists (
      select 1
      from public.worker_accounts w
      join public.sign_documents d on d.company_id = w.company_id and d.file_path = p_name and d.active = true
      where w.user_id = (select auth.uid()) and w.active = true
        and w.company_id::text = split_part(p_name, '/', 1)
        and not exists (select 1 from public.company_memberships m where m.user_id = w.user_id))
  end;
$$;
revoke all on function public.sc_sign_file_access(text, boolean) from public, anon;
grant execute on function public.sc_sign_file_access(text, boolean) to authenticated;

drop policy if exists "sign_documents_files_select" on storage.objects;
create policy "sign_documents_files_select"
  on storage.objects for select to authenticated
using (bucket_id = 'sign-documents' and public.sc_sign_file_access(name, false));

drop policy if exists "sign_documents_files_insert" on storage.objects;
create policy "sign_documents_files_insert"
  on storage.objects for insert to authenticated
with check (bucket_id = 'sign-documents' and public.sc_sign_file_access(name, true));

-- Mis documentos: los activos de mi empresa y los que ya firmé (aunque se archiven).
create or replace function public.worker_portal_sign_docs()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  return jsonb_build_object('docs', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'title', d.title, 'description', d.description,
      'file_path', case when d.active then d.file_path end, 'file_name', d.file_name,
      'created_at', d.created_at, 'active', d.active, 'signed_at', r.signed_at)
      order by (r.signed_at is not null), d.created_at desc)
    from public.sign_documents d
    left join public.sign_records r on r.document_id = d.id and r.employee_id = v_w.employee_id
    where d.company_id = v_w.company_id and (d.active or r.signed_at is not null)), '[]'::jsonb));
end;
$$;
revoke all on function public.worker_portal_sign_docs() from public, anon;
grant execute on function public.worker_portal_sign_docs() to authenticated;

-- Acepto un documento activo de mi empresa. Si ya lo había aceptado, devuelve la fecha de entonces.
create or replace function public.worker_portal_sign_doc(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.worker_accounts;
  v_doc public.sign_documents;
  v_at timestamptz;
begin
  v_w := public.sc_worker_account();
  if v_w.user_id is null then
    raise exception 'Sin acceso al portal.' using errcode = '42501';
  end if;
  select d.* into v_doc from public.sign_documents d where d.id = p_id and d.company_id = v_w.company_id;
  if v_doc.id is null then
    raise exception 'No encontré ese documento.' using errcode = 'P0002';
  end if;
  select r.signed_at into v_at from public.sign_records r where r.document_id = p_id and r.employee_id = v_w.employee_id;
  if v_at is not null then
    return jsonb_build_object('signed_at', v_at, 'already', true);
  end if;
  if not v_doc.active then
    raise exception 'Este documento ya no está vigente.' using errcode = '22023';
  end if;
  insert into public.sign_records (document_id, company_id, employee_id, employee_name, user_id, file_sha256)
  values (p_id, v_w.company_id, v_w.employee_id,
          coalesce(v_w.display_name, (select p.display_name from public.profiles p where p.id = v_w.user_id), v_w.email),
          v_w.user_id, v_doc.file_sha256)
  returning signed_at into v_at;
  return jsonb_build_object('signed_at', v_at, 'already', false);
end;
$$;
revoke all on function public.worker_portal_sign_doc(uuid) from public, anon;
grant execute on function public.worker_portal_sign_doc(uuid) to authenticated;
