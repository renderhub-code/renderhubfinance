export type CashKind = "operation" | "shareholder" | "transfer" | "adjustment";

export function cashDate(value: string): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : value.split("/").reverse().join("-");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) throw new Error("Data de caixa inválida.");
  if (new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new Error("Data de caixa inválida.");
  return date;
}

export function cashKind(saldo: string, transferencia: string, category: string, accountCode?: string): CashKind {
  if (saldo === "S") return "adjustment";
  if (transferencia === "S") return "transfer";
  const label = category.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (["aporte socio", "aporte de socios", "aporte de capital", "retirada socio", "retirada de socios", "distribuicao de lucros"].includes(label) || ["12.03", "12.04", "13.01", "13.02", "13.03", "13.04", "11.03"].includes(accountCode ?? "")) return "shareholder";
  if (["transferencias de entrada", "transferencias de saida", "transferencia entre contas bancarias"].includes(label)) return "transfer";
  if (label === "ajuste de saldo") return "adjustment";
  return "operation";
}

/**
 * Ajuste de saldo feito no Bling para alinhar a conta ao extrato do banco ("Saldo ajustado de X para Y").
 * Entra no saldo de caixa, fora do resultado operacional. Os registros "Saldo Atual" do Bling são só a
 * fotografia do saldo naquele momento e continuam fora.
 */
export function isBalanceCorrection(e: { kind: CashKind; category_name?: string; description?: string }): boolean {
  if (e.kind !== "adjustment") return false;
  const category = (e.category_name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  return category === "ajuste de saldo" || /^saldo ajustado de/i.test((e.description ?? "").trim());
}

/** Saldo gravado pelo ajuste do Bling ("Saldo ajustado de: X para: Y" → Y). `null` se não der para ler. */
export function adjustedTarget(description?: string): number | null {
  const m = /para:\s*(-?)\s*R\$\s*(-?)\s*([\d.]+,\d{2})/i.exec(description ?? "");
  if (!m) return null;
  const n = Number(m[3].replace(/\./g, "").replace(",", "."));
  return (m[1] || m[2] ? -1 : 1) * n;
}

type Movement = { date: string; amount: number; type: "entrada" | "saida"; kind: CashKind; category_name?: string; description?: string };

/**
 * Efeito de cada ajuste de saldo do Bling sobre o caixa realizado. O ajuste do Bling fixa o saldo das contas
 * (estoque): no dia do ajuste, o saldo passa a ser a soma dos "para" e os movimentos daquele dia em diante se
 * somam a ele. O efeito é essa soma menos o saldo calculado até a véspera (saldo inicial + movimentos anteriores).
 * Pressupõe que o ajuste do dia cobre todas as contas, como em 01/10/2026 (caixa, Asaas, Santander e BB).
 * Se algum "para" não puder ser lido, usa os valores lançados pelo Bling.
 */
export function balanceCorrections(movements: Movement[], opening: number): { date: string; amount: number }[] {
  const signed = (e: Movement) => (e.type === "entrada" ? 1 : -1) * e.amount;
  const byDate = new Map<string, Movement[]>();
  for (const e of movements) if (isBalanceCorrection(e)) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  const out: { date: string; amount: number }[] = [];
  for (const date of [...byDate.keys()].sort()) {
    const rows = byDate.get(date)!;
    const targets = rows.map((e) => adjustedTarget(e.description));
    if (targets.some((t) => t == null)) { out.push({ date, amount: rows.reduce((s, e) => s + signed(e), 0) }); continue; }
    const before = opening
      + movements.filter((e) => e.date < date && (e.kind === "operation" || e.kind === "shareholder")).reduce((s, e) => s + signed(e), 0)
      + out.reduce((s, c) => s + c.amount, 0);
    out.push({ date, amount: (targets as number[]).reduce((s, t) => s + t, 0) - before });
  }
  return out;
}

export const CASH_REFERENCES = [
  [95291, 93386.80], [84330, 82833.42], [96680.88, 104423.65],
  [98168.49, 101402.93], [94927.50, 78361.40], [37502.98, 75882.66],
  [88579.09, 84497.58], [75175.75, 77496.30], [92537.90, 105489.88],
  // Outubro em diante: conferido só contra o Bling (a referência de out/26 enviada em 25/11 era parcial).
] as const;
export const reconciled = (difference: number) => Math.abs(difference) <= 1;