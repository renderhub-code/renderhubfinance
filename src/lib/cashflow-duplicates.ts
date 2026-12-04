/**
 * Cópias zeradas deixadas por uma importação antiga de CSV.
 *
 * O importador anterior às 17 colunas não lia "Valor Previsto"/"Valor Realizado" (gravava R$ 0,00)
 * nem "Observações", e lia datas dd/mm com dia até 12 como mm/dd. Reimportar o mesmo arquivo
 * deixou cada lançamento duas vezes: o certo e uma cópia zerada, às vezes com dia e mês trocados.
 *
 * Uma linha só é tratada como cópia quando:
 * - tem previsto e realizado zerados e não tem histórico; e
 * - existe outro lançamento da mesma empresa, conta e descrição, na mesma data ou com dia/mês
 *   trocados, que não seja ele próprio uma cópia.
 * Cada lançamento válido "cobre" no máximo uma cópia, então repetições legítimas ficam.
 */

export interface DupCandidate {
  id: string;
  company_id: string;
  account_id: string;
  description: string | null;
  notes: string | null;
  settled_date: string | null;
  entry_date: string;
  amount_expected: number | string | null;
  amount_realized: number | string | null;
}

const isZero = (v: number | string | null) => Number(v ?? 0) === 0;

function isEmptyCopy(t: DupCandidate) {
  return isZero(t.amount_expected) && isZero(t.amount_realized) && !(t.notes ?? "").trim();
}

/** "2026-12-08" → "2026-08-12" (só quando o dia também é um mês válido). */
export function swapDayMonth(iso: string): string | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const [, y, mo, d] = m;
  if (Number(d) < 1 || Number(d) > 12) return null;
  return `${y}-${d}-${mo}`;
}

const dateOf = (t: DupCandidate) => (t.settled_date ?? t.entry_date ?? "").slice(0, 10);
const keyOf = (t: DupCandidate, date: string) =>
  [t.company_id, t.account_id, (t.description ?? "").trim().toLowerCase(), date].join("|");

/** Devolve os ids das cópias zeradas que têm um lançamento original correspondente. */
export function findEmptyImportCopies(txs: DupCandidate[]): string[] {
  const originals = new Map<string, number>();
  for (const t of txs) {
    if (isEmptyCopy(t)) continue;
    const k = keyOf(t, dateOf(t));
    originals.set(k, (originals.get(k) ?? 0) + 1);
  }
  const take = (k: string) => {
    const n = originals.get(k) ?? 0;
    if (n <= 0) return false;
    originals.set(k, n - 1);
    return true;
  };
  const out: string[] = [];
  // Primeiro a data igual, depois a trocada, para não roubar o par de outra cópia.
  const copies = txs.filter(isEmptyCopy);
  const pending: DupCandidate[] = [];
  for (const t of copies) (take(keyOf(t, dateOf(t))) ? out.push(t.id) : pending.push(t));
  for (const t of pending) {
    const swapped = swapDayMonth(dateOf(t));
    if (swapped && take(keyOf(t, swapped))) out.push(t.id);
  }
  return out;
}

export interface BatchCandidate {
  id: string;
  created_at: string;
  type: string;
  status: string;
  amount_expected: number | string | null;
  amount_realized: number | string | null;
}

export interface ImportBatch {
  /** Horário do primeiro lançamento gravado no lote (ISO). */
  start: string;
  end: string;
  ids: string[];
  realized: number;
  open: number;
}

/**
 * Agrupa os lançamentos pela hora em que foram gravados: uma importação grava tudo em poucos
 * segundos, então um intervalo maior que `gapMs` sem gravações separa um lote do outro.
 * Valores com sinal (entrada +, saída −); realizado e previsto em aberto ficam separados.
 */
export function groupImportBatches(txs: BatchCandidate[], gapMs = 120_000): ImportBatch[] {
  const sorted = [...txs].filter((t) => t.created_at).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const out: ImportBatch[] = [];
  let cur: ImportBatch | null = null;
  let last = 0;
  for (const t of sorted) {
    const at = Date.parse(t.created_at);
    if (!cur || at - last > gapMs) {
      cur = { start: t.created_at, end: t.created_at, ids: [], realized: 0, open: 0 };
      out.push(cur);
    }
    last = at;
    cur.end = t.created_at;
    cur.ids.push(t.id);
    const sign = t.type === "entrada" ? 1 : -1;
    if (t.status === "realizado") cur.realized += sign * Number(t.amount_realized ?? 0);
    else if (t.status === "previsto" || t.status === "atrasado") cur.open += sign * Number(t.amount_expected ?? 0);
  }
  return out.reverse();
}
