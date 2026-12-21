import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { Lancamentos } from "@/lib/api-schemas/app";

const PAGINA = 40;

// Lançamentos de uma marca, do mais recente ao mais antigo (aba "Lançamentos").
export const Route = createFileRoute("/api/public/app/lancamentos")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "listLancamentos",
        input: z.object({ marca: z.string().min(1).max(40), aPartirDe: z.number().int().min(0).max(100_000).optional() }),
        output: Lancamentos,
        handler: async ({ input, supabase }) => {
          const { marcaComAcesso } = await import("@/lib/app-marca.server");
          const { companyId } = await marcaComAcesso(supabase, input.marca, "fin.lancamentos");
          const de = input.aPartirDe ?? 0;
          const { data, error } = await supabase.from("transactions")
            .select("id,entry_date,due_date,description,account_id,type,status,amount_expected,amount_realized")
            .eq("company_id", companyId)
            .order("entry_date", { ascending: false }).order("id", { ascending: false })
            .range(de, de + PAGINA - 1);
          if (error) throw error;
          const rows = data ?? [];
          const ids = [...new Set(rows.map((t) => t.account_id).filter((id): id is string => !!id))];
          const contas = new Map<string, string>();
          if (ids.length) {
            const { data: accs, error: erroContas } = await supabase.from("accounts").select("id,name").in("id", ids);
            if (erroContas) throw erroContas;
            for (const a of accs ?? []) contas.set(a.id, a.name);
          }
          return {
            itens: rows.map((t) => ({
              id: t.id, data: t.entry_date, vencimento: t.due_date, descricao: t.description,
              conta: contas.get(t.account_id) ?? null, tipo: t.type, status: t.status,
              valor: Number(t.status === "realizado" ? t.amount_realized : t.amount_expected) || 0,
            })),
            proximo: rows.length === PAGINA ? de + PAGINA : null,
          };
        },
      }),
    ),
  },
});
