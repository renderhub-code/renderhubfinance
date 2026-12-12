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
});
