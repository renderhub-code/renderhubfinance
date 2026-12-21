import { useMemo } from "react";
import { useCashSnapshot } from "./cashflow-queries";
import { buildCashEntries, buildCashSummary, emptyMonths, type MonthCell } from "./cashflow-summary";
import { useCompanyStore } from "@/lib/company-store";
import { useFinancialStore } from "@/lib/financial-store";
import {
  useAccountGroups,
  useAccountSubgroups,
  useAccounts,
  useTransactions,
} from "@/lib/queries";

export type { MonthCell };

export interface CashflowNode {
  id: string;
  level: 0 | 1 | 2;
  code: string;
  name: string;
  type: "entrada" | "saida";
  months: MonthCell[];
  children: CashflowNode[];
}

function addInto(target: MonthCell[], src: MonthCell[]) {
  for (let i = 0; i < 12; i++) {
    target[i].expected += src[i].expected;
    target[i].realized += src[i].realized;
  }
}

export function totalOf(months: MonthCell[]): MonthCell {
  return months.reduce(
    (acc, m) => ({ expected: acc.expected + m.expected, realized: acc.realized + m.realized }),
    { expected: 0, realized: 0 },
  );
}

export function hasValues(months: MonthCell[]): boolean {
  return months.some((m) => m.expected !== 0 || m.realized !== 0);
}

/** Árvore Grupo → Subgrupo → Categoria com previsto/realizado por mês. */
export function useCashflowTree() {
  const companyId = useCompanyStore((s) => s.activeCompanyId);
  const businessUnitId = useCompanyStore((s) => s.activeBusinessUnitId);
  const year = useFinancialStore((s) => s.year);

  const { data: txs, isLoading: loadingTx } = useTransactions(companyId, {
    businessUnitId,
  });
  const { data: accounts, isLoading: la } = useAccounts(companyId);
  const { data: subgroups, isLoading: ls } = useAccountSubgroups(companyId);
  const { data: groups, isLoading: lg } = useAccountGroups(companyId);

  const snapshotQuery = useCashSnapshot(companyId, year);
  const snapshot = snapshotQuery.data;
  const entries = useMemo(
    () => buildCashEntries(snapshot, txs, accounts, year, businessUnitId),
    [snapshot, txs, accounts, year, businessUnitId],
  );

  const tree = useMemo<CashflowNode[]>(() => {
    if (!accounts || !subgroups || !groups) return [];

    const byAccount = new Map<string, MonthCell[]>();
    for (const t of entries) {
      if (!t.account_id || ["transfer", "adjustment", "shareholder"].includes(t.kind)) continue;
      const m = Number(t.date.slice(5, 7)) - 1;
      if (m < 0 || m > 11) continue;
      let cells = byAccount.get(t.account_id);
      if (!cells) { cells = emptyMonths(); byAccount.set(t.account_id, cells); }
      cells[m][t.expected ? "expected" : "realized"] += (t.type === "entrada" ? 1 : -1) * t.amount;
    }

    const subNodes = new Map<string, CashflowNode>();
    for (const s of subgroups) {
      subNodes.set(s.id, {
        id: s.id,
        level: 1,
        code: s.code,
        name: s.name,
        type: "entrada",
        months: emptyMonths(),
        children: [],
      });
    }

    for (const a of accounts) {
      const cells = byAccount.get(a.id);
      if (!a.active && !cells) continue;
      const parent = subNodes.get(a.subgroup_id);
      if (!parent) continue;
      const months = cells ?? emptyMonths();
      parent.children.push({
        id: a.id,
        level: 2,
        code: a.code,
        name: a.name,
        type: a.type,
        months,
        children: [],
      });
      addInto(parent.months, months);
    }

    const groupNodes: CashflowNode[] = [];
    const groupById = new Map<string, CashflowNode>();
    for (const g of [...groups].sort((x, y) => x.sort_order - y.sort_order)) {
      const node: CashflowNode = {
        id: g.id,
        level: 0,
        code: g.code,
        name: g.name,
        type: g.type,
        months: emptyMonths(),
        children: [],
      };
      groupById.set(g.id, node);
      groupNodes.push(node);
    }

    for (const s of subgroups) {
      const node = subNodes.get(s.id);
      if (!node) continue;
      node.children.sort((a, b) => a.code.localeCompare(b.code));
      const parent = groupById.get(s.group_id);
      if (!parent) continue;
      parent.children.push(node);
      addInto(parent.months, node.months);
    }

    for (const g of groupNodes) g.children.sort((a, b) => a.code.localeCompare(b.code));

    // Entradas (receitas) primeiro, despesas (saídas) embaixo.
    return groupNodes.sort((a, b) =>
      a.type === b.type ? 0 : a.type === "entrada" ? -1 : 1,
    );
  }, [entries, accounts, subgroups, groups]);

  const summary = useMemo(
    () => buildCashSummary(entries, snapshot?.opening ?? 0, year),
    [entries, snapshot, year],
  );

  return { tree, summary, year, snapshot, movements: snapshot?.movements ?? [], error: snapshotQuery.error, isLoading: loadingTx || la || ls || lg || snapshotQuery.isLoading };
}
