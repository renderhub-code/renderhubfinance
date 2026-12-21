// Cálculo puro do caixa a partir do snapshot concluído do Bling (sem React nem banco),
// para a tela do render.os e o aplicativo de celular mostrarem exatamente os mesmos valores.
import type { CashEntry } from "./cashflow-queries";
import { balanceCorrections, cashKind, isBalanceCorrection } from "./cashflow-rules";

export interface MonthCell {
  expected: number;
  realized: number;
}

export const emptyMonths = (): MonthCell[] =>
  Array.from({ length: 12 }, () => ({ expected: 0, realized: 0 }));

export type CashflowEntry = CashEntry & { expected: boolean };

export interface CashEntryTx {
  status: string;
  external_source: string | null;
  settled_date: string | null;
  due_date: string | null;
  account_id: string;
  amount_realized: number | string | null;
  amount_expected: number | string | null;
  type: "entrada" | "saida";
}

/** Movimentos de caixa do ano: snapshot do Bling + previsões + lançamentos manuais (nunca títulos do Bling). */
export function buildCashEntries(
  snapshot: { movements: CashEntry[]; forecasts: CashEntry[] } | null | undefined,
  txs: CashEntryTx[] | null | undefined,
  accounts: { id: string; code: string }[] | null | undefined,
  year: number,
  businessUnitId: string | null,
): CashflowEntry[] {
  const output: CashflowEntry[] = [];
  for (const e of snapshot?.movements ?? []) if (!businessUnitId) output.push({ ...e, expected: false });
  for (const e of snapshot?.forecasts ?? []) if (!businessUnitId) output.push({ ...e, expected: true });
  for (const t of txs ?? []) {
    if (t.status === "cancelado") continue;
    const imported = t.external_source?.startsWith("bling:");
    // Bling cash is represented exclusively by verified cash movements, never by invoice face values.
    if (imported) continue;
    const realized = t.status === "realizado";
    const date = realized ? t.settled_date : t.due_date;
    if (!date?.startsWith(String(year))) continue;
    const account = accounts?.find(a => a.id === t.account_id);
    output.push({ account_id: t.account_id, date, amount: Number(realized ? t.amount_realized : t.amount_expected), type: t.type, kind: cashKind("N", "", "", account?.code), expected: !realized });
  }
  return output;
}

/** Entradas, saídas, sócios, ajustes, variação e saldo (estoque) por mês. */
export function buildCashSummary(entries: CashflowEntry[], opening: number, year: number) {
  const inflow = emptyMonths();
  const outflow = emptyMonths();
  const shareholders = emptyMonths();
  // Ajustes de saldo do Bling (conciliação com o banco): mexem no saldo, não no resultado.
  const adjustments = emptyMonths();
  for (const t of entries) {
    if (isBalanceCorrection(t)) continue;
    if (["transfer", "adjustment"].includes(t.kind)) continue;
    const m = Number(t.date.slice(5, 7)) - 1;
    if (m < 0 || m > 11) continue;
    const bucket = t.kind === "shareholder" ? shareholders : t.type === "entrada" ? inflow : outflow;
    bucket[m][t.expected ? "expected" : "realized"] += (t.kind === "shareholder" && t.type === "saida" ? -1 : 1) * t.amount;
  }
  const realized = entries.filter((t) => !t.expected && t.date.startsWith(`${year}-`));
  for (const c of balanceCorrections(realized, opening)) {
    const m = Number(c.date.slice(5, 7)) - 1;
    if (m >= 0 && m <= 11) adjustments[m].realized += c.amount;
  }
  const variation = inflow.map((v, i) => ({ expected: v.expected - outflow[i].expected + shareholders[i].expected, realized: v.realized - outflow[i].realized + shareholders[i].realized }));
  let accR = opening;
  let accE = opening;
  // Saldo é estoque: abre com o saldo inicial e acumula a variação e os ajustes de cada mês.
  const balance = variation.map((v, i) => {
    const a = adjustments[i];
    accR += v.realized + a.realized;
    accE += v.realized + v.expected + a.realized + a.expected;
    return { expected: accE, realized: accR };
  });
  return { inflow, outflow, variation, balance, shareholders, adjustments };
}
