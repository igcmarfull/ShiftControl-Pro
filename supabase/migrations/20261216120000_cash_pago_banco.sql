-- Control de efectivo: el Pago iTam se respalda con depósitos de isla en el banco.
--
-- En la estación, la plata de isla que no va por Brink's se deposita en el banco de la estación y después se paga a
-- iTam desde el banco (botón de pago), juntando varios depósitos para pagar el efectivo del día. Esta migración agrega
-- la causa «banco» a las explicaciones del Pago iTam: cada fila dice qué parte de qué depósito cubrió el pago.
--
--   1. cash_pago_itam_items.bank_deposit_id y kind = 'banco' (obligatorio uno con el otro).
--   2. cash_pago_itam_explain acepta, con kind = 'banco', varios depósitos de una vez: {deposits: [{bank_deposit_id,
--      amount}]}; guarda una fila por depósito en la misma operación. Un depósito no puede explicar más que su monto.
--   3. cash_bank_deposit_void no anula un depósito que todavía respalda un Pago iTam (primero se anula la explicación).
--
-- Qué parte de un depósito es de isla o de tienda lo dice el área de la persona de cada sobre (está en ShiftControl,
-- no en esta base): lo calcula la pantalla. Nada se borra: las correcciones son anulaciones con motivo.
-- Reversión: supabase/rollback/20261216120000_cash_pago_banco.rollback.sql

alter table public.cash_pago_itam_items add column bank_deposit_id uuid references public.cash_bank_deposits (id);
alter table public.cash_pago_itam_items drop constraint cash_pago_itam_items_kind_check;
alter table public.cash_pago_itam_items add constraint cash_pago_itam_items_kind_check
  check (kind in ('faltante', 'custodia', 'aramco', 'otro', 'banco'));
alter table public.cash_pago_itam_items add constraint cash_pago_itam_items_banco_check
  check ((kind = 'banco') = (bank_deposit_id is not null));
create index cash_pago_itam_items_deposit_idx on public.cash_pago_itam_items (bank_deposit_id) where bank_deposit_id is not null;

-- p_item: {aramco_day, kind, employee_id, operational_date, amount, note}
--   faltante: faltante de una trabajadora en la conciliación (employee_id y su jornada); custodia: sobres que seguían
--   en custodia; aramco: diferencia propia de Aramco; otro: con nota.
--   banco: {aramco_day, kind: 'banco', deposits: [{bank_deposit_id, amount}], note}: lo que se pagó desde el banco
--   con esos depósitos (una fila por depósito; amount no se usa).
create or replace function public.cash_pago_itam_explain(p_company_id uuid, p_item jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  e jsonb;
  dep public.cash_bank_deposits;
  v_id uuid;
  v_ids uuid[] := '{}';
  v_day date;
  v_op date;
  v_amount bigint;
  v_used bigint;
  v_total bigint := 0;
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
  if v_kind is null or v_kind not in ('faltante', 'custodia', 'aramco', 'otro', 'banco') then perform public.inv_fail('invalid_kind', 'Elige qué explica el pago.'); end if;

  if v_kind = 'banco' then
    if jsonb_typeof(p_item->'deposits') is distinct from 'array' or jsonb_array_length(p_item->'deposits') = 0 then
      perform public.inv_fail('deposits_required', 'Elige los depósitos en el banco con que se pagó.');
    end if;
    if jsonb_array_length(p_item->'deposits') > 60 then perform public.inv_fail('invalid_item', 'Demasiados depósitos en una explicación.'); end if;
    if (select count(distinct x->>'bank_deposit_id') from jsonb_array_elements(p_item->'deposits') x) < jsonb_array_length(p_item->'deposits') then
      perform public.inv_fail('duplicate_deposit', 'Un depósito viene dos veces.');
    end if;
    for e in select * from jsonb_array_elements(p_item->'deposits') loop
      dep := null;
      begin
        v_amount := (e->>'amount')::bigint;
        select * into dep from public.cash_bank_deposits x
         where x.id = (e->>'bank_deposit_id')::uuid and x.company_id = p_company_id for update;
      exception when others then
        perform public.inv_fail('invalid_item', 'Hay un depósito que no se puede leer.');
      end;
      if dep.id is null or dep.voided_at is not null then perform public.inv_fail('not_found', 'Un depósito no existe o está anulado.'); end if;
      if v_amount is null or v_amount <= 0 or v_amount > 100000000 then
        perform public.inv_fail('invalid_amount', format('El monto del depósito del %s debe ser mayor que cero.', to_char(dep.deposited_on, 'DD-MM-YYYY')));
      end if;
      select coalesce(sum(i.amount), 0) into v_used from public.cash_pago_itam_items i where i.bank_deposit_id = dep.id and i.voided_at is null;
      if v_used + v_amount > dep.amount then
        perform public.inv_fail('over_deposit', format('Al depósito del %s le quedan %s por usar en un Pago iTam.',
          to_char(dep.deposited_on, 'DD-MM-YYYY'), dep.amount - v_used));
      end if;
      insert into public.cash_pago_itam_items (company_id, aramco_day, kind, bank_deposit_id, amount, note, created_by, created_by_name)
      values (p_company_id, v_day, 'banco', dep.id, v_amount, left(v_note, 500), a.user_id, a.user_name)
      returning id into v_id;
      v_ids := v_ids || v_id;
      v_total := v_total + v_amount;
    end loop;
    perform public.inv_log(p_company_id, 'cash.pago_itam.explain', 'cash_pago_itam_item', v_ids[1],
      jsonb_build_object('date', v_day, 'kind', 'banco', 'amount', v_total, 'deposits', cardinality(v_ids), 'note', v_note));
    return jsonb_build_object('id', v_ids[1], 'ids', to_jsonb(v_ids), 'amount', v_total);
  end if;

  if v_amount is null or v_amount <= 0 or v_amount > 100000000 then perform public.inv_fail('invalid_amount', 'El monto debe ser mayor que cero.'); end if;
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
  if exists (select 1 from public.cash_pago_itam_items i where i.bank_deposit_id = p_id and i.voided_at is null) then
    perform public.inv_fail('has_pago', 'Este depósito respalda un Pago iTam. Anula primero esa explicación en la pestaña Aramco.');
  end if;
  perform public.cash_day_check(p_company_id, d.deposited_on);
  update public.cash_bank_links set voided_at = now() where deposit_id = p_id and voided_at is null;
  update public.cash_bank_deposits set voided_at = now(), voided_by = a.user_id, void_reason = trim(p_reason) where id = p_id;
  perform public.inv_log(p_company_id, 'cash.bank.deposit.void', 'cash_bank_deposit', p_id,
    jsonb_build_object('date', d.deposited_on, 'amount', d.amount, 'reason', trim(p_reason)));
  return jsonb_build_object('id', p_id, 'voided', true);
end;
$$;

revoke all on function public.cash_pago_itam_explain(uuid, jsonb) from public, anon;
grant execute on function public.cash_pago_itam_explain(uuid, jsonb) to authenticated;
revoke all on function public.cash_bank_deposit_void(uuid, uuid, text) from public, anon;
grant execute on function public.cash_bank_deposit_void(uuid, uuid, text) to authenticated;
