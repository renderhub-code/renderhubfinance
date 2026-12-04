import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { History } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { groupImportBatches, type ImportBatch } from "@/lib/cashflow-duplicates";
import { formatBRL } from "@/lib/format";
import type { Transaction } from "@/lib/queries";

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/**
 * Lista os lotes de lançamentos pela hora em que foram gravados e permite desfazer um lote
 * inteiro (ex.: arquivo importado duas vezes). Só apaga os ids daquele lote, após confirmação.
 */
export function DesfazerImportacao({ txs }: { txs: Transaction[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<ImportBatch | null>(null);
  const [busy, setBusy] = useState(false);
  const batches = useMemo(() => groupImportBatches(txs), [txs]);
  if (batches.length < 2) return null;

  async function undo(b: ImportBatch) {
    setBusy(true);
    let done = 0;
    for (let i = 0; i < b.ids.length; i += 200) {
      const chunk = b.ids.slice(i, i + 200);
      const { error } = await supabase.from("transactions").delete().in("id", chunk);
      if (error) {
        toast.error(`Erro após remover ${done} de ${b.ids.length}: ${error.message}`);
        break;
      }
      done += chunk.length;
    }
    setBusy(false);
    setConfirm(null);
    if (done === b.ids.length) toast.success(`Importação de ${quando(b.start)} desfeita: ${done} lançamento(s) removido(s).`);
    qc.invalidateQueries({ queryKey: ["transactions"] });
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <History className="h-4 w-4 mr-2" />Importações
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Lotes gravados</DialogTitle>
            <DialogDescription>
              Lançamentos agrupados pela hora em que foram gravados. Desfazer apaga só os lançamentos do lote.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-muted-foreground">
                <th className="p-1">Gravado em</th><th className="p-1 text-right">Lançamentos</th>
                <th className="p-1 text-right">Realizado</th><th className="p-1 text-right">Previsto em aberto</th><th />
              </tr></thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.start} className="border-t">
                    <td className="p-1 whitespace-nowrap">{quando(b.start)}</td>
                    <td className="p-1 text-right">{b.ids.length}</td>
                    <td className="p-1 text-right whitespace-nowrap">{formatBRL(b.realized)}</td>
                    <td className="p-1 text-right whitespace-nowrap">{formatBRL(b.open)}</td>
                    <td className="p-1 text-right">
                      {confirm?.start === b.start ? (
                        <span className="flex gap-1 justify-end">
                          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void undo(b)}>
                            {busy ? "Removendo..." : `Apagar ${b.ids.length}`}
                          </Button>
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancelar</Button>
                        </span>
                      ) : (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm(b)}>Desfazer</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
