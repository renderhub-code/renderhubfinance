import type { CashflowNode, MonthCell } from "./cashflow";
import { addPR, BLOCKS, emptyPR, type CFBlock, type PR } from "./cashflow-blocks";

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
  // Same shape as the standard flow: one section per account group, placed in the band of its group code
  // (BLOCKS), with its accounts listed directly below. Groups without active or moved accounts are hidden,
  // as in the standard flow, so the old inactive Bling groups do not show up as duplicates.
  const leaves = (node: CashflowNode): CashflowNode[] => node.level === 2 ? [node] : node.children.flatMap(leaves);
  const bandOf = new Map(BLOCKS.flatMap(b => b.groups.map(code => [code, b.key] as const)));
  const blocks: CFBlock[] = BLOCKS.map(b => ({ key: b.key, label: b.label, groups: [], totals: emptyPR() }));
  const byKey = new Map(blocks.map(b => [b.key, b]));
  const inTree = emptyPR();
  for (const root of tree) {
    const accounts = leaves(root);
    if (!accounts.length) continue;
    const totals = values(root.months);
    // Groups outside the standard codes (e.g. "Sem categoria" from Bling) stay with receipts or payments by nature.
    const block = byKey.get(bandOf.get(root.code) ?? (root.type === "entrada" ? "in" : "out"))!;
    block.groups.push({
      code: root.id, name: root.name, totals,
      accounts: accounts
        .sort((a, b) => a.code.localeCompare(b.code, "pt-BR", { numeric: true }))
        .map(a => ({ code: a.code, name: a.name, values: values(a.months) })),
    });
    addPR(block.totals, totals);
    addPR(inTree, totals);
  }
  // Shareholder movements come from the snapshot, outside the account tree.
  const shareholders = values(summary.shareholders);
  const fin = byKey.get("fin")!;
  fin.groups.push({ code: "shareholders", name: "Aportes / Movimentações dos sócios", accounts: [], totals: shareholders });
  addPR(fin.totals, shareholders);
  // Cash moved without an account stays visible, so the bands always add up to the snapshot variation.
  const other = values(summary.inflow.map((v, i) => ({
    expected: v.expected - summary.outflow[i].expected - inTree.expected[i],
    realized: v.realized - summary.outflow[i].realized - inTree.realized[i],
  })));
  const hasOther = [...other.expected, ...other.realized].some(v => Math.abs(v) >= 0.005);
  return {
    blocks, other, hasOther, variation: values(summary.variation),
    opening: values(summary.balance.map((_, i) => i === 0 ? { expected: initial ?? 0, realized: initial ?? 0 } : summary.balance[i - 1] ?? { expected: 0, realized: 0 })),
    closing: values(summary.balance), adjustments: values(summary.adjustments), byCompany: {}, year, isLoading,
  };
}
