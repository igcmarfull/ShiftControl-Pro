-- Control de efectivo: resumen de estación de Aramco (iTam), por día calendario.
--
--   El «resumen de estación» que Aramco publica en iTam trae, por día y local: venta consignada, venta electrónica,
--   propina / vuelto, venta en efectivo, efectivo depositado (lo que Brink's le abonó a Aramco), ingresos manuales,
--   pago iTam (lo que la estación pagó para cubrir lo que faltó) y deuda en efectivo.
--
--   1. cash_imports acepta kind = 'aramco' (un registro por archivo, con su huella SHA-256; el mismo archivo no se
--      importa dos veces mientras siga vigente).
--   2. cash_aramco_days: una fila por día de cada archivo, tal como viene. Aramco reemplaza sus cifras a medida que
--      cierra los días, así que un archivo nuevo no corrige al anterior: la pantalla usa, para cada día, la
--      importación vigente más reciente. Un día con venta consignada 0 es un día que Aramco todavía no cierra.
--
-- Solo el administrador lo lee (RLS) y solo se escribe con cash_import_aramco, que deja registro en inv_audit.
-- Nada se borra: una importación se anula con cash_import_void (motivo obligatorio) y sus días dejan de usarse.
-- No toca las jornadas de la estación: Aramco cuenta por día calendario y el control de efectivo por jornada.
-- Reversión: supabase/rollback/20261211120000_cash_aramco.rollback.sql

alter table public.cash_imports drop constraint cash_imports_kind_check;
alter table public.cash_imports add constraint cash_imports_kind_check check (kind in ('itam', 'brinks', 'aramco'));

create table public.cash_aramco_days (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  import_id uuid not null references public.cash_imports (id),
  day date not null,
  local text check (local is null or length(local) <= 120),
  venta_consignada bigint not null default 0,
  venta_electronica bigint not null default 0,
  propina_vuelto bigint not null default 0,
  venta_efectivo bigint not null default 0,
  efectivo_depositado bigint not null default 0,
  ingresos_manuales bigint not null default 0,
  pago_itam bigint not null default 0,
  deuda_efectivo bigint not null default 0,
  unique (import_id, day)
);
create index cash_aramco_days_day_idx on public.cash_aramco_days (company_id, day);

create trigger cash_aramco_days_no_delete before delete on public.cash_aramco_days for each row execute function public.inv_block_change();
create trigger cash_aramco_days_no_truncate before truncate on public.cash_aramco_days for each statement execute function public.inv_block_change();
alter table public.cash_aramco_days enable row level security;
revoke all on table public.cash_aramco_days from anon, authenticated;
grant select on table public.cash_aramco_days to authenticated;
create policy cash_aramco_days_select on public.cash_aramco_days for select to authenticated using (public.is_company_admin(company_id));

-- p_meta: {file_name, file_hash}
-- p_days: [{day, local, venta_consignada, venta_electronica, propina_vuelto, venta_efectivo, efectivo_depositado,
--           ingresos_manuales, pago_itam, deuda_efectivo}]
-- Si el mismo archivo ya está importado devuelve {duplicate:true} sin cambiar nada.
create function public.cash_import_aramco(p_company_id uuid, p_meta jsonb, p_days jsonb)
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

revoke all on function public.cash_import_aramco(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.cash_import_aramco(uuid, jsonb, jsonb) to authenticated;
