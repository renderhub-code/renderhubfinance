CREATE TABLE public.bank_credentials (
  provider text PRIMARY KEY CHECK (provider = 'malvo'),
  client_id text NOT NULL,
  client_secret text NOT NULL,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.bank_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bank_credentials TO service_role;
ALTER TABLE public.bank_credentials ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.bank_credentials IS 'Chaves do Malvo. Sem políticas de propósito: só o servidor (service_role) lê e grava, após conferir que o chamador é administrador.';