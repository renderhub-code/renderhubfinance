ALTER POLICY bank_connections_select ON public.bank_connections
  USING (public.os_nivel_company((select auth.uid()), company_id, 'fin.banco') >= 1);
ALTER POLICY bank_accounts_select ON public.bank_accounts
  USING (public.os_nivel_company((select auth.uid()), company_id, 'fin.banco') >= 1);
ALTER POLICY bank_rules_select ON public.bank_rules
  USING (public.os_nivel_company((select auth.uid()), company_id, 'fin.banco') >= 1);
ALTER POLICY bank_transactions_select ON public.bank_transactions
  USING (public.os_nivel_company((select auth.uid()), company_id, 'fin.banco') >= 1);