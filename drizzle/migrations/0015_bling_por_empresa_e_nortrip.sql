-- 1) Use Noronha e Nortrip passam a ser empresas separadas.
-- 2) Bling: uma conexão por empresa (Use Noronha e Dom Pablyto).
-- 3) Rotina diária do Bling pelo pg_cron (lançamentos e caixa da Use Noronha).
-- Pode rodar mais de uma vez.

-- ============ 1) Use Noronha × Nortrip ============
UPDATE public.companies SET name = 'Use Noronha' WHERE slug = 'use-noronha';

INSERT INTO public.companies (name, slug, active)
SELECT 'Nortrip', 'nortrip', true
WHERE NOT EXISTS (SELECT 1 FROM public.companies WHERE slug = 'nortrip');

INSERT INTO public.business_units (company_id, name, slug)
SELECT id, 'Principal', 'principal' FROM public.companies WHERE slug = 'nortrip'
ON CONFLICT (company_id, slug) DO NOTHING;

-- Plano de contas padrão do grupo (cópia do da Union), como nas demais empresas.
WITH src AS (SELECT id FROM public.companies WHERE slug = 'union-contadores'),
     dst AS (SELECT id FROM public.companies WHERE slug = 'nortrip')
INSERT INTO public.account_groups (company_id, code, name, type, dre_section, sort_order, active)
SELECT dst.id, g.code, g.name, g.type, g.dre_section, g.sort_order, g.active
FROM public.account_groups g, src, dst
WHERE g.company_id = src.id
ON CONFLICT (company_id, code) DO NOTHING;

WITH src AS (SELECT id FROM public.companies WHERE slug = 'union-contadores'),
     dst AS (SELECT id FROM public.companies WHERE slug = 'nortrip')
INSERT INTO public.account_subgroups (company_id, group_id, code, name, sort_order, active)
SELECT dst.id, dg.id, s.code, s.name, s.sort_order, s.active
FROM public.account_subgroups s
JOIN public.account_groups sg ON sg.id = s.group_id
CROSS JOIN src CROSS JOIN dst
JOIN public.account_groups dg ON dg.company_id = dst.id AND dg.code = sg.code
WHERE s.company_id = src.id
ON CONFLICT (company_id, code) DO NOTHING;

WITH src AS (SELECT id FROM public.companies WHERE slug = 'union-contadores'),
     dst AS (SELECT id FROM public.companies WHERE slug = 'nortrip')
INSERT INTO public.accounts (company_id, subgroup_id, code, name, type, sort_order, active)
SELECT dst.id, ds.id, a.code, a.name, a.type, a.sort_order, a.active
FROM public.accounts a
JOIN public.account_subgroups ss ON ss.id = a.subgroup_id
CROSS JOIN src CROSS JOIN dst
JOIN public.account_subgroups ds ON ds.company_id = dst.id AND ds.code = ss.code
WHERE a.company_id = src.id
ON CONFLICT (company_id, code) DO NOTHING;

-- Nos acessos do render.os a Use Noronha passa a ser 'noronha' e a Nortrip nova é 'nortrip'.
CREATE OR REPLACE FUNCTION public.os_empresa_de(_company uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE c.slug
    WHEN 'render-comex' THEN 'render'
    WHEN 'union-contadores' THEN 'union'
    WHEN 'dom-pablyto' THEN 'dompablyto'
    WHEN 'use-noronha' THEN 'noronha'
    WHEN 'nortrip' THEN 'nortrip'
    WHEN 'erks' THEN 'erks'
    WHEN 'sx-paper' THEN 'sxpaper'
    WHEN 'a-e-f' THEN 'aef'
    ELSE c.slug END
  FROM public.companies c WHERE c.id = _company
$$;

-- Quem tinha acesso à "Nortrip" (que era a Use Noronha) continua com o mesmo acesso na Use Noronha.
-- As linhas antigas ficam valendo para a Nortrip nova; a integração Bling não existe nela.
INSERT INTO public.os_acessos (user_id, empresa, recurso, nivel, atualizado_por)
SELECT user_id, 'noronha', recurso, nivel, atualizado_por
FROM public.os_acessos WHERE empresa = 'nortrip'
ON CONFLICT (user_id, empresa, recurso) DO NOTHING;
DELETE FROM public.os_acessos WHERE empresa = 'nortrip' AND recurso = 'fin.bling';

-- IA › Entregas: a integração Bling é da Use Noronha; entregas do grupo todo passam a incluir a Use Noronha.
UPDATE public.ia_solucoes SET empresas = array_append(empresas, 'noronha')
WHERE 'nortrip' = ANY (empresas) AND NOT ('noronha' = ANY (empresas))
  AND id <> '1a000000-0000-4000-8000-0000000000ca';
UPDATE public.ia_solucoes SET empresas = array_remove(empresas, 'nortrip')
WHERE id = '1a000000-0000-4000-8000-0000000000c3';

-- ============ 2) Bling: uma conexão por empresa ============
DROP INDEX IF EXISTS public.bling_tokens_singleton;
UPDATE public.bling_tokens SET company_id = (SELECT id FROM public.companies WHERE slug = 'use-noronha')
WHERE company_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS bling_tokens_por_empresa ON public.bling_tokens (company_id);

ALTER TABLE public.bling_oauth_states
  ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE;

-- ============ 3) Rotina diária ============
-- Registro de cada passo da rotina (para conferir se rodou).
CREATE TABLE IF NOT EXISTS public.bling_rotinas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('lancamentos', 'caixa', 'token')),
  dia date NOT NULL,
  ok boolean NOT NULL,
  detalhe text,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bling_rotinas_dia_idx ON public.bling_rotinas (company_id, tipo, dia);
REVOKE ALL ON public.bling_rotinas FROM anon, authenticated;
GRANT ALL ON public.bling_rotinas TO service_role;
ALTER TABLE public.bling_rotinas ENABLE ROW LEVEL SECURITY;

-- Segredos usados só pelo servidor e pelo agendador (sem acesso pelo app).
CREATE TABLE IF NOT EXISTS public.os_segredos (
  nome text PRIMARY KEY,
  valor text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.os_segredos FROM anon, authenticated;
GRANT ALL ON public.os_segredos TO service_role;
ALTER TABLE public.os_segredos ENABLE ROW LEVEL SECURITY;
INSERT INTO public.os_segredos (nome, valor)
VALUES ('bling_cron', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
ON CONFLICT (nome) DO NOTHING;

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- A cada 5 minutos das 3h às 7h55 (Brasília). Cada chamada faz um passo curto.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'bling-diario';
SELECT cron.schedule(
  'bling-diario',
  '*/5 6-10 * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://renderhubfinance.lovable.app/api/public/hooks/bling-daily-import',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT valor FROM public.os_segredos WHERE nome = 'bling_cron')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $cron$
);
