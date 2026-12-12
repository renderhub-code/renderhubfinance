import type { CashflowNode, MonthCell } from "./cashflow";
import { emptyPR, type CFBlock, type PR } from "./cashflow-blocks";

export interface CashflowReportData {
  blocks: CFBlock[]; other: PR; hasOther: boolean; variation: PR; opening: PR; closing: PR;
  byCompany: Record<string, { in: number[]; out: number[] }>;
  year: number; isLoading: boolean; adjustments?: PR;
}
type CashSummary = Record<"inflow" | "outflow" | "variation" | "balance" | "shareholders" | "adjustments", MonthCell[]>;
const values = (months: MonthCell[], sign = 1): PR => ({
  expected: months.map(m => sign * m.expected), realized: months.map(m => sign * m.realized),
});
/** Presentation only: the completed cash snapshot remains the source of balances and flows. */
export function cashSnapshotReport(tree: CashflowNode[], summary: CashSummary, initial: number | null, year: number, isLoading: boolean): CashflowReportData {
  // Same shape as the standard flow: one section per account group, with its accounts listed directly below.
  const leaves = (node: CashflowNode): CashflowNode[] => node.children.length ? node.children.flatMap(leaves) : node.level === 0 ? [] : [node];
  const groups = (type: "entrada" | "saida") => tree.filter(n => n.type === type).map(root => ({
    code: root.id, name: root.name, totals: values(root.months),
    accounts: leaves(root)
      .sort((a, b) => a.code.localeCompare(b.code, "pt-BR", { numeric: true }))
      .map(a => ({ code: a.code, name: a.name, values: values(a.months) })),
  }));
  const shareholders = values(summary.shareholders);
  const empty = (key: string, label: string): CFBlock => ({ key, label, groups: [], totals: emptyPR() });
  // Transfers between the company's own accounts and investments do not move Bling cash, so their bands stay empty.
  const blocks: CFBlock[] = [
    { key: "in", label: "Recebimentos", groups: groups("entrada"), totals: values(summary.inflow) },
    { key: "out", label: "Pagamentos", groups: groups("saida"), totals: values(summary.outflow, -1) },
    empty("inv", "Investimentos"),
    { key: "fin", label: "Aportes / Movimentações dos sócios", groups: [{ code: "shareholders", name: "Aportes / Movimentações dos sócios", accounts: [], totals: shareholders }], totals: shareholders },
    empty("tr", "Transferências"),
  ];
  return {
    blocks, other: emptyPR(), hasOther: false, variation: values(summary.variation),
    opening: values(summary.balance.map((_, i) => i === 0 ? { expected: initial ?? 0, realized: initial ?? 0 } : summary.balance[i - 1] ?? { expected: 0, realized: 0 })),
    closing: values(summary.balance), adjustments: values(summary.adjustments), byCompany: {}, year, isLoading,
  };
}
