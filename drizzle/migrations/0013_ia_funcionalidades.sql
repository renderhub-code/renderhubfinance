-- IA › Entregas: cada projeto ganha uma lista de funcionalidades (a fazer / em andamento / entregue),
-- com responsável, prazo e data de entrega. Daí sai o "% concluído" e os atrasos.
-- Também cadastra os projetos que o departamento já entregou e o projeto Nortrip.
-- Ganho, custo e horas ficam zerados para preencher na tela. Pode rodar mais de uma vez.

CREATE TABLE IF NOT EXISTS public.ia_funcionalidades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  solucao_id uuid NOT NULL REFERENCES public.ia_solucoes(id) ON DELETE CASCADE,
  titulo text NOT NULL CHECK (length(btrim(titulo)) > 0),
  status text NOT NULL DEFAULT 'a_fazer' CHECK (status IN ('a_fazer', 'andamento', 'entregue')),
  responsavel text,
  prazo date,
  entregue_em date,
  ordem int NOT NULL DEFAULT 0,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ia_funcionalidades_solucao_idx ON public.ia_funcionalidades (solucao_id, ordem);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ia_funcionalidades TO authenticated;
GRANT ALL ON public.ia_funcionalidades TO service_role;
ALTER TABLE public.ia_funcionalidades ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ia_funcionalidades_select ON public.ia_funcionalidades;
CREATE POLICY ia_funcionalidades_select ON public.ia_funcionalidades FOR SELECT TO authenticated
  USING (public.ia_pode_ver(auth.uid()));
DROP POLICY IF EXISTS ia_funcionalidades_write ON public.ia_funcionalidades;
CREATE POLICY ia_funcionalidades_write ON public.ia_funcionalidades FOR ALL TO authenticated
  USING (public.os_nivel(auth.uid(), 'grupo', 'ia.entregas') = 2)
  WITH CHECK (public.os_nivel(auth.uid(), 'grupo', 'ia.entregas') = 2);

-- Mexer numa funcionalidade marca o projeto como atualizado.
CREATE OR REPLACE FUNCTION public.ia_funcionalidade_toca_projeto()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.ia_solucoes SET atualizado_em = now() WHERE id = COALESCE(NEW.solucao_id, OLD.solucao_id);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.ia_funcionalidade_toca_projeto() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_ia_funcionalidade_toca ON public.ia_funcionalidades;
CREATE TRIGGER trg_ia_funcionalidade_toca AFTER INSERT OR UPDATE OR DELETE ON public.ia_funcionalidades
FOR EACH ROW EXECUTE FUNCTION public.ia_funcionalidade_toca_projeto();

-- ---------- Projetos do departamento ----------
INSERT INTO public.ia_solucoes (id, titulo, tipo, status, empresas, link, descricao, criado_em) VALUES
  ('1a000000-0000-4000-8000-0000000000c5', 'Contábil › Agenda de reuniões (Union)', 'Plataforma', 'Produção',
   '{union}', NULL,
   'Agenda da equipe contábil com link público para o cliente marcar reunião e intervalo entre horários.',
   '2026-11-27'),
  ('1a000000-0000-4000-8000-0000000000c6', 'Comex › Follow-up de importação e portal do cliente', 'Plataforma', 'Produção',
   '{render}', NULL,
   'Acompanhamento dos processos de importação da Render Comex, com portal para o cliente consultar o andamento.',
   '2026-11-24'),
  ('1a000000-0000-4000-8000-0000000000c7', 'RH do grupo', 'Plataforma', 'Produção',
   '{render,union,dompablyto,nortrip,erks,sxpaper}', NULL,
   'Colaboradores, folha, remuneração, custos, PJ, documentos, ASO, avaliações, calendário e indicadores de RH.',
   '2026-11-25'),
  ('1a000000-0000-4000-8000-0000000000c8', 'Pessoas › Usuários, acessos e gestor da marca', 'Plataforma', 'Produção',
   '{render,union,dompablyto,nortrip,erks,sxpaper}', NULL,
   'Cadastro de usuários, acesso por aba e por marca, e gestor da marca que libera acessos da própria equipe.',
   '2026-11-24'),
  ('1a000000-0000-4000-8000-0000000000c9', 'Notas pessoais com checklist', 'Plataforma', 'Produção',
   '{render,union,dompablyto,nortrip,erks,sxpaper}', NULL,
   'Notas e checklists de tarefas pessoais de cada colaborador dentro do render.os.',
   '2026-11-30'),
  ('1a000000-0000-4000-8000-0000000000ca', 'Nortrip · site e plataforma de viagens corporativas', 'Plataforma', 'Em desenvolvimento',
   '{nortrip}', 'https://nortrip.com.br/',
   'Site da Nortrip com painel de administradores, integração com Pagar.me, alteração automática dos contratos, anexo dos contratos assinados e envio de boletos. Demanda recebida em 26/11/2026.',
   '2026-11-26')
ON CONFLICT (id) DO NOTHING;

-- O Contábil › Tarefas já está em uso.
UPDATE public.ia_solucoes SET status = 'Produção'
WHERE id = '1a000000-0000-4000-8000-0000000000c2' AND status = 'Em desenvolvimento';

-- ---------- Funcionalidades de cada projeto ----------
INSERT INTO public.ia_funcionalidades (solucao_id, titulo, status, entregue_em, ordem)
SELECT v.sid::uuid, v.titulo, v.status, v.entregue::date, v.ordem
FROM (VALUES
  -- Integração Bling → Financeiro
  ('1a000000-0000-4000-8000-0000000000c3', 'Importação dos dados do Bling', 'entregue', '2026-09-01', 1),
  ('1a000000-0000-4000-8000-0000000000c3', 'Plano de contas e De/Para', 'entregue', '2026-09-02', 2),
  ('1a000000-0000-4000-8000-0000000000c3', 'Detalhamento mensal', 'entregue', '2026-09-08', 3),
  ('1a000000-0000-4000-8000-0000000000c3', 'Tela de lançamentos com filtros e ação rápida', 'entregue', '2026-09-16', 4),
  -- Contábil › Tarefas
  ('1a000000-0000-4000-8000-0000000000c2', 'Atividades por setor com prazos', 'entregue', '2026-11-24', 1),
  ('1a000000-0000-4000-8000-0000000000c2', 'Clientes e cadastros', 'entregue', '2026-11-24', 2),
  ('1a000000-0000-4000-8000-0000000000c2', 'Importação das bases do Hub Contábil', 'entregue', '2026-11-24', 3),
  ('1a000000-0000-4000-8000-0000000000c2', 'Equipe por setor', 'entregue', '2026-11-24', 4),
  -- Agenda
  ('1a000000-0000-4000-8000-0000000000c5', 'Agenda de reuniões da equipe', 'entregue', '2026-11-27', 1),
  ('1a000000-0000-4000-8000-0000000000c5', 'Link público para o cliente agendar', 'entregue', '2026-11-27', 2),
  ('1a000000-0000-4000-8000-0000000000c5', 'Intervalo entre reuniões', 'entregue', '2026-11-27', 3),
  -- Comex
  ('1a000000-0000-4000-8000-0000000000c6', 'Follow-up dos processos de importação', 'entregue', '2026-11-24', 1),
  ('1a000000-0000-4000-8000-0000000000c6', 'Clientes da Comex', 'entregue', '2026-11-24', 2),
  ('1a000000-0000-4000-8000-0000000000c6', 'Equipe da Comex', 'entregue', '2026-11-25', 3),
  ('1a000000-0000-4000-8000-0000000000c6', 'Portal do cliente', 'entregue', '2026-11-25', 4),
  -- RH
  ('1a000000-0000-4000-8000-0000000000c7', 'Colaboradores', 'entregue', '2026-11-25', 1),
  ('1a000000-0000-4000-8000-0000000000c7', 'Folha e remuneração', 'entregue', '2026-11-25', 2),
  ('1a000000-0000-4000-8000-0000000000c7', 'Custos de pessoal e PJ', 'entregue', '2026-11-25', 3),
  ('1a000000-0000-4000-8000-0000000000c7', 'Documentos e ASO', 'entregue', '2026-11-25', 4),
  ('1a000000-0000-4000-8000-0000000000c7', 'Avaliações', 'entregue', '2026-11-25', 5),
  ('1a000000-0000-4000-8000-0000000000c7', 'Calendário do RH', 'entregue', '2026-11-25', 6),
  ('1a000000-0000-4000-8000-0000000000c7', 'Indicadores', 'entregue', '2026-11-25', 7),
  -- Pessoas
  ('1a000000-0000-4000-8000-0000000000c8', 'Cadastro de usuários e senhas', 'entregue', '2026-11-24', 1),
  ('1a000000-0000-4000-8000-0000000000c8', 'Acesso por aba e por marca', 'entregue', '2026-11-25', 2),
  ('1a000000-0000-4000-8000-0000000000c8', 'Gestor da marca (Caio na Union)', 'entregue', '2026-11-30', 3),
  -- Notas
  ('1a000000-0000-4000-8000-0000000000c9', 'Notas com checklist, cores e prazo', 'entregue', '2026-11-30', 1),
  -- Nortrip
  ('1a000000-0000-4000-8000-0000000000ca', 'Site institucional', 'entregue', NULL, 1),
  ('1a000000-0000-4000-8000-0000000000ca', 'Painel de administradores', 'entregue', NULL, 2),
  ('1a000000-0000-4000-8000-0000000000ca', 'Integração com Pagar.me', 'entregue', NULL, 3),
  ('1a000000-0000-4000-8000-0000000000ca', 'Alteração automática dos contratos', 'entregue', NULL, 4),
  ('1a000000-0000-4000-8000-0000000000ca', 'Anexar contratos assinados', 'entregue', NULL, 5),
  ('1a000000-0000-4000-8000-0000000000ca', 'Envio dos boletos', 'entregue', NULL, 6),
  ('1a000000-0000-4000-8000-0000000000ca', 'Testes', 'entregue', '2026-12-02', 7),
  ('1a000000-0000-4000-8000-0000000000ca', 'Validação com a equipe na prática', 'andamento', NULL, 8)
) AS v(sid, titulo, status, entregue, ordem)
WHERE EXISTS (SELECT 1 FROM public.ia_solucoes s WHERE s.id = v.sid::uuid)
  AND NOT EXISTS (SELECT 1 FROM public.ia_funcionalidades f WHERE f.solucao_id = v.sid::uuid AND f.titulo = v.titulo);

-- ---------- Diário do projeto Nortrip ----------
INSERT INTO public.ia_atualizacoes (id, solucao_id, texto, criado_em) VALUES
  ('1a000000-0000-4000-8000-0000000000d1', '1a000000-0000-4000-8000-0000000000ca',
   'Demanda recebida: site da Nortrip com painel de admins, Pagar.me, contratos e boletos.', '2026-11-26 12:00-03'),
  ('1a000000-0000-4000-8000-0000000000d2', '1a000000-0000-4000-8000-0000000000ca',
   'Testes concluídos e funcionando. Falta validar com o pessoal na prática.', '2026-12-02 12:00-03')
ON CONFLICT (id) DO NOTHING;
UPDATE public.ia_atualizacoes SET autor_nome = 'Departamento de IA'
WHERE id IN ('1a000000-0000-4000-8000-0000000000d1', '1a000000-0000-4000-8000-0000000000d2') AND autor_nome IS NULL;
