import { describe, it } from "node:test";
import { expect } from "./test-expect";
import { monthlyAverages, unitKind, BUDGET_BASE_YEAR, BUDGET_YEAR } from "./budget";
import { findDiscrepancies, rowsFromCashTree } from "./analises";
import { matches } from "./lancamentos-filter";
import { periodValue } from "./dashboard-period";
import { pendingSuggestions } from "./mapping-suggestions";

describe("financial source updates", () => {
  it("suggestions never replace manual mappings or point to unavailable accounts", () => {
    const rows = [
      { id: "pending", account_id: null, suggested_account_id: "a" },
      { id: "manual", account_id: "b", suggested_account_id: "a" },
      { id: "other", account_id: null, suggested_account_id: "c" },
    ];
    expect(pendingSuggestions(rows, new Set(["a", "b"])).map((r) => r.id)).toEqual(["pending"]);
  });
  it("Union budgets 2027 from 2026 realized months with values", () => {
    expect(BUDGET_BASE_YEAR).toBe(2026);
    expect(BUDGET_YEAR).toBe(2027);
    const tx = (amount: number, date: string, status = "realizado") => ({ account_id: "a", entry_date: date, settled_date: null, status, amount_realized: amount });
    expect(monthlyAverages([tx(100, "2026-01-01"), tx(200, "2026-01-15"), tx(500, "2026-02-01"), tx(900, "2026-03-01", "previsto")]).get("a")).toBe(400);
  });
  it("revenue uses tickets and personnel expenses use headcount", () => {
    expect(unitKind("entrada", "Receitas")).toBe("ticket");
    expect(unitKind("saida", "Despesas de Pessoal")).toBe("headcount");
    expect(unitKind("saida", "Administrativo")).toBe("unit");
  });
  it("flags strictly above 20 percent, excluding the selected month and zero months", () => {
    const row = (code: string, values: number[]) => ({ code, name: code, group: "G", income: true, realized: values });
    const result = findDiscrepancies([row("up", [150, 100, 100, 0]), row("edge", [120, 100]), row("down", [70, 100]), row("new", [50, 0])], 0);
    expect(result.increases.map((r) => r.code)).toEqual(["up"]);
    expect(result.decreases.map((r) => r.code)).toEqual(["down"]);
    expect(result.noHistory.map((r) => r.code)).toEqual(["new"]);
    expect(result.increases[0]?.avg).toBe(100);
  });
  it("filters dates, text, selected values and Brazilian currency ranges", () => {
    expect(matches({ kind: "date", from: "2026-02-01", to: "2026-02-28" }, "2026-01-31")).toBe(false);
    expect(matches({ kind: "text", q: "union" }, "Cliente UNION")).toBe(true);
    expect(matches({ kind: "set", values: ["Banco A"] }, "Banco B")).toBe(false);
    expect(matches({ kind: "range", min: "1.000,00", max: "2.000,00" }, 1500)).toBe(true);
    expect(matches({ kind: "range", min: "1.000,00", max: "2.000,00" }, 2500)).toBe(false);
  });
  it("annual flows add while annual cash is December closing", () => {
    const values = [100, 200, 0, 0, 0, 0, 0, 0, 0, 0, 0, 50];
    expect(periodValue(values, "year")).toBe(350);
    expect(periodValue(values, "year", true)).toBe(50);
    expect(periodValue(values, 1)).toBe(200);
  });
  it("Use Noronha analyses read realized cash per account from the Bling cash tree", () => {
    const cell = (realized: number) => ({ expected: 999, realized });
    const months = (first: number) => [cell(first), ...Array.from({ length: 11 }, () => cell(0))];
    const tree = [{
      level: 0, code: "1", name: "Receitas", type: "entrada" as const, months: months(100), children: [{
        level: 1, code: "1.1", name: "Vendas", type: "entrada" as const, months: months(100), children: [
          { level: 2, code: "1.1.1", name: "Loja", type: "entrada" as const, months: months(100), children: [] },
        ],
      }],
    }];
    const rows = rowsFromCashTree(tree);
    expect(rows.length).toBe(1);
    expect(rows[0]?.group).toBe("1 Receitas");
    expect(rows[0]?.income).toBe(true);
    expect(rows[0]?.realized[0]).toBe(100);
    expect(rows[0]?.realized[1]).toBe(0);
  });
});