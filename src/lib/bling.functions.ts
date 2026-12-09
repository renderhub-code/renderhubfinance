import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type Ctx = { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string };
const EMPRESAS = ["use-noronha", "dom-pablyto"] as const;
type Empresa = (typeof EMPRESAS)[number];

function empresaValida(v: unknown): Empresa {
  if (!EMPRESAS.includes(v as Empresa)) throw new Error("Empresa sem integração Bling.");
  return v as Empresa;
}

/** Pessoas › Acessos: "Integração Bling" na empresa (1 = ver, 2 = conectar e sincronizar). */
async function requireBling(context: Ctx, empresa: Empresa, min: 1 | 2) {
  const { companyIdOf } = await import("./bling.server");
  const companyId = await companyIdOf(empresa);
  const { data: allowed, error } = await context.supabase.rpc(
    "os_pode_company" as never,
    {
      _company: companyId,
      _recurso: "fin.bling",
      _min: min,
    } as never,
  );
  if (error || !allowed) throw new Error("Sem permissão para a integração Bling desta empresa.");
  return companyId;
}

/** Gera a URL de autorização do Bling com um state aleatório salvo no banco. */
export const startBlingAuth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { empresa: string }) => ({ empresa: empresaValida(input?.empresa) }))
  .handler(async ({ data, context }) => {
    const companyId = await requireBling(context, data.empresa, 2);
    const { buildAuthorizeUrl, saveState } = await import("./bling.server");
    const state = crypto.randomUUID();
    await saveState(state, context.userId, companyId);
    return { url: await buildAuthorizeUrl(state, companyId) };
  });

/** Troca o code por access/refresh token e salva no banco, na empresa que pediu a conexão. */
export const completeBlingAuth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { code: string; state: string }) => {
    if (!input?.code || !input?.state) throw new Error("Parâmetros inválidos.");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { consumeState, exchangeCodeForTokens } = await import("./bling.server");
    const companyId = await consumeState(data.state, context.userId);
    if (!companyId) throw new Error("State inválido ou expirado. Refaça a conexão.");
    const expiresAt = await exchangeCodeForTokens(data.code, companyId, context.userId);
    return { connected: true, expiresAt };
  });

export const getBlingStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { empresa: string }) => ({ empresa: empresaValida(input?.empresa) }))
  .handler(async ({ data, context }) => {
    const companyId = await requireBling(context, data.empresa, 1);
    const { getConnection, getAccessToken } = await import("./bling.server");
    if (!(await getConnection(companyId))) return { connected: false as const };
    // Testa a conexão de verdade: renova o token se preciso. Se o Bling recusar
    // (acesso vencido ou revogado), a tela pede para reconectar.
    let vencido = false;
    try {
      await getAccessToken(companyId);
    } catch (err) {
      console.error("[Bling] conexão vencida", companyId, err);
      vencido = true;
    }
    const conn = await getConnection(companyId);
    return {
      connected: true as const,
      vencido,
      expiresAt: conn?.expires_at ?? null,
      updatedAt: conn?.updated_at ?? null,
    };
  });

export const disconnectBling = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { empresa: string }) => ({ empresa: empresaValida(input?.empresa) }))
  .handler(async ({ data, context }) => {
    const companyId = await requireBling(context, data.empresa, 2);
    const { clearConnection } = await import("./bling.server");
    await clearConnection(companyId);
    return { connected: false };
  });

const RESOURCES = {
  "contas-pagar": "/contas/pagar",
  "contas-receber": "/contas/receber",
  "notas-fiscais": "/nfe",
  "pedidos-venda": "/pedidos/vendas",
  categorias: "/categorias/receitas-despesas",
  "contas-contabeis": "/contas-contabeis",
  caixas: "/caixas",
  borderos: "/borderos",
} as const;

export type BlingResource = keyof typeof RESOURCES;

async function requireCashEditor(context: Ctx) {
  // Pessoas › Acessos: "Fluxo de caixa: Editar" na Use Noronha.
  const { data: allowed, error } = await context.supabase.rpc(
    "os_pode_company" as never,
    {
      _company: "0c3d7a6e-24bc-4ea1-9009-2112a2f31f6a",
      _recurso: "fin.fluxo",
      _min: 2,
    } as never,
  );
  if (error) {
    // SQL de acessos ainda não aplicado: mantém a regra antiga.
    const { data: ok } = await context.supabase.rpc("user_has_company", {
      _user_id: context.userId,
      _company_id: "0c3d7a6e-24bc-4ea1-9009-2112a2f31f6a",
    });
    const { data: roles } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (
      !ok ||
      !roles?.some((r: { role: string }) => ["controller", "financial_manager"].includes(r.role))
    )
      throw new Error("Sem permissão para sincronizar o caixa.");
    return;
  }
  if (!allowed) throw new Error("Sem permissão para sincronizar o caixa.");
}

export const beginBlingCashSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { year: number }) => {
    if (!Number.isInteger(input.year) || input.year < 2000 || input.year > 2100)
      throw new Error("Ano inválido.");
    return input;
  })
  .handler(async ({ data, context }) => {
    await requireCashEditor(context);
    const { beginCashSync } = await import("./bling-cash.server");
    return beginCashSync(data.year, context.userId);
  });

export const syncBlingCashPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { syncId: string; page: number }) => {
    if (
      !/^[a-f0-9-]{36}$/.test(input.syncId) ||
      !Number.isInteger(input.page) ||
      input.page < 1 ||
      input.page > 1000
    )
      throw new Error("Página inválida.");
    return input;
  })
  .handler(async ({ data, context }) => {
    await requireCashEditor(context);
    const { cashSyncPage } = await import("./bling-cash.server");
    return cashSyncPage(data.syncId, data.page);
  });

/** Proxy de leitura da API do Bling. */
export const blingApiProxy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      empresa: string;
      resource: BlingResource;
      id?: string;
      params?: Record<string, string>;
    }) => {
      if (!input || !(input.resource in RESOURCES)) throw new Error("Recurso inválido.");
      if (input.id != null && !/^\d{1,20}$/.test(String(input.id)))
        throw new Error("Registro inválido.");
      return { ...input, empresa: empresaValida(input.empresa) };
    },
  )
  .handler(async ({ data, context }) => {
    const companyId = await requireBling(context, data.empresa, 1);
    const { blingFetch } = await import("./bling.server");
    const base = RESOURCES[data.resource];
    if (data.id) {
      const json = await blingFetch(`${base}/${data.id}`, undefined, companyId);
      return { rows: [], detail: json?.data ?? null };
    }
    const json = await blingFetch(base, data.params ?? {}, companyId);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: any[] = Array.isArray(json?.data) ? json.data : [];
    return { rows, detail: null };
  });

/** Importa contas a pagar/receber do Bling como lançamentos da Use Noronha. */
export const importBlingTransactions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { year: number }) => {
    const y = Number(input?.year);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new Error("Ano inválido.");
    return { year: y };
  })
  .handler(async ({ data, context }) => {
    await requireBling(context, "use-noronha", 2);
    const { importBlingYear } = await import("./bling.server");
    return importBlingYear(data.year, context.userId);
  });

/** Reclassifica lançamentos importados que ainda estão em "A Classificar (Bling)". */
export const reclassifyBlingTransactions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { year: number }) => {
    const y = Number(input?.year);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new Error("Ano inválido.");
    return { year: y };
  })
  .handler(async ({ data, context }) => {
    await requireBling(context, "use-noronha", 2);
    const { reclassifyBlingYear } = await import("./bling.server");
    return reclassifyBlingYear(data.year);
  });
