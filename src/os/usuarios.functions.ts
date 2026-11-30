import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { marcasGeridas, type AcessoRow } from "./recursos";
import type { CompanyId } from "./companies";
import { criarUsuarioSchema, definirSenhaSchema, salvarAcessosSchema, trocarSenhaSchema, gerivelPorGestor, type UsuarioConta } from "./usuarios";
import { aplicarSelecao } from "./usuarios.server";

const SEM_PERMISSAO = "Somente administradores do render.os e gestores de marca gerenciam usuários.";
const FORA_DA_MARCA = "Esta pessoa tem acesso a outras marcas ou é administradora: só um administrador do render.os pode mudar isso.";

type Ctx = { supabase: import("@supabase/supabase-js").SupabaseClient<import("@/integrations/supabase/types").Database>; userId: string };

/** Quem está pedindo: administrador (tudo) ou gestor das marcas listadas. Sem nenhum dos dois, erro. */
async function quemPede(context: Ctx): Promise<{ admin: true } | { admin: false; marcas: CompanyId[] }> {
  const { data: admin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "controller" });
  if (admin) return { admin: true };
  const { data } = await context.supabase.from("os_acessos").select("empresa,recurso,nivel").eq("user_id", context.userId).eq("recurso", "pes.gestor");
  const marcas = marcasGeridas((data ?? []) as AcessoRow[]);
  if (!marcas.length) throw new Error(SEM_PERMISSAO);
  return { admin: false, marcas };
}

/** Situação de uma conta para o gestor (lida com a chave de serviço, independente do que o gestor enxerga). */
async function contaParaGestor(userId: string) {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const [roles, acessos, conta] = await Promise.all([
    db.from("user_roles").select("role").eq("user_id", userId).eq("role", "controller"),
    db.from("os_acessos").select("empresa,recurso,nivel").eq("user_id", userId),
    db.auth.admin.getUserById(userId),
  ]);
  if (roles.error || acessos.error || conta.error || !conta.data.user) throw new Error("Não foi possível conferir esta conta.");
  const email = (conta.data.user.email ?? "").toLowerCase();
  const { data: clientes } = await db.from("cs_clientes").select("id").contains("emails", [email]).limit(1);
  return { admin: (roles.data ?? []).length > 0, cliente: (clientes ?? []).length > 0, acessos: (acessos.data ?? []) as AcessoRow[] };
}

/** Lista as contas do render.os: todas para administradores; para o gestor, as da(s) marca(s) dele e as sem acesso. */
export const listarUsuarios = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<UsuarioConta[]> => {
    const pede = await quemPede(context);
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const admins = new Set<string>();
    const acessos = new Map<string, AcessoRow[]>();
    for (let de = 0; ; de += 1000) {
      const { data, error } = await db.from("user_roles").select("user_id").eq("role", "controller").range(de, de + 999);
      if (error) throw new Error("Não foi possível carregar os usuários.");
      for (const r of data) admins.add(r.user_id);
      if (data.length < 1000) break;
    }
    for (let de = 0; ; de += 1000) {
      const { data, error } = await db.from("os_acessos").select("user_id,empresa,recurso,nivel").order("user_id").order("empresa").order("recurso").range(de, de + 999);
      if (error) throw new Error("Não foi possível carregar os usuários.");
      for (const r of data) acessos.set(r.user_id, [...(acessos.get(r.user_id) ?? []), { empresa: r.empresa, recurso: r.recurso, nivel: r.nivel as AcessoRow["nivel"] }]);
      if (data.length < 1000) break;
    }
    // E-mails de clientes do portal: o gestor não mexe nessas contas.
    const clientes = new Set<string>();
    if (!pede.admin) {
      const { data, error } = await db.from("cs_clientes").select("emails");
      if (error) throw new Error("Não foi possível carregar os usuários.");
      for (const c of data ?? []) for (const e of (c.emails as string[] | null) ?? []) clientes.add(e.toLowerCase());
    }
    const contas: UsuarioConta[] = [];
    for (let page = 1; ; page++) {
      const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw new Error("Não foi possível carregar os usuários.");
      for (const u of data.users) {
        const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
        const app = (u.app_metadata ?? {}) as Record<string, unknown>;
        const email = u.email ?? "";
        const nome = typeof meta["full_name"] === "string" && meta["full_name"] ? meta["full_name"] : typeof meta["name"] === "string" && meta["name"] ? meta["name"] : email.split("@")[0] ?? email;
        const todos = acessos.get(u.id) ?? [];
        const conta: UsuarioConta = {
          id: u.id,
          nome,
          email,
          criado_em: u.created_at,
          ultimo_acesso: u.last_sign_in_at ?? null,
          ativo: Boolean(u.email_confirmed_at),
          senha_provisoria: app["senha_provisoria"] === true,
          admin: admins.has(u.id),
          acessos: todos,
          gerivel: true,
        };
        if (!pede.admin) {
          // Gestor vê só quem já está nas marcas dele ou ainda não tem acesso, e só os acessos dessas marcas.
          if (conta.admin || clientes.has(email.toLowerCase())) continue;
          const nasMinhas = todos.filter((a) => (pede.marcas as string[]).includes(a.empresa));
          if (todos.length && !nasMinhas.length) continue;
          conta.acessos = nasMinhas;
          conta.gerivel = gerivelPorGestor(pede.marcas, { admin: conta.admin, cliente: false, acessos: todos });
        }
        contas.push(conta);
      }
      if (data.users.length < 1000) break;
    }
    return contas.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  });

/** Administrador (ou gestor, para quem só trabalha na marca dele) define uma senha provisória: libera a entrada e obriga a troca no primeiro acesso. */
export const definirSenhaProvisoria = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => definirSenhaSchema.parse(input))
  .handler(async ({ data, context }) => {
    const pede = await quemPede(context);
    if (!pede.admin && !gerivelPorGestor(pede.marcas, await contaParaGestor(data.userId))) throw new Error(FORA_DA_MARCA);
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { error } = await db.auth.admin.updateUserById(data.userId, {
      password: data.senha,
      email_confirm: true,
      app_metadata: { senha_provisoria: true },
    });
    if (error) {
      console.error("[usuarios] definir senha provisória falhou:", error.message);
      throw new Error("Não foi possível definir a senha. Tente uma senha diferente.");
    }
    return { ok: true };
  });

/** Administrador cria uma conta já com senha provisória. */
export const criarUsuario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => criarUsuarioSchema.parse(input))
  .handler(async ({ data, context }) => {
    const pede = await quemPede(context);
    if (!pede.admin && data.selecao?.marcas.some((m) => !pede.marcas.includes(m))) throw new Error("Você só libera acesso às marcas que gerencia.");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { data: criado, error } = await db.auth.admin.createUser({
      email: data.email,
      password: data.senha,
      email_confirm: true,
      user_metadata: { full_name: data.nome },
      app_metadata: { senha_provisoria: true },
    });
    if (error) {
      console.error("[usuarios] criar usuário falhou:", error.message);
      throw new Error(/already|registered|exists/i.test(error.message) ? "Já existe um usuário com este e-mail." : "Não foi possível criar o usuário.");
    }
    if (data.selecao && criado.user) {
      try {
        await aplicarSelecao(context.supabase, criado.user.id, data.selecao, pede.admin ? undefined : pede.marcas);
      } catch {
        throw new Error("Usuário criado, mas os acessos não foram gravados. Abra Empresas e módulos e salve de novo.");
      }
    }
    return { ok: true };
  });

/** Administrador escolhe as marcas e os módulos que a pessoa vê e edita. */
export const salvarEmpresasEModulos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => salvarAcessosSchema.parse(input))
  .handler(async ({ data, context }) => {
    const pede = await quemPede(context);
    if (pede.admin) return aplicarSelecao(context.supabase, data.userId, data.selecao);
    const alvo = await contaParaGestor(data.userId);
    if (alvo.admin || alvo.cliente) throw new Error(FORA_DA_MARCA);
    if (data.selecao.marcas.some((m) => !pede.marcas.includes(m))) throw new Error("Você só libera acesso às marcas que gerencia.");
    return aplicarSelecao(context.supabase, data.userId, data.selecao, pede.marcas);
  });

/** A própria pessoa troca a senha provisória pela definitiva. */
export const trocarSenhaProvisoria = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => trocarSenhaSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { error } = await db.auth.admin.updateUserById(context.userId, {
      password: data.senha,
      app_metadata: { senha_provisoria: false },
    });
    if (error) {
      console.error("[usuarios] trocar senha provisória falhou:", error.message);
      throw new Error("Não foi possível salvar a nova senha. Tente uma senha diferente.");
    }
    return { ok: true };
  });
