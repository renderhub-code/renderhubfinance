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
  const groups = (type: "entrada" | "saida") => tree.filter(n => n.type === type).flatMap(root => {
    const sections = root.children.length ? root.children : [root];
    return sections.map(section => ({
      code: section.id, name: section === root ? root.name : `${root.name} — ${section.name}`,
      totals: values(section.months),
      accounts: section.children.map(a => ({ code: a.code, name: a.name, values: values(a.months) })),
    }));
  });
  const shareholders = values(summary.shareholders);
  const blocks: CFBlock[] = [
    { key: "in", label: "Recebimentos", groups: groups("entrada"), totals: values(summary.inflow) },
    { key: "out", label: "Pagamentos", groups: groups("saida"), totals: values(summary.outflow, -1) },
    { key: "fin", label: "Aportes / Movimentações dos sócios", groups: [{ code: "shareholders", name: "Aportes / Movimentações dos sócios", accounts: [], totals: shareholders }], totals: shareholders },
  ];
  return {
    blocks, other: emptyPR(), hasOther: false, variation: values(summary.variation),
    opening: values(summary.balance.map((_, i) => i === 0 ? { expected: initial ?? 0, realized: initial ?? 0 } : summary.balance[i - 1] ?? { expected: 0, realized: 0 })),
    closing: values(summary.balance), adjustments: values(summary.adjustments), byCompany: {}, year, isLoading,
  };
}
