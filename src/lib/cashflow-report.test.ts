import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { cashSnapshotReport } from "./cashflow-report";
const months = (v: number) => Array.from({ length: 12 }, () => ({ expected: v, realized: v }));
const summary = { inflow: months(100), outflow: months(40), shareholders: months(7), adjustments: months(2), variation: months(67), balance: months(999) };
describe("Bling report presentation", () => {
  it("keeps shareholders out of operating receipts and payments", () => {
    const data = cashSnapshotReport([], summary, 10, 2026, false);
    assert.equal(data.blocks.find(b => b.key === "in")?.totals.realized[0], 100);
    assert.equal(data.blocks.find(b => b.key === "out")?.totals.realized[0], -40);
    assert.equal(data.blocks.find(b => b.key === "fin")?.totals.realized[0], 7);
  });
  it("preserves snapshot closing and bank adjustments without folding them into variation", () => {
    const data = cashSnapshotReport([], summary, 10, 2026, false);
    assert.equal(data.closing.realized[11], 999);
    assert.equal(data.opening.realized[0], 10);
    assert.equal(data.opening.realized[1], 999);
    assert.equal(data.adjustments?.realized[0], 2);
    assert.equal(data.variation.realized[0], 67);
  });
  it("uses the standard layout: five bands and one section per account group", () => {
    const cell = (v: number) => months(v);
    const leaf = (id: string, code: string, v: number) => ({ id, level: 2, code, name: id, type: "saida" as const, months: cell(v), children: [] });
    const tree = [{ id: "g2", level: 0, code: "2", name: "Despesas", type: "saida" as const, months: cell(-30), children: [
      { id: "s2", level: 1, code: "2.2", name: "Sub B", type: "entrada" as const, months: cell(-20), children: [leaf("b", "2.2.1", -20)] },
      { id: "s1", level: 1, code: "2.1", name: "Sub A", type: "entrada" as const, months: cell(-10), children: [leaf("a", "2.1.1", -10)] },
    ] }];
    const data = cashSnapshotReport(tree, summary, 10, 2026, false);
    assert.deepEqual(data.blocks.map(b => b.key), ["in", "out", "inv", "fin", "tr"]);
    const out = data.blocks.find(b => b.key === "out")!;
    assert.equal(out.groups.length, 1);
    assert.equal(out.groups[0].name, "Despesas");
    assert.deepEqual(out.groups[0].accounts.map(a => a.code), ["2.1.1", "2.2.1"]);
    assert.equal(out.groups[0].totals.realized[0], -30);
    assert.equal(out.totals.realized[0], -40);
  });
});
