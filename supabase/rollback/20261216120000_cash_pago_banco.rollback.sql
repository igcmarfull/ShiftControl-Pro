-- Reversión de 20261216120000_cash_pago_banco.sql. Antes, volver a una versión de la pantalla que no use la causa
-- «banco». Si ya hay explicaciones del Pago iTam con depósitos (vigentes o anuladas), se detiene sin cambiar nada:
-- esas filas no caben en la versión anterior y no se borran sin respaldo.
do $$
begin
  if exists (select 1 from public.cash_pago_itam_items where kind = 'banco') then
    raise exception 'Hay explicaciones del Pago iTam con depósitos en el banco: respáldalas y decide qué hacer con ellas antes de revertir.';
  end if;
end $$;

create or replace function public.cash_pago_itam_explain(p_company_id uuid, p_item jsonb)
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

create or replace function public.cash_bank_deposit_void(p_company_id uuid, p_id uuid, p_reason text)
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

drop index if exists public.cash_pago_itam_items_deposit_idx;
alter table public.cash_pago_itam_items drop constraint cash_pago_itam_items_banco_check;
alter table public.cash_pago_itam_items drop constraint cash_pago_itam_items_kind_check;
alter table public.cash_pago_itam_items add constraint cash_pago_itam_items_kind_check
  check (kind in ('faltante', 'custodia', 'aramco', 'otro'));
alter table public.cash_pago_itam_items drop column bank_deposit_id;
