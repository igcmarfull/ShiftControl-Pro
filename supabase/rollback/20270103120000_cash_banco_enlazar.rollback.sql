-- Reversión de 20270103120000_cash_banco_enlazar.sql: quita la función. Los sobres que ya se enlazaron con ella
-- siguen en cash_bank_links (son enlaces normales de un depósito).
drop function if exists public.cash_bank_deposit_link(uuid, uuid, jsonb);
