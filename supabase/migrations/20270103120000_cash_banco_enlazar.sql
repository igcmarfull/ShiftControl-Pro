-- Control de efectivo: enlazar sobres a un depósito en el banco que ya está registrado.
--
-- Un depósito se puede registrar «sin sobres» (o con menos sobres que su monto). Esta migración agrega
-- cash_bank_deposit_link para marcar después qué sobres fueron en él, con las mismas reglas que al registrarlo: el sobre
-- existe y no está anulado, es de una jornada hasta la fecha del depósito, no se deposita más de lo que le queda y no
-- se repite en el mismo depósito. No cambia tablas ni datos existentes: solo inserta filas nuevas en cash_bank_links.
-- Reversión: supabase/rollback/20270103120000_cash_banco_enlazar.rollback.sql

-- p_links: [{envelope_id, amount}]
create function public.cash_bank_deposit_link(p_company_id uuid, p_deposit_id uuid, p_links jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  d public.cash_bank_deposits;
  e jsonb;
  s public.cash_envelopes;
  v_link bigint;
  v_used bigint;
  v_sum bigint := 0;
  v_n integer := 0;
  v_total bigint;
begin
  select * into a from public.cash_admin(p_company_id);
  select * into d from public.cash_bank_deposits x where x.id = p_deposit_id and x.company_id = p_company_id for update;
  if d.id is null or d.voided_at is not null then perform public.inv_fail('not_found', 'El depósito no existe o está anulado.'); end if;
  if jsonb_typeof(coalesce(p_links, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_links, '[]'::jsonb)) = 0 then
    perform public.inv_fail('invalid_links', 'Marca los sobres que fueron en el depósito.');
  end if;
  if jsonb_array_length(p_links) > 200 then perform public.inv_fail('invalid_links', 'Demasiados sobres en un depósito.'); end if;
  perform public.cash_day_check(p_company_id, d.deposited_on);

  for e in select * from jsonb_array_elements(p_links) loop
    begin
      v_link := (e->>'amount')::bigint;
      select * into s from public.cash_envelopes x where x.id = (e->>'envelope_id')::uuid and x.company_id = p_company_id for update;
    exception when others then
      perform public.inv_fail('invalid_links', 'Hay un sobre del depósito que no se puede leer.');
    end;
    if s.id is null or s.status = 'anulado' then perform public.inv_fail('not_found', 'Un sobre del depósito no existe o está anulado.'); end if;
    if v_link is null or v_link <= 0 then perform public.inv_fail('invalid_amount', format('El monto del sobre %s debe ser mayor que cero.', s.folio)); end if;
    if s.operational_date > d.deposited_on then
      perform public.inv_fail('envelope_later', format('El sobre %s es de una jornada posterior a la fecha del depósito.', s.folio));
    end if;
    v_used := public.cash_envelope_used(s.id);
    if v_used + v_link > coalesce(s.counted, s.declared) then
      perform public.inv_fail('over_envelope', format('Al sobre %s le quedan %s por depositar.', s.folio, coalesce(s.counted, s.declared) - v_used));
    end if;
    begin
      insert into public.cash_bank_links (company_id, deposit_id, envelope_id, amount) values (p_company_id, d.id, s.id, v_link);
    exception when unique_violation then
      perform public.inv_fail('duplicate_link', format('El sobre %s ya está en este depósito.', s.folio));
    end;
    v_sum := v_sum + v_link;
    v_n := v_n + 1;
    s := null;
  end loop;

  select coalesce(sum(l.amount), 0) into v_total from public.cash_bank_links l where l.deposit_id = d.id and l.voided_at is null;
  perform public.inv_log(p_company_id, 'cash.bank.link', 'cash_bank_deposit', d.id,
    jsonb_build_object('date', d.deposited_on, 'amount', d.amount, 'envelopes', v_n, 'envelopes_amount', v_sum));
  return jsonb_build_object('id', d.id, 'envelopes', v_n, 'envelopes_amount', v_sum, 'difference', d.amount - v_total);
end;
$$;
revoke all on function public.cash_bank_deposit_link(uuid, uuid, jsonb) from public, anon;
grant execute on function public.cash_bank_deposit_link(uuid, uuid, jsonb) to authenticated;
