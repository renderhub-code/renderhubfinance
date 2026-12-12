import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { cashSnapshotReport } from "./cashflow-report";
import type { CashflowNode } from "./cashflow";
const months = (v: number) => Array.from({ length: 12 }, () => ({ expected: v, realized: v }));
const summary = { inflow: months(100), outflow: months(40), shareholders: months(7), adjustments: months(2), variation: months(67), balance: months(999) };
type T = "entrada" | "saida";
const leaf = (id: string, code: string, type: T, v: number): CashflowNode => ({ id, level: 2, code, name: id, type, months: months(v), children: [] });
const sub = (id: string, code: string, children: CashflowNode[]): CashflowNode => ({ id, level: 1, code, name: id, type: "entrada", months: months(children.reduce((s, c) => s + c.months[0].realized, 0)), children });
const group = (code: string, name: string, type: T, subs: CashflowNode[]): CashflowNode => ({ id: `g${code}`, level: 0, code, name, type, months: months(subs.reduce((s, c) => s + c.months[0].realized, 0)), children: subs });
const tree = [
  group("1", "Receitas Operacionais", "entrada", [sub("s1", "1.0", [leaf("venda", "1.03", "entrada", 90)])]),
  group("9", "Receitas Financeiras", "entrada", [sub("s9", "9.0", [leaf("juros", "9.02", "entrada", 10)])]),
  group("4", "Despesas", "saida", [
    sub("s4b", "4.2", [leaf("b", "4.2.1", "saida", -15)]),
    sub("s4a", "4.1", [leaf("a", "4.1.1", "saida", -25)]),
  ]),
  // Old Bling groups: no active accounts left, only an empty subgroup.
  group("X7", "Receitas Financeiras", "entrada", [sub("bling", "X7.2", [])]),
  group("14", "Movimentações Não Operacionais", "entrada", [sub("s14", "14.0", [leaf("outras", "13.07", "entrada", 0)])]),
];
const block = (data: ReturnType<typeof cashSnapshotReport>, key: string) => data.blocks.find(b => b.key === key)!;

describe("Bling report presentation", () => {
  it("uses the standard bands and one section per account group", () => {
    const data = cashSnapshotReport(tree, summary, 10, 2026, false);
    assert.deepEqual(data.blocks.map(b => b.key), ["in", "out", "inv", "fin", "tr"]);
    const out = block(data, "out");
    assert.equal(out.groups.length, 1);
    assert.deepEqual(out.groups[0].accounts.map(a => a.code), ["4.1.1", "4.2.1"]);
    assert.equal(out.totals.realized[0], -40);
  });
  it("places groups by code like the standard flow and hides groups without accounts", () => {
    const data = cashSnapshotReport(tree, summary, 10, 2026, false);
    assert.deepEqual(block(data, "in").groups.map(g => g.name), ["Receitas Operacionais"]);
    assert.equal(block(data, "in").totals.realized[0], 90);
    assert.deepEqual(block(data, "fin").groups.map(g => g.name), ["Receitas Financeiras", "Aportes / Movimentações dos sócios"]);
    assert.equal(block(data, "fin").totals.realized[0], 17);
    assert.deepEqual(block(data, "tr").groups.map(g => g.name), ["Movimentações Não Operacionais"]);
    assert.equal(data.blocks.flatMap(b => b.groups).filter(g => g.name === "Receitas Financeiras").length, 1);
  });
  it("keeps every band adding up to the snapshot variation", () => {
    const data = cashSnapshotReport(tree, summary, 10, 2026, false);
    const bands = data.blocks.reduce((s, b) => s + b.totals.realized[0], 0) + data.other.realized[0];
    assert.equal(bands, data.variation.realized[0]);
    assert.equal(data.hasOther, false);
    const unassigned = cashSnapshotReport([], summary, 10, 2026, false);
    assert.equal(unassigned.hasOther, true);
    assert.equal(unassigned.other.realized[0], 60);
  });
  it("preserves snapshot balances and bank adjustments", () => {
    const data = cashSnapshotReport(tree, summary, 10, 2026, false);
    assert.equal(data.closing.realized[11], 999);
    assert.equal(data.opening.realized[0], 10);
    assert.equal(data.opening.realized[1], 999);
    assert.equal(data.adjustments?.realized[0], 2);
    assert.equal(data.variation.realized[0], 67);
  });
});
