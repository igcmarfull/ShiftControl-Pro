-- Centro de Control de Efectivo: reportes iTam, depósitos Brink's, sobres del buzón, custodia y cierre de jornadas.
--
--   1. cash_imports: un registro por archivo importado (iTam o Brink's) con su huella SHA-256. El mismo archivo no
--      se importa dos veces mientras su importación siga vigente. Anular una importación deja el registro y su motivo.
--   2. cash_itam_lines: efectivo esperado y ventas por trabajadora y medio de pago, de cada reporte iTam (cierre).
--   3. cash_brinks_tx: transacciones Brink's, una por ID de transacción y empresa. Guarda la hora del depósito, la
--      fecha de abono, la hora Brink's, la jornada operativa y el turno asignados, y a quién se atribuye:
--      trabajadora (rinde su venta), custodia (administración deposita dinero de sobres: es una transferencia,
--      no una rendición), otro (no es venta de isla) o sin_atribuir.
--   4. cash_aliases: equivalencias confirmadas a mano entre un nombre o ID de los reportes y una trabajadora.
--   5. cash_envelopes: sobres del buzón metálico (folio interno único por empresa), con monto declarado y contado.
--   6. cash_custody_moves y cash_custody_links: saldo inicial y otras salidas de la custodia, y qué parte de cada
--      sobre fue en cada transferencia a Brink's (una transferencia puede llevar varios sobres y un sobre puede ir
--      en partes).
--   7. cash_adjustments: ajustes documentados que requieren aprobación.
--   8. cash_days: estado guardado de una jornada (en revisión o cerrada por gerencia) con la foto de los totales al
--      cerrar. Los estados «sin información», «pendiente» y «cuadrada» se calculan en la pantalla.
--
-- Todo es solo del administrador: las tablas se leen por RLS y se escriben únicamente con las funciones de abajo,
-- que dejan registro en inv_audit. Nada se borra: las correcciones son anulaciones con motivo. Una jornada cerrada no
-- acepta cambios hasta que se reabre con motivo. La conciliación se calcula en src/modules/cash-control/cash-calc.js.
-- Los registros antiguos de app_state (Depósitos y arqueo) no se tocan.
-- Reversión: supabase/rollback/20261210120000_cash_control.rollback.sql

-- ---------------------------------------------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------------------------------------------
create table public.cash_imports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('itam', 'brinks')),
  file_name text not null check (length(file_name) between 1 and 200),
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  closure text check (closure is null or length(closure) <= 40),
  operational_date date,
  period_from date,
  period_to date,
  rows_count integer not null default 0,
  total bigint not null default 0,
  created_by uuid not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  check (kind <> 'itam' or (operational_date is not null and closure is not null))
);
create unique index cash_imports_file_live on public.cash_imports (company_id, kind, file_hash) where voided_at is null;
create unique index cash_imports_closure_live on public.cash_imports (company_id, closure) where kind = 'itam' and voided_at is null;
create index cash_imports_company_idx on public.cash_imports (company_id, created_at desc);

create table public.cash_itam_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  import_id uuid not null references public.cash_imports (id),
  operational_date date not null,
  worker_name text not null check (length(worker_name) between 1 and 120),
  employee_id text check (employee_id is null or length(employee_id) between 1 and 100),
  method text not null check (length(method) between 1 and 60),
  sales bigint not null default 0,
  cash bigint not null default 0,
  unique (import_id, worker_name, method)
);
create index cash_itam_lines_day_idx on public.cash_itam_lines (company_id, operational_date);

create table public.cash_brinks_tx (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  import_id uuid not null references public.cash_imports (id),
  tx_id text not null check (length(tx_id) between 1 and 60),
  machine text,
  point text,
  service text,
  user_ref text not null check (length(user_ref) between 1 and 30),
  user_name text not null check (length(user_name) between 1 and 120),
  amount bigint not null check (amount > 0 and amount <= 100000000),
  dc bigint not null default 0,
  started_at timestamp not null,
  ended_at timestamp,
  brinks_at timestamp,
  deposit_date date,
  operational_date date not null,
  shift text check (shift in ('A', 'B', 'C')),
  kind text not null default 'sin_atribuir' check (kind in ('trabajadora', 'custodia', 'otro', 'sin_atribuir')),
  employee_id text check (employee_id is null or length(employee_id) between 1 and 100),
  attributed_by uuid,
  attributed_at timestamptz,
  voided_at timestamptz,
  unique (company_id, tx_id),
  check (kind <> 'trabajadora' or employee_id is not null)
);
create index cash_brinks_tx_day_idx on public.cash_brinks_tx (company_id, operational_date);

create table public.cash_aliases (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  source text not null check (source in ('itam', 'brinks')),
  key text not null check (length(key) between 3 and 140),
  employee_id text not null check (length(employee_id) between 1 and 100),
  active boolean not null default true,
  confirmed_by uuid not null,
  confirmed_by_name text,
  updated_at timestamptz not null default now(),
  unique (company_id, source, key)
);

create table public.cash_envelopes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  folio text not null check (length(folio) between 1 and 40),
  employee_id text not null check (length(employee_id) between 1 and 100),
  operational_date date not null,
  shift text check (shift in ('A', 'B', 'C')),
  declared bigint not null check (declared >= 0 and declared <= 100000000),
  counted bigint check (counted is null or (counted >= 0 and counted <= 100000000)),
  status text not null default 'recibido' check (status in ('recibido', 'verificado', 'observado', 'anulado')),
  notes text check (notes is null or length(notes) <= 500),
  photo_path text check (photo_path is null or length(photo_path) <= 300),
  received_on date not null,
  received_by uuid not null,
  received_by_name text,
  created_at timestamptz not null default now(),
  verified_by uuid,
  verified_by_name text,
  verified_at timestamptz,
  void_reason text,
  unique (company_id, folio),
  check (status not in ('verificado', 'observado') or counted is not null)
);
create index cash_envelopes_day_idx on public.cash_envelopes (company_id, operational_date);

create table public.cash_custody_moves (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('inicial', 'salida')),
  moved_on date not null,
  amount bigint not null check (amount > 0 and amount <= 1000000000),
  reason text not null check (length(reason) between 3 and 300),
  created_by uuid not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  void_reason text
);
create unique index cash_custody_one_initial on public.cash_custody_moves (company_id) where kind = 'inicial' and voided_at is null;

create table public.cash_custody_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  brinks_tx uuid not null references public.cash_brinks_tx (id),
  envelope_id uuid not null references public.cash_envelopes (id),
  amount bigint not null check (amount > 0),
  created_by uuid not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  void_reason text
);
create index cash_custody_links_tx_idx on public.cash_custody_links (brinks_tx);
create index cash_custody_links_env_idx on public.cash_custody_links (envelope_id);

create table public.cash_adjustments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  employee_id text not null check (length(employee_id) between 1 and 100),
  operational_date date not null,
  amount bigint not null check (amount <> 0 and abs(amount) <= 100000000),
  reason text not null check (length(reason) between 5 and 500),
  document_ref text check (document_ref is null or length(document_ref) <= 200),
  status text not null default 'pendiente' check (status in ('pendiente', 'aprobado', 'rechazado')),
  requested_by uuid not null,
  requested_by_name text,
  requested_at timestamptz not null default now(),
  decided_by uuid,
  decided_by_name text,
  decided_at timestamptz,
  decision_note text
);

create table public.cash_days (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  operational_date date not null,
  status text not null check (status in ('pendiente', 'en_revision', 'cerrada')),
  snapshot jsonb,
  note text,
  updated_by uuid not null,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  unique (company_id, operational_date)
);

-- Nada de esto se borra: las correcciones son anulaciones con motivo.
do $$
declare t text;
begin
  foreach t in array array['cash_imports', 'cash_itam_lines', 'cash_brinks_tx', 'cash_aliases', 'cash_envelopes',
                           'cash_custody_moves', 'cash_custody_links', 'cash_adjustments', 'cash_days'] loop
    execute format('create trigger %I before delete on public.%I for each row execute function public.inv_block_change()', t || '_no_delete', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function public.inv_block_change()', t || '_no_truncate', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select on table public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_company_admin(company_id))', t || '_select', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Ayudas internas (no se pueden llamar desde la aplicación)
-- ---------------------------------------------------------------------------------------------------------------
create function public.cash_admin(p_company_id uuid)
returns table (user_id uuid, user_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare a record;
begin
  select * into a from public.inv_actor(p_company_id);
  if a.role <> 'ADMIN' then
    perform public.inv_fail('forbidden', 'Solo el administrador maneja el control de efectivo.', null, '42501');
  end if;
  return query select a.user_id, a.user_name;
end;
$$;

-- Falla si la jornada está cerrada por gerencia.
create function public.cash_day_check(p_company_id uuid, p_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.cash_days d where d.company_id = p_company_id and d.operational_date = p_date and d.status = 'cerrada') then
    perform public.inv_fail('day_closed', format('La jornada del %s está cerrada. Reábrela con un motivo para cambiarla.', to_char(p_date, 'DD-MM-YYYY')),
      jsonb_build_object('date', p_date));
  end if;
end;
$$;

create function public.cash_valid_date(p_date date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_date is not null and p_date >= date '2020-01-01' and p_date <= (now() at time zone 'America/Santiago')::date + 1;
$$;

revoke all on function public.cash_admin(uuid) from public, anon, authenticated;
revoke all on function public.cash_day_check(uuid, date) from public, anon, authenticated;
revoke all on function public.cash_valid_date(date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Importaciones
-- ---------------------------------------------------------------------------------------------------------------
-- p_meta: {file_name, file_hash, closure, operational_date}
-- p_lines: [{worker, employee_id, method, sales, cash}]
-- Si el mismo archivo ya está importado devuelve {duplicate:true} sin cambiar nada.
create function public.cash_import_itam(p_company_id uuid, p_meta jsonb, p_lines jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  e jsonb;
  v_hash text := lower(p_meta->>'file_hash');
  v_date date;
  v_closure text := nullif(trim(p_meta->>'closure'), '');
  v_imp uuid;
  v_n integer := 0;
  v_total bigint := 0;
  v_cash bigint;
  v_sales bigint;
begin
  select * into a from public.cash_admin(p_company_id);
  select i.id into v_imp from public.cash_imports i
   where i.company_id = p_company_id and i.kind = 'itam' and i.file_hash = v_hash and i.voided_at is null;
  if found then
    return jsonb_build_object('duplicate', true, 'import_id', v_imp);
  end if;
  begin
    v_date := (p_meta->>'operational_date')::date;
  exception when others then
    perform public.inv_fail('invalid_date', 'La jornada del reporte no es una fecha válida.');
  end;
  if not public.cash_valid_date(v_date) then
    perform public.inv_fail('invalid_date', 'La jornada del reporte no puede ser futura.');
  end if;
  if v_closure is null then
    perform public.inv_fail('closure_required', 'El reporte no trae el número de cierre.');
  end if;
  if exists (select 1 from public.cash_imports i where i.company_id = p_company_id and i.kind = 'itam'
               and i.closure = v_closure and i.voided_at is null) then
    perform public.inv_fail('closure_exists', format('El cierre %s ya está importado con otro archivo. Anula esa importación para reemplazarlo.', v_closure));
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    perform public.inv_fail('lines_required', 'El reporte no trae líneas.');
  end if;
  if jsonb_array_length(p_lines) > 1000 then
    perform public.inv_fail('too_many_lines', 'El reporte trae demasiadas líneas.');
  end if;
  perform public.cash_day_check(p_company_id, v_date);

  begin
    insert into public.cash_imports (company_id, kind, file_name, file_hash, closure, operational_date, period_from, period_to,
                                     created_by, created_by_name)
    values (p_company_id, 'itam', left(coalesce(nullif(p_meta->>'file_name', ''), 'reporte.xls'), 200), v_hash, v_closure,
            v_date, v_date, v_date, a.user_id, a.user_name)
    returning id into v_imp;
  exception when check_violation then
    perform public.inv_fail('invalid_file', 'Falta la huella del archivo.');
  end;

  for e in select * from jsonb_array_elements(p_lines) loop
    begin
      v_cash := coalesce((e->>'cash')::bigint, 0);
      v_sales := coalesce((e->>'sales')::bigint, 0);
      insert into public.cash_itam_lines (company_id, import_id, operational_date, worker_name, employee_id, method, sales, cash)
      values (p_company_id, v_imp, v_date, trim(e->>'worker'), nullif(e->>'employee_id', ''), trim(e->>'method'), v_sales, v_cash);
    exception
      when unique_violation then
        perform public.inv_fail('duplicate_line', format('%s aparece dos veces con %s.', e->>'worker', e->>'method'));
      when others then
        perform public.inv_fail('invalid_line', 'Hay una línea del reporte con nombre, medio de pago o monto que no se puede leer.');
    end;
    if abs(v_cash) > 100000000 or abs(v_sales) > 1000000000 then
      perform public.inv_fail('invalid_line', 'Hay un monto fuera de rango en el reporte.');
    end if;
    v_n := v_n + 1;
    v_total := v_total + v_cash;
  end loop;
  update public.cash_imports set rows_count = v_n, total = v_total where id = v_imp;
  perform public.inv_log(p_company_id, 'cash.import.itam', 'cash_import', v_imp,
    jsonb_build_object('date', v_date, 'closure', v_closure, 'lines', v_n, 'cash', v_total, 'file', p_meta->>'file_name'));
  return jsonb_build_object('duplicate', false, 'import_id', v_imp, 'lines', v_n, 'cash', v_total);
end;
$$;

-- p_meta: {file_name, file_hash}
-- p_txs: [{tx_id, machine, point, service, user_ref, user_name, amount, dc, started_at, ended_at, brinks_at,
--          deposit_date, operational_date, shift, kind, employee_id}]
-- Las transacciones que ya existen (o que vienen repetidas en el archivo) no se repiten ni se cambian: se cuentan
-- como omitidas. Si una trae otro monto u otra hora que la guardada, se rechaza todo el archivo. Si el mismo archivo ya está importado devuelve
-- {duplicate:true}.
create function public.cash_import_brinks(p_company_id uuid, p_meta jsonb, p_txs jsonb)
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
  v_old public.cash_brinks_tx;
  v_new integer := 0;
  v_skip integer := 0;
  v_total bigint := 0;
  v_amount bigint;
  v_start timestamp;
  v_day date;
  v_kind text;
  v_emp text;
  v_min date;
  v_max date;
begin
  select * into a from public.cash_admin(p_company_id);
  select i.id into v_imp from public.cash_imports i
   where i.company_id = p_company_id and i.kind = 'brinks' and i.file_hash = v_hash and i.voided_at is null;
  if found then
    return jsonb_build_object('duplicate', true, 'import_id', v_imp);
  end if;
  if jsonb_typeof(p_txs) <> 'array' or jsonb_array_length(p_txs) = 0 then
    perform public.inv_fail('lines_required', 'El archivo no trae transacciones.');
  end if;
  if jsonb_array_length(p_txs) > 3000 then
    perform public.inv_fail('too_many_lines', 'El archivo trae demasiadas transacciones. Sube un período más corto.');
  end if;
  begin
    insert into public.cash_imports (company_id, kind, file_name, file_hash, created_by, created_by_name)
    values (p_company_id, 'brinks', left(coalesce(nullif(p_meta->>'file_name', ''), 'historial.xlsx'), 200), v_hash, a.user_id, a.user_name)
    returning id into v_imp;
  exception when check_violation then
    perform public.inv_fail('invalid_file', 'Falta la huella del archivo.');
  end;

  for e in select * from jsonb_array_elements(p_txs) loop
    begin
      v_amount := (e->>'amount')::bigint;
      v_start := (e->>'started_at')::timestamp;
      v_day := (e->>'operational_date')::date;
    exception when others then
      perform public.inv_fail('invalid_line', 'Hay una transacción con monto o fecha que no se puede leer.');
    end;
    if not public.cash_valid_date(v_day) or v_start is null then
      perform public.inv_fail('invalid_date', 'Hay una transacción con fecha futura o no válida.');
    end if;
    v_kind := coalesce(nullif(e->>'kind', ''), 'sin_atribuir');
    v_emp := nullif(e->>'employee_id', '');
    if v_kind = 'trabajadora' and v_emp is null then v_kind := 'sin_atribuir'; end if;
    if v_kind <> 'trabajadora' then v_emp := null; end if;

    select * into v_old from public.cash_brinks_tx t where t.company_id = p_company_id and t.tx_id = e->>'tx_id';
    if found then
      if v_old.amount <> v_amount or v_old.started_at <> v_start then
        perform public.inv_fail('tx_conflict', format('La transacción %s ya existe con otro monto u hora. Revisa el archivo.', e->>'tx_id'));
      end if;
      if v_old.voided_at is null then
        v_skip := v_skip + 1;
        continue;
      end if;
      -- Estaba en una importación anulada: vuelve a quedar vigente con esta importación.
      perform public.cash_day_check(p_company_id, v_old.operational_date);
      update public.cash_brinks_tx set import_id = v_imp, voided_at = null where id = v_old.id;
      v_new := v_new + 1;
      v_total := v_total + v_amount;
      v_min := least(coalesce(v_min, v_old.operational_date), v_old.operational_date);
      v_max := greatest(coalesce(v_max, v_old.operational_date), v_old.operational_date);
      continue;
    end if;
    perform public.cash_day_check(p_company_id, v_day);
    begin
      insert into public.cash_brinks_tx (company_id, import_id, tx_id, machine, point, service, user_ref, user_name, amount, dc,
                                         started_at, ended_at, brinks_at, deposit_date, operational_date, shift, kind, employee_id,
                                         attributed_by, attributed_at)
      values (p_company_id, v_imp, e->>'tx_id', left(e->>'machine', 60), left(e->>'point', 120), left(e->>'service', 60),
              e->>'user_ref', trim(e->>'user_name'), v_amount, coalesce((e->>'dc')::bigint, 0), v_start,
              (e->>'ended_at')::timestamp, (e->>'brinks_at')::timestamp, (e->>'deposit_date')::date, v_day,
              nullif(e->>'shift', ''), v_kind, v_emp,
              case when v_kind <> 'sin_atribuir' then a.user_id end, case when v_kind <> 'sin_atribuir' then now() end);
    exception
      when unique_violation then
        perform public.inv_fail('duplicate_line', format('La transacción %s viene dos veces en el archivo.', e->>'tx_id'));
      when others then
        perform public.inv_fail('invalid_line', format('La transacción %s tiene datos que no se pueden guardar.', coalesce(e->>'tx_id', '(sin ID)')));
    end;
    v_new := v_new + 1;
    v_total := v_total + v_amount;
    v_min := least(coalesce(v_min, v_day), v_day);
    v_max := greatest(coalesce(v_max, v_day), v_day);
  end loop;

  update public.cash_imports set rows_count = v_new, total = v_total, period_from = v_min, period_to = v_max where id = v_imp;
  perform public.inv_log(p_company_id, 'cash.import.brinks', 'cash_import', v_imp,
    jsonb_build_object('nuevas', v_new, 'omitidas', v_skip, 'total', v_total, 'from', v_min, 'to', v_max, 'file', p_meta->>'file_name'));
  return jsonb_build_object('duplicate', false, 'import_id', v_imp, 'inserted', v_new, 'skipped', v_skip, 'total', v_total,
                            'from', v_min, 'to', v_max);
end;
$$;

-- Anula una importación: deja de contar, pero el registro y sus líneas quedan con el motivo.
create function public.cash_import_void(p_company_id uuid, p_import_id uuid, p_reason text)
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

-- ---------------------------------------------------------------------------------------------------------------
-- Atribución e identificación
-- ---------------------------------------------------------------------------------------------------------------
-- Cambia a quién se atribuye un depósito Brink's, su jornada o su turno. Si cambia de jornada, ambas deben estar
-- abiertas. Un depósito con sobres enlazados debe seguir siendo de custodia.
create function public.cash_brinks_attribute(p_company_id uuid, p_tx uuid, p_kind text, p_employee_id text,
                                             p_operational_date date, p_shift text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_brinks_tx;
  v_emp text := nullif(trim(coalesce(p_employee_id, '')), '');
  v_day date;
begin
  select * into a from public.cash_admin(p_company_id);
  select * into v from public.cash_brinks_tx t where t.id = p_tx and t.company_id = p_company_id and t.voided_at is null for update;
  if not found then perform public.inv_fail('not_found', 'El depósito no existe o está anulado.'); end if;
  if p_kind not in ('trabajadora', 'custodia', 'otro', 'sin_atribuir') then
    perform public.inv_fail('invalid_kind', 'Tipo de atribución no válido.');
  end if;
  if p_kind = 'trabajadora' and v_emp is null then
    perform public.inv_fail('employee_required', 'Elige la trabajadora.');
  end if;
  if p_kind <> 'trabajadora' then v_emp := null; end if;
  if p_shift is not null and p_shift not in ('A', 'B', 'C') then
    perform public.inv_fail('invalid_shift', 'El turno debe ser A, B o C.');
  end if;
  v_day := coalesce(p_operational_date, v.operational_date);
  if not public.cash_valid_date(v_day) then perform public.inv_fail('invalid_date', 'La jornada no es válida.'); end if;
  perform public.cash_day_check(p_company_id, v.operational_date);
  perform public.cash_day_check(p_company_id, v_day);
  if p_kind <> 'custodia' and exists (select 1 from public.cash_custody_links l where l.brinks_tx = p_tx and l.voided_at is null) then
    perform public.inv_fail('has_links', 'Este depósito lleva sobres de custodia. Quita esos enlaces antes de cambiarlo.');
  end if;
  update public.cash_brinks_tx
     set kind = p_kind, employee_id = v_emp, operational_date = v_day, shift = coalesce(p_shift, shift),
         attributed_by = a.user_id, attributed_at = now()
   where id = p_tx;
  perform public.inv_log(p_company_id, 'cash.brinks.attribute', 'cash_brinks_tx', p_tx,
    jsonb_build_object('tx', v.tx_id, 'amount', v.amount,
      'antes', jsonb_build_object('kind', v.kind, 'employee_id', v.employee_id, 'date', v.operational_date, 'shift', v.shift),
      'despues', jsonb_build_object('kind', p_kind, 'employee_id', v_emp, 'date', v_day, 'shift', coalesce(p_shift, v.shift)),
      'reason', nullif(trim(coalesce(p_reason, '')), '')));
  return jsonb_build_object('id', p_tx, 'kind', p_kind, 'employee_id', v_emp, 'operational_date', v_day);
end;
$$;

-- Confirma (o desactiva) una equivalencia entre un nombre o ID de un reporte y una trabajadora.
create function public.cash_alias_save(p_company_id uuid, p_source text, p_key text, p_employee_id text, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_aliases;
begin
  select * into a from public.cash_admin(p_company_id);
  if p_source not in ('itam', 'brinks') then perform public.inv_fail('invalid_source', 'Origen no válido.'); end if;
  if coalesce(p_key, '') !~ '^(id|nombre):.{1,130}$' then perform public.inv_fail('invalid_key', 'Equivalencia no válida.'); end if;
  if nullif(trim(coalesce(p_employee_id, '')), '') is null then perform public.inv_fail('employee_required', 'Elige la trabajadora.'); end if;
  insert into public.cash_aliases (company_id, source, key, employee_id, active, confirmed_by, confirmed_by_name)
  values (p_company_id, p_source, p_key, trim(p_employee_id), coalesce(p_active, true), a.user_id, a.user_name)
  on conflict (company_id, source, key) do update
    set employee_id = excluded.employee_id, active = excluded.active, confirmed_by = excluded.confirmed_by,
        confirmed_by_name = excluded.confirmed_by_name, updated_at = now()
  returning * into v;
  perform public.inv_log(p_company_id, 'cash.alias', 'cash_alias', v.id,
    jsonb_build_object('source', p_source, 'key', p_key, 'employee_id', v.employee_id, 'active', v.active));
  return to_jsonb(v) - 'confirmed_by';
end;
$$;

-- Identifica a una trabajadora de un reporte iTam ya importado (todas sus líneas de ese reporte).
create function public.cash_itam_identify(p_company_id uuid, p_import_id uuid, p_worker text, p_employee_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_imports;
  v_n integer;
begin
  select * into a from public.cash_admin(p_company_id);
  select * into v from public.cash_imports i where i.id = p_import_id and i.company_id = p_company_id and i.kind = 'itam' and i.voided_at is null;
  if not found then perform public.inv_fail('not_found', 'El reporte no existe o está anulado.'); end if;
  perform public.cash_day_check(p_company_id, v.operational_date);
  update public.cash_itam_lines set employee_id = nullif(trim(coalesce(p_employee_id, '')), '')
   where import_id = p_import_id and worker_name = p_worker;
  get diagnostics v_n = row_count;
  if v_n = 0 then perform public.inv_fail('not_found', 'Esa trabajadora no está en el reporte.'); end if;
  perform public.inv_log(p_company_id, 'cash.itam.identify', 'cash_import', p_import_id,
    jsonb_build_object('worker', p_worker, 'employee_id', nullif(trim(coalesce(p_employee_id, '')), ''), 'lines', v_n));
  return jsonb_build_object('lines', v_n);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Sobres del buzón
-- ---------------------------------------------------------------------------------------------------------------
-- p_env: {folio, employee_id, operational_date, shift, declared, counted, notes, photo_path, received_on}
-- Si viene «counted», el sobre queda verificado (contado = declarado) u observado (distinto) por quien lo registra.
create function public.cash_envelope_create(p_company_id uuid, p_env jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_envelopes;
  v_date date;
  v_recv date;
  v_decl bigint;
  v_count bigint;
begin
  select * into a from public.cash_admin(p_company_id);
  begin
    v_date := (p_env->>'operational_date')::date;
    v_recv := coalesce((p_env->>'received_on')::date, (now() at time zone 'America/Santiago')::date);
    v_decl := (p_env->>'declared')::bigint;
    v_count := (p_env->>'counted')::bigint;
  exception when others then
    perform public.inv_fail('invalid_envelope', 'Revisa la fecha y los montos del sobre.');
  end;
  if not public.cash_valid_date(v_date) or not public.cash_valid_date(v_recv) or v_recv < v_date then
    perform public.inv_fail('invalid_date', 'La jornada o la fecha de recepción no son válidas.');
  end if;
  if v_decl is null or v_decl < 0 then perform public.inv_fail('invalid_envelope', 'Falta el monto declarado.'); end if;
  if nullif(trim(coalesce(p_env->>'folio', '')), '') is null then perform public.inv_fail('folio_required', 'Falta el folio del sobre.'); end if;
  if nullif(trim(coalesce(p_env->>'employee_id', '')), '') is null then perform public.inv_fail('employee_required', 'Elige la trabajadora.'); end if;
  if exists (select 1 from public.cash_envelopes x where x.company_id = p_company_id and x.folio = trim(p_env->>'folio')) then
    perform public.inv_fail('folio_exists', format('El folio %s ya está registrado.', trim(p_env->>'folio')));
  end if;
  perform public.cash_day_check(p_company_id, v_date);
  begin
    insert into public.cash_envelopes (company_id, folio, employee_id, operational_date, shift, declared, counted, status, notes,
                                       photo_path, received_on, received_by, received_by_name, verified_by, verified_by_name, verified_at)
    values (p_company_id, trim(p_env->>'folio'), trim(p_env->>'employee_id'), v_date, nullif(p_env->>'shift', ''), v_decl, v_count,
            case when v_count is null then 'recibido' when v_count = v_decl then 'verificado' else 'observado' end,
            nullif(trim(coalesce(p_env->>'notes', '')), ''), nullif(p_env->>'photo_path', ''), v_recv, a.user_id, a.user_name,
            case when v_count is not null then a.user_id end, case when v_count is not null then a.user_name end,
            case when v_count is not null then now() end)
    returning * into v;
  exception when check_violation then
    perform public.inv_fail('invalid_envelope', 'Revisa el turno, los montos y las notas del sobre.');
  end;
  perform public.inv_log(p_company_id, 'cash.envelope.create', 'cash_envelope', v.id,
    jsonb_build_object('folio', v.folio, 'employee_id', v.employee_id, 'date', v.operational_date, 'shift', v.shift,
                       'declared', v.declared, 'counted', v.counted, 'status', v.status));
  return to_jsonb(v) - 'received_by' - 'verified_by';
end;
$$;

-- Registra el conteo de un sobre. Contado igual al declarado: verificado; distinto: observado (requiere nota).
create function public.cash_envelope_verify(p_company_id uuid, p_id uuid, p_counted bigint, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_envelopes;
  v_status text;
begin
  select * into a from public.cash_admin(p_company_id);
  select * into v from public.cash_envelopes x where x.id = p_id and x.company_id = p_company_id for update;
  if not found then perform public.inv_fail('not_found', 'El sobre no existe.'); end if;
  if v.status = 'anulado' then perform public.inv_fail('voided', 'El sobre está anulado.'); end if;
  if p_counted is null or p_counted < 0 or p_counted > 100000000 then perform public.inv_fail('invalid_amount', 'El monto contado no es válido.'); end if;
  perform public.cash_day_check(p_company_id, v.operational_date);
  if exists (select 1 from public.cash_custody_links l where l.envelope_id = p_id and l.voided_at is null)
     and p_counted < (select sum(l.amount) from public.cash_custody_links l where l.envelope_id = p_id and l.voided_at is null) then
    perform public.inv_fail('below_links', 'Ya se transfirió a Brink''s más de lo contado en este sobre.');
  end if;
  v_status := case when p_counted = v.declared then 'verificado' else 'observado' end;
  if v_status = 'observado' and length(trim(coalesce(p_note, ''))) < 5 then
    perform public.inv_fail('note_required', 'El conteo no coincide con lo declarado: escribe una nota.');
  end if;
  update public.cash_envelopes
     set counted = p_counted, status = v_status, verified_by = a.user_id, verified_by_name = a.user_name, verified_at = now(),
         notes = case when nullif(trim(coalesce(p_note, '')), '') is null then notes
                      else left(concat_ws(' · ', notes, trim(p_note)), 500) end
   where id = p_id
  returning * into v;
  perform public.inv_log(p_company_id, 'cash.envelope.verify', 'cash_envelope', p_id,
    jsonb_build_object('folio', v.folio, 'declared', v.declared, 'counted', p_counted, 'status', v_status, 'note', nullif(trim(coalesce(p_note, '')), '')));
  return to_jsonb(v) - 'received_by' - 'verified_by';
end;
$$;

create function public.cash_envelope_void(p_company_id uuid, p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_envelopes;
begin
  select * into a from public.cash_admin(p_company_id);
  if length(trim(coalesce(p_reason, ''))) < 5 then perform public.inv_fail('reason_required', 'Escribe el motivo de la anulación.'); end if;
  select * into v from public.cash_envelopes x where x.id = p_id and x.company_id = p_company_id for update;
  if not found then perform public.inv_fail('not_found', 'El sobre no existe.'); end if;
  if v.status = 'anulado' then perform public.inv_fail('voided', 'El sobre ya estaba anulado.'); end if;
  perform public.cash_day_check(p_company_id, v.operational_date);
  if exists (select 1 from public.cash_custody_links l where l.envelope_id = p_id and l.voided_at is null) then
    perform public.inv_fail('has_links', 'El sobre está enlazado a una transferencia a Brink''s. Quita ese enlace primero.');
  end if;
  update public.cash_envelopes set status = 'anulado', void_reason = trim(p_reason) where id = p_id;
  perform public.inv_log(p_company_id, 'cash.envelope.void', 'cash_envelope', p_id,
    jsonb_build_object('folio', v.folio, 'status_antes', v.status, 'reason', trim(p_reason)));
  return jsonb_build_object('id', p_id, 'status', 'anulado');
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Custodia
-- ---------------------------------------------------------------------------------------------------------------
create function public.cash_custody_move(p_company_id uuid, p_kind text, p_moved_on date, p_amount bigint, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_custody_moves;
begin
  select * into a from public.cash_admin(p_company_id);
  if p_kind not in ('inicial', 'salida') then perform public.inv_fail('invalid_kind', 'Tipo de movimiento no válido.'); end if;
  if not public.cash_valid_date(p_moved_on) then perform public.inv_fail('invalid_date', 'La fecha no es válida.'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000000 then perform public.inv_fail('invalid_amount', 'El monto debe ser mayor que cero.'); end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then perform public.inv_fail('reason_required', 'Escribe el motivo.'); end if;
  if p_kind = 'inicial' and exists (select 1 from public.cash_custody_moves m where m.company_id = p_company_id and m.kind = 'inicial' and m.voided_at is null) then
    perform public.inv_fail('initial_exists', 'Ya hay un saldo inicial. Anúlalo con un motivo para cambiarlo.');
  end if;
  perform public.cash_day_check(p_company_id, p_moved_on);
  insert into public.cash_custody_moves (company_id, kind, moved_on, amount, reason, created_by, created_by_name)
  values (p_company_id, p_kind, p_moved_on, p_amount, trim(p_reason), a.user_id, a.user_name)
  returning * into v;
  perform public.inv_log(p_company_id, 'cash.custody.move', 'cash_custody_move', v.id,
    jsonb_build_object('kind', p_kind, 'date', p_moved_on, 'amount', p_amount, 'reason', trim(p_reason)));
  return to_jsonb(v) - 'created_by';
end;
$$;

create function public.cash_custody_move_void(p_company_id uuid, p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_custody_moves;
begin
  select * into a from public.cash_admin(p_company_id);
  if length(trim(coalesce(p_reason, ''))) < 5 then perform public.inv_fail('reason_required', 'Escribe el motivo de la anulación.'); end if;
  select * into v from public.cash_custody_moves m where m.id = p_id and m.company_id = p_company_id for update;
  if not found or v.voided_at is not null then perform public.inv_fail('not_found', 'El movimiento no existe o ya está anulado.'); end if;
  perform public.cash_day_check(p_company_id, v.moved_on);
  update public.cash_custody_moves set voided_at = now(), void_reason = trim(p_reason) where id = p_id;
  perform public.inv_log(p_company_id, 'cash.custody.move.void', 'cash_custody_move', p_id,
    jsonb_build_object('kind', v.kind, 'amount', v.amount, 'reason', trim(p_reason)));
  return jsonb_build_object('id', p_id, 'voided', true);
end;
$$;

-- Enlaza parte de un sobre a una transferencia de custodia a Brink's. Lo enlazado no puede pasar del monto de la
-- transferencia ni de lo que tiene el sobre (contado, o declarado si aún no se cuenta).
create function public.cash_custody_link(p_company_id uuid, p_tx uuid, p_envelope_id uuid, p_amount bigint)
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

create function public.cash_custody_link_void(p_company_id uuid, p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  l public.cash_custody_links;
  v_day date;
begin
  select * into a from public.cash_admin(p_company_id);
  if length(trim(coalesce(p_reason, ''))) < 5 then perform public.inv_fail('reason_required', 'Escribe el motivo.'); end if;
  select * into l from public.cash_custody_links x where x.id = p_id and x.company_id = p_company_id for update;
  if not found or l.voided_at is not null then perform public.inv_fail('not_found', 'El enlace no existe o ya está anulado.'); end if;
  select t.operational_date into v_day from public.cash_brinks_tx t where t.id = l.brinks_tx;
  perform public.cash_day_check(p_company_id, v_day);
  update public.cash_custody_links set voided_at = now(), void_reason = trim(p_reason) where id = p_id;
  perform public.inv_log(p_company_id, 'cash.custody.link.void', 'cash_custody_link', p_id,
    jsonb_build_object('amount', l.amount, 'reason', trim(p_reason)));
  return jsonb_build_object('id', p_id, 'voided', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Ajustes
-- ---------------------------------------------------------------------------------------------------------------
-- p_adj: {employee_id, operational_date, amount, reason, document_ref}. amount > 0 rebaja la diferencia pendiente.
create function public.cash_adjustment_request(p_company_id uuid, p_adj jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_adjustments;
begin
  select * into a from public.cash_admin(p_company_id);
  begin
    if not public.cash_valid_date((p_adj->>'operational_date')::date) then
      perform public.inv_fail('invalid_date', 'La jornada no es válida.');
    end if;
    perform public.cash_day_check(p_company_id, (p_adj->>'operational_date')::date);
    insert into public.cash_adjustments (company_id, employee_id, operational_date, amount, reason, document_ref, requested_by, requested_by_name)
    values (p_company_id, trim(p_adj->>'employee_id'), (p_adj->>'operational_date')::date, (p_adj->>'amount')::bigint,
            trim(p_adj->>'reason'), nullif(trim(coalesce(p_adj->>'document_ref', '')), ''), a.user_id, a.user_name)
    returning * into v;
  exception when sqlstate '22P02' or sqlstate '22007' or sqlstate '22008' or sqlstate '22003' or sqlstate '23514' or sqlstate '23502' then
    perform public.inv_fail('invalid_adjustment', 'El ajuste necesita trabajadora, jornada, un monto distinto de cero y un motivo de al menos 5 letras.');
  end;
  perform public.inv_log(p_company_id, 'cash.adjustment.request', 'cash_adjustment', v.id,
    jsonb_build_object('employee_id', v.employee_id, 'date', v.operational_date, 'amount', v.amount, 'reason', v.reason, 'document', v.document_ref));
  return to_jsonb(v) - 'requested_by';
end;
$$;

create function public.cash_adjustment_decide(p_company_id uuid, p_id uuid, p_status text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_adjustments;
begin
  select * into a from public.cash_admin(p_company_id);
  if p_status not in ('aprobado', 'rechazado') then perform public.inv_fail('invalid_status', 'Decisión no válida.'); end if;
  select * into v from public.cash_adjustments x where x.id = p_id and x.company_id = p_company_id for update;
  if not found then perform public.inv_fail('not_found', 'El ajuste no existe.'); end if;
  if v.status <> 'pendiente' then perform public.inv_fail('already_decided', 'El ajuste ya fue decidido.'); end if;
  if p_status = 'rechazado' and length(trim(coalesce(p_note, ''))) < 5 then
    perform public.inv_fail('note_required', 'Escribe por qué se rechaza.');
  end if;
  perform public.cash_day_check(p_company_id, v.operational_date);
  update public.cash_adjustments
     set status = p_status, decided_by = a.user_id, decided_by_name = a.user_name, decided_at = now(),
         decision_note = nullif(trim(coalesce(p_note, '')), '')
   where id = p_id
  returning * into v;
  perform public.inv_log(p_company_id, 'cash.adjustment.decide', 'cash_adjustment', p_id,
    jsonb_build_object('status', p_status, 'amount', v.amount, 'note', v.decision_note, 'same_user', v.requested_by = a.user_id));
  return to_jsonb(v) - 'requested_by' - 'decided_by';
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Jornadas
-- ---------------------------------------------------------------------------------------------------------------
-- p_action: 'revision' (marca en revisión), 'pendiente' (quita la marca), 'cierre' (cierra con la foto de los
-- totales) o 'reapertura' (reabre una cerrada: exige motivo). Cada cambio queda en la auditoría.
create function public.cash_day_set(p_company_id uuid, p_date date, p_action text, p_note text, p_snapshot jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  v public.cash_days;
  v_before text;
  v_status text;
begin
  select * into a from public.cash_admin(p_company_id);
  if not public.cash_valid_date(p_date) then perform public.inv_fail('invalid_date', 'La jornada no es válida.'); end if;
  select * into v from public.cash_days d where d.company_id = p_company_id and d.operational_date = p_date for update;
  v_before := coalesce(v.status, 'pendiente');
  if p_action = 'cierre' then
    if v_before = 'cerrada' then perform public.inv_fail('day_closed', 'La jornada ya está cerrada.'); end if;
    if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then
      perform public.inv_fail('snapshot_required', 'Falta la foto de los totales de la jornada.');
    end if;
    v_status := 'cerrada';
  elsif p_action = 'reapertura' then
    if v_before <> 'cerrada' then perform public.inv_fail('not_closed', 'La jornada no está cerrada.'); end if;
    if length(trim(coalesce(p_note, ''))) < 5 then perform public.inv_fail('reason_required', 'Escribe el motivo de la reapertura.'); end if;
    v_status := 'en_revision';
  elsif p_action in ('revision', 'pendiente') then
    if v_before = 'cerrada' then
      perform public.inv_fail('day_closed', 'La jornada está cerrada. Reábrela con un motivo.');
    end if;
    v_status := case when p_action = 'revision' then 'en_revision' else 'pendiente' end;
  else
    perform public.inv_fail('invalid_action', 'Acción no válida.');
  end if;
  insert into public.cash_days (company_id, operational_date, status, snapshot, note, updated_by, updated_by_name)
  values (p_company_id, p_date, v_status, case when v_status = 'cerrada' then p_snapshot end, nullif(trim(coalesce(p_note, '')), ''),
          a.user_id, a.user_name)
  on conflict (company_id, operational_date) do update
    set status = excluded.status,
        snapshot = case when excluded.status = 'cerrada' then excluded.snapshot else public.cash_days.snapshot end,
        note = excluded.note, updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name, updated_at = now()
  returning * into v;
  perform public.inv_log(p_company_id, 'cash.day.' || p_action, 'cash_day', v.id,
    jsonb_build_object('date', p_date, 'antes', v_before, 'despues', v_status, 'note', nullif(trim(coalesce(p_note, '')), ''),
                       'snapshot', case when v_status = 'cerrada' then p_snapshot end));
  return to_jsonb(v) - 'updated_by';
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Permisos de las funciones públicas
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'cash_import_itam(uuid, jsonb, jsonb)', 'cash_import_brinks(uuid, jsonb, jsonb)', 'cash_import_void(uuid, uuid, text)',
    'cash_brinks_attribute(uuid, uuid, text, text, date, text, text)', 'cash_alias_save(uuid, text, text, text, boolean)',
    'cash_itam_identify(uuid, uuid, text, text)', 'cash_envelope_create(uuid, jsonb)', 'cash_envelope_verify(uuid, uuid, bigint, text)',
    'cash_envelope_void(uuid, uuid, text)', 'cash_custody_move(uuid, text, date, bigint, text)', 'cash_custody_move_void(uuid, uuid, text)',
    'cash_custody_link(uuid, uuid, uuid, bigint)', 'cash_custody_link_void(uuid, uuid, text)', 'cash_adjustment_request(uuid, jsonb)',
    'cash_adjustment_decide(uuid, uuid, text, text)', 'cash_day_set(uuid, date, text, text, jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
