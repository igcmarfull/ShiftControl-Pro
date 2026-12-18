-- Textos seguros en app_state, también en el servidor.
--
-- El cliente (src/app/state-manager.js, sanitizeState) cambia en todo texto
-- del estado los caracteres que permiten inyectar HTML por equivalentes
-- tipográficos: < > " ' y el & de una entidad (&quot;, &#39;...) pasan a
-- ‹ › ” ’ ＆. Esta migración hace lo mismo en el servidor:
--
-- 1. Respaldo de app_state en shiftcontrol_backup.
-- 2. public.sc_safe_text_json(jsonb): la misma regla, recorriendo el JSON
--    (las claves no se tocan, igual que en el cliente).
-- 3. Trigger antes de insertar o actualizar app_state.data: cubre la
--    escritura directa del administrador y save_area_app_state de las jefas.
--    Así nadie deja guardado código aunque llame a la API sin la app.
-- 4. Limpieza única de lo ya guardado, subiendo updated_at solo si cambió.
--    Además corrige una diferencia: la app de la jefa ya envía los textos
--    limpios y el servidor los tenía con el carácter original, así que
--    save_area_app_state los tomaba como cambios (una factura rechazada o
--    pendiente de su área volvía a «pendiente de aprobación»).
--
-- Reversión: supabase/rollback/20261218120000_app_state_safe_text.rollback.sql

begin;

create schema if not exists shiftcontrol_backup;
revoke all on schema shiftcontrol_backup from public, anon, authenticated;
create table if not exists shiftcontrol_backup.app_state_before_safe_text as
select * from public.app_state;
revoke all on all tables in schema shiftcontrol_backup from public, anon, authenticated;

create or replace function public.sc_safe_text_json(p_value jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text;
begin
  if p_value is null then
    return null;
  end if;
  -- Atajo: nada que cambiar en todo este subárbol.
  if p_value::text !~ '[<>''&]|\\"' then
    return p_value;
  end if;
  case jsonb_typeof(p_value)
    when 'string' then
      v_text := p_value #>> '{}';
      v_text := regexp_replace(v_text, '&(#?[a-z0-9]+;)', '＆\1', 'gi');
      return to_jsonb(translate(v_text, '<>"''', '‹›”’'));
    when 'object' then
      return coalesce((
        select jsonb_object_agg(item.key, public.sc_safe_text_json(item.value))
        from jsonb_each(p_value) item
      ), '{}'::jsonb);
    when 'array' then
      return coalesce((
        select jsonb_agg(public.sc_safe_text_json(item.value) order by item.position)
        from jsonb_array_elements(p_value) with ordinality as item(value, position)
      ), '[]'::jsonb);
    else
      return p_value;
  end case;
end;
$$;

create or replace function public.sc_app_state_safe_text()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.data := public.sc_safe_text_json(new.data);
  return new;
end;
$$;

revoke all on function public.sc_safe_text_json(jsonb) from public, anon, authenticated;
revoke all on function public.sc_app_state_safe_text() from public, anon, authenticated;

drop trigger if exists app_state_safe_text on public.app_state;
create trigger app_state_safe_text
before insert or update of data on public.app_state
for each row execute function public.sc_app_state_safe_text();

update public.app_state state
set data = public.sc_safe_text_json(state.data), updated_at = now()
where state.data is distinct from public.sc_safe_text_json(state.data);

commit;
