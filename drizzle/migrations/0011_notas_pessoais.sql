-- render.os · Notas pessoais
-- Cada pessoa tem as suas notas, com texto e checklist de tarefas. Só o dono vê e edita.
CREATE TABLE IF NOT EXISTS public.os_notas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  titulo text NOT NULL DEFAULT '',
  texto text NOT NULL DEFAULT '',
  -- checklist: [{ "id": "...", "texto": "...", "feito": false }]
  itens jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(itens) = 'array'),
  cor text NOT NULL DEFAULT 'padrao',
  prazo date,
  fixada boolean NOT NULL DEFAULT false,
  arquivada boolean NOT NULL DEFAULT false,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_os_notas_user ON public.os_notas(user_id, arquivada, atualizado_em DESC);

CREATE OR REPLACE FUNCTION public.os_notas_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.atualizado_em := now();
  NEW.user_id := OLD.user_id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_os_notas_touch ON public.os_notas;
CREATE TRIGGER trg_os_notas_touch BEFORE UPDATE ON public.os_notas FOR EACH ROW EXECUTE FUNCTION public.os_notas_touch();

ALTER TABLE public.os_notas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS os_notas_dono ON public.os_notas;
CREATE POLICY os_notas_dono ON public.os_notas FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.os_notas TO authenticated;
GRANT ALL ON public.os_notas TO service_role;
