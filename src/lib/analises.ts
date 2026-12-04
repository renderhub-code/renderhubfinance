export interface AnaliseInput { code: string; name: string; group: string; income: boolean; realized: number[] }
export interface Discrepancy { code: string; name: string; group: string; income: boolean; value: number; avg: number; pct: number; diff: number }

/** Compare with other nonzero months, excluding the selected month, as in the source financial app. */
export function findDiscrepancies(rows: AnaliseInput[], month: number, threshold = 0.2) {
  const increases: Discrepancy[] = [];
  const decreases: Discrepancy[] = [];
  const noHistory: Discrepancy[] = [];
  let analyzed = 0;
  for (const row of rows) {
    const value = Math.abs(row.realized[month] ?? 0);
    const others = row.realized.filter((v, i) => i !== month && v !== 0).map(Math.abs);
    if (!others.length) {
      if (value) noHistory.push({ ...row, value, avg: 0, pct: 0, diff: value });
      continue;
    }
    analyzed++;
    const avg = others.reduce((a, b) => a + b, 0) / others.length;
    const pct = (value - avg) / avg;
    const item = { code: row.code, name: row.name, group: row.group, income: row.income, value, avg, pct, diff: value - avg };
    if (pct > threshold + 1e-9) increases.push(item);
    else if (pct < -threshold - 1e-9) decreases.push(item);
  }
  increases.sort((a, b) => b.pct - a.pct);
  decreases.sort((a, b) => a.pct - b.pct);
  return { analyzed, increases, decreases, noHistory };
}