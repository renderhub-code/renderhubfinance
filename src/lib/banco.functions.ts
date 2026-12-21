import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ACOES } from "./banco-fechamento";

type Ctx = { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string };

/** Pessoas › Acessos: "Integração bancária" na marca (1 = ver, 2 = conectar, atualizar e classificar). */
async function requireBanco(context: Ctx, companyId: string, min: 1 | 2) {
  const { data: allowed, error } = await context.supabase.rpc("os_pode_company" as never, { _company: companyId, _recurso: "fin.banco", _min: min } as never);
  if (error || !allowed) throw new Error("Sem permissão para a integração bancária desta empresa.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: empresa } = await supabaseAdmin.from("companies").select("slug").eq("id", companyId).maybeSingle();
  // O caixa da Use Noronha vem do Bling; lançar o banco nela duplicaria o realizado.
  if (!empresa || empresa.slug === "use-noronha") throw new Error("Integração bancária indisponível para esta empresa.");
}

const empresa = z.object({ companyId: z.string().uuid() });

export const bancoConfigurado = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => empresa.parse(d))
  .handler(async ({ data, context }) => {
    await requireBanco(context, data.companyId, 1);
    const { malvoConfigurado } = await import("./banco.server");
    return { configurado: await malvoConfigurado() };
  });

/** As chaves do Malvo valem para todas as marcas: só o administrador (controller) vê a situação e altera. */
async function requireAdmin(context: Ctx) {
  const { data: admin, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "controller" });
  if (error || !admin) throw new Error("Só o administrador pode alterar as chaves do Malvo.");
}

export const situacaoChavesMalvo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { situacaoChaves } = await import("./banco.server");
    return situacaoChaves();
  });

const chaves = z.object({
  clientId: z.string().trim().min(8, "Client ID muito curto.").max(200),
  clientSecret: z.string().trim().min(8, "Client Secret muito curto.").max(500),
});

/** Grava as chaves depois de conferi-las no Malvo. O Client Secret nunca volta para a tela. */
export const salvarChavesMalvo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => chaves.parse(d))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { salvarChaves, MalvoError } = await import("./banco.server");
    try {
      await salvarChaves(data, context.userId);
      return { ok: true as const };
    } catch (e) {
      if (e instanceof MalvoError) return { ok: false as const, erro: e.message };
      throw e;
    }
  });

export const removerChavesMalvo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { removerChaves } = await import("./banco.server");
    await removerChaves();
    return { ok: true };
  });

export const criarTokenBanco = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => empresa.parse(d))
  .handler(async ({ data, context }) => {
    await requireBanco(context, data.companyId, 2);
    const { tokenDoWidget } = await import("./banco.server");
    return { connectToken: await tokenDoWidget(data.companyId) };
  });

export const registrarConexaoBanco = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => empresa.extend({ itemId: z.string().min(8).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBanco(context, data.companyId, 2);
    const { registrarConexao } = await import("./banco.server");
    return registrarConexao(data.companyId, data.itemId, context.userId);
  });

export const atualizarBanco = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => empresa.parse(d))
  .handler(async ({ data, context }) => {
    await requireBanco(context, data.companyId, 2);
    const { atualizarEmpresa } = await import("./banco.server");
    return atualizarEmpresa(data.companyId);
  });

export const desconectarBanco = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => empresa.extend({ connectionId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBanco(context, data.companyId, 2);
    const { desconectar } = await import("./banco.server");
    await desconectar(data.companyId, data.connectionId);
    return { ok: true };
  });

export const definirLancarDesde = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => empresa.extend({ accountId: z.string().min(1).max(100), data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBanco(context, data.companyId, 2);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("bank_accounts").update({ lancar_desde: data.data }).eq("id", data.accountId).eq("company_id", data.companyId);
    if (error) throw new Error(error.message);
    const { fecharEmpresa } = await import("./banco.server");
    return fecharEmpresa(data.companyId);
  });

const classificacao = empresa.extend({
  transactionId: z.string().min(1).max(100),
  acao: z.enum(ACOES),
  accountId: z.string().uuid().nullable(),
  escopo: z.enum(["esta", "parecidas"]),
  padrao: z.string().trim().max(120).optional(),
  limiteMensal: z.number().positive().max(1e12).nullable().optional(),
});

/** Classifica uma transação: cria a regra (só para ela ou para todas as parecidas) e refaz o fechamento. */
export const classificarTransacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => classificacao.parse(d))
  .handler(async ({ data, context }) => {
    await requireBanco(context, data.companyId, 2);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: tx } = await supabaseAdmin.from("bank_transactions").select("id,valor,account_id").eq("id", data.transactionId).eq("company_id", data.companyId).maybeSingle();
    if (!tx) throw new Error("Transação não encontrada nesta empresa.");
    let categoria: string | null = null;
    if (data.acao !== "ignorar") {
      if (!data.accountId) throw new Error("Escolha a conta do plano de contas.");
      const { data: conta } = await supabaseAdmin.from("accounts").select("name").eq("id", data.accountId).eq("company_id", data.companyId).maybeSingle();
      if (!conta) throw new Error("Conta do plano de contas não encontrada nesta empresa.");
      categoria = conta.name;
    }
    const regra = {
      company_id: data.companyId, acao: data.acao, categoria,
      account_id: data.acao === "ignorar" ? null : data.accountId,
      limite_mensal: data.limiteMensal ?? null, created_by: context.userId,
    };
    if (data.escopo === "esta") {
      const { data: atual } = await supabaseAdmin.from("bank_rules").select("id").eq("bank_transaction_id", tx.id).maybeSingle();
      const { error } = atual
        ? await supabaseAdmin.from("bank_rules").update(regra).eq("id", atual.id)
        : await supabaseAdmin.from("bank_rules").insert({ ...regra, padrao: "", direcao: "ambas", bank_transaction_id: tx.id });
      if (error) throw new Error(error.message);
    } else {
      const padrao = (data.padrao ?? "").trim();
      if (padrao.length < 3) throw new Error("Informe ao menos 3 letras do texto que identifica as transações parecidas.");
      const { data: conta } = await supabaseAdmin.from("bank_accounts").select("type").eq("id", tx.account_id).maybeSingle();
      const saida = conta?.type === "CREDIT" ? Number(tx.valor) > 0 : Number(tx.valor) < 0;
      const direcao = saida ? "saida" : "entrada";
      const { data: atual } = await supabaseAdmin.from("bank_rules").select("id")
        .eq("company_id", data.companyId).eq("padrao", padrao).eq("direcao", direcao).is("bank_transaction_id", null).maybeSingle();
      const { error } = atual
        ? await supabaseAdmin.from("bank_rules").update(regra).eq("id", atual.id)
        : await supabaseAdmin.from("bank_rules").insert({ ...regra, padrao, direcao });
      if (error) throw new Error(error.message);
    }
    const { fecharEmpresa } = await import("./banco.server");
    return fecharEmpresa(data.companyId);
  });

export const excluirRegraBanco = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => empresa.extend({ ruleId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBanco(context, data.companyId, 2);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("bank_rules").delete().eq("id", data.ruleId).eq("company_id", data.companyId);
    if (error) throw new Error(error.message);
    const { fecharEmpresa } = await import("./banco.server");
    return fecharEmpresa(data.companyId);
  });
