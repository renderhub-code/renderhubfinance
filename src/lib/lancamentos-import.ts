import { parseBRLInput } from "./format";

export interface ImportAccount {
  id: string;
  code: string;
  name: string;
  type: "entrada" | "saida";
}

export interface ImportMapping {
  source_code: string;
  source_name: string | null;
  account_id: string | null;
}

export type ImportStatus = "previsto" | "realizado" | "cancelado" | "atrasado";

export interface ParsedTransaction {
  line: number;
  account_id: string;
  type: "entrada" | "saida";
  status: ImportStatus;
  entry_date: string;
  due_date: string;
  settled_date: string | null;
  /** Valor principal da linha: o realizado quando baixado, senão o previsto. */
  amount: number;
  amount_expected: number;
  amount_realized: number;
  business_unit_id: string | null;
  cost_center_id: string | null;
  document_number: string | null;
  notes: string | null;
  description: string | null;
  bank: string | null;
  bank_account: string | null;
  payment_method: string | null;
}

export interface ImportRefs {
  units?: { id: string; name: string }[];
  costCenters?: { id: string; code: string; name: string }[];
}

export interface RejectedRow {
  line: number;
  reason: string;
}

export function normKey(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[º°]/g, "o")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const FIELD_ALIASES: Record<string, string[]> = {
  docDate: ["data do documento", "data documento", "data doc", "data de emissao", "emissao"],
  docNumber: ["no do documento", "n do documento", "numero do documento", "n documento", "no documento", "documento"],
  payDate: ["data do pagamento", "data pagamento", "data de pagamento", "data pgto", "data de liquidacao", "data liquidacao"],
  dueDate: ["vencimento", "data de vencimento", "data do vencimento", "data vencimento"],
  amount: ["valor pago", "valor"],
  expected: ["valor previsto"],
  realized: ["valor realizado"],
  history: ["historico"],
  observations: ["observacoes", "observacao", "obs"],
  description: ["descricao"],
  category: ["categoria"],
  accountCode: ["codigo conta", "codigo da conta", "cod conta", "codigo"],
  account: ["conta financeira"],
  unit: ["unidade", "unidade de negocio"],
  costCenter: ["centro de custo", "centro de custos"],
  kind: ["tipo"],
  status: ["status", "situacao"],
  bank: ["banco"],
  bankAccount: ["conta bancaria", "conta"],
  paymentMethod: ["forma pagamento", "forma de pagamento"],
};

const STATUS_ALIASES: Record<ImportStatus, string[]> = {
  realizado: ["realizado", "pago", "recebido", "liquidado", "baixado", "quitado"],
  previsto: ["previsto", "aberto", "em aberto", "pendente", "a pagar", "a receber"],
  atrasado: ["atrasado", "vencido"],
  cancelado: ["cancelado"],
};

const KIND_ALIASES: Record<"entrada" | "saida", string[]> = {
  entrada: ["entrada", "receita", "credito", "recebimento"],
  saida: ["saida", "despesa", "debito", "pagamento"],
};

function fromAliases<T extends string>(table: Record<T, string[]>, raw: string): T | undefined {
  const k = normKey(raw);
  for (const key of Object.keys(table) as T[]) if (table[key].includes(k)) return key;
  return undefined;
}

export function mapHeader(header: unknown[]): Record<string, number> {
  const keys = header.map(normKey);
  const out: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    // A ordem dos apelidos define a preferência quando a planilha traz mais de uma coluna equivalente.
    for (const alias of aliases) {
      const i = keys.indexOf(alias);
      if (i >= 0) { out[field] = i; break; }
    }
  }
  return out;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function parseDate(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date && !isNaN(v.getTime())) {
    return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  }
  if (typeof v === "number" && isFinite(v)) {
    const d = new Date(Math.round((v - 25569) * 86400000));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const mo = Number(m[2]), d = Number(m[1]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return `${y}-${pad(mo)}-${pad(d)}`;
  }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return `${m[1]}-${pad(mo)}-${pad(d)}`;
  }
  return null;
}

export function parseAmount(v: unknown): number {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return isFinite(v) ? v : 0;
  const s = String(v).trim();
  // "1250.50" (sem vírgula, um ponto decimal) é tratado como decimal
  if (/^-?\d+\.\d{1,2}$/.test(s)) return Number(s);
  return parseBRLInput(s);
}

function text(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return s ? s : null;
}

export function buildAccountResolver(accounts: ImportAccount[], mappings: ImportMapping[]) {
  const byCode = new Map(accounts.map((a) => [a.code.trim(), a]));
  const byName = new Map(accounts.map((a) => [normKey(a.name), a]));
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const mapCode = new Map<string, ImportAccount>();
  const mapName = new Map<string, ImportAccount>();
  for (const m of mappings) {
    const acc = m.account_id ? byId.get(m.account_id) : undefined;
    if (!acc) continue;
    mapCode.set(m.source_code.trim(), acc);
    if (m.source_name) mapName.set(normKey(m.source_name), acc);
  }
  return (raw: string): ImportAccount | undefined => {
    const s = raw.trim();
    const codePart = s.split(/\s+-\s+|\s+/)[0];
    return (
      byCode.get(s) ?? byCode.get(codePart) ?? byName.get(normKey(s)) ??
      byName.get(normKey(s.replace(/^[\d.]+\s*-?\s*/, ""))) ??
      mapCode.get(s) ?? mapName.get(normKey(s))
    );
  };
}

function isHeader(h: Record<string, number>) {
  const hasDate = h["payDate"] !== undefined || h["dueDate"] !== undefined;
  const hasAccount = h["account"] !== undefined || h["accountCode"] !== undefined;
  return hasDate && hasAccount;
}

export function parseRows(
  rows: unknown[][],
  accounts: ImportAccount[],
  mappings: ImportMapping[],
  refs: ImportRefs = {},
): { ok: ParsedTransaction[]; rejected: RejectedRow[]; warnings: string[]; headerError?: string } {
  const headerIdx = rows.findIndex((r) => isHeader(mapHeader(r)));
  if (headerIdx < 0) {
    return {
      ok: [], rejected: [], warnings: [],
      headerError: "Cabeçalho não encontrado: a planilha precisa ter as colunas 'Data Pagamento' ou 'Vencimento' e 'Código Conta' ou 'Conta Financeira'.",
    };
  }
  const h = mapHeader(rows[headerIdx] ?? []);
  const resolve = buildAccountResolver(accounts, mappings);
  const ok: ParsedTransaction[] = [];
  const rejected: RejectedRow[] = [];
  const get = (r: unknown[], f: string) => {
    const i = h[f];
    return i === undefined ? undefined : r[i];
  };
  const filled = (v: unknown) => String(v ?? "").trim() !== "";

  const unitByName = new Map((refs.units ?? []).map((u) => [normKey(u.name), u.id]));
  const ccByKey = new Map<string, string>();
  for (const c of refs.costCenters ?? []) {
    ccByKey.set(normKey(c.name), c.id);
    ccByKey.set(normKey(c.code), c.id);
  }
  const accountsByName = new Map<string, ImportAccount[]>();
  for (const a of accounts) {
    const k = normKey(a.name);
    accountsByName.set(k, [...(accountsByName.get(k) ?? []), a]);
  }
  const byName = (name: string, code: string | null) => {
    const same = accountsByName.get(normKey(name)) ?? [];
    return same.find((a) => a.code.trim() === code) ?? same[0];
  };
  const missingUnits = new Map<string, number>();
  const missingCcs = new Map<string, number>();
  // Com a coluna Tipo, o valor já vem no sentido do lançamento (despesa positiva);
  // sem ela, vale o formato antigo, em que a despesa vem negativa.
  const signedByKind = h["kind"] !== undefined;

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    if (r.every((c) => !filled(c))) continue;
    const line = i + 1;

    const payRaw = get(r, "payDate");
    const payDate = parseDate(payRaw);
    if (filled(payRaw) && !payDate) { rejected.push({ line, reason: "Data do Pagamento inválida" }); continue; }
    const dueRaw = get(r, "dueDate");
    const dueDate = parseDate(dueRaw);
    if (filled(dueRaw) && !dueDate) { rejected.push({ line, reason: "Vencimento inválido" }); continue; }

    const statusRaw = text(get(r, "status"));
    let status: ImportStatus;
    if (statusRaw) {
      const parsed = fromAliases(STATUS_ALIASES, statusRaw);
      if (!parsed) { rejected.push({ line, reason: `Status "${statusRaw}" não reconhecido` }); continue; }
      status = parsed;
    } else {
      status = payDate || !dueDate ? "realizado" : "previsto";
    }
    const settled = status === "realizado";
    if (settled && !payDate) { rejected.push({ line, reason: "Data do Pagamento vazia" }); continue; }
    const due = dueDate ?? payDate;
    if (!due) { rejected.push({ line, reason: "Vencimento vazio" }); continue; }

    const codeRaw = text(get(r, "accountCode"));
    const accRaw = text(get(r, "account"));
    if (!codeRaw && !accRaw) { rejected.push({ line, reason: "Conta Financeira vazia" }); continue; }
    // O nome da conta manda: o código do arquivo pode ser de outro plano e apontar para outra conta daqui.
    const acc = accRaw ? byName(accRaw, codeRaw) ?? resolve(accRaw) : resolve(codeRaw ?? "");
    if (!acc) {
      rejected.push({ line, reason: `Conta "${[codeRaw, accRaw].filter(Boolean).join(" - ")}" não encontrada no plano de contas` });
      continue;
    }

    const kindRaw = text(get(r, "kind"));
    const kind = kindRaw ? fromAliases(KIND_ALIASES, kindRaw) : undefined;
    if (kindRaw && !kind) { rejected.push({ line, reason: `Tipo "${kindRaw}" não reconhecido` }); continue; }

    // O lançamento segue o tipo da conta; o sinal guarda o sentido contrário (estorno ou dedução).
    let sign = 1;
    if (signedByKind) { if (kind && kind !== acc.type) sign = -1; }
    else if (acc.type === "saida") sign = -1;
    const value = (f: string) => (filled(get(r, f)) ? sign * parseAmount(get(r, f)) || 0 : undefined);
    const single = value("amount");
    const realizedIn = value("realized") ?? single;
    const expected = value("expected") ?? realizedIn ?? 0;
    const realized = settled ? realizedIn ?? expected : 0;

    const unitRaw = text(get(r, "unit"));
    const unitId = unitRaw ? unitByName.get(normKey(unitRaw)) ?? null : null;
    if (unitRaw && !unitId) missingUnits.set(unitRaw, (missingUnits.get(unitRaw) ?? 0) + 1);
    const ccRaw = text(get(r, "costCenter"));
    const ccId = ccRaw ? ccByKey.get(normKey(ccRaw)) ?? null : null;
    if (ccRaw && !ccId) missingCcs.set(ccRaw, (missingCcs.get(ccRaw) ?? 0) + 1);

    ok.push({
      line,
      account_id: acc.id,
      type: acc.type,
      status,
      entry_date: parseDate(get(r, "docDate")) ?? payDate ?? due,
      due_date: due,
      settled_date: settled ? payDate : null,
      amount: settled ? realized : expected,
      amount_expected: expected,
      amount_realized: realized,
      business_unit_id: unitId,
      cost_center_id: ccId,
      document_number: text(get(r, "docNumber")),
      notes: text(get(r, "history")) ?? text(get(r, "observations")),
      description: text(get(r, "description")),
      bank: text(get(r, "bank")),
      bank_account: text(get(r, "bankAccount")),
      payment_method: text(get(r, "paymentMethod")),
    });
  }

  const warnings: string[] = [];
  for (const [name, n] of missingUnits) warnings.push(`Unidade "${name}" não cadastrada: ${n} linha(s) entram sem unidade.`);
  for (const [name, n] of missingCcs) warnings.push(`Centro de custo "${name}" não cadastrado: ${n} linha(s) entram sem centro de custo.`);
  return { ok, rejected, warnings };
}
