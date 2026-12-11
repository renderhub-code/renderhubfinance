import { describe, it } from "node:test";
import { strictEqual, throws } from "node:assert";
import { cashDate, cashKind, isBalanceCorrection, reconciled } from "./cashflow-rules";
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
  it("tolerância é um real", () => { strictEqual(reconciled(1), true); strictEqual(reconciled(1.01), false); });
});