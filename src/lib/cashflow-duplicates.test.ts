import { describe, it } from "node:test";
import { expect } from "./test-expect";
import { findEmptyImportCopies, groupImportBatches, swapDayMonth, type DupCandidate } from "./cashflow-duplicates";

let n = 0;
const tx = (date: string, value: number, notes: string | null, extra: Partial<DupCandidate> = {}): DupCandidate => ({
  id: "t" + ++n,
  company_id: "dp",
  account_id: "insumos",
  description: "INSUMOS",
  notes,
  settled_date: date,
  entry_date: date,
  amount_expected: value,
  amount_realized: value,
  ...extra,
});

describe("cópias zeradas de importação", () => {
  it("troca dia e mês só quando o dia é um mês válido", () => {
    expect(swapDayMonth("2026-12-08")).toBe("2026-08-12");
    expect(swapDayMonth("2026-01-20")).toBe(null);
  });

  it("acha a cópia na mesma data e na data com dia/mês trocados", () => {
    const real1 = tx("2026-03-20", 500, "FORNECEDOR A");
    const copy1 = tx("2026-03-20", 0, null);
    const real2 = tx("2026-08-12", 300, "FORNECEDOR B");
    const copy2 = tx("2026-12-08", 0, null);
    expect(findEmptyImportCopies([real1, copy1, real2, copy2]).sort()).toEqual([copy1.id, copy2.id].sort());
  });

  it("não apaga linha zerada sem original nem linha zerada com histórico", () => {
    const lonely = tx("2026-05-05", 0, null, { description: "AJUSTE" });
    const zeroWithNotes = tx("2026-06-15", 0, "Resgate BB");
    expect(findEmptyImportCopies([lonely, zeroWithNotes])).toEqual([]);
  });

  it("cada original cobre uma cópia só; não mistura empresas", () => {
    const real = tx("2026-04-20", 100, "X");
    const c1 = tx("2026-04-20", 0, null);
    const c2 = tx("2026-04-20", 0, null);
    const other = tx("2026-04-20", 0, null, { company_id: "render" });
    expect(findEmptyImportCopies([real, c1, c2, other]).length).toBe(1);
  });
});

describe("lotes de importação", () => {
  const row = (id: string, at: string, v: number, status = "realizado", type = "saida") => ({
    id, created_at: at, type, status, amount_expected: v, amount_realized: status === "realizado" ? v : 0,
  });
  it("separa lotes por intervalo sem gravação e soma realizado e previsto à parte", () => {
    const batches = groupImportBatches([
      row("a", "2026-12-04T18:00:00.100Z", 100),
      row("b", "2026-12-04T18:00:03.000Z", 50, "previsto", "entrada"),
      row("c", "2026-12-04T21:31:00.000Z", 100),
      row("d", "2026-12-04T21:31:01.000Z", 20, "realizado", "entrada"),
    ]);
    expect(batches.length).toBe(2);
    expect(batches[0].ids).toEqual(["c", "d"]);
    expect(batches[0].realized).toBe(-80);
    expect(batches[1].open).toBe(50);
    expect(batches[1].realized).toBe(-100);
  });
});
