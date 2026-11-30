-- render.os · Gestor da marca
-- Quem tem a aba "Gestor da marca" (pes.gestor = Editar) numa marca libera e retira os acessos
-- das pessoas nessa marca, cria contas e define senhas provisórias de quem só trabalha nela.
-- Não mexe em administradores, em outras marcas, na IA do grupo nem em quem é gestor.

-- A pessoa é gestora desta marca? (administrador do render.os conta como gestor de todas)
CREATE OR REPLACE FUNCTION public.os_gestor_de(_uid uuid, _empresa text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _uid IS NOT NULL AND _empresa <> 'grupo' AND (
    public.is_controller(_uid)
    OR EXISTS (SELECT 1 FROM public.os_acessos a
               WHERE a.user_id = _uid AND a.empresa = _empresa AND a.recurso = 'pes.gestor' AND a.nivel = 2)
  )
$$;
REVOKE ALL ON FUNCTION public.os_gestor_de(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.os_gestor_de(uuid, text) TO authenticated, service_role;

-- Gestor lê os acessos da sua marca e grava neles (menos a própria aba de gestor e menos administradores).
DROP POLICY IF EXISTS os_acessos_select ON public.os_acessos;
CREATE POLICY os_acessos_select ON public.os_acessos FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_controller(auth.uid()) OR public.os_gestor_de(auth.uid(), empresa));

DROP POLICY IF EXISTS os_acessos_gestor ON public.os_acessos;
CREATE POLICY os_acessos_gestor ON public.os_acessos FOR ALL TO authenticated
  USING (recurso <> 'pes.gestor' AND public.os_gestor_de(auth.uid(), empresa) AND NOT public.is_controller(user_id))
  WITH CHECK (recurso <> 'pes.gestor' AND public.os_gestor_de(auth.uid(), empresa) AND NOT public.is_controller(user_id));

-- Lista da tela Pessoas › Acessos. Administrador vê todos; gestor vê quem tem acesso à(s) sua(s) marca(s)
-- e quem ainda não tem acesso nenhum, e só enxerga os acessos dessas marcas.
CREATE OR REPLACE FUNCTION public.acessos_usuarios()
RETURNS TABLE (id uuid, nome text, email text, criado_em timestamptz, ultimo_acesso timestamptz,
               admin boolean, cliente boolean, acessos jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH eu AS (SELECT auth.uid() AS uid, public.is_controller(auth.uid()) AS admin),
  minhas AS (
    SELECT a.empresa FROM public.os_acessos a, eu
    WHERE a.user_id = eu.uid AND a.recurso = 'pes.gestor' AND a.nivel = 2 AND NOT eu.admin
  ),
  base AS (
    SELECT u.id, COALESCE(p.full_name, u.email)::text AS nome, u.email::text AS email, u.created_at, u.last_sign_in_at,
      public.is_controller(u.id) AS admin,
      EXISTS (SELECT 1 FROM public.cs_clientes c WHERE public.cs_is_cliente(u.id, c.id)) AS cliente
    FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id
  )
  SELECT b.id, b.nome, b.email, b.created_at, b.last_sign_in_at, b.admin, b.cliente,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('empresa', a.empresa, 'recurso', a.recurso, 'nivel', a.nivel))
              FROM public.os_acessos a, eu
              WHERE a.user_id = b.id AND (eu.admin OR a.empresa IN (SELECT empresa FROM minhas))), '[]'::jsonb)
  FROM base b, eu
  WHERE eu.admin
     OR (EXISTS (SELECT 1 FROM minhas) AND NOT b.admin AND NOT b.cliente AND (
           EXISTS (SELECT 1 FROM public.os_acessos a WHERE a.user_id = b.id AND a.empresa IN (SELECT empresa FROM minhas))
           OR NOT EXISTS (SELECT 1 FROM public.os_acessos a WHERE a.user_id = b.id)))
  ORDER BY b.created_at DESC
$$;
REVOKE ALL ON FUNCTION public.acessos_usuarios() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acessos_usuarios() TO authenticated;

-- Caio Oliveira é o gestor da Union Contadores.
INSERT INTO public.os_acessos (user_id, empresa, recurso, nivel)
SELECT u.id, 'union', 'pes.gestor', 2 FROM auth.users u WHERE lower(u.email) = 'caio.oliveira@renderhub.com.br'
ON CONFLICT (user_id, empresa, recurso) DO UPDATE SET nivel = 2;
