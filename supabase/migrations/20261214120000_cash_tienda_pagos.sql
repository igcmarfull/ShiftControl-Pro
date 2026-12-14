-- Control de efectivo: depósitos de tienda en el banco, liquidaciones Klap de tienda, detalle del resumen de Aramco
-- y explicación del Pago iTam.
--
--   1. cash_aramco_days guarda también lo que trae el resumen con detalle por medio de pago: venta total, venta en
--      efectivo de la estación (antes de propina / vuelto y diferencia consignada), diferencia consignada y, por medio
--      (efectivo, app-aramco, klap, transbank…), venta, pago, CTG, propina / vuelto y deuda. Sirve para cruzar con
--      los reportes de conciliación de iTam. cash_import_aramco los recibe (opcionales: el resumen simple no los trae).
--   2. cash_bank_deposits y cash_bank_links: depósito por caja en el banco de la estación (tienda), con la foto o PDF
--      del comprobante en el bucket privado shiftcontrol-cash-receipts, y qué parte de cada sobre lleva. Un sobre no
--      puede ir por más de lo que tiene, sumando lo que ya fue a Brink's (cash_custody_link también lo revisa ahora).
--   3. cash_klap_tx: transacciones de la liquidación Klap de la tienda (abonada a la cuenta de la estación); cada
--      archivo guarda las suyas y la pantalla usa, por código MC, la del archivo vigente más reciente. No se guardan
--      RUT, cuenta bancaria, correo, número de tarjeta ni código de autorización. cash_imports acepta kind = 'klap'.
--   4. cash_pago_itam_items: qué explica cada Pago iTam (faltante de una trabajadora en la conciliación, sobres que
--      seguían en custodia, diferencia de Aramco u otra causa con nota). Lo que no se explica queda «sin explicar».
--      Nunca se carga a una persona sin que gerencia lo elija.
--
-- Todo es solo del administrador (RLS de lectura; escritura con estas funciones, con registro en inv_audit). Nada se
-- borra: las correcciones son anulaciones con motivo.
-- Reversión: supabase/rollback/20261214120000_cash_tienda_pagos.rollback.sql

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Detalle del resumen de Aramco
-- ---------------------------------------------------------------------------------------------------------------
alter table public.cash_aramco_days add column venta_total bigint;
alter table public.cash_aramco_days add column venta_efectivo_pos bigint;
alter table public.cash_aramco_days add column diferencia_consignada bigint;
alter table public.cash_aramco_days add column medios jsonb;
alter table public.cash_aramco_days add constraint cash_aramco_days_medios_chk
  check (medios is null or (jsonb_typeof(medios) = 'object' and length(medios::text) <= 4000));

create or replace function public.cash_import_aramco(p_company_id uuid, p_meta jsonb, p_days jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  e jsonb;
  v_hash text := lower(p_meta->>'file_hash');
  v_imp uuid;
  v_day date;
  v_from date;
  v_to date;
  v_n integer := 0;
  v_dep bigint := 0;
  v record;
  v_medios jsonb;
begin
  select * into a from public.cash_admin(p_company_id);
  select i.id into v_imp from public.cash_imports i
   where i.company_id = p_company_id and i.kind = 'aramco' and i.file_hash = v_hash and i.voided_at is null;
  if found then
    return jsonb_build_object('duplicate', true, 'import_id', v_imp);
  end if;
  if jsonb_typeof(p_days) is distinct from 'array' or jsonb_array_length(p_days) = 0 then
    perform public.inv_fail('days_required', 'El resumen no trae días.');
  end if;
  if jsonb_array_length(p_days) > 400 then
    perform public.inv_fail('too_many_days', 'El resumen trae demasiados días.');
  end if;

  begin
    insert into public.cash_imports (company_id, kind, file_name, file_hash, created_by, created_by_name)
    values (p_company_id, 'aramco', left(coalesce(nullif(p_meta->>'file_name', ''), 'resumen.xlsx'), 200), v_hash,
            a.user_id, a.user_name)
    returning id into v_imp;
  exception when check_violation then
    perform public.inv_fail('invalid_file', 'Falta la huella del archivo.');
  end;

  for e in select * from jsonb_array_elements(p_days) loop
    begin
      v_day := (e->>'day')::date;
    exception when others then
      perform public.inv_fail('invalid_date', 'Hay un día del resumen que no es una fecha válida.');
    end;
    if not public.cash_valid_date(v_day) then
      perform public.inv_fail('invalid_date', format('El día %s del resumen no es válido.', e->>'day'));
    end if;
    begin
      select coalesce((e->>'venta_consignada')::bigint, 0) as vc, coalesce((e->>'venta_electronica')::bigint, 0) as ve,
             coalesce((e->>'propina_vuelto')::bigint, 0) as pv, coalesce((e->>'venta_efectivo')::bigint, 0) as vf,
             coalesce((e->>'efectivo_depositado')::bigint, 0) as ed, coalesce((e->>'ingresos_manuales')::bigint, 0) as im,
             coalesce((e->>'pago_itam')::bigint, 0) as pi, coalesce((e->>'deuda_efectivo')::bigint, 0) as de,
             (e->>'venta_total')::bigint as vt, (e->>'venta_efectivo_pos')::bigint as vp, (e->>'diferencia_consignada')::bigint as dc
        into v;
    exception when others then
      perform public.inv_fail('invalid_line', format('El día %s trae un monto que no se puede leer.', to_char(v_day, 'DD-MM-YYYY')));
    end;
    if greatest(abs(v.vc), abs(v.ve), abs(v.pv), abs(v.vf), abs(v.ed), abs(v.im), abs(v.pi), abs(v.de),
                abs(coalesce(v.vt, 0)), abs(coalesce(v.vp, 0)), abs(coalesce(v.dc, 0))) > 10000000000 then
      perform public.inv_fail('invalid_line', format('El día %s trae un monto fuera de rango.', to_char(v_day, 'DD-MM-YYYY')));
    end if;
    v_medios := case when jsonb_typeof(e->'medios') = 'object' then e->'medios' end;
    begin
      insert into public.cash_aramco_days (company_id, import_id, day, local, venta_consignada, venta_electronica, propina_vuelto,
                                           venta_efectivo, efectivo_depositado, ingresos_manuales, pago_itam, deuda_efectivo,
                                           venta_total, venta_efectivo_pos, diferencia_consignada, medios)
      values (p_company_id, v_imp, v_day, left(nullif(trim(e->>'local'), ''), 120), v.vc, v.ve, v.pv, v.vf, v.ed, v.im, v.pi, v.de,
              v.vt, v.vp, v.dc, v_medios);
    exception
      when unique_violation then
        perform public.inv_fail('duplicate_day', format('El día %s aparece dos veces en el resumen.', to_char(v_day, 'DD-MM-YYYY')));
      when check_violation then
        perform public.inv_fail('invalid_line', format('El detalle por medio de pago del día %s no se puede guardar.', to_char(v_day, 'DD-MM-YYYY')));
    end;
    v_n := v_n + 1;
    v_dep := v_dep + v.ed;
    v_from := least(v_from, v_day);
    v_to := greatest(v_to, v_day);
  end loop;
  update public.cash_imports set rows_count = v_n, total = v_dep, period_from = v_from, period_to = v_to where id = v_imp;
  perform public.inv_log(p_company_id, 'cash.import.aramco', 'cash_import', v_imp,
    jsonb_build_object('from', v_from, 'to', v_to, 'days', v_n, 'deposited', v_dep, 'file', p_meta->>'file_name'));
  return jsonb_build_object('duplicate', false, 'import_id', v_imp, 'days', v_n, 'from', v_from, 'to', v_to);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2 y 3. Tablas nuevas
-- ---------------------------------------------------------------------------------------------------------------
alter table public.cash_imports drop constraint cash_imports_kind_check;
alter table public.cash_imports add constraint cash_imports_kind_check check (kind in ('itam', 'brinks', 'aramco', 'klap'));

create table public.cash_bank_deposits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  deposited_on date not null,
  amount bigint not null check (amount > 0 and amount <= 100000000),
  bank text check (bank is null or length(bank) <= 60),
  reference text check (reference is null or length(reference) <= 60),
  photo_path text check (photo_path is null or (length(photo_path) <= 300 and photo_path like company_id::text || '/%')),
  note text check (note is null or length(note) <= 500),
  created_by uuid not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text
);
create index cash_bank_deposits_day_idx on public.cash_bank_deposits (company_id, deposited_on);

create table public.cash_bank_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  deposit_id uuid not null references public.cash_bank_deposits (id),
  envelope_id uuid not null references public.cash_envelopes (id),
  amount bigint not null check (amount > 0),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  unique (deposit_id, envelope_id)
);
create index cash_bank_links_env_idx on public.cash_bank_links (envelope_id);

create table public.cash_klap_tx (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  import_id uuid not null references public.cash_imports (id),
  code text not null check (length(code) between 1 and 40),
  terminal text check (terminal is null or length(terminal) <= 30),
  branch_code text check (branch_code is null or length(branch_code) <= 30),
  sale_date date not null,
  liquidation_date date,
  liquidation_number text check (liquidation_number is null or length(liquidation_number) <= 40),
  payment_date date,
  tx_type text check (tx_type is null or length(tx_type) <= 40),
  installments integer not null default 0,
  sale bigint not null check (abs(sale) <= 100000000),
  tip bigint not null default 0,
  total bigint not null,
  commission bigint not null default 0,
  paid bigint not null,
  brand text check (brand is null or length(brand) <= 40),
  issuer text check (issuer is null or length(issuer) <= 60),
  unique (import_id, code)
);
create index cash_klap_tx_day_idx on public.cash_klap_tx (company_id, sale_date);
create index cash_klap_tx_code_idx on public.cash_klap_tx (company_id, code);

create table public.cash_pago_itam_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  aramco_day date not null,
  kind text not null check (kind in ('faltante', 'custodia', 'aramco', 'otro')),
  employee_id text check (employee_id is null or length(employee_id) between 1 and 100),
  operational_date date,
  amount bigint not null check (amount > 0 and amount <= 100000000),
  note text check (note is null or length(note) <= 500),
  created_by uuid not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  check (kind <> 'faltante' or employee_id is not null)
);
create index cash_pago_itam_items_day_idx on public.cash_pago_itam_items (company_id, aramco_day);

do $$
declare t text;
begin
  foreach t in array array['cash_bank_deposits', 'cash_bank_links', 'cash_klap_tx', 'cash_pago_itam_items'] loop
    execute format('create trigger %I before delete on public.%I for each row execute function public.inv_block_change()', t || '_no_delete', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function public.inv_block_change()', t || '_no_truncate', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select on table public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_company_admin(company_id))', t || '_select', t);
  end loop;
end $$;

-- Comprobantes: bucket privado, carpeta <empresa>/<archivo>. Solo el administrador de la empresa los ve y los sube.
-- No se reemplazan ni se borran.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shiftcontrol-cash-receipts', 'shiftcontrol-cash-receipts', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create function public.cash_can_use_receipt_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case when f[1] ~* '^[0-9a-f-]{36}$' and array_length(f, 1) >= 1 then public.is_company_admin(f[1]::uuid) else false end
    from (select storage.foldername(p_name) as f) x
  ), false);
$$;
revoke all on function public.cash_can_use_receipt_path(text) from public, anon;
grant execute on function public.cash_can_use_receipt_path(text) to authenticated;

create policy "shiftcontrol_cash_receipts_select"
on storage.objects for select to authenticated
using (bucket_id = 'shiftcontrol-cash-receipts' and public.cash_can_use_receipt_path(name));
create policy "shiftcontrol_cash_receipts_insert"
on storage.objects for insert to authenticated
with check (bucket_id = 'shiftcontrol-cash-receipts' and public.cash_can_use_receipt_path(name));

-- ---------------------------------------------------------------------------------------------------------------
-- Lo que queda de un sobre: contado (o declarado) − lo enlazado a Brink's − lo enlazado a depósitos en el banco.
-- ---------------------------------------------------------------------------------------------------------------
create function public.cash_envelope_used(p_envelope_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select sum(l.amount) from public.cash_custody_links l where l.envelope_id = p_envelope_id and l.voided_at is null), 0)
       + coalesce((select sum(b.amount) from public.cash_bank_links b where b.envelope_id = p_envelope_id and b.voided_at is null), 0);
$$;
revoke all on function public.cash_envelope_used(uuid) from public, anon, authenticated;

create or replace function public.cash_custody_link(p_company_id uuid, p_tx uuid, p_envelope_id uuid, p_amount bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  t public.cash_brinks_tx;
  s public.cash_envelopes;
  v_id uuid;
  v_tx_used bigint;
  v_env_used bigint;
begin
  select * into a from public.cash_admin(p_company_id);
  select * into t from public.cash_brinks_tx x where x.id = p_tx and x.company_id = p_company_id and x.voided_at is null for update;
  if not found then perform public.inv_fail('not_found', 'El depósito no existe o está anulado.'); end if;
  if t.kind <> 'custodia' then perform public.inv_fail('not_custody', 'Solo un depósito marcado como transferencia de custodia lleva sobres.'); end if;
  select * into s from public.cash_envelopes x where x.id = p_envelope_id and x.company_id = p_company_id for update;
  if not found or s.status = 'anulado' then perform public.inv_fail('not_found', 'El sobre no existe o está anulado.'); end if;
  if p_amount is null or p_amount <= 0 then perform public.inv_fail('invalid_amount', 'El monto debe ser mayor que cero.'); end if;
  perform public.cash_day_check(p_company_id, t.operational_date);
  select coalesce(sum(l.amount), 0) into v_tx_used from public.cash_custody_links l where l.brinks_tx = p_tx and l.voided_at is null;
  v_env_used := public.cash_envelope_used(p_envelope_id);
  if v_tx_used + p_amount > t.amount then
    perform public.inv_fail('over_tx', format('A esta transferencia le quedan %s por asignar.', t.amount - v_tx_used));
  end if;
  if v_env_used + p_amount > coalesce(s.counted, s.declared) then
    perform public.inv_fail('over_envelope', format('A este sobre le quedan %s en custodia.', coalesce(s.counted, s.declared) - v_env_used));
  end if;
  insert into public.cash_custody_links (company_id, brinks_tx, envelope_id, amount, created_by, created_by_name)
  values (p_company_id, p_tx, p_envelope_id, p_amount, a.user_id, a.user_name)
  returning id into v_id;
  perform public.inv_log(p_company_id, 'cash.custody.link', 'cash_custody_link', v_id,
    jsonb_build_object('tx', t.tx_id, 'folio', s.folio, 'amount', p_amount));
  return jsonb_build_object('id', v_id, 'tx_remaining', t.amount - v_tx_used - p_amount,
                            'envelope_remaining', coalesce(s.counted, s.declared) - v_env_used - p_amount);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Depósitos en el banco (tienda)
-- ---------------------------------------------------------------------------------------------------------------
-- p_dep: {deposited_on, amount, bank, reference, photo_path, note, links: [{envelope_id, amount}]}
-- El monto del depósito puede no calzar con sus sobres: la pantalla muestra la diferencia.
create function public.cash_bank_deposit_create(p_company_id uuid, p_dep jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  e jsonb;
  s public.cash_envelopes;
  v_id uuid;
  v_day date;
  v_amount bigint;
  v_link bigint;
  v_used bigint;
  v_sum bigint := 0;
  v_n integer := 0;
  v_path text := nullif(trim(coalesce(p_dep->>'photo_path', '')), '');
begin
  select * into a from public.cash_admin(p_company_id);
  begin
    v_day := (p_dep->>'deposited_on')::date;
    v_amount := (p_dep->>'amount')::bigint;
  exception when others then
    perform public.inv_fail('invalid_deposit', 'La fecha o el monto del depósito no se pueden leer.');
  end;
  if not public.cash_valid_date(v_day) then perform public.inv_fail('invalid_date', 'La fecha del depósito no es válida.'); end if;
  if v_amount is null or v_amount <= 0 or v_amount > 100000000 then perform public.inv_fail('invalid_amount', 'El monto del depósito no es válido.'); end if;
  if v_path is not null and v_path not like p_company_id::text || '/%' then
    perform public.inv_fail('invalid_receipt', 'El comprobante no pertenece a esta empresa.');
  end if;
  if jsonb_typeof(coalesce(p_dep->'links', '[]'::jsonb)) <> 'array' then perform public.inv_fail('invalid_links', 'Los sobres del depósito no se pueden leer.'); end if;
  if jsonb_array_length(coalesce(p_dep->'links', '[]'::jsonb)) > 200 then perform public.inv_fail('invalid_links', 'Demasiados sobres en un depósito.'); end if;
  perform public.cash_day_check(p_company_id, v_day);

  insert into public.cash_bank_deposits (company_id, deposited_on, amount, bank, reference, photo_path, note, created_by, created_by_name)
  values (p_company_id, v_day, v_amount, left(nullif(trim(p_dep->>'bank'), ''), 60), left(nullif(trim(p_dep->>'reference'), ''), 60),
          v_path, left(nullif(trim(p_dep->>'note'), ''), 500), a.user_id, a.user_name)
  returning id into v_id;

  for e in select * from jsonb_array_elements(coalesce(p_dep->'links', '[]'::jsonb)) loop
    begin
      v_link := (e->>'amount')::bigint;
      select * into s from public.cash_envelopes x where x.id = (e->>'envelope_id')::uuid and x.company_id = p_company_id for update;
    exception when others then
      perform public.inv_fail('invalid_links', 'Hay un sobre del depósito que no se puede leer.');
    end;
    if s.id is null or s.status = 'anulado' then perform public.inv_fail('not_found', 'Un sobre del depósito no existe o está anulado.'); end if;
    if v_link is null or v_link <= 0 then perform public.inv_fail('invalid_amount', format('El monto del sobre %s debe ser mayor que cero.', s.folio)); end if;
    -- La plata de un sobre no se puede depositar antes de la jornada en que se vendió. Se compara con la jornada y no
    -- con la fecha en que se registró el sobre, para poder anotar depósitos atrasados.
    if s.operational_date > v_day then
      perform public.inv_fail('envelope_later', format('El sobre %s es de una jornada posterior a la fecha del depósito.', s.folio));
    end if;
    v_used := public.cash_envelope_used(s.id);
    if v_used + v_link > coalesce(s.counted, s.declared) then
      perform public.inv_fail('over_envelope', format('Al sobre %s le quedan %s por depositar.', s.folio, coalesce(s.counted, s.declared) - v_used));
    end if;
    begin
      insert into public.cash_bank_links (company_id, deposit_id, envelope_id, amount) values (p_company_id, v_id, s.id, v_link);
    exception when unique_violation then
      perform public.inv_fail('duplicate_link', format('El sobre %s viene dos veces.', s.folio));
    end;
    v_sum := v_sum + v_link;
    v_n := v_n + 1;
    s := null;
  end loop;

  perform public.inv_log(p_company_id, 'cash.bank.deposit', 'cash_bank_deposit', v_id,
    jsonb_build_object('date', v_day, 'amount', v_amount, 'envelopes', v_n, 'envelopes_amount', v_sum, 'reference', p_dep->>'reference'));
  return jsonb_build_object('id', v_id, 'envelopes', v_n, 'envelopes_amount', v_sum, 'difference', v_amount - v_sum);
end;
$$;

create function public.cash_bank_deposit_void(p_company_id uuid, p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  d public.cash_bank_deposits;
begin
  select * into a from public.cash_admin(p_company_id);
  if length(trim(coalesce(p_reason, ''))) < 5 then perform public.inv_fail('reason_required', 'Escribe el motivo de la anulación.'); end if;
  select * into d from public.cash_bank_deposits x where x.id = p_id and x.company_id = p_company_id for update;
  if not found or d.voided_at is not null then perform public.inv_fail('not_found', 'El depósito no existe o ya está anulado.'); end if;
  perform public.cash_day_check(p_company_id, d.deposited_on);
  update public.cash_bank_links set voided_at = now() where deposit_id = p_id and voided_at is null;
  update public.cash_bank_deposits set voided_at = now(), voided_by = a.user_id, void_reason = trim(p_reason) where id = p_id;
  perform public.inv_log(p_company_id, 'cash.bank.deposit.void', 'cash_bank_deposit', p_id,
    jsonb_build_object('date', d.deposited_on, 'amount', d.amount, 'reason', trim(p_reason)));
  return jsonb_build_object('id', p_id, 'voided', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Liquidación Klap de la tienda
-- ---------------------------------------------------------------------------------------------------------------
-- p_meta: {file_name, file_hash}
-- p_txs: [{code, terminal, branch_code, sale_date, liquidation_date, liquidation_number, payment_date, tx_type,
--          installments, sale, tip, total, commission, paid, brand, issuer}]
-- Cada archivo guarda sus propias transacciones (como los resúmenes de Aramco): la pantalla usa, por código MC, las de
-- archivos vigentes, así anular un archivo no borra lo que otro archivo vigente también trae. Si un código MC ya
-- está en un archivo vigente con otro monto o fecha, se rechaza todo el archivo: no se fusiona por similitud.
create function public.cash_import_klap(p_company_id uuid, p_meta jsonb, p_txs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  e jsonb;
  v_hash text := lower(p_meta->>'file_hash');
  v_imp uuid;
  v_old record;
  v_known boolean;
  v_rows integer := 0;
  v_new integer := 0;
  v_skip integer := 0;
  v_total bigint := 0;
  v_min date;
  v_max date;
  v record;
begin
  select * into a from public.cash_admin(p_company_id);
  select i.id into v_imp from public.cash_imports i
   where i.company_id = p_company_id and i.kind = 'klap' and i.file_hash = v_hash and i.voided_at is null;
  if found then
    return jsonb_build_object('duplicate', true, 'import_id', v_imp);
  end if;
  if jsonb_typeof(p_txs) is distinct from 'array' or jsonb_array_length(p_txs) = 0 then
    perform public.inv_fail('lines_required', 'La liquidación no trae transacciones.');
  end if;
  if jsonb_array_length(p_txs) > 20000 then
    perform public.inv_fail('too_many_lines', 'La liquidación trae demasiadas transacciones. Sube un período más corto.');
  end if;
  begin
    insert into public.cash_imports (company_id, kind, file_name, file_hash, created_by, created_by_name)
    values (p_company_id, 'klap', left(coalesce(nullif(p_meta->>'file_name', ''), 'liquidacion.csv'), 200), v_hash, a.user_id, a.user_name)
    returning id into v_imp;
  exception when check_violation then
    perform public.inv_fail('invalid_file', 'Falta la huella del archivo.');
  end;

  for e in select * from jsonb_array_elements(p_txs) loop
    begin
      select trim(e->>'code') as code, (e->>'sale_date')::date as sale_date, (e->>'liquidation_date')::date as liq_date,
             (e->>'payment_date')::date as pay_date, coalesce((e->>'installments')::integer, 0) as inst,
             (e->>'sale')::bigint as sale, coalesce((e->>'tip')::bigint, 0) as tip, (e->>'total')::bigint as total,
             coalesce((e->>'commission')::bigint, 0) as commission, (e->>'paid')::bigint as paid
        into v;
    exception when others then
      perform public.inv_fail('invalid_line', format('La transacción %s tiene un monto o una fecha que no se puede leer.', coalesce(e->>'code', '(sin código)')));
    end;
    if v.code is null or v.code = '' or v.sale is null or v.total is null or v.paid is null then
      perform public.inv_fail('invalid_line', 'Hay una transacción sin código MC o sin montos.');
    end if;
    if not public.cash_valid_date(v.sale_date) then
      perform public.inv_fail('invalid_date', format('La transacción %s tiene una fecha de venta no válida.', v.code));
    end if;
    select t.total, t.paid, t.sale_date into v_old from public.cash_klap_tx t
      join public.cash_imports i on i.id = t.import_id
     where t.company_id = p_company_id and t.code = v.code and t.import_id <> v_imp and i.voided_at is null
     limit 1;
    v_known := found;
    if v_known and (v_old.total <> v.total or v_old.paid <> v.paid or v_old.sale_date <> v.sale_date) then
      perform public.inv_fail('tx_conflict', format('La transacción %s ya existe con otro monto o fecha. Revisa el archivo.', v.code));
    end if;
    begin
      insert into public.cash_klap_tx (company_id, import_id, code, terminal, branch_code, sale_date, liquidation_date, liquidation_number,
                                       payment_date, tx_type, installments, sale, tip, total, commission, paid, brand, issuer)
      values (p_company_id, v_imp, v.code, left(nullif(trim(e->>'terminal'), ''), 30), left(nullif(trim(e->>'branch_code'), ''), 30),
              v.sale_date, v.liq_date, left(nullif(trim(e->>'liquidation_number'), ''), 40), v.pay_date,
              left(nullif(trim(e->>'tx_type'), ''), 40), v.inst, v.sale, v.tip, v.total, v.commission, v.paid,
              left(nullif(trim(e->>'brand'), ''), 40), left(nullif(trim(e->>'issuer'), ''), 60));
    exception
      when unique_violation then
        perform public.inv_fail('duplicate_line', format('La transacción %s viene dos veces en el archivo.', v.code));
      when others then
        perform public.inv_fail('invalid_line', format('La transacción %s tiene datos que no se pueden guardar.', v.code));
    end;
    v_rows := v_rows + 1;
    v_total := v_total + v.total;
    v_min := least(v_min, v.sale_date);
    v_max := greatest(v_max, v.sale_date);
    if v_known then v_skip := v_skip + 1; else v_new := v_new + 1; end if;
  end loop;

  update public.cash_imports set rows_count = v_rows, total = v_total, period_from = v_min, period_to = v_max where id = v_imp;
  perform public.inv_log(p_company_id, 'cash.import.klap', 'cash_import', v_imp,
    jsonb_build_object('nuevas', v_new, 'omitidas', v_skip, 'total', v_total, 'from', v_min, 'to', v_max, 'file', p_meta->>'file_name'));
  return jsonb_build_object('duplicate', false, 'import_id', v_imp, 'inserted', v_new, 'skipped', v_skip, 'total', v_total,
                            'from', v_min, 'to', v_max);
end;
$$;

-- Anular una importación: igual que antes para iTam y Brink's; Aramco y Klap no tienen nada más que anular (la
-- pantalla deja de usar las filas de un archivo anulado).
create or replace function public.cash_import_void(p_company_id uuid, p_import_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_imports;
  v_day date;
begin
  select * into a from public.cash_admin(p_company_id);
  if length(trim(coalesce(p_reason, ''))) < 5 then
    perform public.inv_fail('reason_required', 'Escribe el motivo de la anulación.');
  end if;
  select * into v from public.cash_imports i where i.id = p_import_id and i.company_id = p_company_id for update;
  if not found then perform public.inv_fail('not_found', 'La importación no existe.'); end if;
  if v.voided_at is not null then perform public.inv_fail('already_voided', 'La importación ya estaba anulada.'); end if;
  if v.kind = 'itam' then
    perform public.cash_day_check(p_company_id, v.operational_date);
  elsif v.kind = 'brinks' then
    for v_day in select distinct t.operational_date from public.cash_brinks_tx t where t.import_id = p_import_id and t.voided_at is null loop
      perform public.cash_day_check(p_company_id, v_day);
    end loop;
    if exists (select 1 from public.cash_custody_links l join public.cash_brinks_tx t on t.id = l.brinks_tx
               where t.import_id = p_import_id and l.voided_at is null) then
      perform public.inv_fail('has_links', 'Hay sobres enlazados a transacciones de este archivo. Quita esos enlaces primero.');
    end if;
    update public.cash_brinks_tx set voided_at = now() where import_id = p_import_id and voided_at is null;
  end if;
  update public.cash_imports set voided_at = now(), voided_by = a.user_id, void_reason = trim(p_reason) where id = p_import_id;
  perform public.inv_log(p_company_id, 'cash.import.void', 'cash_import', p_import_id,
    jsonb_build_object('kind', v.kind, 'file', v.file_name, 'reason', trim(p_reason)));
  return jsonb_build_object('import_id', p_import_id, 'voided', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Explicación del Pago iTam
-- ---------------------------------------------------------------------------------------------------------------
-- p_item: {aramco_day, kind, employee_id, operational_date, amount, note}
--   faltante: faltante de una trabajadora en la conciliación (employee_id y su jornada); custodia: sobres que seguían
--   en custodia; aramco: diferencia propia de Aramco; otro: con nota.
create function public.cash_pago_itam_explain(p_company_id uuid, p_item jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v_id uuid;
  v_day date;
  v_op date;
  v_amount bigint;
  v_kind text := p_item->>'kind';
  v_emp text := nullif(trim(coalesce(p_item->>'employee_id', '')), '');
  v_note text := nullif(trim(coalesce(p_item->>'note', '')), '');
begin
  select * into a from public.cash_admin(p_company_id);
  begin
    v_day := (p_item->>'aramco_day')::date;
    v_op := nullif(p_item->>'operational_date', '')::date;
    v_amount := (p_item->>'amount')::bigint;
  exception when others then
    perform public.inv_fail('invalid_item', 'La fecha o el monto no se pueden leer.');
  end;
  if not public.cash_valid_date(v_day) then perform public.inv_fail('invalid_date', 'El día del Pago iTam no es válido.'); end if;
  if v_op is not null and not public.cash_valid_date(v_op) then perform public.inv_fail('invalid_date', 'La jornada no es válida.'); end if;
  if v_amount is null or v_amount <= 0 or v_amount > 100000000 then perform public.inv_fail('invalid_amount', 'El monto debe ser mayor que cero.'); end if;
  if v_kind is null or v_kind not in ('faltante', 'custodia', 'aramco', 'otro') then perform public.inv_fail('invalid_kind', 'Elige qué explica el pago.'); end if;
  if v_kind = 'faltante' and v_emp is null then perform public.inv_fail('employee_required', 'Elige a la trabajadora del faltante.'); end if;
  if v_kind <> 'faltante' then v_emp := null; end if;
  if v_kind = 'otro' and length(coalesce(v_note, '')) < 5 then perform public.inv_fail('note_required', 'Escribe qué explica este monto.'); end if;
  insert into public.cash_pago_itam_items (company_id, aramco_day, kind, employee_id, operational_date, amount, note, created_by, created_by_name)
  values (p_company_id, v_day, v_kind, v_emp, v_op, v_amount, left(v_note, 500), a.user_id, a.user_name)
  returning id into v_id;
  perform public.inv_log(p_company_id, 'cash.pago_itam.explain', 'cash_pago_itam_item', v_id,
    jsonb_build_object('date', v_day, 'kind', v_kind, 'amount', v_amount, 'note', v_note));
  return jsonb_build_object('id', v_id);
end;
$$;

create function public.cash_pago_itam_explain_void(p_company_id uuid, p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  i public.cash_pago_itam_items;
begin
  select * into a from public.cash_admin(p_company_id);
  if length(trim(coalesce(p_reason, ''))) < 5 then perform public.inv_fail('reason_required', 'Escribe el motivo.'); end if;
  select * into i from public.cash_pago_itam_items x where x.id = p_id and x.company_id = p_company_id for update;
  if not found or i.voided_at is not null then perform public.inv_fail('not_found', 'La explicación no existe o ya está anulada.'); end if;
  update public.cash_pago_itam_items set voided_at = now(), voided_by = a.user_id, void_reason = trim(p_reason) where id = p_id;
  perform public.inv_log(p_company_id, 'cash.pago_itam.explain.void', 'cash_pago_itam_item', p_id,
    jsonb_build_object('date', i.aramco_day, 'amount', i.amount, 'reason', trim(p_reason)));
  return jsonb_build_object('id', p_id, 'voided', true);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'cash_import_aramco(uuid, jsonb, jsonb)', 'cash_custody_link(uuid, uuid, uuid, bigint)', 'cash_import_void(uuid, uuid, text)',
    'cash_bank_deposit_create(uuid, jsonb)', 'cash_bank_deposit_void(uuid, uuid, text)', 'cash_import_klap(uuid, jsonb, jsonb)',
    'cash_pago_itam_explain(uuid, jsonb)', 'cash_pago_itam_explain_void(uuid, uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
