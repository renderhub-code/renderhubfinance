import { useMemo, useState } from "react";
import { Check, Filter, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { isActive, matches, type ColFilter } from "@/lib/lancamentos-filter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useCompanyStore } from "@/lib/company-store";
import {
  useAccountGroups, useAccountMappings, useAccounts, useAccountSubgroups, useTransactions,
  type Transaction,
} from "@/lib/queries";
import { ImportarLancamentos } from "@/components/ImportarLancamentos";
import { EditarLancamento } from "@/components/EditarLancamento";
import { RemoverCopiasZeradas } from "@/components/padrao/RemoverCopiasZeradas";
import { DesfazerImportacao } from "@/components/padrao/DesfazerImportacao";
import { formatBRL, formatDate } from "@/lib/format";

const COLUMNS = [
  "Data do Documento", "Nº do Documento", "Data do Pagamento", "Valor Pago", "Histórico",
  "Descrição", "Categoria", "Conta Financeira", "Banco", "Conta",
];
const KIND: ColFilter["kind"][] = ["date", "text", "date", "range", "text", "text", "set", "set", "set", "set"];

function emptyFilter(k: ColFilter["kind"]): ColFilter {
  if (k === "text") return { kind: "text", q: "" };
  if (k === "date") return { kind: "date", from: "", to: "" };
  if (k === "range") return { kind: "range", min: "", max: "" };
  return { kind: "set", values: [] };
}

export function LancamentosPadrao() {
  const companyId = useCompanyStore((s) => s.activeCompanyId);
  const { data: txs = [], isLoading } = useTransactions(companyId);
  const { data: accounts = [] } = useAccounts(companyId);
  const { data: subgroups = [] } = useAccountSubgroups(companyId);
  const { data: groups = [] } = useAccountGroups(companyId);
  const { data: mappings = [] } = useAccountMappings(companyId);
  const [filters, setFilters] = useState<Record<number, ColFilter>>({});

  const accById = new Map(accounts.map((a) => [a.id, a]));
  const subById = new Map(subgroups.map((s) => [s.id, s]));
  const grpById = new Map(groups.map((g) => [g.id, g]));
  const signedValue = (t: Transaction) => {
    const v = Number(t.amount_realized || t.amount_expected || 0);
    return t.type === "saida" ? -v : v;
  };

  function raw(t: Transaction): (string | number)[] {
    const a = accById.get(t.account_id);
    const g = a ? grpById.get(subById.get(a.subgroup_id)?.group_id ?? "") : undefined;
    return [
      t.entry_date ?? "", t.document_number ?? "", t.settled_date ?? "", signedValue(t),
      t.notes ?? "", t.description ?? "", g ? `${g.code} - ${g.name}` : "",
      a ? `${a.code} - ${a.name}` : "", t.bank ?? "", t.bank_account ?? "",
    ];
  }

  const rows = useMemo(() => txs.map((t) => ({ t, r: raw(t) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [txs, accounts, subgroups, groups]);

  const options = useMemo(() => {
    const o: Record<number, string[]> = {};
    for (let i = 0; i < KIND.length; i++) {
      if (KIND[i] !== "set") continue;
      const s = new Set(rows.map((x) => String(x.r[i] ?? "")));
      o[i] = [...s].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    }
    return o;
  }, [rows]);

  const anyActive = Object.values(filters).some(isActive);
  const filtered = rows.filter((x) => x.r.every((v, i) => matches(filters[i], v)));
  // Realizado e previsto em aberto não se misturam: somar os dois não é caixa de nada.
  const realizedTotal = filtered.reduce((s, x) => (x.t.status === "realizado" ? s + signedValue(x.t) : s), 0);
  const openTotal = filtered.reduce(
    (s, x) => (x.t.status === "previsto" || x.t.status === "atrasado" ? s + signedValue(x.t) : s),
    0,
  );
  const hasOpen = filtered.some((x) => x.t.status === "previsto" || x.t.status === "atrasado");

  function display(r: (string | number)[]) {
    return r.map((v, i) => (KIND[i] === "date" ? formatDate(String(v)) : i === 3 ? formatBRL(Number(v)) : String(v)));
  }

  function setF(i: number, f: ColFilter) { setFilters((s) => ({ ...s, [i]: f })); }

  function FilterBox({ i }: { i: number }) {
    const f = filters[i] ?? emptyFilter(KIND[i] ?? "text");
    const active = isActive(f);
    return (
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" className={"ml-1 h-6 w-6 " + (active ? "text-primary" : "text-muted-foreground")} aria-label={`Filtrar ${COLUMNS[i]}`}>
            <Filter className={"h-3.5 w-3.5 " + (active ? "fill-current" : "")} />
          </Button>
        </PopoverTrigger>
        <PopoverContent className={f.kind === "set" ? "w-80 p-0" : "w-64 space-y-2"} align="start">
          {f.kind === "text" && (
            <Input autoFocus placeholder="Contém..." value={f.q} onChange={(e) => setF(i, { kind: "text", q: e.target.value })} />
          )}
          {f.kind === "date" && (<>
            <label className="text-xs text-muted-foreground">De</label>
            <Input type="date" value={f.from} onChange={(e) => setF(i, { ...f, from: e.target.value })} />
            <label className="text-xs text-muted-foreground">Até</label>
            <Input type="date" value={f.to} onChange={(e) => setF(i, { ...f, to: e.target.value })} />
          </>)}
          {f.kind === "range" && (<>
            <Input placeholder="Mínimo" value={f.min} onChange={(e) => setF(i, { ...f, min: e.target.value })} />
            <Input placeholder="Máximo" value={f.max} onChange={(e) => setF(i, { ...f, max: e.target.value })} />
          </>)}
          {f.kind === "set" && (
            <Command>
              <CommandInput placeholder="Buscar..." />
              <CommandList className="max-h-72">
                <CommandEmpty>Nada encontrado.</CommandEmpty>
                <CommandGroup>
                  <CommandItem onSelect={() => setF(i, { kind: "set", values: [...(options[i] ?? [])] })}>Selecionar todos</CommandItem>
                  <CommandItem onSelect={() => setF(i, { kind: "set", values: [] })}>Limpar</CommandItem>
                </CommandGroup>
                <CommandGroup>
                  {(options[i] ?? []).map((v) => (
                    <CommandItem key={v || "__vazio"} value={v || "(vazio)"} onSelect={() => {
                      const s = new Set(f.values); s.has(v) ? s.delete(v) : s.add(v);
                      setF(i, { kind: "set", values: [...s] });
                    }}>
                      <Check className={"h-4 w-4 mr-2 " + (f.values.includes(v) ? "opacity-100" : "opacity-0")} />
                      {v || "(vazio)"}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          )}
          {f.kind !== "set" && (
            <Button variant="ghost" size="sm" className="w-full" onClick={() => setF(i, emptyFilter(f.kind))}>Limpar</Button>
          )}
        </PopoverContent>
      </Popover>
    );
  }

  const stickyHead = "sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]";
  const stickyFoot = "sticky bottom-0 z-10 bg-card shadow-[inset_0_1px_0_var(--border)] font-semibold";

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Lançamentos</h1>
          <p className="text-sm text-muted-foreground">
            Registro de documentos e pagamentos conforme princípio da competência e caixa.
          </p>
        </div>
        <ImportarLancamentos companyId={companyId} accounts={accounts} mappings={mappings} />
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap space-y-0">
          <CardTitle className="text-base">Documentos</CardTitle>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-sm text-muted-foreground">
              {filtered.length} lançamento(s) · Realizado {formatBRL(realizedTotal)}
              {hasOpen && <> · Previsto em aberto {formatBRL(openTotal)}</>}
            </span>
            <RemoverCopiasZeradas txs={txs} />
            {companyId && <DesfazerImportacao txs={txs} />}
            {anyActive && (
              <Button variant="outline" size="sm" onClick={() => setFilters({})}>
                <X className="h-4 w-4 mr-2" />Limpar filtros
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-auto max-h-[calc(100vh-16rem)] rounded-md border" aria-label="Documentos financeiros">
          <table className="w-full caption-bottom text-sm">
            <TableHeader>
              <TableRow>
                {COLUMNS.map((c, i) => (
                  <TableHead key={c} className={stickyHead + " whitespace-nowrap" + (i === 3 ? " text-right" : "")}>
                    {c}{FilterBox({ i })}
                  </TableHead>
                ))}
                <TableHead className={stickyHead + " w-10"} />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={COLUMNS.length + 1} className="text-muted-foreground">Carregando...</TableCell></TableRow>
              ) : filtered.length === 0 ? (
                <TableRow><TableCell colSpan={COLUMNS.length + 1} className="text-muted-foreground">Nenhum lançamento.</TableCell></TableRow>
              ) : (
                filtered.map(({ t, r }) => (
                  <TableRow key={t.id}>
                    {display(r).map((v, i) => (
                      <TableCell key={i} className={(i === 3 ? "text-right " : "") + "whitespace-nowrap"}>{v || "—"}</TableCell>
                    ))}
                    <TableCell className="py-0">
                      <EditarLancamento tx={t} accounts={accounts.filter((a) => a.company_id === t.company_id)} />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
            {anyActive && (
              <tfoot>
                <tr>
                  <td colSpan={3} className={stickyFoot + " p-2 whitespace-nowrap"}>Subtotal ({filtered.length})</td>
                  <td className={stickyFoot + " p-2 text-right whitespace-nowrap"}>
                    {formatBRL(realizedTotal)}
                    {hasOpen && <span className="text-muted-foreground"> · previsto {formatBRL(openTotal)}</span>}
                  </td>
                  <td colSpan={COLUMNS.length - 3} className={stickyFoot + " p-2"} />
                </tr>
              </tfoot>
            )}
          </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
