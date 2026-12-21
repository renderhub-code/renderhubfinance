CREATE TABLE public.bank_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  item_id text NOT NULL UNIQUE,
  connector_id text,
  connector_name text,
  status text,
  execution_status text,
  last_updated_at timestamptz,
  consent_expires_at timestamptz,
  last_sync_at timestamptz,
  last_error text,
  last_close_at timestamptz,
  last_close_summary jsonb,
  raw jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bank_connections_company_idx ON public.bank_connections (company_id);

CREATE TABLE public.bank_accounts (
  id text PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES public.bank_connections(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  type text NOT NULL,
  subtype text,
  name text,
  number text,
  balance numeric,
  credit_limit numeric,
  available_credit_limit numeric,
  lancar_desde date NOT NULL DEFAULT CURRENT_DATE,
  raw jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bank_accounts_connection_idx ON public.bank_accounts (connection_id);
CREATE INDEX bank_accounts_company_idx ON public.bank_accounts (company_id);

CREATE TABLE public.bank_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  padrao text NOT NULL DEFAULT '',
  direcao text NOT NULL DEFAULT 'ambas' CHECK (direcao IN ('saida', 'entrada', 'ambas')),
  acao text NOT NULL CHECK (acao IN ('ignorar', 'despesa', 'despesa_fixa', 'receita', 'retirada', 'aporte', 'investimento')),
  categoria text,
  account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL,
  fornecedor text,
  expense_id uuid,
  bank_transaction_id text,
  limite_mensal numeric,
  nota text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bank_rules_company_idx ON public.bank_rules (company_id);
CREATE INDEX bank_rules_account_idx ON public.bank_rules (account_id);
CREATE UNIQUE INDEX bank_rules_padrao_direcao_key ON public.bank_rules (company_id, padrao, direcao) WHERE bank_transaction_id IS NULL;
CREATE UNIQUE INDEX bank_rules_transaction_key ON public.bank_rules (bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;

CREATE TABLE public.bank_transactions (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES public.bank_accounts(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  data date NOT NULL,
  descricao text,
  valor numeric NOT NULL,
  tipo text,
  status text,
  categoria_banco text,
  bill_id text,
  raw jsonb,
  lancamento_acao text,
  lancamento_motivo text,
  pendente boolean NOT NULL DEFAULT false,
  rule_id uuid REFERENCES public.bank_rules(id) ON DELETE SET NULL,
  reconciled_at timestamptz
);
CREATE INDEX bank_transactions_account_idx ON public.bank_transactions (account_id);
CREATE INDEX bank_transactions_company_data_idx ON public.bank_transactions (company_id, data);
CREATE INDEX bank_transactions_pendente_idx ON public.bank_transactions (company_id) WHERE pendente;
CREATE INDEX bank_transactions_rule_idx ON public.bank_transactions (rule_id);

ALTER TABLE public.bank_rules
  ADD CONSTRAINT bank_rules_bank_transaction_fkey FOREIGN KEY (bank_transaction_id) REFERENCES public.bank_transactions(id) ON DELETE CASCADE;

GRANT SELECT ON public.bank_connections, public.bank_accounts, public.bank_rules, public.bank_transactions TO authenticated;
GRANT ALL ON public.bank_connections, public.bank_accounts, public.bank_rules, public.bank_transactions TO service_role;

ALTER TABLE public.bank_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY bank_connections_select ON public.bank_connections FOR SELECT TO authenticated
  USING (public.os_nivel_company(auth.uid(), company_id, 'fin.banco') >= 1);
CREATE POLICY bank_accounts_select ON public.bank_accounts FOR SELECT TO authenticated
  USING (public.os_nivel_company(auth.uid(), company_id, 'fin.banco') >= 1);
CREATE POLICY bank_rules_select ON public.bank_rules FOR SELECT TO authenticated
  USING (public.os_nivel_company(auth.uid(), company_id, 'fin.banco') >= 1);
CREATE POLICY bank_transactions_select ON public.bank_transactions FOR SELECT TO authenticated
  USING (public.os_nivel_company(auth.uid(), company_id, 'fin.banco') >= 1);

ALTER TABLE public.transactions
  ADD COLUMN bank_transaction_id text REFERENCES public.bank_transactions(id) ON DELETE SET NULL,
  ADD COLUMN bank_part smallint,
  ADD COLUMN bank_manual_edit boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX transactions_bank_part_key ON public.transactions (bank_transaction_id, bank_part) WHERE bank_transaction_id IS NOT NULL;

-- Edição feita por uma pessoa em lançamento vindo do banco: o fechamento não sobrescreve mais.
CREATE FUNCTION public.bank_marca_edicao_manual() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.bank_transaction_id IS NOT NULL AND auth.uid() IS NOT NULL THEN
    NEW.bank_manual_edit := true;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER transactions_bank_edicao_manual BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.bank_marca_edicao_manual();

-- Grava o resultado do fechamento em lote (só o servidor chama).
CREATE FUNCTION public.bank_aplicar_decisoes(_company uuid, _rows jsonb) RETURNS integer
LANGUAGE sql SET search_path = public AS $$
  WITH u AS (
    UPDATE public.bank_transactions t
       SET lancamento_acao = r.acao, lancamento_motivo = r.motivo, pendente = r.pendente,
           rule_id = r.rule_id, reconciled_at = now()
      FROM jsonb_to_recordset(_rows) AS r(id text, acao text, motivo text, pendente boolean, rule_id uuid)
     WHERE t.id = r.id AND t.company_id = _company
    RETURNING 1)
  SELECT count(*)::int FROM u
$$;
REVOKE ALL ON FUNCTION public.bank_aplicar_decisoes(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bank_aplicar_decisoes(uuid, jsonb) TO service_role;