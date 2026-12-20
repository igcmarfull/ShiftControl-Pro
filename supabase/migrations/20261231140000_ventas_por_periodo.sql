-- Ventas del POS por período del controlador.
--
-- El «Informe de Ventas por Artículos» se saca por período (el controlador corta cerca de las 23:00, a veces
-- dos o tres veces en un día) y trae cada venta con su fecha contable. Un mismo día queda repartido en dos
-- o más archivos: hasta ahora el segundo chocaba con el primero («otra cantidad, no se toca») y esa parte
-- de las ventas no se descontaba del stock.
--
-- Cambio aditivo:
--   1. inv_sales_lines, coffee_sales y sales_history ganan la columna period ('' = sin período, como hasta
--      ahora; o 'AAAA-MM-DDTHH:MI/AAAA-MM-DDTHH:MI', desde el inicio del primer período hasta el fin del
--      último del archivo). Una fila por empresa, fecha, código y período.
--   2. inv_apply_sales y sales_history_save aceptan 'period' en cada línea. Para cada fecha y código:
--        - un período que no se cruza con los ya cargados se suma aparte;
--        - el mismo período, o uno con el mismo inicio y un fin posterior (el período estaba abierto
--          cuando se sacó el informe), o una fila sin período (cargada antes de este cambio): si trae más
--          unidades se descuenta solo la diferencia y la fila pasa a ese período; si trae las mismas, ya
--          estaba; si trae menos, se informa y no se toca;
--        - un período que se cruza de otra forma con uno ya cargado (un archivo que junta períodos que ya
--          se subieron por separado) no se aplica: se cuenta en 'overlap'.
--      Las líneas sin período siguen la regla anterior.
-- Las pantallas ya suman las filas por día, así que no cambian.
--
-- Reversión: supabase/rollback/20261231140000_ventas_por_periodo.rollback.sql

alter table public.inv_sales_lines add column if not exists period text not null default '';
alter table public.coffee_sales add column if not exists period text not null default '';
alter table public.sales_history add column if not exists period text not null default '';

do $$
declare t text; c record;
begin
  foreach t in array array['inv_sales_lines', 'coffee_sales', 'sales_history'] loop
    -- Quita la unicidad por (empresa, fecha, código), sea cual sea su nombre.
    for c in
      select con.conname from pg_constraint con
      where con.conrelid = ('public.' || t)::regclass and con.contype = 'u'
        and (select array_agg(a.attname::text order by a.attname) from pg_attribute a
             where a.attrelid = con.conrelid and a.attnum = any(con.conkey)) = array['company_id', 'pos_code', 'sold_on']
    loop
      execute format('alter table public.%I drop constraint %I', t, c.conname);
    end loop;
    if not exists (select 1 from pg_constraint where conrelid = ('public.' || t)::regclass and conname = t || '_period_key') then
      execute format('alter table public.%I add constraint %I unique (company_id, sold_on, pos_code, period)', t, t || '_period_key');
    end if;
    if not exists (select 1 from pg_constraint where conrelid = ('public.' || t)::regclass and conname = t || '_period_check') then
      execute format($f$alter table public.%I add constraint %I check (period = '' or (period ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' and split_part(period, '/', 1) <= split_part(period, '/', 2)))$f$, t, t || '_period_check');
    end if;
  end loop;
end $$;

-- Relación entre un período ya cargado (p_old) y el del archivo (p_new). Los textos ISO se comparan como texto.
create or replace function public.sales_period_rel(p_old text, p_new text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_old = p_new then 'same'
    when p_old = '' then 'legacy'
    when p_new = '' then 'cross'
    when split_part(p_old, '/', 1) = split_part(p_new, '/', 1) and split_part(p_old, '/', 2) < split_part(p_new, '/', 2) then 'extends'
    when split_part(p_old, '/', 2) <= split_part(p_new, '/', 1) or split_part(p_new, '/', 2) <= split_part(p_old, '/', 1) then 'apart'
    when split_part(p_old, '/', 1) <= split_part(p_new, '/', 1) and split_part(p_new, '/', 2) <= split_part(p_old, '/', 2) then 'inside'
    else 'cross'
  end
$$;
revoke all on function public.sales_period_rel(text, text) from public, anon;
grant execute on function public.sales_period_rel(text, text) to authenticated;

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
  r record;
  v_p public.inv_products;
  v_area text;
  v_opening date;
  v_available integer;
  v_take integer;
  v_target_id uuid;
  v_target_rank integer;
  v_target_qty integer;
  v_cross boolean;
  v_inside boolean;
  v_today date := (now() at time zone 'America/Santiago')::date;
  v_applied integer := 0;
  v_units integer := 0;
  v_already integer := 0;
  v_topped integer := 0;
  v_overlap integer := 0;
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
    select (e->>'date')::date as sold_on, trim(e->>'code') as code, coalesce(trim(e->>'period'), '') as period,
           sum((e->>'qty')::integer) as qty,
           nullif(sum(coalesce(nullif(e->>'amount', '')::bigint, 0)), 0) as amount,
           left(max(nullif(trim(e->>'name'), '')), 120) as name
    from jsonb_array_elements(p_lines) e
    group by 1, 2, 3
    order by 1, 2, 3
  loop
    if l.sold_on is null or l.code is null or l.code = '' or l.qty is null or l.qty <= 0 then
      perform public.inv_fail('invalid_line', 'Hay una línea de ventas con fecha, código o cantidad no válidos.');
    end if;
    if l.amount is not null and l.amount < 0 then
      perform public.inv_fail('invalid_line', 'Hay una línea de ventas con fecha, código o cantidad no válidos.');
    end if;
    if l.period <> '' and not (l.period ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'
                               and split_part(l.period, '/', 1) <= split_part(l.period, '/', 2)) then
      perform public.inv_fail('invalid_period', 'El período del informe no es válido.');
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
      v_target_id := null; v_target_rank := 0; v_cross := false; v_inside := false;
      for r in
        select s.id, public.sales_period_rel(s.period, l.period) as rel from public.coffee_sales s
        where s.company_id = p_company_id and s.sold_on = l.sold_on and s.pos_code = l.code
      loop
        if r.rel = 'cross' then v_cross := true;
        elsif r.rel = 'inside' then v_inside := true;
        elsif r.rel = 'same' and v_target_rank < 3 then v_target_id := r.id; v_target_rank := 3;
        elsif r.rel = 'extends' and v_target_rank < 2 then v_target_id := r.id; v_target_rank := 2;
        elsif r.rel = 'legacy' and l.period <> '' and v_target_rank < 1 then v_target_id := r.id; v_target_rank := 1;
        end if;
      end loop;
      if v_cross then v_overlap := v_overlap + 1; continue; end if;
      if v_target_id is not null then
        select * into v_cs from public.coffee_sales where id = v_target_id;
        if v_cs.qty = l.qty then
          -- Misma cantidad: si faltaba el monto o el nombre (días importados antes), se completan.
          if (v_cs.amount is null and l.amount is not null) or (v_cs.description is null and l.name is not null) or v_cs.period <> l.period then
            update public.coffee_sales
              set amount = coalesce(v_cs.amount, l.amount), description = coalesce(v_cs.description, l.name), period = l.period, request_id = p_request_id
              where id = v_cs.id;
            if (v_cs.amount is null and l.amount is not null) or (v_cs.description is null and l.name is not null) then
              v_machine_filled := v_machine_filled + 1;
            else
              v_already := v_already + 1;
            end if;
          else
            v_already := v_already + 1;
          end if;
        elsif l.qty > v_cs.qty then
          -- Las ventas de café no mueven stock: un informe más completo (más vasos) reemplaza la cantidad guardada.
          update public.coffee_sales
            set qty = l.qty, amount = coalesce(l.amount, v_cs.amount), description = coalesce(l.name, v_cs.description),
                period = l.period, request_id = p_request_id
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
      if v_inside then v_already := v_already + 1; continue; end if;
      if l.period = '' and exists (select 1 from public.coffee_sales s
                                   where s.company_id = p_company_id and s.sold_on = l.sold_on and s.pos_code = l.code) then
        v_overlap := v_overlap + 1; continue;
      end if;
      insert into public.coffee_sales (company_id, machine_id, sold_on, pos_code, period, qty, amount, description, request_id, created_by, created_by_name)
      values (p_company_id, v_machine, l.sold_on, l.code, l.period, l.qty, l.amount, l.name, p_request_id, a.user_id, a.user_name);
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

    v_target_id := null; v_target_rank := 0; v_target_qty := null; v_cross := false; v_inside := false;
    for r in
      select s.id, s.qty_reported, public.sales_period_rel(s.period, l.period) as rel from public.inv_sales_lines s
      where s.company_id = p_company_id and s.sold_on = l.sold_on and s.pos_code = l.code
    loop
      if r.rel = 'cross' then v_cross := true;
      elsif r.rel = 'inside' then v_inside := true;
      elsif r.rel = 'same' and v_target_rank < 3 then v_target_id := r.id; v_target_rank := 3; v_target_qty := r.qty_reported;
      elsif r.rel = 'extends' and v_target_rank < 2 then v_target_id := r.id; v_target_rank := 2; v_target_qty := r.qty_reported;
      elsif r.rel = 'legacy' and l.period <> '' and v_target_rank < 1 then v_target_id := r.id; v_target_rank := 1; v_target_qty := r.qty_reported;
      end if;
    end loop;
    if v_cross then v_overlap := v_overlap + 1; continue; end if;

    if v_target_id is not null then
      if v_target_qty = l.qty then
        v_already := v_already + 1;
      elsif l.qty < v_target_qty or l.period = '' then
        v_changed := v_changed || jsonb_build_object('code', l.code, 'name', v_p.name, 'date', l.sold_on,
          'before', v_target_qty, 'now', l.qty);
      else
        -- El informe trae más de lo cargado para el mismo período (o uno más largo): se descuenta la diferencia.
        select coalesce(sum(s.qty), 0)::integer into v_available from public.inv_stock s where s.product_id = v_p.id;
        v_take := least(l.qty - v_target_qty, v_available);
        if v_take > 0 then
          perform public.inv_consume(p_company_id, v_p.inventory_id, v_p.id, null, null, v_take, 'sale', 'Venta POS',
            null, to_char(l.sold_on, 'YYYY-MM-DD'), gen_random_uuid(), null, null, p_request_id);
        end if;
        update public.inv_sales_lines
          set qty_reported = l.qty, qty_applied = qty_applied + v_take, period = l.period, request_id = p_request_id
          where id = v_target_id;
        v_topped := v_topped + 1;
        v_units := v_units + v_take;
        if v_take < l.qty - v_target_qty then
          v_short := v_short || jsonb_build_object('code', l.code, 'name', v_p.name, 'date', l.sold_on,
            'sold', l.qty - v_target_qty, 'applied', v_take);
        end if;
      end if;
      continue;
    end if;
    if v_inside then v_already := v_already + 1; continue; end if;
    if l.period = '' and exists (select 1 from public.inv_sales_lines s
                                 where s.company_id = p_company_id and s.sold_on = l.sold_on and s.pos_code = l.code) then
      v_overlap := v_overlap + 1; continue;
    end if;

    select coalesce(sum(s.qty), 0)::integer into v_available from public.inv_stock s where s.product_id = v_p.id;
    v_take := least(l.qty, v_available);
    if v_take > 0 then
      perform public.inv_consume(p_company_id, v_p.inventory_id, v_p.id, null, null, v_take, 'sale', 'Venta POS',
        null, to_char(l.sold_on, 'YYYY-MM-DD'), gen_random_uuid(), null, null, p_request_id);
    end if;
    insert into public.inv_sales_lines (company_id, inventory_id, product_id, sold_on, pos_code, period, qty_reported, qty_applied,
                                        request_id, created_by, created_by_name)
    values (p_company_id, v_p.inventory_id, v_p.id, l.sold_on, l.code, l.period, l.qty, v_take, p_request_id, a.user_id, a.user_name);
    v_applied := v_applied + 1;
    v_units := v_units + v_take;
    if v_take < l.qty then
      v_short := v_short || jsonb_build_object('code', l.code, 'name', v_p.name, 'date', l.sold_on,
        'sold', l.qty, 'applied', v_take);
    end if;
  end loop;

  perform public.inv_log(p_company_id, 'sales.import', 'company', p_company_id,
    jsonb_build_object('lines', v_applied, 'units', v_units, 'short', jsonb_array_length(v_short), 'topped', v_topped,
      'overlap', v_overlap, 'machine_lines', v_machine_lines, 'machine_updated', v_machine_updated, 'machine_filled', v_machine_filled));
  v_result := jsonb_build_object(
    'applied_lines', v_applied, 'units_applied', v_units, 'already', v_already, 'changed', v_changed,
    'topped', v_topped, 'overlap', v_overlap,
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
  r record;
  v_p public.inv_products;
  v_area text;
  v_old public.sales_history;
  v_target_id uuid;
  v_target_rank integer;
  v_cross boolean;
  v_inside boolean;
  v_today date := (now() at time zone 'America/Santiago')::date;
  v_saved integer := 0;
  v_updated integer := 0;
  v_same integer := 0;
  v_lower integer := 0;
  v_overlap integer := 0;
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
    select (e->>'date')::date as sold_on, trim(e->>'code') as code, coalesce(trim(e->>'period'), '') as period,
           sum((e->>'qty')::integer) as qty, sum(coalesce(nullif(e->>'amount', '')::numeric, 0)) as amount
    from jsonb_array_elements(p_lines) e
    group by 1, 2, 3
    order by 1, 2, 3
  loop
    if l.sold_on is null or l.code is null or l.code = '' or l.qty is null or l.qty <= 0 or l.amount < 0 then
      perform public.inv_fail('invalid_line', 'Hay una línea de ventas con fecha, código, cantidad o monto no válidos.');
    end if;
    if l.period <> '' and not (l.period ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'
                               and split_part(l.period, '/', 1) <= split_part(l.period, '/', 2)) then
      perform public.inv_fail('invalid_period', 'El período del informe no es válido.');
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

    v_target_id := null; v_target_rank := 0; v_cross := false; v_inside := false;
    for r in
      select s.id, public.sales_period_rel(s.period, l.period) as rel from public.sales_history s
      where s.company_id = p_company_id and s.sold_on = l.sold_on and s.pos_code = l.code
    loop
      if r.rel = 'cross' then v_cross := true;
      elsif r.rel = 'inside' then v_inside := true;
      elsif r.rel = 'same' and v_target_rank < 3 then v_target_id := r.id; v_target_rank := 3;
      elsif r.rel = 'extends' and v_target_rank < 2 then v_target_id := r.id; v_target_rank := 2;
      elsif r.rel = 'legacy' and l.period <> '' and v_target_rank < 1 then v_target_id := r.id; v_target_rank := 1;
      end if;
    end loop;
    if v_cross then v_overlap := v_overlap + 1; continue; end if;

    if v_target_id is not null then
      select * into v_old from public.sales_history where id = v_target_id;
      if v_old.qty = l.qty and v_old.amount = round(l.amount) and v_old.period = l.period then v_same := v_same + 1; continue; end if;
      -- Sin período, repetir el archivo actualiza la fila como antes. Con período, uno con menos unidades no pisa lo guardado.
      if l.period <> '' and l.qty < v_old.qty then v_lower := v_lower + 1; continue; end if;
      update public.sales_history set qty = l.qty, amount = round(l.amount), period = l.period, inventory_id = v_p.inventory_id, updated_at = now()
      where id = v_old.id;
      v_updated := v_updated + 1;
      continue;
    end if;
    if v_inside then v_same := v_same + 1; continue; end if;
    if l.period = '' and exists (select 1 from public.sales_history s
                                 where s.company_id = p_company_id and s.sold_on = l.sold_on and s.pos_code = l.code) then
      v_overlap := v_overlap + 1; continue;
    end if;
    insert into public.sales_history (company_id, inventory_id, sold_on, pos_code, period, qty, amount, created_by, created_by_name)
    values (p_company_id, v_p.inventory_id, l.sold_on, l.code, l.period, l.qty, round(l.amount), a.user_id, a.user_name);
    v_saved := v_saved + 1;
  end loop;

  return jsonb_build_object('saved', v_saved, 'updated', v_updated, 'unchanged', v_same, 'lower', v_lower, 'overlap', v_overlap,
    'no_product', v_no_product, 'no_access', v_no_access, 'coffee', v_coffee);
end;
$$;
revoke all on function public.sales_history_save(uuid, jsonb) from public, anon;
grant execute on function public.sales_history_save(uuid, jsonb) to authenticated;
