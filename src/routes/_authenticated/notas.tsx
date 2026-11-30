import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  Check,
  ListChecks,
  Loader2,
  Pin,
  PinOff,
  Plus,
  Search,
  StickyNote,
  Trash2,
  X,
  DatabaseZap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PageHeader } from "@/components/os/page";
import { Notice } from "@/components/comex/ui";
import {
  CORES,
  camposDe,
  feitos,
  notaVazia,
  novoItem,
  pendentes,
  useNotas,
  type CorNota,
  type ItemNota,
  type Nota,
} from "@/os/notas";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/notas")({
  head: () => ({ meta: [{ title: "Notas — render.os" }] }),
  component: NotasPage,
});

function diasAte(data: string): number {
  const [y, m, d] = data.split("-").map(Number);
  const h = new Date();
  return Math.round(
    (Date.UTC(y!, m! - 1, d!) - Date.UTC(h.getFullYear(), h.getMonth(), h.getDate())) / 86_400_000,
  );
}
function rotuloPrazo(data: string): { texto: string; tom: "atrasada" | "hoje" | "breve" | "ok" } {
  const n = diasAte(data);
  const [y, m, d] = data.split("-");
  if (n < 0) return { texto: `Atrasada · ${d}/${m}`, tom: "atrasada" };
  if (n === 0) return { texto: "Hoje", tom: "hoje" };
  if (n === 1) return { texto: "Amanhã", tom: "breve" };
  if (n <= 7) return { texto: `Em ${n} dias · ${d}/${m}`, tom: "breve" };
  return { texto: `${d}/${m}/${y}`, tom: "ok" };
}

/** Rascunho vazio para o editor; só vai ao banco quando tiver conteúdo. */
const rascunho = (lista: boolean): Nota => ({
  id: "",
  titulo: "",
  texto: "",
  itens: lista ? [novoItem()] : [],
  cor: "padrao",
  prazo: null,
  fixada: false,
  arquivada: false,
  criado_em: "",
  atualizado_em: "",
});

function NotasPage() {
  const { notas, isLoading, error, criar, atualizar, excluir } = useNotas();
  const [aba, setAba] = useState<"ativas" | "arquivadas">("ativas");
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<Nota | null>(null);

  const filtradas = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return notas.filter(
      (n) =>
        n.arquivada === (aba === "arquivadas") &&
        (!b ||
          n.titulo.toLowerCase().includes(b) ||
          n.texto.toLowerCase().includes(b) ||
          n.itens.some((i) => i.texto.toLowerCase().includes(b))),
    );
  }, [notas, aba, busca]);
  const fixadas = filtradas.filter((n) => n.fixada);
  const outras = filtradas.filter((n) => !n.fixada);

  const ativas = notas.filter((n) => !n.arquivada);
  const tarefasAbertas = ativas.reduce((a, n) => a + pendentes(n).length, 0);
  const atrasadas = ativas.filter(
    (n) => n.prazo && diasAte(n.prazo) < 0 && (pendentes(n).length > 0 || !n.itens.length),
  ).length;
  const hoje = ativas.filter((n) => n.prazo && diasAte(n.prazo) === 0).length;

  async function fecharEditor(n: Nota) {
    setAberta(null);
    if (!n.id) {
      if (!notaVazia(n)) await criar(camposDe(n));
      return;
    }
    const original = notas.find((x) => x.id === n.id);
    if (notaVazia(n)) {
      await excluir(n.id);
      return;
    }
    if (original && JSON.stringify(camposDe(original)) !== JSON.stringify(camposDe(n)))
      await atualizar(n.id, camposDe(n));
  }

  function alternarItem(n: Nota, item: ItemNota) {
    void atualizar(n.id, {
      itens: n.itens.map((i) => (i.id === item.id ? { ...i, feito: !i.feito } : i)),
    });
  }

  if (error) {
    return (
      <Notice icon={DatabaseZap} title="As notas ainda não estão no banco">
        Rode o SQL <code className="rounded bg-muted px-1">0011_notas_pessoais</code> no SQL Editor
        do Supabase e recarregue a página.
        <span className="mt-2 block text-xs opacity-70">
          Detalhe: {(error as { message?: string }).message ?? String(error)}
        </span>
      </Notice>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        eyebrow="Pessoal"
        title="Minhas notas"
        description="Anotações e checklists de tarefas só seus. Ninguém mais vê."
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg border bg-background p-0.5 text-sm">
          {(["ativas", "arquivadas"] as const).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => setAba(a)}
              className={cn(
                "rounded-md px-3 py-1.5",
                aba === a ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {a === "ativas" ? "Notas" : "Arquivadas"}
            </button>
          ))}
        </div>
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Buscar nas notas"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <div className="ml-auto flex flex-wrap gap-2 text-xs">
          <span className="rounded-full border bg-background px-3 py-1">
            <b className="tabular-nums">{tarefasAbertas}</b> tarefa(s) em aberto
          </span>
          {hoje > 0 && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-900">
              <b>{hoje}</b> para hoje
            </span>
          )}
          {atrasadas > 0 && (
            <span className="rounded-full bg-red-100 px-3 py-1 text-red-800">
              <b>{atrasadas}</b> atrasada(s)
            </span>
          )}
        </div>
      </div>

      {aba === "ativas" && (
        <div className="mx-auto mb-8 flex max-w-xl items-center gap-1 rounded-xl border bg-background px-2 py-1.5 shadow-sm">
          <button
            type="button"
            onClick={() => setAberta(rascunho(false))}
            className="flex-1 px-2 py-1.5 text-left text-sm text-muted-foreground"
          >
            Criar uma nota…
          </button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Nova lista de tarefas"
                onClick={() => setAberta(rascunho(true))}
              >
                <ListChecks className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Nova lista de tarefas</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Nova nota"
                onClick={() => setAberta(rascunho(false))}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Nova nota</TooltipContent>
          </Tooltip>
        </div>
      )}

      {isLoading ? (
        <div className="grid min-h-[30vh] place-items-center text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : !filtradas.length ? (
        <div className="grid min-h-[30vh] place-items-center text-center text-sm text-muted-foreground">
          <div>
            <StickyNote className="mx-auto mb-3 h-10 w-10 opacity-30" strokeWidth={1.5} />
            {busca
              ? "Nenhuma nota com esse texto."
              : aba === "ativas"
                ? "Suas notas e listas de tarefas aparecem aqui."
                : "Nenhuma nota arquivada."}
          </div>
        </div>
      ) : (
        <>
          {fixadas.length > 0 && (
            <Grade titulo="Fixadas" notas={fixadas} onAbrir={setAberta} onItem={alternarItem} />
          )}
          {outras.length > 0 && (
            <Grade
              titulo={fixadas.length ? "Outras" : undefined}
              notas={outras}
              onAbrir={setAberta}
              onItem={alternarItem}
            />
          )}
        </>
      )}

      {aberta && (
        <Editor
          inicial={aberta}
          onFechar={(n) => void fecharEditor(n)}
          onExcluir={(id) => {
            setAberta(null);
            if (id) void excluir(id);
          }}
        />
      )}
    </div>
  );
}

function Grade({
  titulo,
  notas,
  onAbrir,
  onItem,
}: {
  titulo?: string;
  notas: Nota[];
  onAbrir: (n: Nota) => void;
  onItem: (n: Nota, i: ItemNota) => void;
}) {
  return (
    <section className="mb-8">
      {titulo && (
        <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {titulo}
        </h2>
      )}
      <div className="gap-4 [column-fill:_balance] sm:columns-2 lg:columns-3 xl:columns-4">
        {notas.map((n) => (
          <Cartao key={n.id} n={n} onAbrir={() => onAbrir(n)} onItem={(i) => onItem(n, i)} />
        ))}
      </div>
    </section>
  );
}

function Cartao({
  n,
  onAbrir,
  onItem,
}: {
  n: Nota;
  onAbrir: () => void;
  onItem: (i: ItemNota) => void;
}) {
  const abertos = pendentes(n);
  const prontos = feitos(n);
  const total = abertos.length + prontos.length;
  const prazo = n.prazo ? rotuloPrazo(n.prazo) : null;
  const concluida = total > 0 && abertos.length === 0;
  return (
    <article
      onClick={onAbrir}
      className={cn(
        "mb-4 cursor-pointer break-inside-avoid rounded-xl border p-4 transition-shadow hover:shadow-md",
        CORES[n.cor]?.card ?? "bg-background",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        {n.titulo && (
          <h3
            className={cn(
              "text-sm font-semibold leading-snug",
              concluida && "text-muted-foreground line-through",
            )}
          >
            {n.titulo}
          </h3>
        )}
        {n.fixada && <Pin className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
      </div>
      {n.texto && (
        <p className="mt-1.5 line-clamp-[10] whitespace-pre-wrap text-sm text-foreground/80">
          {n.texto}
        </p>
      )}
      {total > 0 && (
        <ul className="mt-2 space-y-1">
          {abertos.slice(0, 8).map((i) => (
            <li key={i.id} className="flex items-start gap-2 text-sm">
              <Checkbox
                className="mt-0.5"
                checked={false}
                onClick={(e) => e.stopPropagation()}
                onCheckedChange={() => onItem(i)}
                aria-label={`Concluir ${i.texto}`}
              />
              <span className="leading-snug">{i.texto}</span>
            </li>
          ))}
          {abertos.length > 8 && (
            <li className="pl-6 text-xs text-muted-foreground">+{abertos.length - 8} itens</li>
          )}
          {prontos.length > 0 && (
            <li className="pl-6 text-xs text-muted-foreground">{prontos.length} concluído(s)</li>
          )}
        </ul>
      )}
      {(total > 0 || prazo) && (
        <div className="mt-3 flex items-center gap-2">
          {total > 0 && (
            <div className="flex flex-1 items-center gap-2">
              <div className="h-1 flex-1 rounded-full bg-foreground/10">
                <div
                  className="h-1 rounded-full bg-emerald-500"
                  style={{ width: `${(prontos.length / total) * 100}%` }}
                />
              </div>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {prontos.length}/{total}
              </span>
            </div>
          )}
          {prazo && (
            <span
              className={cn(
                "flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]",
                concluida
                  ? "bg-foreground/5 text-muted-foreground"
                  : prazo.tom === "atrasada"
                    ? "bg-red-100 text-red-800"
                    : prazo.tom === "hoje"
                      ? "bg-amber-100 text-amber-900"
                      : "bg-foreground/5 text-muted-foreground",
              )}
            >
              <CalendarClock className="h-3 w-3" />
              {prazo.texto}
            </span>
          )}
        </div>
      )}
    </article>
  );
}

function Editor({
  inicial,
  onFechar,
  onExcluir,
}: {
  inicial: Nota;
  onFechar: (n: Nota) => void;
  onExcluir: (id: string) => void;
}) {
  const [n, setN] = useState<Nota>(inicial);
  const [novo, setNovo] = useState("");
  const refs = useRef(new Map<string, HTMLInputElement>());
  const [foco, setFoco] = useState<string | null>(null);
  const set = (p: Partial<Nota>) => setN((x) => ({ ...x, ...p }));

  useEffect(() => {
    if (foco) {
      refs.current.get(foco)?.focus();
      setFoco(null);
    }
  }, [foco, n.itens]);

  const setItem = (id: string, p: Partial<ItemNota>) =>
    set({ itens: n.itens.map((i) => (i.id === id ? { ...i, ...p } : i)) });
  const removerItem = (id: string) => set({ itens: n.itens.filter((i) => i.id !== id) });
  function inserirDepois(id: string) {
    const item = novoItem();
    const idx = n.itens.findIndex((i) => i.id === id);
    const itens = [...n.itens];
    itens.splice(idx + 1, 0, item);
    set({ itens });
    setFoco(item.id);
  }
  function adicionar() {
    if (!novo.trim()) return;
    set({ itens: [...n.itens, novoItem(novo.trim())] });
    setNovo("");
  }
  /** Transforma o texto em checklist (uma linha = uma tarefa). */
  function textoParaLista() {
    const linhas = n.texto
      .split("\n")
      .map((l) => l.replace(/^\s*([-*•]|\[ ?\]|\d+[.)])\s*/, "").trim())
      .filter(Boolean);
    set({
      texto: "",
      itens: [...n.itens.filter((i) => i.texto.trim()), ...linhas.map((l) => novoItem(l))],
    });
  }

  const abertos = n.itens.filter((i) => !i.feito);
  const prontos = n.itens.filter((i) => i.feito);
  const fechar = () =>
    onFechar({ ...n, itens: novo.trim() ? [...n.itens, novoItem(novo.trim())] : n.itens });

  const linhaItem = (i: ItemNota) => (
    <li key={i.id} className="group flex items-center gap-2">
      <Checkbox
        checked={i.feito}
        onCheckedChange={(v) => setItem(i.id, { feito: v === true })}
        aria-label="Concluída"
      />
      <input
        ref={(el) => {
          if (el) refs.current.set(i.id, el);
          else refs.current.delete(i.id);
        }}
        value={i.texto}
        onChange={(e) => setItem(i.id, { texto: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            inserirDepois(i.id);
          }
          if (e.key === "Backspace" && !i.texto) {
            e.preventDefault();
            const idx = n.itens.findIndex((x) => x.id === i.id);
            removerItem(i.id);
            const ant = n.itens[idx - 1];
            if (ant) setFoco(ant.id);
          }
        }}
        className={cn(
          "min-w-0 flex-1 bg-transparent py-1 text-sm outline-none",
          i.feito && "text-muted-foreground line-through",
        )}
        placeholder="Tarefa"
      />
      <button
        type="button"
        onClick={() => removerItem(i.id)}
        className="p-1 text-muted-foreground opacity-0 hover:text-foreground group-hover:opacity-100"
        aria-label="Remover tarefa"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </li>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent
        className={cn("max-h-[90vh] gap-0 overflow-y-auto p-0 sm:max-w-xl", CORES[n.cor]?.card)}
      >
        <DialogTitle className="sr-only">{n.titulo || "Nota"}</DialogTitle>
        <div className="space-y-2 p-5 pb-3">
          <div className="flex items-center gap-2 pr-6">
            <Input
              value={n.titulo}
              onChange={(e) => set({ titulo: e.target.value })}
              placeholder="Título"
              className="h-auto border-0 bg-transparent px-0 text-base font-semibold shadow-none focus-visible:ring-0"
            />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0"
                  onClick={() => set({ fixada: !n.fixada })}
                  aria-label={n.fixada ? "Desafixar" : "Fixar"}
                >
                  {n.fixada ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{n.fixada ? "Desafixar" : "Fixar no topo"}</TooltipContent>
            </Tooltip>
          </div>
          <Textarea
            value={n.texto}
            onChange={(e) => set({ texto: e.target.value })}
            placeholder={n.itens.length ? "Observações" : "Escreva uma nota…"}
            rows={n.itens.length ? 2 : 6}
            className="resize-none border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
            autoFocus={!inicial.id && !n.itens.length}
          />

          <ul className="space-y-0.5">{abertos.map(linhaItem)}</ul>
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-muted-foreground" />
            <input
              value={novo}
              onChange={(e) => setNovo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  adicionar();
                }
              }}
              placeholder="Adicionar tarefa"
              className="min-w-0 flex-1 bg-transparent py-1 text-sm outline-none"
              autoFocus={!inicial.id && n.itens.length > 0}
            />
          </div>
          {prontos.length > 0 && (
            <div className="border-t pt-2">
              <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Check className="h-3.5 w-3.5" />
                {prontos.length} concluída(s)
              </div>
              <ul className="space-y-0.5">{prontos.map(linhaItem)}</ul>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 border-t px-3 py-2">
          <div className="flex items-center gap-1 pr-2">
            {(Object.keys(CORES) as CorNota[]).map((c) => (
              <button
                key={c}
                type="button"
                title={CORES[c].nome}
                aria-label={`Cor ${CORES[c].nome}`}
                onClick={() => set({ cor: c })}
                className={cn(
                  "h-5 w-5 rounded-full border",
                  CORES[c].dot,
                  n.cor === c && "ring-2 ring-foreground/40 ring-offset-1",
                )}
              />
            ))}
          </div>
          <label className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-foreground/5">
            <CalendarClock className="h-4 w-4" />
            <input
              type="date"
              value={n.prazo ?? ""}
              onChange={(e) => set({ prazo: e.target.value || null })}
              className="bg-transparent outline-none"
              aria-label="Prazo"
            />
          </label>
          {n.texto.trim() && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={textoParaLista}>
                  <ListChecks className="mr-1 h-4 w-4" />
                  Virar checklist
                </Button>
              </TooltipTrigger>
              <TooltipContent>Cada linha do texto vira uma tarefa</TooltipContent>
            </Tooltip>
          )}
          <div className="ml-auto flex items-center gap-1">
            {inicial.id && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => onFechar({ ...n, arquivada: !n.arquivada })}
                    aria-label={n.arquivada ? "Desarquivar" : "Arquivar"}
                  >
                    {n.arquivada ? (
                      <ArchiveRestore className="h-4 w-4" />
                    ) : (
                      <Archive className="h-4 w-4" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{n.arquivada ? "Desarquivar" : "Arquivar"}</TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 hover:text-destructive"
                  aria-label="Excluir"
                  onClick={() => {
                    if (!inicial.id || confirm("Excluir esta nota? Não dá para desfazer."))
                      onExcluir(inicial.id);
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Excluir</TooltipContent>
            </Tooltip>
            <Button size="sm" variant="ghost" onClick={fechar}>
              Fechar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
