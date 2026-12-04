-- Reativa a A&F (AEF), desativada em 20261124120000: ela teve receitas e despesas em 2026.
-- Não apaga nem altera dados de outras empresas.

UPDATE public.companies SET active = true WHERE slug = 'a-e-f';

-- Unidade padrão (normalmente já existe desde o seed).
INSERT INTO public.business_units (company_id, name, slug)
SELECT id, 'Principal', 'principal' FROM public.companies WHERE slug = 'a-e-f'
ON CONFLICT (company_id, slug) DO NOTHING;

-- Enquanto esteve inativa, a A&F não recebeu as alterações do plano de contas compartilhado.
-- Copia da Union os grupos, subgrupos e categorias que faltam (por código), sem mexer nos que já existem.
WITH src AS (SELECT id FROM public.companies WHERE slug = 'union-contadores'),
     dst AS (SELECT id FROM public.companies WHERE slug = 'a-e-f')
INSERT INTO public.account_groups (company_id, code, name, type, dre_section, sort_order, active)
SELECT dst.id, g.code, g.name, g.type, g.dre_section, g.sort_order, g.active
FROM public.account_groups g, src, dst
WHERE g.company_id = src.id
ON CONFLICT (company_id, code) DO NOTHING;

WITH src AS (SELECT id FROM public.companies WHERE slug = 'union-contadores'),
     dst AS (SELECT id FROM public.companies WHERE slug = 'a-e-f')
INSERT INTO public.account_subgroups (company_id, group_id, code, name, sort_order, active)
SELECT dst.id, dg.id, s.code, s.name, s.sort_order, s.active
FROM public.account_subgroups s
JOIN public.account_groups sg ON sg.id = s.group_id
CROSS JOIN src CROSS JOIN dst
JOIN public.account_groups dg ON dg.company_id = dst.id AND dg.code = sg.code
WHERE s.company_id = src.id
ON CONFLICT (company_id, code) DO NOTHING;

WITH src AS (SELECT id FROM public.companies WHERE slug = 'union-contadores'),
     dst AS (SELECT id FROM public.companies WHERE slug = 'a-e-f')
INSERT INTO public.accounts (company_id, subgroup_id, code, name, type, sort_order, active)
SELECT dst.id, ds.id, a.code, a.name, a.type, a.sort_order, a.active
FROM public.accounts a
JOIN public.account_subgroups ss ON ss.id = a.subgroup_id
CROSS JOIN src CROSS JOIN dst
JOIN public.account_subgroups ds ON ds.company_id = dst.id AND ds.code = ss.code
WHERE a.company_id = src.id
ON CONFLICT (company_id, code) DO NOTHING;

-- Permissões do render.os: a empresa 'a-e-f' passa a se chamar 'aef' nos acessos (como as demais).
CREATE OR REPLACE FUNCTION public.os_empresa_de(_company uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE c.slug
    WHEN 'render-comex' THEN 'render'
    WHEN 'union-contadores' THEN 'union'
    WHEN 'dom-pablyto' THEN 'dompablyto'
    WHEN 'use-noronha' THEN 'nortrip'
    WHEN 'erks' THEN 'erks'
    WHEN 'sx-paper' THEN 'sxpaper'
    WHEN 'a-e-f' THEN 'aef'
    ELSE c.slug END
  FROM public.companies c WHERE c.id = _company
$$;
