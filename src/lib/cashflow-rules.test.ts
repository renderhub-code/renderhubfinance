import { describe, it } from "node:test";
import { strictEqual, throws } from "node:assert";
import { adjustedTarget, balanceCorrections, cashDate, cashKind, isBalanceCorrection, reconciled } from "./cashflow-rules";
describe("regras de caixa", () => {
  it("baixa usa data efetiva, não competência", () => strictEqual(cashDate("19/10/2026"), "2026-10-19"));
  it("rejeita datas inexistentes de baixa", () => throws(() => cashDate("30/02/2026")));
  it("ajuste de saldo fica fora da operação", () => strictEqual(cashKind("S", "", "Vendas de serviços"), "adjustment"));
  it("transferência própria fica fora da operação", () => strictEqual(cashKind("N", "S", "Vendas de produtos"), "transfer"));
  it("aporte fica separado da operação", () => strictEqual(cashKind("N", "", "Aporte Sócio"), "shareholder"));
  it("retirada de sócios fica separada", () => strictEqual(cashKind("N", "", "", "12.04"), "shareholder"));
  it("ajuste de saldo do Bling entra no saldo de caixa", () => {
    strictEqual(isBalanceCorrection({ kind: "adjustment", category_name: "Ajuste de saldo", description: "Saldo ajustado de: -R$ 127.178,61 para: R$ 1.759,03" }), true);
    strictEqual(isBalanceCorrection({ kind: "adjustment", category_name: "Sem categoria", description: "Saldo ajustado de: R$ 10,00 para: R$ 0,00" }), true);
  });
  it("registro Saldo Atual do Bling não move o caixa", () => {
    strictEqual(isBalanceCorrection({ kind: "adjustment", category_name: "Sem categoria", description: "Saldo Atual" }), false);
    strictEqual(isBalanceCorrection({ kind: "adjustment", category_name: "Sem categoria", description: "Saldo atual para saldo inicial 0" }), false);
    strictEqual(isBalanceCorrection({ kind: "operation", category_name: "Ajuste de saldo" }), false);
  });
  it("lê o saldo gravado pelo ajuste", () => {
    strictEqual(adjustedTarget("Saldo ajustado de: -R$ 127.178,61 para: R$ 1.759,03"), 1759.03);
    strictEqual(adjustedTarget("Saldo ajustado de: R$ 10,00 para: -R$ 2.000,50"), -2000.5);
    strictEqual(adjustedTarget("Saldo Atual"), null);
  });
  it("ajuste do Bling fixa o saldo (Use Noronha, 01/10/2026)", () => {
    const adj = (from: string, to: string, amount: number) => ({ date: "2026-10-01", amount: Math.abs(amount), type: amount >= 0 ? "entrada" as const : "saida" as const, kind: "adjustment" as const, category_name: "Ajuste de saldo", description: `Saldo ajustado de: ${from} para: ${to}` });
    const movements = [
      { date: "2026-09-30", amount: 41817.81, type: "saida" as const, kind: "operation" as const },
      adj("-R$ 127.178,61", "R$ 1.759,03", 128937.64),
      adj("R$ 53.890,20", "R$ 0,00", -53890.2),
      adj("R$ 8.779,84", "R$ 0,00", -8779.84),
      adj("R$ 24.640,76", "R$ 6.685,78", -17954.98),
      { date: "2026-10-01", amount: 53890.2, type: "entrada" as const, kind: "adjustment" as const, category_name: "Sem categoria", description: "Saldo Atual" },
      { date: "2026-10-01", amount: 1950, type: "entrada" as const, kind: "operation" as const },
    ];
    const [c] = balanceCorrections(movements, 0);
    strictEqual(c.date, "2026-10-01");
    strictEqual(Math.round(c.amount * 100) / 100, 50262.62);
    // saldo após o dia = soma dos "para" + movimentos do dia
    strictEqual(Math.round((-41817.81 + c.amount + 1950) * 100) / 100, 8444.81 + 1950);
  });
  it("tolerância é um real", () => { strictEqual(reconciled(1), true); strictEqual(reconciled(1.01), false); });
});