import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

/** Cliente sem tipagem gerada para os_notas. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ndb = supabase as unknown as SupabaseClient<any>;

export interface ItemNota {
  id: string;
  texto: string;
  feito: boolean;
}
export interface Nota {
  id: string;
  titulo: string;
  texto: string;
  itens: ItemNota[];
  cor: CorNota;
  prazo: string | null;
  fixada: boolean;
  arquivada: boolean;
  criado_em: string;
  atualizado_em: string;
}

export const CORES = {
  padrao: { nome: "Sem cor", card: "bg-background", dot: "bg-background" },
  amarelo: { nome: "Amarelo", card: "bg-amber-50", dot: "bg-amber-200" },
  verde: { nome: "Verde", card: "bg-emerald-50", dot: "bg-emerald-200" },
  azul: { nome: "Azul", card: "bg-sky-50", dot: "bg-sky-200" },
  rosa: { nome: "Rosa", card: "bg-rose-50", dot: "bg-rose-200" },
  roxo: { nome: "Roxo", card: "bg-violet-50", dot: "bg-violet-200" },
} as const;
export type CorNota = keyof typeof CORES;

export const novoItem = (texto = ""): ItemNota => ({
  id: crypto.randomUUID(),
  texto,
  feito: false,
});
export const notaVazia = (n: Nota) =>
  !n.titulo.trim() && !n.texto.trim() && !n.itens.some((i) => i.texto.trim());

/** Pendentes primeiro, na ordem em que foram escritos. */
export const pendentes = (n: Nota) => n.itens.filter((i) => !i.feito && i.texto.trim());
export const feitos = (n: Nota) => n.itens.filter((i) => i.feito && i.texto.trim());

const CAMPOS = ["titulo", "texto", "itens", "cor", "prazo", "fixada", "arquivada"] as const;
type Campos = Pick<Nota, (typeof CAMPOS)[number]>;

/** Notas da pessoa logada, com gravação otimista (a tela não espera o banco). */
export function useNotas() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ["os_notas", user?.id];

  const q = useQuery({
    queryKey: key,
    enabled: !!user?.id,
    retry: false,
    queryFn: async () => {
      const { data, error } = await ndb
        .from("os_notas")
        .select("*")
        .order("atualizado_em", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Nota[];
    },
  });

  const mexer = (f: (ns: Nota[]) => Nota[]) => qc.setQueryData<Nota[]>(key, (ns) => f(ns ?? []));
  const recarregar = () => qc.invalidateQueries({ queryKey: key });

  async function criar(campos: Campos): Promise<Nota | null> {
    const { data, error } = await ndb.from("os_notas").insert(campos).select("*").single();
    if (error) {
      toast.error(`Não salvou a nota: ${error.message}`);
      return null;
    }
    mexer((ns) => [data as Nota, ...ns]);
    return data as Nota;
  }

  async function atualizar(id: string, campos: Partial<Campos>) {
    const antes = qc.getQueryData<Nota[]>(key);
    mexer((ns) =>
      ns.map((n) =>
        n.id === id ? { ...n, ...campos, atualizado_em: new Date().toISOString() } : n,
      ),
    );
    const { error } = await ndb.from("os_notas").update(campos).eq("id", id);
    if (error) {
      qc.setQueryData(key, antes);
      toast.error(`Não salvou a alteração: ${error.message}`);
    }
  }

  async function excluir(id: string) {
    const antes = qc.getQueryData<Nota[]>(key);
    mexer((ns) => ns.filter((n) => n.id !== id));
    const { error } = await ndb.from("os_notas").delete().eq("id", id);
    if (error) {
      qc.setQueryData(key, antes);
      toast.error(`Não excluiu a nota: ${error.message}`);
    }
  }

  return { ...q, notas: q.data ?? [], criar, atualizar, excluir, recarregar };
}

export function camposDe(n: Nota): Campos {
  return {
    titulo: n.titulo,
    texto: n.texto,
    itens: n.itens.filter((i) => i.texto.trim()),
    cor: n.cor,
    prazo: n.prazo,
    fixada: n.fixada,
    arquivada: n.arquivada,
  };
}
