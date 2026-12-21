import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { buildCashFlow, withOpeningBalance } from "./cashflow-blocks";
import { mesFoco, mesesPadrao } from "./app-caixa";

describe("caixa no aplicativo de celular", () => {
  const cf = buildCashFlow(
    [
      { entry_date: "2026-01-10", type: "entrada", status: "realizado", amount_expected: 1000, amount_realized: 900, account_id: "a1" },
      { entry_date: "2026-01-15", type: "saida", status: "realizado", amount_expected: 400, amount_realized: 300, account_id: "a4" },
      { entry_date: "2026-02-05", type: "saida", status: "previsto", amount_expected: 100, amount_realized: 0, account_id: "a4" },
    ],
    [
      { id: "a1", code: "1.01", name: "Vendas", active: true, subgroup_id: "s1" },
      { id: "a4", code: "4.01", name: "Aluguel", active: true, subgroup_id: "s4" },
    ],
    [{ id: "g1", code: "1", name: "Receitas" }, { id: "g4", code: "4", name: "Despesas" }],
    [{ id: "s1", group_id: "g1" }, { id: "s4", group_id: "g4" }],
  );
  const meses = mesesPadrao(cf.blocks, cf.variation, withOpeningBalance(cf.variation, 5000).closing);

  it("saídas em valor positivo e saldo com o saldo inicial, igual ao Cockpit", () => {
    assert.equal(meses[0]?.entradasRealizado, 900);
    assert.equal(meses[0]?.saidasRealizado, 300);
    assert.equal(meses[0]?.saldoRealizado, 5600);
    // Saldo é estoque: fevereiro carrega janeiro, não soma os saldos.
    assert.equal(meses[1]?.saldoRealizado, 5600);
    assert.equal(meses[1]?.saldoPrevisto, 5500);
    assert.equal(meses[11]?.saldoRealizado, 5600);
  });
  it("foca o mês atual quando tem movimento, senão o último com movimento", () => {
    assert.equal(mesFoco(meses, 0), 0);
    assert.equal(mesFoco(meses, 11), 1);
  });
});
