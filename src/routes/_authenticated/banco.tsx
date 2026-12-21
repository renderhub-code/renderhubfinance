import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Landmark, Loader2, RefreshCw, Trash2, Unplug, ListChecks, ScrollText, AlertTriangle, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, Section } from "@/components/os/page";
import { useHubStore } from "@/lib/hub-store";
import { getCompany } from "@/os/companies";
import { useOs } from "@/os/acessos";
import { useAccounts, useCompanies } from "@/lib/queries";
import { formatBRL, formatDate } from "@/lib/format";
import { ACAO_LABEL, ACOES, type Acao } from "@/lib/banco-fechamento";
import {
  atualizarBanco, bancoConfigurado, classificarTransacao, criarTokenBanco, definirLancarDesde,
  desconectarBanco, excluirRegraBanco, registrarConexaoBanco, removerChavesMalvo, salvarChavesMalvo, situacaoChavesMalvo,
} from "@/lib/banco.functions";

export const Route = createFileRoute("/_authenticated/banco")({
  head: () => ({
    meta: [
      { title: "Integração bancária — render.os" },
      { name: "description", content: "Conta e cartão da empresa pelo Open Finance: saldos, transações e classificação em lançamentos." },
      { property: "og:title", content: "Integração bancária — render.os" },
      { property: "og:description", content: "Conta e cartão da empresa pelo Open Finance: saldos, transações e classificação em lançamentos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BancoPage,
});

const STATUS: Record<string, { texto: string; ruim?: boolean }> = {
  UPDATED: { texto: "Atualizado" },
  UPDATING: { texto: "Atualizando" },
  CREATING: { texto: "Conectando" },
  LOGIN_IN_PROGRESS: { texto: "Aguardando autorização no banco" },
  WAITING_USER_ACTION: { texto: "Aguardando ação no app do banco", ruim: true },
  WAITING_USER_INPUT: { texto: "Aguardando confirmação do usuário", ruim: true },
  OUTDATED: { texto: "Desatualizado — reconecte", ruim: true },
  LOGIN_ERROR: { texto: "Autorização recusada — reconecte", ruim: true },
};

const dataHora = (v: string | null) => (v ? new Date(v).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");

interface MalvoWidget { init?: (o: unknown) => unknown; new (o: unknown): { init?: () => void; open?: () => void } }

function carregarWidget(): Promise<MalvoWidget> {
  const w = window as unknown as { MalvoConnect?: MalvoWidget };
  if (w.MalvoConnect) return Promise.resolve(w.MalvoConnect);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://malvo.io/widget.js";
    s.async = true;
    s.onload = () => (w.MalvoConnect ? resolve(w.MalvoConnect) : reject(new Error("O widget do Malvo não carregou.")));
    s.onerror = () => reject(new Error("Não foi possível carregar o widget do Malvo."));
    document.head.appendChild(s);
  });
}

function BancoPage() {
  const hub = useHubStore((s) => s.activeHubId);
  const marca = getCompany(hub);
  const { data: companies } = useCompanies();
  const companyId = companies?.find((c) => c.slug === marca?.slug)?.id ?? null;
  if (!marca || marca.id === "noronha") {
    return <p className="py-16 text-center text-sm text-muted-foreground">Selecione uma marca para ver a integração bancária. Na Use Noronha o caixa vem do Bling.</p>;
  }
  if (!companyId) return <p className="py-16 text-center text-sm text-muted-foreground">Carregando…</p>;
  return <BancoEmpresa key={companyId} companyId={companyId} nome={marca.name} marcaId={marca.id} />;
}

/** Só o administrador vê: cadastra, troca ou remove as chaves do Malvo, que valem para todas as marcas. */
function ChavesMalvo() {
  const qc = useQueryClient();
  const situacao = useServerFn(situacaoChavesMalvo);
  const salvar = useServerFn(salvarChavesMalvo);
  const remover = useServerFn(removerChavesMalvo);
  const [aberto, setAberto] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");

  const q = useQuery({ queryKey: ["banco", "chaves"], queryFn: () => situacao() });
  const fechar = () => { setAberto(false); setClientId(""); setClientSecret(""); };
  const salvarM = useMutation({
    mutationFn: () => salvar({ data: { clientId, clientSecret } }),
    onSuccess: (r) => {
      if (!r.ok) { toast.error(r.erro); return; }
      toast.success("Chaves conferidas no Malvo e gravadas.");
      fechar();
      qc.invalidateQueries({ queryKey: ["banco"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const removerM = useMutation({
    mutationFn: () => remover(),
    onSuccess: () => { toast.success("Chaves removidas."); qc.invalidateQueries({ queryKey: ["banco"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const s = q.data;
  const noSistema = s?.configurado && s.origem === "sistema";
  return (
    <Section icon={KeyRound} title="Chaves do Malvo">
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-3 rounded-xl border bg-card p-5 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 text-sm">
          {q.isLoading ? (
            <p className="text-muted-foreground">Carregando…</p>
          ) : q.error ? (
            <p className="text-destructive">Não foi possível consultar as chaves.</p>
          ) : s?.configurado ? (
            <>
              <p className="font-medium">Chaves cadastradas · Client ID terminado em {s.clientIdFinal}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {s.atualizadoEm ? `Atualizadas em ${dataHora(s.atualizadoEm)}. ` : "Cadastradas nos segredos do servidor. "}
                Valem para todas as marcas. O Client Secret fica guardado e não é exibido.
              </p>
            </>
          ) : (
            <>
              <p className="font-medium">Nenhuma chave cadastrada</p>
              <p className="mt-1 text-xs text-muted-foreground">Copie o Client ID e o Client Secret no painel do Malvo. Só administradores veem este quadro.</p>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {noSistema && (
            <Button variant="outline" size="sm" disabled={removerM.isPending}
              onClick={() => { if (window.confirm("Remover as chaves do Malvo? Os bancos conectados param de atualizar até novas chaves serem cadastradas.")) removerM.mutate(); }}>
              <Trash2 className="mr-2 h-4 w-4" />Remover
            </Button>
          )}
          <Button size="sm" onClick={() => setAberto(true)} disabled={q.isLoading}>
            <KeyRound className="mr-2 h-4 w-4" />{s?.configurado ? "Trocar chaves" : "Cadastrar chaves"}
          </Button>
        </div>
      </div>

      <Dialog open={aberto} onOpenChange={(v) => (v ? setAberto(true) : fechar())}>
        <DialogContent>
          <form onSubmit={(e) => { e.preventDefault(); salvarM.mutate(); }}>
            <DialogHeader>
              <DialogTitle>Chaves do Malvo</DialogTitle>
              <DialogDescription>As chaves são conferidas no Malvo antes de gravar. Se forem recusadas, nada muda.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="malvo-client-id">Client ID</Label>
                <Input id="malvo-client-id" value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" spellCheck={false} required minLength={8} maxLength={200} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="malvo-client-secret">Client Secret</Label>
                <Input id="malvo-client-secret" type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="new-password" required minLength={8} maxLength={500} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
              <Button type="submit" disabled={salvarM.isPending}>
                {salvarM.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Conferir e gravar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

type Pendente = { id: string; data: string; descricao: string | null; valor: number; lancamento_motivo: string | null; account_id: string };

function BancoEmpresa({ companyId, nome, marcaId }: { companyId: string; nome: string; marcaId: string }) {
  const qc = useQueryClient();
  const os = useOs();
  const podeEditar = os.pode(marcaId as never, "fin.banco", 2);
  const { data: contasPlano } = useAccounts(companyId);

  const configurado = useServerFn(bancoConfigurado);
  const token = useServerFn(criarTokenBanco);
  const registrar = useServerFn(registrarConexaoBanco);
  const atualizar = useServerFn(atualizarBanco);
  const desconectar = useServerFn(desconectarBanco);
  const lancarDesde = useServerFn(definirLancarDesde);
  const excluirRegra = useServerFn(excluirRegraBanco);

  const recarregar = () => {
    for (const k of ["banco", "transactions", "accounts"]) qc.invalidateQueries({ queryKey: [k] });
  };

  const cfg = useQuery({ queryKey: ["banco", companyId, "config"], queryFn: () => configurado({ data: { companyId } }) });
  const painel = useQuery({
    queryKey: ["banco", companyId, "painel"],
    queryFn: async () => {
      const [conexoes, contas, regras, pendentes] = await Promise.all([
        supabase.from("bank_connections").select("id,connector_name,status,consent_expires_at,last_sync_at,last_error,last_close_at,last_close_summary").eq("company_id", companyId).order("created_at"),
        supabase.from("bank_accounts").select("id,connection_id,type,name,number,balance,credit_limit,available_credit_limit,lancar_desde").eq("company_id", companyId).order("type"),
        supabase.from("bank_rules").select("id,padrao,direcao,acao,categoria,limite_mensal,bank_transaction_id").eq("company_id", companyId).order("created_at", { ascending: false }),
        supabase.from("bank_transactions").select("id,data,descricao,valor,lancamento_motivo,account_id").eq("company_id", companyId).eq("pendente", true).order("data", { ascending: false }).order("id").limit(200),
      ]);
      const erro = conexoes.error ?? contas.error ?? regras.error ?? pendentes.error;
      if (erro) throw erro;
      return { conexoes: conexoes.data ?? [], contas: contas.data ?? [], regras: regras.data ?? [], pendentes: (pendentes.data ?? []) as Pendente[] };
    },
  });

  const conectar = useMutation({
    mutationFn: async () => {
      const { connectToken } = await token({ data: { companyId } });
      const Widget = await carregarWidget();
      return new Promise<string | null>((resolve, reject) => {
        const opcoes = {
          connectToken,
          onSuccess: ({ item }: { item: { id: string } }) => resolve(item.id),
          onError: (e: { message?: string }) => reject(new Error(e?.message ?? "O banco recusou a conexão.")),
          onClose: () => resolve(null),
        };
        if (typeof Widget.init === "function") Widget.init(opcoes);
        else { const w = new Widget(opcoes); (w.init ?? w.open)?.call(w); }
      });
    },
    onSuccess: async (itemId) => {
      if (!itemId) return;
      try {
        await registrar({ data: { companyId, itemId } });
        toast.success("Banco conectado. Se a lista vier vazia, o banco ainda está enviando os dados: atualize em alguns minutos.");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Não foi possível gravar a conexão.");
      }
      recarregar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const atualizarM = useMutation({
    mutationFn: () => atualizar({ data: { companyId } }),
    onSuccess: (r) => {
      if (r.erros.length) toast.error("Parte dos dados não pôde ser copiada do banco. O fechamento usou o que já existia.");
      else toast.success(`Fechamento refeito: ${r.resumo.lancadas} lançada(s), ${r.resumo.aClassificar} a classificar. Dados novos do banco podem levar alguns minutos.`);
      recarregar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const desconectarM = useMutation({
    mutationFn: (connectionId: string) => desconectar({ data: { companyId, connectionId } }),
    onSuccess: () => { toast.success("Banco desconectado e autorização revogada."); recarregar(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const desdeM = useMutation({
    mutationFn: (v: { accountId: string; data: string }) => lancarDesde({ data: { companyId, ...v } }),
    onSuccess: () => { toast.success("Data de início atualizada e fechamento refeito."); recarregar(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const regraM = useMutation({
    mutationFn: (ruleId: string) => excluirRegra({ data: { companyId, ruleId } }),
    onSuccess: () => { toast.success("Regra excluída e fechamento refeito."); recarregar(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const [classificando, setClassificando] = useState<Pendente | null>(null);
  const d = painel.data;
  const tipoDaConta = useMemo(() => new Map((d?.contas ?? []).map((c) => [c.id, c.type])), [d?.contas]);
  const semChaves = cfg.data?.configurado === false;

  return (
    <div>
      <PageHeader
        eyebrow="Financeiro"
        title={`Integração bancária — ${nome}`}
        description="Conta e cartão pelo Open Finance: saldos e transações viram lançamentos, sem digitar e sem duplicar."
        actions={podeEditar && (
          <>
            {!!d?.conexoes.length && (
              <Button variant="outline" onClick={() => atualizarM.mutate()} disabled={atualizarM.isPending}>
                {atualizarM.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}Atualizar
              </Button>
            )}
            <Button onClick={() => conectar.mutate()} disabled={conectar.isPending || semChaves}>
              {conectar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Landmark className="mr-2 h-4 w-4" />}Conectar banco
            </Button>
          </>
        )}
      />

      {semChaves && (
        <div className="mb-8 flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>As chaves do Malvo ainda não foram cadastradas, por isso não dá para conectar um banco. {os.admin ? "Cadastre o Client ID e o Client Secret em Chaves do Malvo, logo abaixo." : "Peça ao administrador para cadastrar o Client ID e o Client Secret."}</p>
        </div>
      )}
      {os.admin && <ChavesMalvo />}
      {painel.error && <p className="mb-6 text-sm text-destructive">Não foi possível carregar os dados bancários.</p>}

      <Section icon={Landmark} title="Bancos conectados">
        {painel.isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : !d?.conexoes.length ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Nenhum banco conectado nesta marca.</p>
        ) : (
          <div className="space-y-4">
            {d.conexoes.map((c) => {
              const st = STATUS[c.status ?? ""] ?? { texto: c.status ?? "Sem informação" };
              const resumo = c.last_close_summary as { lancadas?: number; aClassificar?: number } | null;
              return (
                <div key={c.id} className="rounded-xl border bg-card p-5">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-base font-semibold">{c.connector_name ?? "Banco"}</h3>
                        <Badge variant={st.ruim ? "destructive" : "secondary"}>{st.texto}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Última cópia: {dataHora(c.last_sync_at)} · Último fechamento: {dataHora(c.last_close_at)}
                        {resumo && ` (${resumo.lancadas ?? 0} lançadas, ${resumo.aClassificar ?? 0} a classificar)`}
                        {c.consent_expires_at && ` · Autorização vale até ${formatDate(c.consent_expires_at.slice(0, 10))}`}
                      </p>
                      {c.last_error && <p className="mt-2 text-xs text-destructive">Erro: {c.last_error}</p>}
                    </div>
                    {podeEditar && (
                      <Button variant="outline" size="sm" disabled={desconectarM.isPending}
                        onClick={() => { if (window.confirm("Desconectar este banco e revogar a autorização? Os lançamentos já feitos continuam.")) desconectarM.mutate(c.id); }}>
                        <Unplug className="mr-2 h-4 w-4" />Desconectar
                      </Button>
                    )}
                  </div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {d.contas.filter((a) => a.connection_id === c.id).map((a) => (
                      <div key={a.id} className="rounded-lg border p-4">
                        <div className="text-xs text-muted-foreground">{a.type === "CREDIT" ? "Cartão" : "Conta"} · {a.name ?? "—"} {a.number ?? ""}</div>
                        <div className="mt-1 text-lg font-semibold tabular-nums">{formatBRL(Number(a.balance ?? 0))}</div>
                        <div className="text-xs text-muted-foreground">
                          {a.type === "CREDIT" ? `Fatura atual · Limite disponível ${formatBRL(Number(a.available_credit_limit ?? 0))}` : "Saldo"}
                        </div>
                        <div className="mt-3 flex items-center gap-2">
                          <Label htmlFor={`desde-${a.id}`} className="text-xs text-muted-foreground">Lançar desde</Label>
                          <Input id={`desde-${a.id}`} type="date" className="h-8 w-40" defaultValue={a.lancar_desde} disabled={!podeEditar || desdeM.isPending}
                            onBlur={(e) => { if (e.target.value && e.target.value !== a.lancar_desde) desdeM.mutate({ accountId: a.id, data: e.target.value }); }} />
                        </div>
                      </div>
                    ))}
                    {!d.contas.some((a) => a.connection_id === c.id) && (
                      <p className="text-sm text-muted-foreground">O banco ainda está enviando os dados. Clique em Atualizar em alguns minutos.</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <Section icon={ListChecks} title={`A classificar${d?.pendentes.length ? ` (${d.pendentes.length})` : ""}`}>
        {!d?.pendentes.length ? (
          <p className="text-sm text-muted-foreground">Nada a classificar.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Data</TableHead><TableHead>Descrição</TableHead><TableHead>Motivo</TableHead>
                <TableHead className="text-right">Valor</TableHead><TableHead />
              </TableRow></TableHeader>
              <TableBody>
                {d.pendentes.map((t) => {
                  const saida = tipoDaConta.get(t.account_id) === "CREDIT" ? t.valor > 0 : t.valor < 0;
                  return (
                    <TableRow key={t.id}>
                      <TableCell className="whitespace-nowrap">{formatDate(t.data)}</TableCell>
                      <TableCell className="max-w-[320px] truncate">{t.descricao}</TableCell>
                      <TableCell className="text-muted-foreground">{t.lancamento_motivo}</TableCell>
                      <TableCell className={`text-right tabular-nums ${saida ? "text-destructive" : ""}`}>{saida ? "−" : "+"}{formatBRL(Math.abs(Number(t.valor)))}</TableCell>
                      <TableCell className="text-right">
                        {podeEditar && <Button size="sm" variant="outline" onClick={() => setClassificando(t)}>Classificar</Button>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Section>

      <Section icon={ScrollText} title="Regras">
        {!d?.regras.length ? (
          <p className="text-sm text-muted-foreground">Nenhuma regra criada. Elas nascem quando você classifica uma transação.</p>
        ) : (
          <ul className="divide-y rounded-xl border">
            {d.regras.map((r) => (
              <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">
                    {r.bank_transaction_id ? "Uma transação só" : `Descrição contém “${r.padrao}”`}
                    <span className="font-normal text-muted-foreground"> → {ACAO_LABEL[r.acao as Acao] ?? r.acao}{r.categoria ? ` · ${r.categoria}` : ""}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {r.direcao === "ambas" ? "Entradas e saídas" : r.direcao === "saida" ? "Saídas" : "Entradas"}
                    {r.limite_mensal != null && ` · até ${formatBRL(Number(r.limite_mensal))} por mês`}
                  </div>
                </div>
                {podeEditar && (
                  <Button variant="ghost" size="icon" aria-label="Excluir regra" disabled={regraM.isPending} onClick={() => regraM.mutate(r.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {classificando && (
        <ClassificarDialog
          tx={classificando} companyId={companyId}
          contas={(contasPlano ?? []).filter((a) => a.active)}
          onClose={() => setClassificando(null)} onDone={() => { setClassificando(null); recarregar(); }}
        />
      )}
    </div>
  );
}

function ClassificarDialog({ tx, companyId, contas, onClose, onDone }: {
  tx: Pendente; companyId: string; contas: { id: string; code: string; name: string }[]; onClose: () => void; onDone: () => void;
}) {
  const classificar = useServerFn(classificarTransacao);
  const [acao, setAcao] = useState<Acao>("despesa");
  const [accountId, setAccountId] = useState("");
  const [escopo, setEscopo] = useState<"esta" | "parecidas">("esta");
  const [padrao, setPadrao] = useState((tx.descricao ?? "").trim().slice(0, 40));
  const [limite, setLimite] = useState("");

  const salvar = useMutation({
    mutationFn: () => classificar({ data: {
      companyId, transactionId: tx.id, acao, escopo,
      accountId: acao === "ignorar" ? null : accountId || null,
      ...(escopo === "parecidas" ? { padrao } : {}),
      limiteMensal: limite ? Number(limite.replace(/\./g, "").replace(",", ".")) || null : null,
    } }),
    onSuccess: () => { toast.success("Classificado. O fechamento foi refeito."); onDone(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const falta = acao !== "ignorar" && !accountId;

  return (
    <Dialog open onOpenChange={(o: boolean) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Classificar transação</DialogTitle>
          <DialogDescription>{formatDate(tx.data)} · {tx.descricao} · {formatBRL(Math.abs(Number(tx.valor)))}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>O que é</Label>
            <Select value={acao} onValueChange={(v) => setAcao(v as Acao)}>
              <SelectTrigger aria-label="O que é"><SelectValue /></SelectTrigger>
              <SelectContent>{ACOES.map((a) => <SelectItem key={a} value={a}>{ACAO_LABEL[a]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {acao !== "ignorar" && (
            <div className="space-y-1.5">
              <Label>Conta do plano de contas</Label>
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger aria-label="Conta do plano de contas"><SelectValue placeholder="Escolha a conta" /></SelectTrigger>
                <SelectContent className="max-h-72">{contas.map((c) => <SelectItem key={c.id} value={c.id}>{c.code} · {c.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2">
            <Label>Vale para</Label>
            <RadioGroup value={escopo} onValueChange={(v) => setEscopo(v as "esta" | "parecidas")}>
              <div className="flex items-center gap-2"><RadioGroupItem value="esta" id="esc-esta" /><Label htmlFor="esc-esta" className="font-normal">Só esta transação</Label></div>
              <div className="flex items-center gap-2"><RadioGroupItem value="parecidas" id="esc-par" /><Label htmlFor="esc-par" className="font-normal">Todas as parecidas</Label></div>
            </RadioGroup>
          </div>
          {escopo === "parecidas" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="padrao">Descrição contém</Label>
                <Input id="padrao" value={padrao} maxLength={120} onChange={(e) => setPadrao(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="limite">Limite por mês (opcional)</Label>
                <Input id="limite" inputMode="decimal" placeholder="0,00" value={limite} onChange={(e) => setLimite(e.target.value)} />
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => salvar.mutate()} disabled={salvar.isPending || falta}>
            {salvar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar e refazer o fechamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
