// Integração bancária via Malvo (Open Finance). Só roda no servidor.
// Duas camadas: sincronização (copia os dados brutos) e fechamento (decide o que vira lançamento).
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import {
  fechar, resumir, semAcento,
  type BancoConta, type BancoRegra, type BancoTx, type Acao, type ResumoFechamento,
} from "./banco-fechamento";

const BASE = "https://api.malvo.io";
const CONTA_A_CLASSIFICAR = "A classificar (banco)";
const ORIGEM = "banco";

export class MalvoError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

type Chaves = { clientId: string; clientSecret: string };

/** Chaves cadastradas pelo administrador na tela; sem elas, vale o que estiver nos segredos do servidor. */
async function chavesMalvo(): Promise<(Chaves & { origem: "sistema" | "servidor"; atualizadoEm: string | null }) | null> {
  const { data, error } = await supabaseAdmin.from("bank_credentials")
    .select("client_id,client_secret,updated_at").eq("provider", "malvo").maybeSingle();
  if (error) throw new Error("Não foi possível ler as chaves do Malvo.");
  if (data) return { clientId: data.client_id, clientSecret: data.client_secret, origem: "sistema", atualizadoEm: data.updated_at };
  const clientId = process.env["MALVO_CLIENT_ID"];
  const clientSecret = process.env["MALVO_CLIENT_SECRET"];
  return clientId && clientSecret ? { clientId, clientSecret, origem: "servidor", atualizadoEm: null } : null;
}

export async function malvoConfigurado(): Promise<boolean> {
  return (await chavesMalvo()) !== null;
}

/** Situação das chaves para a tela do administrador. Nunca devolve o Client Secret. */
export async function situacaoChaves() {
  const c = await chavesMalvo();
  if (!c) return { configurado: false as const };
  return { configurado: true as const, origem: c.origem, clientIdFinal: c.clientId.slice(-4), atualizadoEm: c.atualizadoEm };
}

async function autenticar(c: Chaves): Promise<string> {
  const res = await fetch(`${BASE}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId: c.clientId, clientSecret: c.clientSecret }),
  });
  if (res.status === 400 || res.status === 401) throw new MalvoError("O Malvo recusou as chaves. Confira o Client ID e o Client Secret.", res.status);
  if (!res.ok) throw new MalvoError(`O Malvo não respondeu agora (${res.status}). Tente de novo em alguns minutos.`, res.status);
  const json = (await res.json()) as { apiKey?: string };
  if (!json.apiKey) throw new MalvoError("O Malvo não devolveu a chave de acesso.", 502);
  return json.apiKey;
}

// A apiKey vale 2 h; guardamos por 110 min.
let chave: { valor: string; ate: number } | null = null;

/** Confere as chaves no Malvo e só então grava. Chaves recusadas não substituem as atuais. */
export async function salvarChaves(c: Chaves, userId: string) {
  const valor = await autenticar(c);
  const { error } = await supabaseAdmin.from("bank_credentials").upsert({
    provider: "malvo", client_id: c.clientId, client_secret: c.clientSecret, updated_by: userId, updated_at: new Date().toISOString(),
  });
  if (error) throw new Error("Não foi possível gravar as chaves.");
  chave = { valor, ate: Date.now() + 110 * 60_000 };
}

export async function removerChaves() {
  const { error } = await supabaseAdmin.from("bank_credentials").delete().eq("provider", "malvo");
  if (error) throw new Error("Não foi possível remover as chaves.");
  chave = null;
}

async function apiKey(renovar = false): Promise<string> {
  if (!renovar && chave && chave.ate > Date.now()) return chave.valor;
  const c = await chavesMalvo();
  if (!c) throw new MalvoError("As chaves do Malvo ainda não foram cadastradas.", 500);
  chave = { valor: await autenticar(c), ate: Date.now() + 110 * 60_000 };
  return chave.valor;
}

async function malvo<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const chamar = async (renovar: boolean) =>
    fetch(`${BASE}${path}`, {
      method: init.method ?? "GET",
      headers: { "X-API-KEY": await apiKey(renovar), "Content-Type": "application/json" },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  let res = await chamar(false);
  // Chave vencida: renova uma vez e repete.
  if (res.status === 401 || res.status === 403) res = await chamar(true);
  if (!res.ok) {
    const texto = await res.text().catch(() => "");
    console.error("[Malvo]", init.method ?? "GET", path.split("?")[0], res.status, texto.slice(0, 300));
    throw new MalvoError(`O Malvo respondeu com erro (${res.status}).`, res.status);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

interface MalvoItem {
  id: string;
  status?: string;
  executionStatus?: string;
  lastUpdatedAt?: string | null;
  consentExpiresAt?: string | null;
  clientUserId?: string | null;
  connector?: { id?: number | string; name?: string } | null;
  error?: { message?: string } | null;
}
interface MalvoAccount {
  id: string;
  type: string;
  subtype?: string;
  name?: string;
  number?: string;
  balance?: number | null;
  creditData?: { creditLimit?: number | null; availableCreditLimit?: number | null; balanceCloseDate?: string | null } | null;
}
interface MalvoTransaction {
  id: string;
  description?: string;
  amount: number;
  amountInAccountCurrency?: number | null;
  date: string;
  type?: string;
  status?: string;
  category?: string | null;
  creditCardMetadata?: { billId?: string | null } | null;
}

/** Token temporário (30 min) para abrir o widget no navegador. */
export async function tokenDoWidget(companyId: string): Promise<string> {
  const json = await malvo<{ accessToken?: string }>("/connect_token", {
    method: "POST",
    body: { options: { clientUserId: companyId, avoidDuplicates: true, products: ["ACCOUNTS", "TRANSACTIONS", "CREDIT_CARDS"] } },
  });
  if (!json.accessToken) throw new MalvoError("O Malvo não devolveu o token do widget.", 502);
  return json.accessToken;
}

const dia = (d: Date) => d.toISOString().slice(0, 10);
const mensagem = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Conexao = { id: string; company_id: string; item_id: string; last_sync_at: string | null };

/** Grava a conexão devolvida pelo widget, liga a atualização automática e faz a primeira cópia. */
export async function registrarConexao(companyId: string, itemId: string, userId: string) {
  const item = await malvo<MalvoItem>(`/items/${encodeURIComponent(itemId)}`);
  // A conexão precisa ter sido criada com o token desta empresa.
  if (item.clientUserId !== companyId) throw new Error("Esta conexão bancária não pertence a esta empresa.");
  const { data: outra } = await supabaseAdmin.from("bank_connections").select("id,company_id").eq("item_id", item.id).maybeSingle();
  if (outra && outra.company_id !== companyId) throw new Error("Esta conexão bancária já está ligada a outra empresa.");

  let conexaoId = outra?.id;
  if (!conexaoId) {
    const { data, error } = await supabaseAdmin.from("bank_connections")
      .insert({ company_id: companyId, item_id: item.id, created_by: userId }).select("id").single();
    if (error) throw new Error(error.message);
    conexaoId = data.id;
  }
  try {
    await malvo(`/items/${encodeURIComponent(item.id)}/auto-sync`, { method: "PATCH", body: { autoSyncEnabled: true, autoSyncFrequency: 3 } });
  } catch (e) {
    console.error("[Banco] não ligou a atualização automática", mensagem(e));
  }
  await sincronizarConexao({ id: conexaoId, company_id: companyId, item_id: item.id, last_sync_at: null });
  return fecharEmpresa(companyId);
}

/** Pede ao Malvo que busque dados novos no banco. Uma recusa não interrompe o processo. */
export async function pedirDadosNovos(itemId: string): Promise<boolean> {
  try {
    await malvo(`/items/${encodeURIComponent(itemId)}/refresh`, { method: "POST" });
    return true;
  } catch (e) {
    console.error("[Banco] refresh recusado", mensagem(e));
    return false;
  }
}

/** Copia do Malvo a situação da conexão, as contas e as transações. Repetir não duplica. */
export async function sincronizarConexao(conn: Conexao) {
  try {
    const item = await malvo<MalvoItem>(`/items/${encodeURIComponent(conn.item_id)}`);
    await supabaseAdmin.from("bank_connections").update({
      status: item.status ?? null,
      execution_status: item.executionStatus ?? null,
      last_updated_at: item.lastUpdatedAt ?? null,
      consent_expires_at: item.consentExpiresAt ?? null,
      connector_id: item.connector?.id != null ? String(item.connector.id) : null,
      connector_name: item.connector?.name ?? null,
      last_error: item.error?.message ?? null,
      raw: item as unknown as Json,
    }).eq("id", conn.id);

    // 365 dias na primeira vez; depois 30, que cobrem compras do cartão passando de pendente a confirmada.
    const desde = dia(new Date(Date.now() - (conn.last_sync_at ? 30 : 365) * 86_400_000));

    const contas: MalvoAccount[] = [];
    for (let page = 1; page <= 50; page++) {
      const r = await malvo<{ results?: MalvoAccount[]; totalPages?: number }>(`/accounts?itemId=${encodeURIComponent(conn.item_id)}&page=${page}`);
      contas.push(...(r.results ?? []));
      if (page >= (r.totalPages ?? 1)) break;
    }
    if (contas.length) {
      // lancar_desde fica de fora: nasce com a data de hoje e só a pessoa altera.
      const { error } = await supabaseAdmin.from("bank_accounts").upsert(contas.map((a) => ({
        id: a.id, connection_id: conn.id, company_id: conn.company_id,
        type: a.type === "CREDIT" ? "CREDIT" : "BANK", subtype: a.subtype ?? null,
        name: a.name ?? null, number: a.number ?? null, balance: a.balance ?? null,
        credit_limit: a.creditData?.creditLimit ?? null,
        available_credit_limit: a.creditData?.availableCreditLimit ?? null,
        raw: a as unknown as Json, updated_at: new Date().toISOString(),
      })), { onConflict: "id" });
      if (error) throw new Error(error.message);
    }

    for (const conta of contas) {
      const base = `/v2/transactions?accountId=${encodeURIComponent(conta.id)}&dateFrom=${desde}`;
      let path = base;
      for (let i = 0; i < 200; i++) {
        const r = await malvo<{ results?: MalvoTransaction[]; next?: string | null }>(path);
        const linhas = (r.results ?? []).map((t) => ({
          id: t.id, account_id: conta.id, company_id: conn.company_id,
          data: String(t.date).slice(0, 10), descricao: t.description ?? "",
          valor: t.amountInAccountCurrency ?? t.amount, tipo: t.type ?? null, status: t.status ?? null,
          categoria_banco: t.category ?? null, bill_id: t.creditCardMetadata?.billId ?? null,
          raw: t as unknown as Json,
        }));
        for (let k = 0; k < linhas.length; k += 500) {
          const { error } = await supabaseAdmin.from("bank_transactions").upsert(linhas.slice(k, k + 500), { onConflict: "id" });
          if (error) throw new Error(error.message);
        }
        const after = r.next ? new URLSearchParams(r.next.replace(/^\?/, "")).get("after") : null;
        if (!after) break;
        path = `${base}&after=${encodeURIComponent(after)}`;
      }
    }
    await supabaseAdmin.from("bank_connections").update({ last_sync_at: new Date().toISOString() }).eq("id", conn.id);
  } catch (e) {
    await supabaseAdmin.from("bank_connections").update({ last_error: mensagem(e) }).eq("id", conn.id);
    throw e;
  }
}

/** Conta de saída "A classificar" da empresa; cria na primeira vez. */
async function contaAClassificar(companyId: string): Promise<string | null> {
  const { data: existente } = await supabaseAdmin.from("accounts").select("id")
    .eq("company_id", companyId).eq("name", CONTA_A_CLASSIFICAR).limit(1).maybeSingle();
  if (existente) return existente.id;
  const { data: grupo } = await supabaseAdmin.from("account_groups").select("id").eq("company_id", companyId).eq("code", "4").maybeSingle();
  if (!grupo) return null;
  const { data: sub } = await supabaseAdmin.from("account_subgroups").select("id").eq("group_id", grupo.id).order("sort_order").limit(1).maybeSingle();
  if (!sub) return null;
  const { data, error } = await supabaseAdmin.from("accounts")
    .insert({ company_id: companyId, subgroup_id: sub.id, code: "4.999", name: CONTA_A_CLASSIFICAR, type: "saida", sort_order: 999, active: true })
    .select("id").single();
  if (error) { console.error("[Banco] conta A classificar", error.message); return null; }
  return data.id;
}

async function tudo<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const linhas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await pagina(de, de + 999);
    if (error) throw new Error(error.message);
    linhas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return linhas;
}

/** Fechamento de uma empresa. Não chama o Malvo: usa só o que já foi copiado. */
export async function fecharEmpresa(companyId: string): Promise<ResumoFechamento> {
  const { data: contasDb, error: eContas } = await supabaseAdmin.from("bank_accounts")
    .select("id,type,lancar_desde,name,raw,connection_id").eq("company_id", companyId);
  if (eContas) throw new Error(eContas.message);
  const vazio: ResumoFechamento = { transacoes: 0, lancadas: 0, ignoradas: 0, aClassificar: 0 };
  if (!contasDb?.length) return vazio;

  const contas: BancoConta[] = contasDb.map((c) => {
    const fechamento = (c.raw as { creditData?: { balanceCloseDate?: string | null } } | null)?.creditData?.balanceCloseDate;
    return {
      id: c.id, type: c.type === "CREDIT" ? "CREDIT" : "BANK", lancarDesde: c.lancar_desde,
      diaFechamento: fechamento ? Number(String(fechamento).slice(8, 10)) || null : null,
    };
  });
  const desde = contas.map((c) => c.lancarDesde).sort()[0]!;
  const janela = dia(new Date(Date.parse(desde) - 45 * 86_400_000));

  const [txDb, regrasDb, mapeamentos, contasPlano, lancs, vinculados, aClassificar, conexoes] = await Promise.all([
    tudo((de, ate) => supabaseAdmin.from("bank_transactions")
      .select("id,account_id,data,descricao,valor,status,categoria_banco,lancamento_acao,lancamento_motivo,pendente,rule_id")
      .eq("company_id", companyId).order("id").range(de, ate)),
    supabaseAdmin.from("bank_rules").select("id,padrao,direcao,acao,account_id,bank_transaction_id,limite_mensal").eq("company_id", companyId),
    supabaseAdmin.from("account_mappings").select("source_code,source_name,account_id").eq("company_id", companyId).not("account_id", "is", null),
    supabaseAdmin.from("accounts").select("id").eq("company_id", companyId).eq("active", true),
    tudo((de, ate) => supabaseAdmin.from("transactions")
      .select("id,account_id,type,status,amount_expected,amount_realized,entry_date,settled_date")
      .eq("company_id", companyId).is("bank_transaction_id", null).gte("entry_date", janela).order("id").range(de, ate)),
    tudo((de, ate) => supabaseAdmin.from("transactions")
      .select("id,account_id,type,status,amount_realized,entry_date,settled_date,description,external_source,bank_transaction_id,bank_manual_edit")
      .eq("company_id", companyId).not("bank_transaction_id", "is", null).order("id").range(de, ate)),
    contaAClassificar(companyId),
    supabaseAdmin.from("bank_connections").select("id,connector_name").eq("company_id", companyId),
  ]);
  if (regrasDb.error) throw new Error(regrasDb.error.message);

  const ativas = new Set((contasPlano.data ?? []).map((a) => a.id));
  const categoriaParaConta = new Map<string, string>();
  for (const m of mapeamentos.data ?? []) {
    if (!m.account_id || !ativas.has(m.account_id)) continue;
    if (m.source_name) categoriaParaConta.set(semAcento(m.source_name), m.account_id);
    categoriaParaConta.set(semAcento(m.source_code), m.account_id);
  }
  const regras: BancoRegra[] = (regrasDb.data ?? []).map((r) => ({
    id: r.id, padrao: r.padrao, direcao: r.direcao as BancoRegra["direcao"], acao: r.acao as Acao,
    accountId: r.account_id && ativas.has(r.account_id) ? r.account_id : null,
    bankTransactionId: r.bank_transaction_id, limiteMensal: r.limite_mensal != null ? Number(r.limite_mensal) : null,
  }));
  const txs: BancoTx[] = txDb.map((t) => ({
    id: t.id, accountId: t.account_id, data: t.data, descricao: t.descricao ?? "", valor: Number(t.valor),
    status: t.status, categoria: t.categoria_banco,
  }));

  const decisoes = fechar(txs, {
    contas, regras, categoriaParaConta, contaAClassificar: aClassificar,
    manuais: lancs.filter((l) => l.status === "realizado").map((l) => ({
      id: l.id, accountId: l.account_id, tipo: l.type, valor: Number(l.amount_realized), data: l.settled_date ?? l.entry_date,
    })),
    previstos: lancs.filter((l) => l.status === "previsto" || l.status === "atrasado").map((l) => ({
      id: l.id, accountId: l.account_id, tipo: l.type, valor: Number(l.amount_expected), data: l.entry_date,
    })),
  });

  // Grava só o que mudou; lançamento editado por uma pessoa nunca é sobrescrito.
  const txPorId = new Map(txs.map((t) => [t.id, t]));
  const contaDb = new Map(contasDb.map((c) => [c.id, c]));
  const banco = new Map((conexoes.data ?? []).map((c) => [c.id, c.connector_name]));
  const existente = new Map(vinculados.map((v) => [v.bank_transaction_id!, v]));
  const novos: Array<Record<string, unknown>> = [];
  for (const d of decisoes) {
    const ex = existente.get(d.txId);
    if (ex?.bank_manual_edit) continue;
    const tx = txPorId.get(d.txId)!;
    const l = d.lancamento;
    if (!l) {
      if (!ex) continue;
      if (ex.external_source === ORIGEM) await supabaseAdmin.from("transactions").delete().eq("id", ex.id);
      // Previsto que tinha sido confirmado volta a ser previsto.
      else await supabaseAdmin.from("transactions").update({ status: "previsto", amount_realized: 0, settled_date: null, bank_transaction_id: null, bank_part: null }).eq("id", ex.id);
      continue;
    }
    if (!ex) {
      if (l.previstoId) {
        await supabaseAdmin.from("transactions").update({ status: "realizado", amount_realized: l.valor, settled_date: tx.data, bank_transaction_id: tx.id, bank_part: 0 }).eq("id", l.previstoId);
        continue;
      }
      const c = contaDb.get(tx.accountId);
      novos.push({
        company_id: companyId, account_id: l.accountId, type: l.tipo, status: "realizado",
        entry_date: l.data, due_date: l.data, settled_date: tx.data,
        amount_expected: l.valor, amount_realized: l.valor, description: tx.descricao,
        payment_method: c?.type === "CREDIT" ? "Cartão de crédito" : null,
        bank: c ? (banco.get(c.connection_id) ?? null) : null, bank_account: c?.name ?? null,
        external_source: ORIGEM, external_id: tx.id, bank_transaction_id: tx.id, bank_part: 0,
      });
      continue;
    }
    if (ex.external_source !== ORIGEM) {
      if (ex.status !== "realizado" || Number(ex.amount_realized) !== l.valor) {
        await supabaseAdmin.from("transactions").update({ status: "realizado", amount_realized: l.valor, settled_date: tx.data }).eq("id", ex.id);
      }
      continue;
    }
    if (ex.account_id !== l.accountId || ex.type !== l.tipo || ex.entry_date !== l.data || Number(ex.amount_realized) !== l.valor || ex.description !== tx.descricao) {
      await supabaseAdmin.from("transactions").update({
        account_id: l.accountId, type: l.tipo, entry_date: l.data, due_date: l.data, settled_date: tx.data,
        amount_expected: l.valor, amount_realized: l.valor, description: tx.descricao,
      }).eq("id", ex.id);
    }
  }
  for (let k = 0; k < novos.length; k += 500) {
    const { error } = await supabaseAdmin.from("transactions").insert(novos.slice(k, k + 500) as never);
    if (error) throw new Error(error.message);
  }

  const antes = new Map(txDb.map((t) => [t.id, t]));
  const mudou = decisoes.filter((d) => {
    const a = antes.get(d.txId);
    return !a || a.lancamento_acao !== d.acao || a.lancamento_motivo !== d.motivo || a.pendente !== d.pendente || (a.rule_id ?? null) !== d.ruleId;
  }).map((d) => ({ id: d.txId, acao: d.acao, motivo: d.motivo, pendente: d.pendente, rule_id: d.ruleId }));
  for (let k = 0; k < mudou.length; k += 1000) {
    const { error } = await supabaseAdmin.rpc("bank_aplicar_decisoes", { _company: companyId, _rows: mudou.slice(k, k + 1000) as unknown as Json });
    if (error) throw new Error(error.message);
  }

  const resumo = resumir(decisoes);
  await supabaseAdmin.from("bank_connections")
    .update({ last_close_at: new Date().toISOString(), last_close_summary: resumo as unknown as Json })
    .eq("company_id", companyId);
  return resumo;
}

/** Botão "Atualizar": pede dados novos, copia e fecha. */
export async function atualizarEmpresa(companyId: string) {
  const { data: conexoes, error } = await supabaseAdmin.from("bank_connections").select("id,company_id,item_id,last_sync_at").eq("company_id", companyId);
  if (error) throw new Error(error.message);
  const erros: string[] = [];
  let pedidos = 0;
  for (const c of conexoes ?? []) {
    if (await pedirDadosNovos(c.item_id)) pedidos++;
    try { await sincronizarConexao(c); } catch (e) { erros.push(mensagem(e)); }
  }
  const resumo = await fecharEmpresa(companyId);
  return { resumo, erros, pedidos, conexoes: conexoes?.length ?? 0 };
}

/** Desconecta o banco e revoga a autorização no Open Finance. Os lançamentos já feitos ficam. */
export async function desconectar(companyId: string, connectionId: string) {
  const { data: c } = await supabaseAdmin.from("bank_connections").select("id,item_id").eq("id", connectionId).eq("company_id", companyId).maybeSingle();
  if (!c) throw new Error("Conexão não encontrada nesta empresa.");
  try {
    await malvo(`/items/${encodeURIComponent(c.item_id)}`, { method: "DELETE" });
  } catch (e) {
    if (!(e instanceof MalvoError && e.status === 404)) throw new Error("Não foi possível revogar a autorização no Malvo agora. Tente de novo em alguns minutos.");
  }
  const { error } = await supabaseAdmin.from("bank_connections").delete().eq("id", c.id);
  if (error) throw new Error(error.message);
}

/** Rotina agendada (2x ao dia): copia do Malvo e roda o fechamento. Não chama /refresh. */
export async function rotinaBancaria() {
  const { data: conexoes, error } = await supabaseAdmin.from("bank_connections").select("id,company_id,item_id,last_sync_at,last_close_at");
  if (error) throw new Error(error.message);
  const porEmpresa = new Map<string, NonNullable<typeof conexoes>>();
  for (const c of conexoes ?? []) porEmpresa.set(c.company_id, [...(porEmpresa.get(c.company_id) ?? []), c]);
  const erros: string[] = [];
  let fechadas = 0, puladas = 0;
  for (const [companyId, lista] of porEmpresa) {
    const ultimo = Math.max(...lista.map((c) => (c.last_close_at ? Date.parse(c.last_close_at) : 0)));
    if (Date.now() - ultimo < 2 * 3_600_000) { puladas++; continue; }
    for (const c of lista) {
      try { await sincronizarConexao(c); } catch (e) { erros.push(mensagem(e)); }
    }
    try { await fecharEmpresa(companyId); fechadas++; } catch (e) {
      erros.push(mensagem(e));
      await supabaseAdmin.from("bank_connections").update({ last_error: mensagem(e) }).eq("company_id", companyId);
    }
  }
  return { fechadas, puladas, erros };
}
