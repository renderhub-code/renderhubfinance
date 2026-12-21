import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { buildCashFlow, withOpeningBalance } from "./cashflow-blocks";
import type { CashEntry } from "./cashflow-queries";
import type { CashKind } from "./cashflow-rules";
import { buildCashEntries, buildCashSummary, type CashEntryTx } from "./cashflow-summary";
import { mesesBling, mesesPadrao, type CaixaMes } from "./app-caixa";

type Db = SupabaseClient<Database>;

export interface CaixaDoApp {
  meses: CaixaMes[];
  /** Há saldo de 01/01 informado; sem ele o saldo é só a variação acumulada do ano. */
  saldoInicialInformado: boolean;
  /** Data da última sincronização concluída do caixa (só Bling). */
  atualizadoEm: string | null;
}

/** Lê todas as páginas (a API devolve no máximo 1.000 linhas por vez). */
async function todas<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await pagina(de, de + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) break;
  }
  return rows;
}

async function saldoInicial(db: Db, companyId: string, year: number): Promise<number | null> {
  const { data, error } = await db.from("cashflow_opening_balances").select("amount").eq("company_id", companyId).eq("year", year);
  if (error) throw error;
  return data?.length ? data.reduce((s, o) => s + Number(o.amount), 0) : null;
}

/** Empresas do fluxo padrão: mesmos lançamentos e blocos do Cockpit. */
export async function caixaPadrao(db: Db, companyId: string, year: number): Promise<CaixaDoApp> {
  const [txs, accounts, groups, subgroups, initial] = await Promise.all([
    todas((de, ate) => db.from("transactions")
      .select("id,entry_date,type,status,amount_expected,amount_realized,account_id,external_source")
      .eq("company_id", companyId).gte("entry_date", `${year}-01-01`).lte("entry_date", `${year}-12-31`)
      .order("id").range(de, ate)),
    todas((de, ate) => db.from("accounts").select("id,code,name,active,subgroup_id").eq("company_id", companyId).order("id").range(de, ate)),
    todas((de, ate) => db.from("account_groups").select("id,code,name").eq("company_id", companyId).order("id").range(de, ate)),
    todas((de, ate) => db.from("account_subgroups").select("id,group_id").eq("company_id", companyId).order("id").range(de, ate)),
    saldoInicial(db, companyId, year),
  ]);
  // Títulos importados do Bling são valor de face, não caixa.
  const cf = buildCashFlow(txs.filter((t) => !t.external_source?.startsWith("bling:")), accounts, groups, subgroups);
  const { closing } = withOpeningBalance(cf.variation, initial ?? 0);
  return { meses: mesesPadrao(cf.blocks, cf.variation, closing), saldoInicialInformado: initial !== null, atualizadoEm: null };
}

/** Empresa com caixa do Bling: último snapshot concluído do ano + previsões + lançamentos manuais. */
export async function caixaBling(db: Db, companyId: string, year: number): Promise<CaixaDoApp> {
  const { data: syncs, error } = await db.from("cashflow_syncs").select("id,completed_at,forecasts")
    .eq("company_id", companyId).eq("year", year).eq("status", "complete").order("completed_at", { ascending: false }).limit(1);
  if (error) throw error;
  const sync = syncs?.[0];
  const [movs, txs, accounts, initial] = await Promise.all([
    sync
      ? todas((de, ate) => db.from("cashflow_movements")
          .select("id,account_id,movement_date,amount,type,kind,description,category_name")
          .eq("sync_id", sync.id).order("id").range(de, ate))
      : Promise.resolve([]),
    todas((de, ate) => db.from("transactions")
      .select("id,status,external_source,settled_date,due_date,account_id,amount_realized,amount_expected,type")
      .eq("company_id", companyId).order("id").range(de, ate)),
    todas((de, ate) => db.from("accounts").select("id,code").eq("company_id", companyId).order("id").range(de, ate)),
    saldoInicial(db, companyId, year),
  ]);
  const movements: CashEntry[] = movs.map((m) => ({
    account_id: m.account_id, date: m.movement_date, amount: Number(m.amount), type: m.type as CashEntry["type"],
    kind: m.kind as CashKind, description: m.description ?? undefined, category_name: m.category_name ?? undefined,
  }));
  const forecasts = (sync?.forecasts ?? []) as unknown as CashEntry[];
  const entries = buildCashEntries({ movements, forecasts }, txs as CashEntryTx[], accounts, year, null);
  const summary = buildCashSummary(entries, initial ?? 0, year);
  return { meses: mesesBling(summary), saldoInicialInformado: initial !== null, atualizadoEm: sync?.completed_at ?? null };
}
