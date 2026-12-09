import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFinancialStore } from "@/lib/financial-store";
import { useCashFlow } from "@/lib/forecast";
import { useCompanyStore } from "@/lib/company-store";
import { useHubStore } from "@/lib/hub-store";
import { useCashflowTree } from "@/lib/cashflow";
import { findDiscrepancies, rowsFromCashTree, type AnaliseInput, type Discrepancy } from "@/lib/analises";
import { TrendingDown, TrendingUp } from "lucide-react";

export const Route = createFileRoute("/_authenticated/analises")({
  head: () => ({
    meta: [
      { title: "Análises — render.os" },
      { name: "description", content: "Contas com variação acima de 20% sobre a média, mês a mês." },
      { property: "og:title", content: "Análises — render.os" },
      { property: "og:description", content: "Contas com variação acima de 20% sobre a média, mês a mês." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AnalisesPage,
});

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const fmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const money = (v: number) => fmt.format(Math.round(v) || 0);
const pctTxt = (p: number) => `${Math.round(Math.abs(p) * 100)}%`;

function Item({ d, up }: { d: Discrepancy; up: boolean }) {
  const good = d.income ? up : !up;
  const color = good ? "text-positive" : "text-destructive";
  return (
    <li className="rounded-lg border p-3 space-y-1">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium">{d.code} {d.name}</div>
          <div className="text-xs text-muted-foreground">{d.group}</div>
        </div>
        <span className={`shrink-0 text-lg font-semibold tabular-nums ${color}`}>{up ? "+" : "−"}{pctTxt(d.pct)}</span>
      </div>
      <p className="text-sm text-muted-foreground">
        Apresentou {up ? "um aumento" : "uma redução"} de <strong className={color}>{pctTxt(d.pct)}</strong> sobre a média
        {" "}(<span className="tabular-nums">{money(d.value)}</span> no mês x média de <span className="tabular-nums">{money(d.avg)}</span>; diferença de <span className="tabular-nums">{money(d.diff)}</span>).
      </p>
    </li>
  );
}

function AnalisesPage() {
  const padrao = useCashFlow();
  const bling = useCashflowTree();
  // A Use Noronha analisa o caixa sincronizado do Bling; as demais, a estrutura padrão.
  const usaBling = useHubStore((s) => s.activeHubId) === "noronha";
  const { blocks } = padrao;
  const isLoading = usaBling ? bling.isLoading : padrao.isLoading;
  const year = useFinancialStore((s) => s.year);
  const companyId = useCompanyStore((s) => s.activeCompanyId);
  const unitId = useCompanyStore((s) => s.activeBusinessUnitId);
  const [month, setMonth] = useState<number | null>(null);
  useEffect(() => setMonth(null), [companyId, unitId, year]);

  const rows: AnaliseInput[] = useMemo(
    () => usaBling ? rowsFromCashTree(bling.tree) : blocks.flatMap((b) => b.groups.flatMap((g) => g.accounts.map((a) => ({
      code: a.code, name: a.name, group: `${g.code} ${g.name}`, income: b.key === "in", realized: a.values.realized,
    })))),
    [blocks, usaBling, bling.tree],
  );
  let auto = 0;
  for (let i = 11; i >= 0; i--) if (rows.some((r) => r.realized[i] !== 0)) { auto = i; break; }
  const m = month ?? auto;
  const res = useMemo(() => findDiscrepancies(rows, m), [rows, m]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Análises</h1>
          <p className="text-sm text-muted-foreground">Contas de {(MESES[m] ?? "").toLowerCase()} de {year} que variaram mais de 20% sobre a média dos outros meses (realizado).</p>
        </div>
        <Select value={String(m)} onValueChange={(v) => setMonth(Number(v))}>
          <SelectTrigger className="w-44" aria-label="Mês"><SelectValue /></SelectTrigger>
          <SelectContent>
            {MESES.map((n, i) => <SelectItem key={i} value={String(i)}>{n} de {year}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Card key={i} className="h-24 animate-pulse" />)}</div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {[{ l: "Contas analisadas", v: res.analyzed }, { l: "Aumentos acima de 20%", v: res.increases.length }, { l: "Reduções acima de 20%", v: res.decreases.length }].map((k) => (
              <Card key={k.l}><CardContent className="pt-5"><div className="text-xs uppercase tracking-wide text-muted-foreground">{k.l}</div><div className="text-3xl font-semibold tabular-nums">{k.v}</div></CardContent></Card>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {[{ t: "Aumentos acima de 20%", list: res.increases, up: true, Icon: TrendingUp }, { t: "Reduções acima de 20%", list: res.decreases, up: false, Icon: TrendingDown }].map((s) => (
              <Card key={s.t}>
                <CardContent className="pt-5 space-y-3">
                  <div className="flex items-center gap-2 font-semibold"><s.Icon className="h-4 w-4" /> {s.t}</div>
                  {s.list.length ? <ul className="space-y-2">{s.list.map((d) => <Item key={d.code + d.group} d={d} up={s.up} />)}</ul>
                    : <p className="text-sm text-muted-foreground">Nenhuma conta neste mês.</p>}
                </CardContent>
              </Card>
            ))}
          </div>
          {res.noHistory.length > 0 && (
            <Card>
              <CardContent className="pt-5 space-y-2">
                <div className="font-semibold">Sem histórico para comparar</div>
                <ul className="divide-y text-sm">
                  {res.noHistory.map((d) => (
                    <li key={d.code + d.group} className="flex justify-between gap-3 py-2"><span>{d.code} {d.name} <span className="text-muted-foreground">· {d.group}</span></span><span className="tabular-nums">{money(d.value)}</span></li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
