import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { Caixa } from "@/lib/api-schemas/app";
import { mesFoco } from "@/lib/app-caixa";

// Hoje no horário de Recife (UTC-3 fixo), como no restante do render.os.
const hojeRecife = () => new Date(Date.now() - 3 * 3600_000);

// Caixa de uma marca no ano: mesmos números do Cockpit (aba "Cockpit e análises").
export const Route = createFileRoute("/api/public/app/caixa")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getCaixa",
        input: z.object({ marca: z.string().min(1).max(40), ano: z.number().int().min(2000).max(2100).optional() }),
        output: Caixa,
        handler: async ({ input, supabase }) => {
          const { marcaComAcesso } = await import("@/lib/app-marca.server");
          const { caixaBling, caixaPadrao } = await import("@/lib/app-caixa.server");
          const { marca, companyId } = await marcaComAcesso(supabase, input.marca, "fin.dashboard");
          const hoje = hojeRecife();
          const ano = input.ano ?? hoje.getUTCFullYear();
          const caixa = marca.bling ? await caixaBling(supabase, companyId, ano) : await caixaPadrao(supabase, companyId, ano);
          const mesAtual = ano === hoje.getUTCFullYear() ? hoje.getUTCMonth() : 11;
          return { marca: marca.id, ano, mesFoco: mesFoco(caixa.meses, mesAtual), ...caixa };
        },
      }),
    ),
  },
});
