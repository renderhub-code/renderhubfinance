// Rotina diária do Bling, chamada pelo pg_cron a cada 5 minutos de madrugada.
// Cada chamada faz um passo curto, para caber no tempo de uma requisição:
//   1) renova o token de cada conta Bling conectada (mantém a conexão viva);
//   2) uma vez por dia, importa as contas a pagar/receber da Use Noronha para Lançamentos;
//   3) depois, avança uma página da sincronização do caixa (Dashboard e Fluxo de Caixa).
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { companyIdOf, getAccessToken, importBlingYear } from "./bling.server";
import { beginCashSync, cashSyncPage } from "./bling-cash.server";

// Tabelas novas (bling_rotinas, os_segredos) ainda fora de types.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as unknown as SupabaseClient<any>;

/** Tentativas com erro por etapa e por dia antes de desistir até o dia seguinte. */
const MAX_FALHAS = 3;

/** Dia de hoje em Brasília (AAAA-MM-DD). */
export function diaEmBrasilia(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

/** Confere o segredo enviado pelo agendador: o da variável de ambiente ou o guardado no banco. */
export async function segredoValido(token: string | null): Promise<boolean> {
  if (!token || token.length < 32) return false;
  const env = process.env.BLING_CRON_SECRET;
  if (env && token === env) return true;
  const { data } = await db
    .from("os_segredos")
    .select("valor")
    .eq("nome", "bling_cron")
    .maybeSingle();
  return !!data?.valor && data.valor === token;
}

async function registrar(
  companyId: string,
  tipo: "lancamentos" | "caixa" | "token",
  dia: string,
  ok: boolean,
  detalhe: unknown,
) {
  const texto = typeof detalhe === "string" ? detalhe : JSON.stringify(detalhe);
  await db
    .from("bling_rotinas")
    .insert({ company_id: companyId, tipo, dia, ok, detalhe: texto.slice(0, 2000) });
}

async function contar(companyId: string, tipo: string, dia: string, ok: boolean) {
  const { count } = await db
    .from("bling_rotinas")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .eq("tipo", tipo)
    .eq("dia", dia)
    .eq("ok", ok);
  return count ?? 0;
}

export async function passoDiario() {
  const dia = diaEmBrasilia();
  const ano = Number(dia.slice(0, 4));
  const tokens: Record<string, string> = {};

  // 1) Tokens: o access token do Bling dura horas; renovar todo dia mantém o refresh token válido.
  const { data: conns } = await supabaseAdmin
    .from("bling_tokens")
    .select("company_id, connected_by");
  for (const c of conns ?? []) {
    if (!c.company_id) continue;
    try {
      await getAccessToken(c.company_id);
      tokens[c.company_id] = "ok";
    } catch (err) {
      tokens[c.company_id] = String(err);
      if ((await contar(c.company_id, "token", dia, false)) < MAX_FALHAS)
        await registrar(c.company_id, "token", dia, false, String(err));
    }
  }

  // 2) e 3) Use Noronha: lançamentos e caixa.
  const noronha = await companyIdOf("use-noronha");
  const conn = (conns ?? []).find((c) => c.company_id === noronha);
  if (!conn || tokens[noronha] !== "ok")
    return { dia, tokens, etapa: "sem conexão da Use Noronha" };
  const userId = conn.connected_by ?? null;

  if ((await contar(noronha, "lancamentos", dia, true)) === 0) {
    if ((await contar(noronha, "lancamentos", dia, false)) >= MAX_FALHAS)
      return { dia, tokens, etapa: "lançamentos com erro hoje" };
    try {
      const r = await importBlingYear(ano, userId);
      await registrar(noronha, "lancamentos", dia, true, r);
      return { dia, tokens, etapa: "lançamentos", ...r };
    } catch (err) {
      await registrar(noronha, "lancamentos", dia, false, String(err));
      throw err;
    }
  }

  if ((await contar(noronha, "caixa", dia, true)) > 0) return { dia, tokens, etapa: "tudo em dia" };
  if ((await contar(noronha, "caixa", dia, false)) >= MAX_FALHAS)
    return { dia, tokens, etapa: "caixa com erro hoje" };

  const { data: running } = await supabaseAdmin
    .from("cashflow_syncs")
    .select("id, next_page")
    .eq("company_id", noronha)
    .eq("year", ano)
    .eq("status", "running")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const sync = running ?? { ...(await beginCashSync(ano, userId)), next_page: 1 };
  try {
    const r = await cashSyncPage(sync.id, sync.next_page);
    if (r.done) await registrar(noronha, "caixa", dia, true, { syncId: sync.id });
    return { dia, tokens, etapa: "caixa", pagina: sync.next_page, ...r };
  } catch (err) {
    // A sincronização é refeita do começo na próxima chamada; o último caixa completo continua valendo.
    await supabaseAdmin
      .from("cashflow_syncs")
      .update({ status: "failed", error: String(err).slice(0, 500) })
      .eq("id", sync.id);
    await registrar(noronha, "caixa", dia, false, String(err));
    throw err;
  }
}
