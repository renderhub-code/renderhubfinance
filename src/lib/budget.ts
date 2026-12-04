/** Rules imported from hub-finance-master: monthly realized averages and budget units. */
export interface BudgetTx {
  account_id: string;
  status: string;
  settled_date: string | null;
  entry_date: string;
  amount_realized: number | string | null;
}

export function monthlyAverages(txs: BudgetTx[]): Map<string, number> {
  const byAccount = new Map<string, Map<number, number>>();
  for (const tx of txs) {
    if (tx.status !== "realizado") continue;
    const value = Number(tx.amount_realized ?? 0);
    const month = Number((tx.settled_date ?? tx.entry_date).slice(5, 7));
    if (!Number.isFinite(value) || value === 0 || month < 1 || month > 12) continue;
    const months = byAccount.get(tx.account_id) ?? new Map<number, number>();
    months.set(month, (months.get(month) ?? 0) + value);
    byAccount.set(tx.account_id, months);
  }
  const result = new Map<string, number>();
  for (const [account, months] of byAccount) {
    const values = [...months.values()].filter((value) => value !== 0);
    if (values.length) result.set(account, Math.round(values.reduce((a, b) => a + b, 0) / values.length * 100) / 100);
  }
  return result;
}

export type UnitKind = "ticket" | "headcount" | "unit";
export function unitKind(type: "entrada" | "saida", groupName: string): UnitKind {
  if (type === "entrada") return "ticket";
  return /pessoal/i.test(groupName) ? "headcount" : "unit";
}
export const UNIT_LABEL: Record<UnitKind, string> = {
  ticket: "Ticket Médio", headcount: "Valor por Headcount/PJ", unit: "Valor Unitário",
};

export const BUDGET_BASE_YEAR = 2026;
export const BUDGET_YEAR = 2027;