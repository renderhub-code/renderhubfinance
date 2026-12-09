// Server-only helpers for the Bling API integration.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const BLING_OAUTH_BASE = "https://www.bling.com.br/Api/v3/oauth";
export const BLING_API_BASE = "https://api.bling.com.br/Api/v3";

/**
 * Endereço de retorno cadastrado no app "RenderHub Finance" do Bling. O cadastro não
 * pode mais ser alterado, então o Bling sempre devolve para o domínio antigo; a página
 * /bling/callback de lá repassa o código para o render-os.hef.seg.br, onde o usuário
 * está logado. Authorize e troca do código precisam usar exatamente este endereço.
 */
export const BLING_CALLBACK_CADASTRADO = "https://renderhubfinance.lovable.app/bling/callback";

/** Client ID do app Bling criado na conta da Dom Pablyto (público; o secret fica nos segredos). */
const DOMPABLYTO_CLIENT_ID = "ffa49a0d837af7fecdd06dd272d0a435d54784f2";

/**
 * Credenciais do app Bling de cada empresa. O app "RenderHub Finance" é privado da conta
 * da Use Noronha (outra conta não consegue autorizá-lo), então a Dom Pablyto tem o próprio.
 * redirectUri null: não envia o parâmetro e o Bling usa o link cadastrado no app.
 */
async function creds(companyId: string) {
  if (companyId === (await companyIdOf("dom-pablyto"))) {
    const clientId = process.env["BLING_CLIENT_ID_DOMPABLYTO"] || DOMPABLYTO_CLIENT_ID;
    const clientSecret = process.env["BLING_CLIENT_SECRET_DOMPABLYTO"];
    if (!clientSecret)
      throw new Error(
        "Falta o segredo BLING_CLIENT_SECRET_DOMPABLYTO (app Bling da Dom Pablyto) no Lovable.",
      );
    return { clientId, clientSecret, redirectUri: null as string | null };
  }
  const clientId = process.env["BLING_CLIENT_ID"];
  const clientSecret = process.env["BLING_CLIENT_SECRET"];
  if (!clientId || !clientSecret) {
    throw new Error(
      "Credenciais do Bling ausentes. Configure BLING_CLIENT_ID e BLING_CLIENT_SECRET.",
    );
  }
  return { clientId, clientSecret, redirectUri: BLING_CALLBACK_CADASTRADO as string | null };
}

function basicAuth(clientId: string, clientSecret: string) {
  return `Basic ${btoa(`${clientId}:${clientSecret}`)}`;
}

export async function buildAuthorizeUrl(state: string, companyId: string) {
  const { clientId, redirectUri } = await creds(companyId);
  const url = new URL(`${BLING_OAUTH_BASE}/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("state", state);
  if (redirectUri) url.searchParams.set("redirect_uri", redirectUri);
  return url.toString();
}

type TokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
};

async function requestToken(
  body: Record<string, string>,
  companyId: string,
): Promise<TokenResponse> {
  const { clientId, clientSecret } = await creds(companyId);
  const res = await fetch(`${BLING_OAUTH_BASE}/token`, {
    method: "POST",
    headers: {
      Authorization: basicAuth(clientId, clientSecret),
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams(body).toString(),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error("[Bling] token error", res.status, text);
    throw new Error(`Falha ao obter token do Bling (${res.status}).`);
  }
  return JSON.parse(text) as TokenResponse;
}

/** Empresas que podem conectar uma conta Bling (slug em public.companies). */
export const BLING_EMPRESAS = ["use-noronha", "dom-pablyto"] as const;
export type BlingEmpresa = (typeof BLING_EMPRESAS)[number];

const companyIds = new Map<string, string>();
/** Id da empresa no banco a partir do slug. */
export async function companyIdOf(slug: BlingEmpresa): Promise<string> {
  const hit = companyIds.get(slug);
  if (hit) return hit;
  const { data, error } = await supabaseAdmin
    .from("companies")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();
  if (error || !data) throw new Error(`Empresa ${slug} não encontrada.`);
  companyIds.set(slug, data.id);
  return data.id;
}

/** A importação de lançamentos e o caixa do Bling são da Use Noronha. */
const getBlingCompanyId = () => companyIdOf("use-noronha");

async function saveTokens(t: TokenResponse, companyId: string, userId?: string) {
  const expiresAt = new Date(Date.now() + (t.expires_in ?? 3600) * 1000).toISOString();
  const { data: existing } = await supabaseAdmin
    .from("bling_tokens")
    .select("id")
    .eq("company_id", companyId)
    .limit(1)
    .maybeSingle();

  const row = {
    company_id: companyId,
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: expiresAt,
    ...(userId ? { connected_by: userId } : {}),
  };

  if (existing?.id) {
    const { error } = await supabaseAdmin.from("bling_tokens").update(row).eq("id", existing.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabaseAdmin.from("bling_tokens").insert(row);
    if (error) throw new Error(error.message);
  }
  return expiresAt;
}

async function blingGet(accessToken: string, path: string): Promise<unknown> {
  try {
    const res = await fetch(`${BLING_API_BASE}${path}`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    });
    if (!res.ok) {
      console.warn("[Bling] conferência de conta", path, res.status);
      return null;
    }
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * "Impressão digital" da conta Bling do token: CNPJ (quando o app tem acesso aos dados da
 * empresa) e os ids das contas a pagar/receber mais recentes — ids do Bling não se repetem
 * entre contas, então ids em comum = mesma conta.
 */
async function digitalBling(accessToken: string) {
  const ids = new Set<string>();
  const basicos = (await blingGet(accessToken, "/empresas/me/dados-basicos")) as {
    data?: { cnpj?: unknown };
  } | null;
  const cnpj = String(basicos?.data?.cnpj ?? "").replace(/\D/g, "") || null;
  for (const path of ["/contas/receber?limite=20", "/contas/pagar?limite=20"]) {
    const r = (await blingGet(accessToken, path)) as { data?: { id?: unknown }[] } | null;
    for (const item of r?.data ?? []) if (item?.id != null) ids.add(`${path}:${item.id}`);
  }
  return { cnpj, ids };
}

function mesmaConta(a: Awaited<ReturnType<typeof digitalBling>>, b: typeof a) {
  if (a.cnpj && b.cnpj) return a.cnpj === b.cnpj;
  for (const id of a.ids) if (b.ids.has(id)) return true;
  return false;
}

/**
 * O Bling autoriza a conta em que o navegador está logado. Se essa conta já estiver
 * ligada a outra empresa do grupo, recusa — senão uma empresa passaria a ver os dados da outra.
 */
async function conferirContaUnica(accessToken: string, companyId: string) {
  const nova = await digitalBling(accessToken);
  if (!nova.cnpj && nova.ids.size === 0) return;
  const { data: outras } = await supabaseAdmin
    .from("bling_tokens")
    .select("company_id")
    .neq("company_id", companyId);
  for (const o of outras ?? []) {
    if (!o.company_id) continue;
    let token: string;
    try {
      token = await getAccessToken(o.company_id);
    } catch {
      continue;
    }
    if (!mesmaConta(nova, await digitalBling(token))) continue;
    const { data: emp } = await supabaseAdmin
      .from("companies")
      .select("name")
      .eq("id", o.company_id)
      .maybeSingle();
    throw new Error(
      `Essa conta Bling é a da ${emp?.name ?? "outra empresa"}, que já está conectada. ` +
        "Saia do Bling (ou use uma janela anônima), entre com o login da empresa certa e conecte de novo.",
    );
  }
}

export async function exchangeCodeForTokens(code: string, companyId: string, userId: string) {
  const { redirectUri } = await creds(companyId);
  const tokens = await requestToken(
    {
      grant_type: "authorization_code",
      code,
      ...(redirectUri ? { redirect_uri: redirectUri } : {}),
    },
    companyId,
  );
  await conferirContaUnica(tokens.access_token, companyId);
  return saveTokens(tokens, companyId, userId);
}

export async function getConnection(companyId: string) {
  const { data } = await supabaseAdmin
    .from("bling_tokens")
    .select("id, expires_at, updated_at, access_token, refresh_token")
    .eq("company_id", companyId)
    .limit(1)
    .maybeSingle();
  return data ?? null;
}

/** Returns a valid access token, refreshing it when close to expiring. */
export async function getAccessToken(companyId: string, force = false): Promise<string> {
  const conn = await getConnection(companyId);
  if (!conn) throw new Error("Bling não conectado.");
  const expiresAt = new Date(conn.expires_at).getTime();
  if (!force && expiresAt - Date.now() > 60_000) return conn.access_token;

  const tokens = await requestToken(
    { grant_type: "refresh_token", refresh_token: conn.refresh_token },
    companyId,
  );
  await saveTokens(tokens, companyId);
  return tokens.access_token;
}

/** Chama a API do Bling com a conta da empresa (sem empresa: Use Noronha). */
export async function blingFetch(
  path: string,
  params?: Record<string, string>,
  companyId?: string,
) {
  const company = companyId ?? (await getBlingCompanyId());
  const url = new URL(`${BLING_API_BASE}${path.startsWith("/") ? path : `/${path}`}`);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== "" && v != null) url.searchParams.set(k, v);
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const token = await getAccessToken(company);
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
    if ([429, 502, 503, 504].includes(res.status) && attempt < 3) {
      // Limite de requisições do Bling: espera progressiva e tenta de novo.
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
      continue;
    }
    const text = await res.text();
    if (!res.ok) {
      console.error("[Bling] api error", path, res.status, text);
      throw new Error(`Erro na API do Bling (${res.status}).`);
    }
    return text ? JSON.parse(text) : null;
  }
  throw new Error("Erro na API do Bling (429).");
}

export async function saveState(state: string, userId: string, companyId: string) {
  const { error } = await supabaseAdmin
    .from("bling_oauth_states")
    .insert({ state, user_id: userId, company_id: companyId } as never);
  if (error) throw new Error(error.message);
}

/** Valida o state do OAuth e devolve a empresa que pediu a conexão (ou null). */
export async function consumeState(state: string, userId: string): Promise<string | null> {
  const { data } = await supabaseAdmin
    .from("bling_oauth_states")
    .select("state, user_id, created_at, company_id")
    .eq("state", state)
    .maybeSingle();
  const row = data as { user_id: string; created_at: string; company_id: string | null } | null;
  if (!row || row.user_id !== userId) return null;
  await supabaseAdmin.from("bling_oauth_states").delete().eq("state", state);
  const age = Date.now() - new Date(row.created_at).getTime();
  if (age >= 15 * 60 * 1000) return null;
  return row.company_id ?? (await getBlingCompanyId());
}

export async function clearConnection(companyId: string) {
  await supabaseAdmin.from("bling_tokens").delete().eq("company_id", companyId);
}

// ---------- Importação Bling -> lançamentos ----------

const UN_ACCOUNTS = {
  entrada: "e8ea8445-d22b-4ded-9025-676776fa6b9d",
  saida: "82ebf305-173d-49d3-b4b4-bcae44fd39fc",
} as const;

type BlingConta = {
  id: number | string;
  situacao?: number;
  vencimento?: string;
  dataEmissao?: string;
  valor?: number;
  historico?: string;
  contato?: { nome?: string };
  categoria?: { id?: number | string; descricao?: string };
};

async function fetchAllContas(path: string, year: number): Promise<BlingConta[]> {
  const out: BlingConta[] = [];
  for (let pagina = 1; pagina <= 30; pagina++) {
    const json = await blingFetch(path, {
      pagina: String(pagina),
      limite: "100",
      dataVencimentoInicial: `${year}-01-01`,
      dataVencimentoFinal: `${year}-12-31`,
    });
    const rows: BlingConta[] = Array.isArray(json?.data) ? json.data : [];
    out.push(...rows);
    if (rows.length < 100) break;
  }
  return out;
}

function normalizeLabel(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Categorias do Bling (id -> descrição), usadas para casar com o De/Para. */
async function fetchBlingCategorias(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    for (let pagina = 1; pagina <= 10; pagina++) {
      const json = await blingFetch("/categorias/receitas-despesas", {
        pagina: String(pagina),
        limite: "100",
      });
      const rows: { id?: number | string; descricao?: string }[] = Array.isArray(json?.data)
        ? json.data
        : [];
      for (const c of rows) {
        if (c.id != null && c.descricao) map.set(String(c.id), c.descricao);
      }
      if (rows.length < 100) break;
    }
  } catch (err) {
    console.error("[Bling] categorias", err);
  }
  return map;
}

/** De/Para da empresa: descrição da categoria -> conta do plano de contas. */
async function loadMappings(companyId: string) {
  // Sem embutir accounts(...): account_mappings tem duas ligações com accounts
  // (account_id e suggested_account_id) e o embed ambíguo falha, zerando o de-para.
  const { data, error } = await supabaseAdmin
    .from("account_mappings")
    .select("source_code, account_id")
    .eq("company_id", companyId)
    .not("account_id", "is", null);
  const { data: accounts, error: accError } = await supabaseAdmin
    .from("accounts")
    .select("id, type")
    .eq("company_id", companyId);
  if (error || accError) throw error ?? accError;
  const tipo = new Map((accounts ?? []).map((a) => [a.id, a.type as string | null]));

  const byLabel = new Map<string, { id: string; type: string | null }>();
  for (const m of data ?? []) {
    if (m.account_id) {
      byLabel.set(normalizeLabel(m.source_code), {
        id: m.account_id,
        type: tipo.get(m.account_id) ?? null,
      });
    }
  }
  return byLabel;
}

const resolveAccountFor = (
  mappings: Map<string, { id: string; type: string | null }>,
  categorias: Map<string, string>,
  r: BlingConta,
  type: "entrada" | "saida",
) => {
  const label =
    r.categoria?.descricao ??
    (r.categoria?.id != null ? categorias.get(String(r.categoria.id)) : undefined);
  if (label) {
    const hit = mappings.get(normalizeLabel(label));
    if (hit && (hit.type === null || hit.type === type)) return hit.id;
  }
  return UN_ACCOUNTS[type];
};

/** Situações do Bling para contas a pagar/receber:
 *  1 aberto, 2 recebido/pago, 3 parcialmente recebido/pago,
 *  4 devolvido, 5 cancelado, 6 devolvido parcial, 7 confirmado. */
const CANCELLED_SITUACOES = new Set([4, 5, 6]);
const PAID_SITUACOES = new Set([2]);
const PARTIAL_SITUACOES = new Set([3]);

type Settlement = {
  status: "previsto" | "realizado" | "cancelado";
  settledDate: string | null;
  amountRealized: number;
};

/** Resolve status/valor realizado a partir da situação do Bling. Contas parcialmente
 *  recebidas/pagas (situação 3) não trazem o saldo na listagem, então buscamos o
 *  detalhe do registro para saber quanto foi de fato liquidado. */
async function resolveSettlement(
  prefix: "receber" | "pagar",
  r: BlingConta,
  valor: number,
): Promise<Settlement> {
  const situacao = Number(r.situacao);
  if (CANCELLED_SITUACOES.has(situacao)) {
    return { status: "cancelado", settledDate: null, amountRealized: 0 };
  }
  if (PAID_SITUACOES.has(situacao)) {
    return {
      status: "realizado",
      settledDate: (r.vencimento as string) ?? null,
      amountRealized: valor,
    };
  }
  if (PARTIAL_SITUACOES.has(situacao)) {
    try {
      const json = await blingFetch(`/contas/${prefix}/${r.id}`);
      const saldo = Number(json?.data?.saldo);
      const realized = Number.isFinite(saldo) ? Math.max(0, valor - saldo) : valor;
      return {
        status: "realizado",
        settledDate: (r.vencimento as string) ?? null,
        amountRealized: realized,
      };
    } catch (err) {
      console.error("[Bling] saldo parcial", prefix, r.id, err);
      return {
        status: "realizado",
        settledDate: (r.vencimento as string) ?? null,
        amountRealized: valor,
      };
    }
  }
  return { status: "previsto", settledDate: null, amountRealized: 0 };
}

export async function importBlingYear(year: number, userId: string | null) {
  const companyId = await getBlingCompanyId();
  const [receber, pagar, categorias, mappings] = await Promise.all([
    fetchAllContas("/contas/receber", year),
    fetchAllContas("/contas/pagar", year),
    fetchBlingCategorias(),
    loadMappings(companyId),
  ]);

  const resolveAccount = (r: BlingConta, type: "entrada" | "saida") =>
    resolveAccountFor(mappings, categorias, r, type);

  const withType = [
    ...receber.map((r) => ({ r, type: "entrada" as const, prefix: "receber" as const })),
    ...pagar.map((r) => ({ r, type: "saida" as const, prefix: "pagar" as const })),
  ].filter((x) => x.r.vencimento && String(x.r.vencimento).startsWith(String(year)));

  const rows = await Promise.all(
    withType.map(async ({ r, type, prefix }) => {
      const valor = Number(r.valor ?? 0);
      const settlement = await resolveSettlement(prefix, r, valor);
      return {
        company_id: companyId,
        account_id: resolveAccount(r, type),
        entry_date: (r.dataEmissao && r.dataEmissao !== "0000-00-00"
          ? r.dataEmissao
          : r.vencimento) as string,
        due_date: r.vencimento as string,
        settled_date: settlement.settledDate,
        type,
        status: settlement.status,
        amount_expected: valor,
        amount_realized: settlement.amountRealized,
        description:
          r.historico ||
          r.contato?.nome ||
          (type === "entrada" ? "Conta a receber (Bling)" : "Conta a pagar (Bling)"),
        notes: r.contato?.nome ?? null,
        created_by: userId,
        external_source: `bling:${prefix}`,
        external_id: String(r.id),
      };
    }),
  );

  if (rows.length === 0) return { imported: 0, updated: 0, unchanged: 0, total: 0 };

  // Paginado: o banco devolve no máximo 1.000 linhas por consulta.
  const existing: Array<{
    id: string;
    external_source: string | null;
    external_id: string | null;
    status: string;
    amount_expected: number;
    amount_realized: number;
    due_date: string | null;
    entry_date: string;
    settled_date: string | null;
  }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin
      .from("transactions")
      .select(
        "id, external_source, external_id, status, amount_expected, amount_realized, due_date, entry_date, settled_date",
      )
      .eq("company_id", companyId)
      .not("external_id", "is", null)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    existing.push(...((data ?? []) as typeof existing));
    if (!data || data.length < 1000) break;
  }

  const existingByKey = new Map(existing.map((e) => [`${e.external_source}|${e.external_id}`, e]));

  // Remove repetições vindas da paginação do Bling.
  const seen = new Set<string>();
  const uniqueRows = rows.filter((r) => {
    const k = `${r.external_source}|${r.external_id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  rows.length = 0;
  rows.push(...uniqueRows);

  const toInsert: typeof rows = [];
  const toUpdate: { id: string; row: (typeof rows)[number] }[] = [];
  for (const row of rows) {
    const prev = existingByKey.get(`${row.external_source}|${row.external_id}`);
    if (!prev) {
      toInsert.push(row);
      continue;
    }
    const changed =
      prev.status !== row.status ||
      Number(prev.amount_expected) !== row.amount_expected ||
      Number(prev.amount_realized) !== row.amount_realized ||
      prev.due_date !== row.due_date ||
      prev.entry_date !== row.entry_date ||
      prev.settled_date !== row.settled_date;
    if (changed) toUpdate.push({ id: prev.id, row });
  }

  for (let i = 0; i < toInsert.length; i += 200) {
    const { error } = await supabaseAdmin.from("transactions").insert(toInsert.slice(i, i + 200));
    if (error) throw new Error(error.message);
  }

  for (const { id, row } of toUpdate) {
    const { error } = await supabaseAdmin
      .from("transactions")
      .update({
        due_date: row.due_date,
        entry_date: row.entry_date,
        settled_date: row.settled_date,
        status: row.status,
        amount_expected: row.amount_expected,
        amount_realized: row.amount_realized,
      })
      .eq("id", id);
    if (error) throw new Error(error.message);
  }

  return {
    imported: toInsert.length,
    updated: toUpdate.length,
    unchanged: rows.length - toInsert.length - toUpdate.length,
    total: rows.length,
  };
}

const RECLASSIFY_BATCH = 100;

/** Contas que precisam ser reclassificadas: provisórias ou contas antigas desativadas. */
async function pendingAccountIds(companyId: string) {
  const { data } = await supabaseAdmin
    .from("accounts")
    .select("id, active")
    .eq("company_id", companyId);
  const ids = (data ?? []).filter((a) => !a.active).map((a) => a.id);
  return Array.from(new Set([...ids, UN_ACCOUNTS.entrada, UN_ACCOUNTS.saida]));
}

/** Reclassifica lançamentos importados do Bling que ainda não usam o plano de contas atual.
 *  A listagem do Bling não traz a categoria, então buscamos o detalhe de cada registro. */
export async function reclassifyBlingYear(_year: number) {
  const companyId = await getBlingCompanyId();
  const [categorias, mappings, pendingIds] = await Promise.all([
    fetchBlingCategorias(),
    loadMappings(companyId),
    pendingAccountIds(companyId),
  ]);

  const { data: stuck, error: stuckErr } = await supabaseAdmin
    .from("transactions")
    .select("id, external_source, external_id, type")
    .eq("company_id", companyId)
    .not("external_id", "is", null)
    .like("external_source", "bling:%")
    .in("account_id", pendingIds)
    .order("created_at", { ascending: true })
    .limit(RECLASSIFY_BATCH);
  if (stuckErr) throw new Error(stuckErr.message);

  let reclassified = 0;
  for (const tx of stuck ?? []) {
    const prefix = tx.external_source === "bling:receber" ? "receber" : "pagar";
    const type = tx.type === "entrada" ? "entrada" : "saida";
    try {
      const json = await blingFetch(`/contas/${prefix}/${tx.external_id}`);
      const d = json?.data as BlingConta | undefined;
      if (!d) continue;
      const accountId = resolveAccountFor(mappings, categorias, d, type);
      const { error } = await supabaseAdmin
        .from("transactions")
        .update({ account_id: accountId })
        .eq("id", tx.id);
      if (!error && accountId !== UN_ACCOUNTS[type]) reclassified++;
    } catch (err) {
      console.error("[Bling] reclassify item", tx.external_id, err);
    }
  }

  const { count } = await supabaseAdmin
    .from("transactions")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .like("external_source", "bling:%")
    .in("account_id", pendingIds);

  return { reclassified, pending: count ?? 0 };
}
