-- Reversión de 20261231140000_ventas_por_periodo.sql.
--
-- Vuelve a inv_apply_sales (20261018120000) y sales_history_save (20261017180000), quita la columna period y
-- repone la unicidad por (empresa, fecha, código). Se niega a correr si ya hay ventas guardadas con período:
-- con dos períodos del mismo día habría dos filas para la misma fecha y código.

begin;

do $$
begin
  if exists (select 1 from public.inv_sales_lines where period <> '')
     or exists (select 1 from public.coffee_sales where period <> '')
     or exists (select 1 from public.sales_history where period <> '') then
    raise exception 'Hay ventas guardadas por período: no se puede revertir sin perder datos.';
  end if;
end $$;

create or replace function public.inv_apply_sales(p_request_id uuid, p_company_id uuid, p_lines jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v_replay jsonb;
  l record;
  v_p public.inv_products;
  v_area text;
  v_opening date;
  v_available integer;
  v_take integer;
  v_existing public.inv_sales_lines;
  v_today date := (now() at time zone 'America/Santiago')::date;
  v_applied integer := 0;
  v_units integer := 0;
  v_already integer := 0;
  v_changed jsonb := '[]'::jsonb;
  v_no_product integer := 0;
  v_no_access integer := 0;
  v_before_opening integer := 0;
  v_short jsonb := '[]'::jsonb;
  v_machine uuid;
  v_cs public.coffee_sales;
  v_machine_lines integer := 0;
  v_machine_units integer := 0;
  v_machine_updated integer := 0;
  v_machine_lower integer := 0;
  v_machine_filled integer := 0;
  v_machine_changes jsonb := '[]'::jsonb;
  v_result jsonb;
begin
  select * into a from public.inv_actor(p_company_id);
  v_replay := public.inv_idem_begin(p_company_id, p_request_id, 'sales');
  if v_replay is not null then return v_replay; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    perform public.inv_fail('lines_required', 'El archivo no tiene ventas para aplicar.');
  end if;
  if jsonb_array_length(p_lines) > 3000 then
    perform public.inv_fail('too_many_lines', 'El archivo tiene demasiadas líneas. Sube un período más corto.');
  end if;

  for l in
    select (e->>'date')::date as sold_on, trim(e->>'code') as code, sum((e->>'qty')::integer) as qty,
           nullif(sum(coalesce(nullif(e->>'amount', '')::bigint, 0)), 0) as amount,
           left(max(nullif(trim(e->>'name'), '')), 120) as name
    from jsonb_array_elements(p_lines) e
    group by 1, 2
    order by 1, 2
  loop
    if l.sold_on is null or l.code is null or l.code = '' or l.qty is null or l.qty <= 0 then
      perform public.inv_fail('invalid_line', 'Hay una línea de ventas con fecha, código o cantidad no válidos.');
    end if;
    if l.amount is not null and l.amount < 0 then
      perform public.inv_fail('invalid_line', 'Hay una línea de ventas con fecha, código o cantidad no válidos.');
    end if;
    if l.sold_on > v_today then
      perform public.inv_fail('invalid_date', 'El archivo trae ventas con fecha futura.');
    end if;

    -- Los productos de una máquina de café no tienen stock: se registra la venta para cuadrarla con el numeral.
    select c.machine_id into v_machine
    from public.coffee_machine_codes c join public.coffee_machines cm on cm.id = c.machine_id and cm.active
    where c.company_id = p_company_id and c.pos_code = l.code;
    if found then
      if a.role <> 'ADMIN' and a.area is distinct from 'TIENDA' then v_no_access := v_no_access + 1; continue; end if;
      select * into v_cs from public.coffee_sales where company_id = p_company_id and sold_on = l.sold_on and pos_code = l.code;
      if found then
        if v_cs.qty = l.qty then
          -- Misma cantidad: si faltaba el monto o el nombre (días importados antes), se completan.
          if (v_cs.amount is null and l.amount is not null) or (v_cs.description is null and l.name is not null) then
            update public.coffee_sales
              set amount = coalesce(v_cs.amount, l.amount), description = coalesce(v_cs.description, l.name), request_id = p_request_id
              where id = v_cs.id;
            v_machine_filled := v_machine_filled + 1;
          else
            v_already := v_already + 1;
          end if;
        elsif l.qty > v_cs.qty then
          -- Las ventas de café no mueven stock: un informe más completo (más vasos) reemplaza la cantidad guardada.
          update public.coffee_sales
            set qty = l.qty, amount = coalesce(l.amount, v_cs.amount), description = coalesce(l.name, v_cs.description), request_id = p_request_id
            where id = v_cs.id;
          v_machine_updated := v_machine_updated + 1;
          v_machine_changes := v_machine_changes || jsonb_build_object('code', l.code, 'date', l.sold_on,
            'before', v_cs.qty, 'now', l.qty);
        else
          -- Un informe con menos vasos suele ser del día en curso (incompleto): se conserva lo guardado.
          v_machine_lower := v_machine_lower + 1;
        end if;
        continue;
      end if;
      insert into public.coffee_sales (company_id, machine_id, sold_on, pos_code, qty, amount, description, request_id, created_by, created_by_name)
      values (p_company_id, v_machine, l.sold_on, l.code, l.qty, l.amount, l.name, p_request_id, a.user_id, a.user_name);
      v_machine_lines := v_machine_lines + 1;
      v_machine_units := v_machine_units + l.qty;
      continue;
    end if;

    select * into v_p from public.inv_products where company_id = p_company_id and code = l.code and active;
    if not found then v_no_product := v_no_product + 1; continue; end if;
    select i.area into v_area from public.inv_inventories i where i.id = v_p.inventory_id and i.active;
    if v_area is null or (a.role <> 'ADMIN' and v_area is distinct from a.area) then
      v_no_access := v_no_access + 1; continue;
    end if;

    -- El conteo del día del saldo inicial ya incluye las ventas de ese día.
    select min((m.created_at at time zone 'America/Santiago')::date) into v_opening
    from public.inv_movements m where m.product_id = v_p.id and m.kind = 'opening';
    if v_opening is not null and l.sold_on <= v_opening then
      v_before_opening := v_before_opening + 1; continue;
    end if;

    select * into v_existing from public.inv_sales_lines
    where company_id = p_company_id and sold_on = l.sold_on and pos_code = l.code;
    if found then
      if v_existing.qty_reported = l.qty then v_already := v_already + 1;
      else
        v_changed := v_changed || jsonb_build_object('code', l.code, 'name', v_p.name, 'date', l.sold_on,
          'before', v_existing.qty_reported, 'now', l.qty);
      end if;
      continue;
    end if;

    select coalesce(sum(s.qty), 0)::integer into v_available from public.inv_stock s where s.product_id = v_p.id;
    v_take := least(l.qty, v_available);
    if v_take > 0 then
      perform public.inv_consume(p_company_id, v_p.inventory_id, v_p.id, null, null, v_take, 'sale', 'Venta POS',
        null, to_char(l.sold_on, 'YYYY-MM-DD'), gen_random_uuid(), null, null, p_request_id);
    end if;
    insert into public.inv_sales_lines (company_id, inventory_id, product_id, sold_on, pos_code, qty_reported, qty_applied,
                                        request_id, created_by, created_by_name)
    values (p_company_id, v_p.inventory_id, v_p.id, l.sold_on, l.code, l.qty, v_take, p_request_id, a.user_id, a.user_name);
    v_applied := v_applied + 1;
    v_units := v_units + v_take;
    if v_take < l.qty then
      v_short := v_short || jsonb_build_object('code', l.code, 'name', v_p.name, 'date', l.sold_on,
        'sold', l.qty, 'applied', v_take);
    end if;
  end loop;

  perform public.inv_log(p_company_id, 'sales.import', 'company', p_company_id,
    jsonb_build_object('lines', v_applied, 'units', v_units, 'short', jsonb_array_length(v_short),
      'machine_lines', v_machine_lines, 'machine_updated', v_machine_updated, 'machine_filled', v_machine_filled));
  v_result := jsonb_build_object(
    'applied_lines', v_applied, 'units_applied', v_units, 'already', v_already, 'changed', v_changed,
    'no_product', v_no_product, 'no_access', v_no_access, 'before_opening', v_before_opening, 'shortfalls', v_short,
    'machine_lines', v_machine_lines, 'machine_units', v_machine_units,
    'machine_updated', v_machine_updated, 'machine_lower', v_machine_lower, 'machine_filled', v_machine_filled,
    'machine_changes', v_machine_changes);
  return public.inv_idem_end(p_company_id, p_request_id, v_result);
end;
$$;
revoke all on function public.inv_apply_sales(uuid, uuid, jsonb) from public, anon;
grant execute on function public.inv_apply_sales(uuid, uuid, jsonb) to authenticated;

create or replace function public.sales_history_save(p_company_id uuid, p_lines jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  l record;
  v_p public.inv_products;
  v_area text;
  v_old public.sales_history;
  v_today date := (now() at time zone 'America/Santiago')::date;
  v_saved integer := 0;
  v_updated integer := 0;
  v_same integer := 0;
  v_no_product integer := 0;
  v_no_access integer := 0;
  v_coffee integer := 0;
begin
  select * into a from public.inv_actor(p_company_id);
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    perform public.inv_fail('lines_required', 'El archivo no tiene ventas para guardar.');
  end if;
  if jsonb_array_length(p_lines) > 3000 then
    perform public.inv_fail('too_many_lines', 'El archivo tiene demasiadas líneas. Sube un período más corto.');
  end if;

  for l in
    select (e->>'date')::date as sold_on, trim(e->>'code') as code,
           sum((e->>'qty')::integer) as qty, sum(coalesce(nullif(e->>'amount', '')::numeric, 0)) as amount
    from jsonb_array_elements(p_lines) e
    group by 1, 2
    order by 1, 2
  loop
    if l.sold_on is null or l.code is null or l.code = '' or l.qty is null or l.qty <= 0 or l.amount < 0 then
      perform public.inv_fail('invalid_line', 'Hay una línea de ventas con fecha, código, cantidad o monto no válidos.');
    end if;
    if l.sold_on > v_today then
      perform public.inv_fail('invalid_date', 'El archivo trae ventas con fecha futura.');
    end if;

    -- Los cafés se cuadran aparte (Máquinas de café): no entran al historial de ventas.
    if exists (select 1 from public.coffee_machine_codes c where c.company_id = p_company_id and c.pos_code = l.code) then
      v_coffee := v_coffee + 1; continue;
    end if;

    select * into v_p from public.inv_products where company_id = p_company_id and code = l.code and active;
    if not found then v_no_product := v_no_product + 1; continue; end if;
    select i.area into v_area from public.inv_inventories i where i.id = v_p.inventory_id and i.active;
    if v_area is null or (a.role <> 'ADMIN' and v_area is distinct from a.area) then
      v_no_access := v_no_access + 1; continue;
    end if;

    select * into v_old from public.sales_history
    where company_id = p_company_id and sold_on = l.sold_on and pos_code = l.code;
    if found then
      if v_old.qty = l.qty and v_old.amount = round(l.amount) then v_same := v_same + 1; continue; end if;
      update public.sales_history set qty = l.qty, amount = round(l.amount), inventory_id = v_p.inventory_id, updated_at = now()
      where id = v_old.id;
      v_updated := v_updated + 1;
    else
      insert into public.sales_history (company_id, inventory_id, sold_on, pos_code, qty, amount, created_by, created_by_name)
      values (p_company_id, v_p.inventory_id, l.sold_on, l.code, l.qty, round(l.amount), a.user_id, a.user_name);
      v_saved := v_saved + 1;
    end if;
  end loop;

  return jsonb_build_object('saved', v_saved, 'updated', v_updated, 'unchanged', v_same,
    'no_product', v_no_product, 'no_access', v_no_access, 'coffee', v_coffee);
end;
$$;
revoke all on function public.sales_history_save(uuid, jsonb) from public, anon;
grant execute on function public.sales_history_save(uuid, jsonb) to authenticated;

drop function if exists public.sales_period_rel(text, text);

alter table public.inv_sales_lines drop constraint if exists inv_sales_lines_period_key, drop constraint if exists inv_sales_lines_period_check;
alter table public.coffee_sales drop constraint if exists coffee_sales_period_key, drop constraint if exists coffee_sales_period_check;
alter table public.sales_history drop constraint if exists sales_history_period_key, drop constraint if exists sales_history_period_check;
alter table public.inv_sales_lines drop column if exists period;
alter table public.coffee_sales drop column if exists period;
alter table public.sales_history drop column if exists period;
alter table public.inv_sales_lines add constraint inv_sales_lines_company_id_sold_on_pos_code_key unique (company_id, sold_on, pos_code);
alter table public.coffee_sales add constraint coffee_sales_company_id_sold_on_pos_code_key unique (company_id, sold_on, pos_code);
alter table public.sales_history add constraint sales_history_company_id_sold_on_pos_code_key unique (company_id, sold_on, pos_code);

commit;
