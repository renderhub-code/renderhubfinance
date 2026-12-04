import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { findEmptyImportCopies } from "@/lib/cashflow-duplicates";
import type { Transaction } from "@/lib/queries";

/** Botão que só aparece quando há cópias zeradas de uma importação antiga e as apaga após confirmação. */
export function RemoverCopiasZeradas({ txs }: { txs: Transaction[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ids = useMemo(() => findEmptyImportCopies(txs), [txs]);
  if (ids.length === 0) return null;

  async function run() {
    setBusy(true);
    let done = 0;
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const { error } = await supabase.from("transactions").delete().in("id", chunk);
      if (error) {
        toast.error(`Erro após remover ${done} de ${ids.length}: ${error.message}`);
        break;
      }
      done += chunk.length;
    }
    setBusy(false);
    setOpen(false);
    if (done === ids.length) toast.success(`${done} cópia(s) zerada(s) removida(s).`);
    qc.invalidateQueries({ queryKey: ["transactions"] });
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Trash2 className="h-4 w-4 mr-2" />Remover {ids.length} cópia(s) zerada(s)
      </Button>
      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover {ids.length} cópia(s) zerada(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              São lançamentos de R$ 0,00, sem histórico, que repetem outro lançamento da mesma conta e
              descrição (na mesma data ou com dia e mês trocados). Sobraram de uma importação antiga.
              Os totais não mudam. A exclusão não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); void run(); }}>
              {busy ? "Removendo..." : "Remover"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
