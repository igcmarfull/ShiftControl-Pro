-- Reversión de 20261229120000_turnos_disponibles.sql: quita las funciones de «Turnos disponibles».
-- El portal sigue funcionando sin la tarjeta de turnos disponibles. Los turnos
-- publicados quedan guardados en app_state.data.openShifts (no se borran).
begin;
drop function if exists public.worker_portal_take_shift(text, text, boolean);
drop function if exists public.worker_portal_open_shifts(text);
drop function if exists public.sc_open_shift_view(jsonb, jsonb, text);
drop function if exists public.sc_open_shift_check(jsonb, text, date, text, text);
drop function if exists public.sc_worked_shifts(jsonb, text, date, date);
drop function if exists public.sc_shift_bounds(jsonb, text, date);
commit;
