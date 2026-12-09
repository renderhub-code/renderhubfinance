import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertTriangle, CalendarClock, CheckCircle2, Receipt } from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { Card, CardContent } from "@/components/ui/card";
import { Cockpit, MESES, cap, money, short, sign } from "@/components/padrao/DashboardPadrao";
import type { PR } from "@/lib/cashflow-blocks";
import { useCashflowTree, type CashflowNode } from "@/lib/cashflow";
import { useAccounts, useTransactions } from "@/lib/queries";
import { useCompanyStore } from "@/lib/company-store";
import { cn } from "@/lib/utils";

const TIP = { background: "var(--popover)", color: "var(--popover-foreground)", borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 };
const hoje = () => new Date().toISOString().slice(0, 10);
const diasDepois = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const dataBR = (d: string) => d.slice(0, 10).split("-").reverse().join("/");

/**
 * Cockpit da Use Noronha: mesmo desenho das demais empresas, com os números do
 * extrato sincronizado do Bling (os mesmos do Fluxo de Caixa). Aportes e retiradas
 * de sócios entram como financiamento; transferências entre contas não movem o caixa.
 */
export function DashboardNortrip() {
  const { summary, year, isLoading, snapshot, error } = useCashflowTree();
  const { blocks, closing } = useMemo(() => {
    const pr = (cells: { expected: number; realized: number }[], f = 1): PR => ({
      expected: cells.map((c) => f * c.expected), realized: cells.map((c) => f * c.realized),
    });
    return {
      blocks: [
        { key: "in", totals: pr(summary.inflow) },
        { key: "out", totals: pr(summary.outflow, -1) },
        { key: "fin", totals: pr(summary.shareholders) },
      ],
      closing: pr(summary.balance),
    };
  }, [summary]);

  return (
    <Cockpit
      blocks={blocks}
      closing={closing}
      year={year}
      isLoading={isLoading}
      badge={<SyncBadge hasSnapshot={!!snapshot?.hasSnapshot} syncedAt={snapshot?.syncedAt ?? null} />}
      aviso={<>
        {error && <p className="text-sm text-destructive">Não foi possível carregar o caixa: {error.message}</p>}
        {!isLoading && snapshot?.opening == null && <p className="text-xs text-muted-foreground">Saldo inicial do ano ainda não informado no Fluxo de Caixa: o saldo mostra o caixa acumulado no ano.</p>}
      </>}
      extras={(m) => <QuadrosBling m={m} />}
    />
  );
}

/** Quadros que só existem com o Bling: títulos emitidos, categorias, contas em aberto e movimentos do mês. */
function QuadrosBling({ m }: { m: number }) {
  const companyId = useCompanyStore((s) => s.activeCompanyId);
  const businessUnitId = useCompanyStore((s) => s.activeBusinessUnitId);
  const { tree, summary, year, movements } = useCashflowTree();
  // Mesma consulta (e mesmo cache) que o fluxo de caixa usa.
  const { data: txs } = useTransactions(companyId, { businessUnitId });
  const { data: accounts } = useAccounts(companyId);
  const mes = cap(MESES[m] ?? "");
  const ent = summary.inflow[m] ?? { expected: 0, realized: 0 };
  const sai = summary.outflow[m] ?? { expected: 0, realized: 0 };

  const serie = MESES.map((n, i) => ({
    mes: cap(n).slice(0, 3),
    Entradas: summary.inflow[i]?.realized ?? 0,
    Saídas: summary.outflow[i]?.realized ?? 0,
    "Entradas previstas": summary.inflow[i]?.expected ?? 0,
    "Saídas previstas": summary.outflow[i]?.expected ?? 0,
  }));

  // ---- Categorias do mês (folhas do plano de contas) ----
  const { topEnt, topSai } = useMemo(() => {
    const folhas: { nome: string; v: number }[] = [];
    const walk = (ns: CashflowNode[]) => ns.forEach((n) => {
      if (n.level === 2) { const v = n.months[m].realized; if (v) folhas.push({ nome: n.name, v }); }
      walk(n.children);
    });
    walk(tree);
    return {
      topEnt: folhas.filter((f) => f.v > 0).sort((a, b) => b.v - a.v).slice(0, 6),
      topSai: folhas.filter((f) => f.v < 0).map((f) => ({ ...f, v: -f.v })).sort((a, b) => b.v - a.v).slice(0, 6),
    };
  }, [tree, m]);

  // ---- Títulos do Bling: faturado no mês e contas em aberto ----
  const titulos = useMemo(() => {
    const prefixo = `${year}-${String(m + 1).padStart(2, "0")}`;
    const h = hoje(), em30 = diasDepois(30);
    let faturado = 0, compras = 0;
    const aberto = { receber: { vencido: 0, prox: 0, total: 0, nVencido: 0 }, pagar: { vencido: 0, prox: 0, total: 0, nVencido: 0 } };
    for (const t of txs ?? []) {
      if (t.status === "cancelado") continue;
      const valor = Number(t.amount_expected ?? 0) || Number(t.amount_realized ?? 0);
      if (t.entry_date.startsWith(prefixo)) { if (t.type === "entrada") faturado += valor; else compras += valor; }
      if (t.status === "realizado") continue;
      const venc = (t.due_date ?? t.entry_date).slice(0, 10);
      const b = t.type === "entrada" ? aberto.receber : aberto.pagar;
      b.total += valor;
      if (venc < h) { b.vencido += valor; b.nVencido++; } else if (venc <= em30) b.prox += valor;
    }
    return { faturado, compras, aberto };
  }, [txs, year, m]);

  // ---- Movimentos de caixa do mês ----
  const nomeConta = useMemo(() => new Map((accounts ?? []).map((a) => [a.id, a.name])), [accounts]);
  const movsMes = useMemo(() => {
    const prefixo = `${year}-${String(m + 1).padStart(2, "0")}`;
    return movements
      .filter((x) => x.date.startsWith(prefixo) && x.kind !== "adjustment" && x.kind !== "transfer")
      .sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount)
      .slice(0, 10);
  }, [movements, year, m]);

  return (
    <>
            <Card>
              <CardContent className="space-y-3 pt-5">
                <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground"><Receipt className="h-4 w-4" /> Faturado x recebido em {MESES[m]}</div>
                {[{ l: "Títulos emitidos (Bling)", v: titulos.faturado, c: "var(--flow-invest)" }, { l: "Recebido no caixa", v: ent.realized, c: "var(--flow-in)" }].map((x) => {
                  const max = Math.max(titulos.faturado, ent.realized, 1);
                  return (
                    <div key={x.l} className="space-y-1">
                      <div className="flex justify-between text-sm"><span>{x.l}</span><span className="font-medium tabular-nums">{money(x.v)}</span></div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full transition-all duration-500" style={{ width: `${(Math.max(0, x.v) / max) * 100}%`, background: x.c }} /></div>
                    </div>
                  );
                })}
                <p className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
                  {titulos.faturado > 0
                    ? <>O caixa recebeu <strong className="text-foreground tabular-nums">{Math.round((ent.realized / titulos.faturado) * 100)}%</strong> do valor emitido no mês. A diferença é prazo de recebimento ou título ainda em aberto.</>
                    : <>Nenhum título de venda emitido neste mês.</>}
                </p>
              </CardContent>
            </Card>
          {/* Ano: entradas x saídas */}
          <Card>
            <CardContent className="pt-5">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <div className="font-semibold">Entradas x saídas no ano</div>
                  <div className="text-xs text-muted-foreground">Barras cheias: realizado. Barras claras: previsto ainda por acontecer.</div>
                </div>
                <div className="text-sm tabular-nums text-muted-foreground">
                  Acumulado: <strong style={{ color: sign(summary.inflow.reduce((a, x) => a + x.realized, 0) - summary.outflow.reduce((a, x) => a + x.realized, 0)) }}>
                    {money(summary.inflow.reduce((a, x) => a + x.realized, 0) - summary.outflow.reduce((a, x) => a + x.realized, 0))}
                  </strong>
                </div>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={serie} margin={{ top: 8, left: 4, right: 8, bottom: 0 }} barGap={2}>
                    <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis dataKey="mes" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={(v) => short.format(v)} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} width={48} />
                    <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.4 }} formatter={(v) => money(Number(v))} contentStyle={TIP} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                    <ReferenceLine x={mes.slice(0, 3)} stroke="var(--primary)" strokeDasharray="3 3" />
                    <Bar dataKey="Entradas" stackId="e" fill="var(--flow-in)" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="Entradas previstas" stackId="e" fill="var(--flow-in)" fillOpacity={0.3} radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Saídas" stackId="s" fill="var(--flow-out)" />
                    <Bar dataKey="Saídas previstas" stackId="s" fill="var(--flow-out)" fillOpacity={0.3} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Categorias */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Ranking titulo={`Para onde foi o dinheiro em ${MESES[m]}`} itens={topSai} cor="var(--flow-out)" total={sai.realized} vazio="Sem saídas neste mês." />
            <Ranking titulo={`De onde veio o dinheiro em ${MESES[m]}`} itens={topEnt} cor="var(--flow-in)" total={ent.realized} vazio="Sem entradas neste mês." />
          </div>

          {/* Em aberto + movimentos */}
          <div className="grid gap-4 lg:grid-cols-5">
            <Card className="lg:col-span-2">
              <CardContent className="space-y-4 pt-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold"><CalendarClock className="h-4 w-4 text-muted-foreground" /> Contas em aberto</div>
                  <Link to="/lancamentos" className="text-xs font-medium text-primary hover:underline">Ver lançamentos</Link>
                </div>
                <Aberto titulo="A receber" cor="var(--flow-in)" d={titulos.aberto.receber} />
                <Aberto titulo="A pagar" cor="var(--flow-out)" d={titulos.aberto.pagar} />
                <p className="text-[11px] text-muted-foreground">Títulos do Bling ainda não baixados, de todos os anos.</p>
              </CardContent>
            </Card>

            <Card className="lg:col-span-3">
              <CardContent className="pt-5">
                <div className="mb-3 flex items-center justify-between">
                  <div className="font-semibold">Movimentos de caixa de {MESES[m]}</div>
                  <Link to="/fluxo-de-caixa" className="text-xs font-medium text-primary hover:underline">Abrir fluxo de caixa</Link>
                </div>
                {movsMes.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">Nenhum movimento sincronizado neste mês.</p>
                ) : (
                  <ul className="divide-y">
                    {movsMes.map((x, i) => (
                      <li key={i} className="flex items-center gap-3 py-2 text-sm">
                        <span className="w-12 shrink-0 text-xs tabular-nums text-muted-foreground">{dataBR(x.date).slice(0, 5)}</span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{x.description || x.category_name || "—"}</div>
                          <div className="truncate text-xs text-muted-foreground">{x.category_name ?? (x.account_id ? nomeConta.get(x.account_id) : null) ?? "Sem categoria"}{x.kind === "shareholder" ? " · sócios" : ""}</div>
                        </div>
                        <span className={cn("whitespace-nowrap font-medium tabular-nums", x.type === "saida" ? "text-destructive" : "text-positive")}>
                          {x.type === "saida" ? "−" : "+"}{money(x.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
    </>
  );
}

function SyncBadge({ hasSnapshot, syncedAt }: { hasSnapshot: boolean; syncedAt: string | null }) {
  if (!hasSnapshot) {
    return <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive"><AlertTriangle className="h-3.5 w-3.5" /> Caixa do Bling não sincronizado</span>;
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-positive/10 px-2.5 py-1 text-xs font-medium text-positive" title={syncedAt ? new Date(syncedAt).toLocaleString("pt-BR") : undefined}>
      <CheckCircle2 className="h-3.5 w-3.5" /> Bling sincronizado{syncedAt ? ` ${formatDistanceToNow(new Date(syncedAt), { locale: ptBR, addSuffix: true })}` : ""}
    </span>
  );
}

function Ranking({ titulo, itens, cor, total, vazio }: { titulo: string; itens: { nome: string; v: number }[]; cor: string; total: number; vazio: string }) {
  const max = Math.max(1, ...itens.map((i) => i.v));
  return (
    <Card>
      <CardContent className="pt-5">
        <div className="mb-4 font-semibold">{titulo}</div>
        {itens.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{vazio}</p> : (
          <ul className="space-y-3">
            {itens.map((i) => (
              <li key={i.nome} className="space-y-1">
                <div className="flex justify-between gap-3 text-sm">
                  <span className="truncate">{i.nome}</span>
                  <span className="whitespace-nowrap tabular-nums"><strong className="font-medium">{money(i.v)}</strong> <span className="text-xs text-muted-foreground">{total ? Math.round((i.v / total) * 100) : 0}%</span></span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full transition-all duration-500" style={{ width: `${(i.v / max) * 100}%`, background: cor }} /></div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function Aberto({ titulo, cor, d }: { titulo: string; cor: string; d: { vencido: number; prox: number; total: number; nVencido: number } }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-medium">{titulo}</span>
        <span className="text-lg font-semibold tabular-nums" style={{ color: cor }}>{money(d.total)}</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
        <div className={cn("rounded-md px-2 py-1.5", d.vencido > 0 ? "bg-destructive/10 text-destructive" : "bg-muted/60 text-muted-foreground")}>
          Vencido{d.nVencido ? ` (${d.nVencido})` : ""}<div className="font-semibold tabular-nums">{money(d.vencido)}</div>
        </div>
        <div className="rounded-md bg-muted/60 px-2 py-1.5 text-muted-foreground">
          Próximos 30 dias<div className="font-semibold tabular-nums text-foreground">{money(d.prox)}</div>
        </div>
      </div>
    </div>
  );
}
