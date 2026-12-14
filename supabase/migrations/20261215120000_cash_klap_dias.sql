-- Control de efectivo: Klap de la tienda sumado por día en el servidor.
--
-- La pantalla pedía cada transacción Klap del mes (unas 200 al día) y el servidor entrega como máximo 1.000 filas por
-- consulta: el mes se veía incompleto sin aviso. cash_klap_days devuelve, para un rango de fechas de venta, una fila
-- por fecha de venta y fecha de pago con la cantidad y las sumas, usando por código MC la transacción del archivo
-- vigente más reciente (igual que antes hacía la pantalla).
--
-- Es de solo lectura y corre con los permisos de quien la llama (security invoker): la RLS de cash_klap_tx y
-- cash_imports sigue decidiendo qué ve cada uno (solo el administrador de la empresa).
-- Reversión: supabase/rollback/20261215120000_cash_klap_dias.rollback.sql

create function public.cash_klap_days(p_company_id uuid, p_from date, p_to date)
returns table (sale_date date, payment_date date, n integer, total bigint, commission bigint, paid bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with t as (
    select distinct on (k.code) k.sale_date, k.payment_date, k.total, k.commission, k.paid
      from public.cash_klap_tx k
      join public.cash_imports i on i.id = k.import_id
     where k.company_id = p_company_id and i.company_id = p_company_id and i.kind = 'klap' and i.voided_at is null
       and k.sale_date between p_from and p_to
     order by k.code, i.created_at desc, i.id desc
  )
  select t.sale_date, t.payment_date, count(*)::integer, sum(t.total)::bigint, sum(t.commission)::bigint, sum(t.paid)::bigint
    from t
   group by t.sale_date, t.payment_date
   order by t.sale_date, t.payment_date;
$$;
revoke all on function public.cash_klap_days(uuid, date, date) from public, anon;
grant execute on function public.cash_klap_days(uuid, date, date) to authenticated;
