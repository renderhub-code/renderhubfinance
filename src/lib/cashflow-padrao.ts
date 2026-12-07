import { useMemo } from "react";
import { useCompanyStore } from "@/lib/company-store";
import { useCompanies } from "@/lib/queries";
import { useCashFlow } from "@/lib/forecast";
import { useOpeningBalance } from "@/lib/cashflow-queries";
import { withOpeningBalance } from "@/lib/cashflow-blocks";

/**
 * Fluxo de caixa Padrão já com o saldo inicial de 01/01 aplicado.
 * Fonte única para Fluxo de Caixa e Dashboard: os dois mostram o mesmo saldo.
 * O caixa da Use Noronha (Bling) tem tela própria; o saldo inicial dela não entra no consolidado Padrão.
 */
export function useCashFlowWithOpening() {
  const cf = useCashFlow();
  const companyId = useCompanyStore((s) => s.activeCompanyId);
  const { data: companies } = useCompanies();
  const excludeIds = useMemo(
    () => (companies ?? []).filter((c) => c.slug === "use-noronha").map((c) => c.id),
    [companies],
  );
  const { data: initial, isLoading: openingLoading } = useOpeningBalance(companyId, cf.year, excludeIds);
  const { opening, closing } = useMemo(
    () => withOpeningBalance(cf.variation, initial ?? 0),
    [cf.variation, initial],
  );
  return {
    ...cf,
    opening,
    closing,
    initialBalance: initial ?? null,
    openingLoading,
    isLoading: cf.isLoading || openingLoading,
  };
}
