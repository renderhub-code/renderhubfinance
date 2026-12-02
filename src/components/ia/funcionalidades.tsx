import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Progresso } from "@/components/ia/ui";
import {
  andamento,
  atrasada,
  FUNC_STATUS,
  hojeIso,
  idb,
  useFuncionalidades,
  useInvalidateIa,
  type Funcionalidade,
  type FuncStatus,
} from "@/os/ia/data";
import { cn } from "@/lib/utils";

/** Funcionalidades de um projeto: o que já foi entregue, o que está andando e o que falta. */
export function Funcionalidades({ solucaoId, canEdit }: { solucaoId: string; canEdit: boolean }) {
  const { data: todas = [] } = useFuncionalidades();
  const invalidate = useInvalidateIa();
  const [novo, setNovo] = useState("");
  const fs = todas.filter((f) => f.solucao_id === solucaoId);
  const a = andamento(fs);

  async function salvar(id: string, p: Partial<Funcionalidade>) {
    const { error } = await idb.from("ia_funcionalidades").update(p).eq("id", id);
    if (error) toast.error(error.message);
    invalidate();
  }

  function mudarStatus(f: Funcionalidade, status: FuncStatus) {
    void salvar(f.id, {
      status,
      entregue_em: status === "entregue" ? (f.entregue_em ?? hojeIso()) : null,
    });
  }

  async function adicionar() {
    const titulo = novo.trim();
    if (!titulo) return;
    const ordem = fs.reduce((m, f) => Math.max(m, f.ordem), 0) + 1;
    const { error } = await idb
      .from("ia_funcionalidades")
      .insert({ solucao_id: solucaoId, titulo, ordem });
    if (error) {
      toast.error(error.message);
      return;
    }
    setNovo("");
    invalidate();
  }

  async function remover(f: Funcionalidade) {
    const { error } = await idb.from("ia_funcionalidades").delete().eq("id", f.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    invalidate();
    toast("Funcionalidade removida", {
      action: {
        label: "Desfazer",
        onClick: async () => {
          await idb.from("ia_funcionalidades").insert(f);
          invalidate();
        },
      },
    });
  }

  return (
    <section className="mt-2 border-t pt-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">Funcionalidades</h3>
        <Progresso feitas={a.feitas} total={a.total} pct={a.pct} atrasadas={a.atrasadas.length} />
      </div>

      {fs.length ? (
        <ul className="divide-y rounded-lg border">
          {fs.map((f) => {
            const late = atrasada(f);
            return (
              <li key={f.id} className="group grid gap-2 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <Select
                    value={f.status}
                    onValueChange={(v) => mudarStatus(f, v as FuncStatus)}
                    disabled={!canEdit}
                  >
                    <SelectTrigger
                      className={cn(
                        "h-7 w-[124px] shrink-0 border-0 text-[11px] font-medium ring-1 ring-inset",
                        FUNC_STATUS.find((s) => s.id === f.status)?.tone,
                      )}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FUNC_STATUS.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    key={f.titulo}
                    defaultValue={f.titulo}
                    disabled={!canEdit}
                    onBlur={(e) => {
                      const t = e.target.value.trim();
                      if (t && t !== f.titulo) void salvar(f.id, { titulo: t });
                    }}
                    className={cn(
                      "h-7 border-transparent px-1.5 text-sm shadow-none hover:border-input disabled:cursor-default disabled:opacity-100",
                      f.status === "entregue" &&
                        "text-muted-foreground line-through decoration-muted-foreground/40",
                    )}
                  />
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => remover(f)}
                      aria-label="Remover funcionalidade"
                      className="shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 focus:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-[132px] text-[11px] text-muted-foreground">
                  <label className="flex items-center gap-1">
                    Resp.
                    <input
                      key={f.responsavel ?? ""}
                      defaultValue={f.responsavel ?? ""}
                      disabled={!canEdit}
                      placeholder="—"
                      onBlur={(e) => {
                        const v = e.target.value.trim() || null;
                        if (v !== f.responsavel) void salvar(f.id, { responsavel: v });
                      }}
                      className="w-28 rounded bg-transparent px-1 py-0.5 outline-none hover:bg-muted focus:bg-muted disabled:hover:bg-transparent"
                    />
                  </label>
                  {f.status === "entregue" ? (
                    <label className="flex items-center gap-1">
                      Entregue em
                      <input
                        type="date"
                        value={f.entregue_em ?? ""}
                        disabled={!canEdit}
                        onChange={(e) => void salvar(f.id, { entregue_em: e.target.value || null })}
                        className="rounded bg-transparent px-1 py-0.5 outline-none hover:bg-muted disabled:hover:bg-transparent"
                      />
                    </label>
                  ) : (
                    <label
                      className={cn("flex items-center gap-1", late && "font-medium text-red-600")}
                    >
                      Prazo
                      <input
                        type="date"
                        value={f.prazo ?? ""}
                        disabled={!canEdit}
                        onChange={(e) => void salvar(f.id, { prazo: e.target.value || null })}
                        className="rounded bg-transparent px-1 py-0.5 outline-none hover:bg-muted disabled:hover:bg-transparent"
                      />
                      {late && <span>· atrasada</span>}
                    </label>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          Nenhuma funcionalidade cadastrada. Quebre o projeto em partes para acompanhar o andamento.
        </p>
      )}

      {canEdit && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void adicionar();
          }}
        >
          <Input
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
            placeholder="Nova funcionalidade. Ex.: Envio dos boletos"
          />
          <Button
            type="submit"
            variant="outline"
            size="icon"
            disabled={!novo.trim()}
            aria-label="Adicionar funcionalidade"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </form>
      )}
    </section>
  );
}
