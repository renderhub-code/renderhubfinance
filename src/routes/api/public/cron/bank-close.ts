import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Rotina agendada, duas vezes por dia: copia do Malvo e roda o fechamento de cada empresa.
// Exige o segredo do agendador em Authorization: Bearer.
export const Route = createFileRoute("/api/public/cron/bank-close")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const falha = await authenticateCronRequest(request);
        if (falha) return falha;
        const { rotinaBancaria } = await import("@/lib/banco.server");
        try {
          const r = await rotinaBancaria();
          console.log("[Banco cron]", r.fechadas, "fechadas,", r.puladas, "puladas,", r.erros.length, "erros");
          if (r.erros.length) return Response.json({ ok: false, fechadas: r.fechadas, erros: r.erros.length }, { status: 502 });
          return Response.json({ ok: true, fechadas: r.fechadas, puladas: r.puladas });
        } catch (err) {
          console.error("[Banco cron] falhou", err);
          return Response.json({ ok: false }, { status: 502 });
        }
      },
    },
  },
});
