import { createFileRoute } from "@tanstack/react-router";
import { useHubStore } from "@/lib/hub-store";
import { DashboardPadrao } from "@/components/padrao/DashboardPadrao";
import { DashboardNortrip } from "@/components/nortrip/DashboardNortrip";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard · Financeiro — render.os" },
      { name: "description", content: "Visão geral financeira: caixa, entradas, saídas e resultado do período." },
      { property: "og:title", content: "Dashboard · Financeiro — render.os" },
      { property: "og:description", content: "Caixa, entradas, saídas e resultado por mês ou ano no render.os." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DashboardPage,
});

/** A Use Noronha usa o caixa sincronizado do Bling; as demais empresas usam a estrutura padrão do hub. */
function DashboardPage() {
  const activeHubId = useHubStore((s) => s.activeHubId);
  return activeHubId === "noronha" ? <DashboardNortrip /> : <DashboardPadrao />;
}
