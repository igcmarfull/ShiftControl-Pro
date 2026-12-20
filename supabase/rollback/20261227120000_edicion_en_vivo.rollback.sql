-- Deshace 20261227120000_edicion_en_vivo.sql. La app vuelve a enterarse de los cambios
-- de otros solo con la consulta cada 15 segundos.
drop policy if exists sc_live_send on realtime.messages;
drop policy if exists sc_live_receive on realtime.messages;
drop function if exists public.sc_live_can_join(text);
