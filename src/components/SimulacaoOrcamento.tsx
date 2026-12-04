import { Fragment, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Plus, Minus, Play, Undo2, Save, Filter } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAccounts, useAccountGroups, useAccountSubgroups, useTransactions } from "@/lib/queries";
import { applyAccountSimulation, revertSimulation } from "@/lib/simulations.functions";
import { useFinEdit } from "@/os/acessos";
import { lineTotal } from "@/lib/account-simulation";
import { monthlyAverages, unitKind, UNIT_LABEL, BUDGET_BASE_YEAR, BUDGET_YEAR, type UnitKind } from "@/lib/budget";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TableSkeleton } from "@/components/skeletons";
import { cn } from "@/lib/utils";

const BASE_YEAR = BUDGET_BASE_YEAR;
const YEAR = BUDGET_YEAR;
const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"].map((m) => `${m}/27`);
const fmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const show = (v: number) => (v === 0 ? "–" : fmt.format(v));

type Row = { value: number; qty: number[] };
type Grid = Record<string, Row>;
type Acc = { id: string; code: string; name: string; kind: UnitKind };

export function SimulacaoOrcamento({ companyId }: { companyId: string }) {
  const qc = useQueryClient();
  const canEdit = useFinEdit("fin.simulacoes");
  const { data: accounts } = useAccounts(companyId);
  const { data: groups } = useAccountGroups(companyId);
  const { data: subgroups } = useAccountSubgroups(companyId);
  const { data: baseTxs } = useTransactions(companyId, { from: `${BASE_YEAR}-01-01`, to: `${BASE_YEAR}-12-31`, status: "realizado" });
  const simName = `Orçamento ${YEAR}`;

  const simQuery = useQuery({
    queryKey: ["sim_orcamento", companyId, YEAR],
    queryFn: async () => {
      const { data, error } = await supabase.from("simulations").select("*")
        .eq("company_id", companyId).eq("year", YEAR).eq("name", simName).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const sim = simQuery.data;

  const linesQuery = useQuery({
    queryKey: ["sim_orcamento_lines", sim?.id],
    enabled: !!sim?.id,
    queryFn: async () => {
      if (!sim) return [];
      const { data, error } = await supabase.from("simulation_lines")
        .select("id,account_id,month,qty_expected,unit_price").eq("simulation_id", sim.id);
      if (error) throw error;
      return data;
    },
  });

  const averages = useMemo(() => monthlyAverages(baseTxs ?? []), [baseTxs]);

  const tree = useMemo(() => {
    const gById = new Map((groups ?? []).map((g) => [g.id, g]));
    const gBySub = new Map((subgroups ?? []).map((s) => [s.id, s.group_id]));
    const map = new Map<string, { id: string; code: string; name: string; accounts: Acc[] }>();
    const saved = new Set((linesQuery.data ?? []).map((l) => l.account_id));
    const sorted = (accounts ?? []).filter((a) => averages.has(a.id) || saved.has(a.id))
      .sort((a, b) => a.code.localeCompare(b.code, "pt-BR", { numeric: true }));
    for (const a of sorted) {
      const g = gById.get(gBySub.get(a.subgroup_id) ?? "");
      if (!g) continue;
      let row = map.get(g.id);
      if (!row) { row = { id: g.id, code: g.code, name: g.name, accounts: [] }; map.set(g.id, row); }
      row.accounts.push({ id: a.id, code: a.code, name: a.name, kind: unitKind(a.type as "entrada" | "saida", g.name) });
    }
    return [...map.values()].sort((a, b) => a.code.localeCompare(b.code, "pt-BR", { numeric: true }));
  }, [accounts, groups, subgroups, averages, linesQuery.data]);

  const [grid, setGrid] = useState<Grid>({});
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!accounts || !baseTxs || (sim && !linesQuery.data)) return;
    const g: Grid = {};
    for (const [acc, avg] of averages) g[acc] = { value: avg, qty: Array(12).fill(0) };
    for (const l of linesQuery.data ?? []) {
      const r = (g[l.account_id] ??= { value: 0, qty: Array(12).fill(0) });
      const i = Number(l.month) - 1;
      if (i >= 0 && i < 12) r.qty[i] = Number(l.qty_expected ?? 0);
      r.value = Number(l.unit_price ?? 0);
    }
    setGrid(g);
  }, [accounts, baseTxs, averages, sim, linesQuery.data]);

  const rowOf = (id: string): Row => grid[id] ?? { value: 0, qty: Array(12).fill(0) };
  const totalOf = (id: string, m: number) => { const r = rowOf(id); return lineTotal(r.qty[m] ?? 0, r.value); };
  const setQty = (id: string, m: number, v: number) => setGrid((p) => {
    const r = p[id] ?? { value: 0, qty: Array(12).fill(0) };
    const qty = [...r.qty]; qty[m] = v; return { ...p, [id]: { ...r, qty } };
  });
  const setValue = (id: string, v: number) => setGrid((p) => ({ ...p, [id]: { ...(p[id] ?? { qty: Array(12).fill(0) }), value: v } }));

  const createSim = useMutation({
    mutationFn: async () => {
      if (!canEdit) throw new Error("Sem permissão para editar simulações");
      const { data: u } = await supabase.auth.getUser();
      const { error } = await supabase.from("simulations").insert({
        company_id: companyId, name: simName, kind: "despesa", year: YEAR, status: "rascunho", created_by: u.user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sim_orcamento", companyId, YEAR] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!sim || !canEdit) throw new Error("Sem permissão para editar este orçamento");
      const savedIds = new Map((linesQuery.data ?? []).map((l) => [`${l.account_id}|${l.month}`, l.id]));
      const payload = Object.entries(grid).flatMap(([accId, r]) =>
        r.qty.map((q, i) => ({
          ...(() => { const id = savedIds.get(`${accId}|${i + 1}`); return id ? { id } : {}; })(),
          simulation_id: sim.id, account_id: accId, month: i + 1, group_key: accId,
          qty_expected: q, unit_price: r.value, amount: lineTotal(q, r.value),
        })).filter((l) => l.id || l.qty_expected !== 0 || l.unit_price !== 0),
      );
      for (let i = 0; i < payload.length; i += 500) {
        const { error } = await supabase.from("simulation_lines").upsert(payload.slice(i, i + 500));
        if (error) throw error;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sim_orcamento_lines", sim?.id] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const applyFn = useServerFn(applyAccountSimulation);
  const revertFn = useServerFn(revertSimulation);
  const apply = useMutation({
    mutationFn: async () => {
      if (!sim || !canEdit) throw new Error("Sem permissão para aplicar este orçamento");
      await save.mutateAsync(); return applyFn({ data: { simulationId: sim.id } });
    },
    onSuccess: (r) => {
      toast.success(`Aplicado ao Fluxo de Caixa ${YEAR} (${r.inserted} lançamentos previstos)`);
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["sim_orcamento", companyId, YEAR] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const revert = useMutation({
    mutationFn: async () => {
      if (!sim || !canEdit) throw new Error("Sem permissão para reverter este orçamento");
      return revertFn({ data: { simulationId: sim.id } });
    },
    onSuccess: () => {
      toast.success("Aplicação revertida");
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["sim_orcamento", companyId, YEAR] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (simQuery.isLoading || (sim && linesQuery.isLoading)) return <TableSkeleton />;
  if (simQuery.error || linesQuery.error) return <p role="alert" className="text-destructive">Não foi possível carregar o orçamento. Tente novamente.</p>;
  if (!sim) {
    return (
      <Card><CardContent className="py-10 text-center space-y-3">
        <p className="text-sm text-muted-foreground">Nenhum orçamento para {YEAR}. As contas com valor lançado em {BASE_YEAR} serão listadas.</p>
        <Button onClick={() => createSim.mutate()} disabled={!canEdit || createSim.isPending}>Criar Orçamento {YEAR}</Button>
      </CardContent></Card>
    );
  }

  const allAccs = tree.flatMap((g) => g.accounts);
  const visible = tree.map((g) => ({ ...g, accounts: g.accounts.filter((a) => !hidden.has(a.id)) })).filter((g) => g.accounts.length);
  const toggle = (id: string) => setCollapsed((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const busy = !canEdit || save.isPending || apply.isPending || revert.isPending;
  const inputCls = "h-7 w-16 rounded border border-input bg-background px-1 text-right text-xs focus:outline-none focus:ring-1 focus:ring-ring";
  const stickyL = "md:sticky md:left-0 z-10 min-w-[160px] max-w-[160px] md:min-w-[240px] md:max-w-[240px]";
  const stickyV = "md:sticky md:left-[240px] z-10 min-w-[150px] max-w-[150px]";

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-base flex items-center gap-2">
          {simName}
          <Badge variant={sim.status === "aplicada" ? "default" : "secondary"}>{sim.status === "aplicada" ? "Aplicado" : "Rascunho"}</Badge>
        </CardTitle>
        <div className="flex flex-wrap gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button size="sm" variant="outline"><Filter className="h-4 w-4 mr-1" />Contas ({allAccs.length - hidden.size}/{allAccs.length})</Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 p-2">
              <div className="flex justify-between pb-2 text-xs">
                <Button size="sm" variant="ghost" onClick={() => setHidden(new Set())}>Selecionar todas</Button>
                <Button size="sm" variant="ghost" onClick={() => setHidden(new Set(allAccs.map((a) => a.id)))}>Limpar</Button>
              </div>
              <div className="max-h-72 overflow-auto space-y-1">
                {allAccs.map((a) => (
                  <label key={a.id} className="flex items-center gap-2 text-xs cursor-pointer">
                    <Checkbox checked={!hidden.has(a.id)} onCheckedChange={() => setHidden((p) => { const n = new Set(p); n.has(a.id) ? n.delete(a.id) : n.add(a.id); return n; })} />
                    <span className="truncate">{a.code} {a.name}</span>
                  </label>
                ))}
              </div>
            </PopoverContent>
          </Popover>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => save.mutate(undefined, { onSuccess: () => toast.success("Orçamento salvo") })}>
            {save.isPending ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}Salvar
          </Button>
          <Button size="sm" disabled={busy} onClick={() => apply.mutate()}>
            {apply.isPending ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Play className="h-4 w-4 mr-1" />}Aplicar ao Fluxo de Caixa
          </Button>
          <Button size="sm" variant="ghost" disabled={busy || sim.status !== "aplicada"} onClick={() => revert.mutate()}>
            <Undo2 className="h-4 w-4 mr-1" />Reverter
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {visible.length === 0 && <p className="py-4 text-sm text-muted-foreground">Nenhuma conta com realizado em {BASE_YEAR} ou orçamento salvo.</p>}
        <p className="mb-2 text-xs text-muted-foreground">Base realizada: {BASE_YEAR} · Orçamento: {YEAR}</p>
        <div className="max-h-[70vh] overflow-auto rounded border" aria-label="Orçamento mensal">
          <table className="w-max border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className={cn(stickyL, "sticky top-0 z-30 bg-card border-b p-2 text-left")}>Conta</th>
                <th className={cn(stickyV, "sticky top-0 z-30 bg-card border-b border-l p-2 text-right")}>Ticket Médio / Headcount/PJ</th>
                {MONTHS.map((m) => <th key={m} className="sticky top-0 z-20 bg-card border-b border-l p-2 text-center min-w-[72px]">{m}</th>)}
                <th className="sticky top-0 z-20 bg-card border-b border-l p-2 text-right">Total ano</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((g) => {
                const gTot = MONTHS.map((_, m) => g.accounts.reduce((s, a) => s + totalOf(a.id, m), 0));
                const open = !collapsed.has(g.id);
                return (
                  <Fragment key={g.id}>
                    <tr className="bg-row-group font-semibold">
                      <td className={cn(stickyL, "bg-row-group border-b p-2")}>
                        <Button variant="ghost" size="sm" className="h-auto whitespace-normal p-0 text-left text-xs" aria-label={`Alternar ${g.name}`} onClick={() => toggle(g.id)}>
                          {open ? <Minus className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                          {g.code} — {g.name}
                        </Button>
                      </td>
                      <td className={cn(stickyV, "bg-row-group border-b border-l")} />
                      {gTot.map((t, m) => <td key={m} className="border-b border-l p-1 text-right tabular-nums">{show(t)}</td>)}
                      <td className="border-b border-l p-2 text-right tabular-nums">{show(gTot.reduce((a, b) => a + b, 0))}</td>
                    </tr>
                    {open && g.accounts.map((a) => {
                      const r = rowOf(a.id);
                      const year = r.qty.reduce((s, q) => s + lineTotal(q, r.value), 0);
                      return (
                        <tr key={a.id} className="hover:bg-muted/40">
                          <td className={cn(stickyL, "bg-card border-b p-2 pl-6 truncate")} title={`${a.code} ${a.name}`}>{a.code} {a.name}</td>
                          <td className={cn(stickyV, "bg-card border-b border-l p-1")}>
                            <div className="flex flex-col items-end gap-0.5">
                              <span className="text-[10px] text-muted-foreground">{UNIT_LABEL[a.kind]}</span>
                              <input type="number" disabled={busy} step="any" aria-label={`${UNIT_LABEL[a.kind]} ${a.code}`} className={cn(inputCls, "w-28")} value={r.value || ""} onChange={(e) => setValue(a.id, Number(e.target.value) || 0)} />
                            </div>
                          </td>
                          {r.qty.map((q, m) => (
                            <td key={m} className="border-b border-l p-0.5 text-center">
                              <input type="number" disabled={busy} step="any" aria-label={`Quantidade ${a.code} ${MONTHS[m]}`} className={inputCls} value={q || ""} onChange={(e) => setQty(a.id, m, Number(e.target.value) || 0)} />
                              <div className="text-[10px] text-muted-foreground tabular-nums">{show(lineTotal(q, r.value))}</div>
                            </td>
                          ))}
                          <td className="border-b border-l p-2 text-right font-medium tabular-nums">{show(year)}</td>
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
