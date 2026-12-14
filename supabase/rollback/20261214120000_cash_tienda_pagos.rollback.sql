-- Revierte 20261214120000_cash_tienda_pagos.sql. BORRA los depósitos de tienda en el banco, las liquidaciones Klap,
-- las explicaciones del Pago iTam y el detalle por medio de pago de Aramco. Respalda antes esas tablas y las filas
-- kind = 'klap' de cash_imports. Las entradas de inv_audit se conservan. Los comprobantes quedan en el bucket
-- shiftcontrol-cash-receipts (sin políticas, nadie los ve desde la aplicación); bórralos a mano si corresponde.
drop function if exists public.cash_pago_itam_explain_void(uuid, uuid, text);
drop function if exists public.cash_pago_itam_explain(uuid, jsonb);
drop function if exists public.cash_import_klap(uuid, jsonb, jsonb);
drop function if exists public.cash_bank_deposit_void(uuid, uuid, text);
drop function if exists public.cash_bank_deposit_create(uuid, jsonb);
drop policy if exists "shiftcontrol_cash_receipts_select" on storage.objects;
drop policy if exists "shiftcontrol_cash_receipts_insert" on storage.objects;
drop function if exists public.cash_can_use_receipt_path(text);

-- Versiones anteriores de las funciones que cambiaron.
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
  select coalesce(sum(l.amount), 0) into v_env_used from public.cash_custody_links l where l.envelope_id = p_envelope_id and l.voided_at is null;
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
  else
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
             coalesce((e->>'pago_itam')::bigint, 0) as pi, coalesce((e->>'deuda_efectivo')::bigint, 0) as de
        into v;
    exception when others then
      perform public.inv_fail('invalid_line', format('El día %s trae un monto que no se puede leer.', to_char(v_day, 'DD-MM-YYYY')));
    end;
    if greatest(abs(v.vc), abs(v.ve), abs(v.pv), abs(v.vf), abs(v.ed), abs(v.im), abs(v.pi), abs(v.de)) > 10000000000 then
      perform public.inv_fail('invalid_line', format('El día %s trae un monto fuera de rango.', to_char(v_day, 'DD-MM-YYYY')));
    end if;
    begin
      insert into public.cash_aramco_days (company_id, import_id, day, local, venta_consignada, venta_electronica, propina_vuelto,
                                           venta_efectivo, efectivo_depositado, ingresos_manuales, pago_itam, deuda_efectivo)
      values (p_company_id, v_imp, v_day, left(nullif(trim(e->>'local'), ''), 120), v.vc, v.ve, v.pv, v.vf, v.ed, v.im, v.pi, v.de);
    exception when unique_violation then
      perform public.inv_fail('duplicate_day', format('El día %s aparece dos veces en el resumen.', to_char(v_day, 'DD-MM-YYYY')));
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

drop function if exists public.cash_envelope_used(uuid);
drop table if exists public.cash_pago_itam_items;
drop table if exists public.cash_klap_tx;
drop table if exists public.cash_bank_links;
drop table if exists public.cash_bank_deposits;
alter table public.cash_aramco_days drop constraint if exists cash_aramco_days_medios_chk;
alter table public.cash_aramco_days drop column if exists medios;
alter table public.cash_aramco_days drop column if exists diferencia_consignada;
alter table public.cash_aramco_days drop column if exists venta_efectivo_pos;
alter table public.cash_aramco_days drop column if exists venta_total;
alter table public.cash_imports disable trigger cash_imports_no_delete;
delete from public.cash_imports where kind = 'klap';
alter table public.cash_imports enable trigger cash_imports_no_delete;
alter table public.cash_imports drop constraint cash_imports_kind_check;
alter table public.cash_imports add constraint cash_imports_kind_check check (kind in ('itam', 'brinks', 'aramco'));
