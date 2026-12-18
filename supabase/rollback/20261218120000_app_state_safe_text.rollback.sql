-- Reversión de 20261218120000_app_state_safe_text.sql.
--
-- Quita el trigger y las funciones. Los textos ya limpiados quedan así (el
-- cliente los muestra igual); el estado anterior está en
-- shiftcontrol_backup.app_state_before_safe_text si hiciera falta.

begin;
drop trigger if exists app_state_safe_text on public.app_state;
drop function if exists public.sc_app_state_safe_text();
drop function if exists public.sc_safe_text_json(jsonb);
commit;
