import { createFileRoute } from "@tanstack/react-router";

// Chamado pelo pg_cron do banco a cada 5 minutos de madrugada (ver drizzle/migrations/0015).
// Protegido por segredo: o da variável BLING_CRON_SECRET ou o guardado em public.os_segredos.
export const Route = createFileRoute("/api/public/hooks/bling-daily-import")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { passoDiario, segredoValido } = await import("@/lib/bling-rotina.server");
        if (!(await segredoValido(request.headers.get("x-cron-secret")))) {
          return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
        }
        try {
          const result = await passoDiario();
          console.log("[Bling cron]", result);
          return Response.json({ ok: true, ...result });
        } catch (err) {
          console.error("[Bling cron] falhou", err);
          return Response.json({ ok: false, error: String(err) }, { status: 500 });
        }
      },
    },
  },
});
