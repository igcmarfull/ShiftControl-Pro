#!/usr/bin/env bash
# Verificación automática de la base: aplica todas las migraciones sobre un
# PostgreSQL vacío y ejecuta las pruebas supabase/tests/*_local.sql.
#
# SOLO PARA UNA BASE DESECHABLE. La base indicada se borra y se vuelve a crear.
#
# Uso (PostgreSQL 16 con un usuario que pueda crear bases):
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=... herramientas/verificar-supabase.sh [nombre_base]
#
# Termina con código 1 si una migración o una prueba falla. La usa
# .github/workflows/pruebas.yml.
set -uo pipefail

DB="${1:-shiftcontrol_pruebas}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

dropdb --if-exists "$DB" >/dev/null 2>&1
createdb "$DB" || { echo "No se pudo crear la base $DB"; exit 1; }

"${PSQL[@]}" -f "$ROOT/supabase/tests/compat_supabase_local.sql" >/dev/null || { echo "FALLA capa de compatibilidad"; exit 1; }

count=0
for migration in "$ROOT"/supabase/migrations/*.sql; do
  if ! out=$("${PSQL[@]}" -f "$migration" 2>&1); then
    echo "FALLA migración $(basename "$migration")"
    echo "$out" | grep -E "ERROR|DETAIL|CONTEXT" | head -5
    exit 1
  fi
  count=$((count + 1))
done
echo "Migraciones: $count aplicadas."

failed=0
for test in "$ROOT"/supabase/tests/*_local.sql; do
  name="$(basename "$test")"
  [ "$name" = "compat_supabase_local.sql" ] && continue
  out=$("${PSQL[@]}" -f "$test" 2>&1)
  status=$?
  passes=$(grep -c "PASS" <<<"$out")
  if [ $status -ne 0 ] || grep -q "FAIL" <<<"$out"; then
    echo "FALLA $name"
    grep -E "FAIL|ERROR" <<<"$out" | head -5 | sed 's/^psql:[^ ]* //'
    failed=$((failed + 1))
  else
    echo "ok    $name ($passes PASS)"
  fi
done

dropdb --if-exists "$DB" >/dev/null 2>&1

if [ $failed -ne 0 ]; then
  echo
  echo "$failed prueba(s) de la base fallaron."
  exit 1
fi
echo
echo "BASE: TODO OK"
