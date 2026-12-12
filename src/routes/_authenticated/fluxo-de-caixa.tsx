import { createFileRoute } from "@tanstack/react-router";
import { useHubStore } from "@/lib/hub-store";
import { FluxoCaixaPadrao, FluxoCaixaRelatorio } from "@/components/padrao/FluxoCaixaPadrao";
import { useCashflowTree } from "@/lib/cashflow";
import { cashSnapshotReport } from "@/lib/cashflow-report";
import { CashflowControls } from "@/components/CashflowControls";
import { CashflowReconciliation } from "@/components/CashflowReconciliation";

export const Route = createFileRoute("/_authenticated/fluxo-de-caixa")({
  head: () => ({ meta: [
    { title: "Fluxo de Caixa — render.os" },
    { name: "description", content: "Fluxo de caixa detalhado por plano de contas, com previsto, realizado e delta mês a mês." },
    { property: "og:title", content: "Fluxo de Caixa — render.os" },
    { property: "og:description", content: "Previsto, realizado e delta por categoria em cada mês do ano." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: FluxoCaixaPage,
});

function FluxoCaixaPage() {
  const activeHubId = useHubStore(s => s.activeHubId);
  return activeHubId === "noronha" ? <FluxoCaixaNoronha /> : <FluxoCaixaPadrao />;
}
function FluxoCaixaNoronha() {
  const { tree, summary, year, isLoading, snapshot, movements, error } = useCashflowTree();
  const data = cashSnapshotReport(tree, summary, snapshot?.opening ?? null, year, isLoading);
  return <div className="space-y-6">
    <FluxoCaixaRelatorio data={data}
      controls={<CashflowControls year={year} opening={snapshot?.opening ?? null} />}
      notice={<>
        {error && <p className="text-sm text-destructive">Não foi possível carregar o caixa: {error.message}</p>}
        {!isLoading && !snapshot?.hasSnapshot && <p className="text-sm text-destructive">Caixa do Bling pendente de sincronização completa. Valores realizados importados não são presumidos.</p>}
        {!isLoading && snapshot?.opening == null && <p className="text-sm text-muted-foreground">Saldo inicial não informado: saldo absoluto pendente. A tabela mostra a variação acumulada.</p>}
      </>}
    />
    <CashflowReconciliation year={year} movements={movements} inflow={summary.inflow} outflow={summary.outflow} syncedAt={snapshot?.syncedAt} />
  </div>;
}
