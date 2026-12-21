// Resumo mensal do caixa para o aplicativo de celular. Só reorganiza valores já calculados pelo
// fluxo de caixa (padrão ou snapshot do Bling); saídas vão em valor positivo.
import type { PR } from "./cashflow-blocks";
import type { MonthCell } from "./cashflow-summary";

export interface CaixaMes {
  entradasPrevisto: number; entradasRealizado: number;
  saidasPrevisto: number; saidasRealizado: number;
  variacaoPrevisto: number; variacaoRealizado: number;
  /** Saldo final do mês (estoque): nunca se soma entre meses. */
  saldoPrevisto: number; saldoRealizado: number;
}

const r2 = (v: number | undefined) => Math.round((v ?? 0) * 100) / 100;

/** Empresas do fluxo padrão: blocos de entradas ("in") e saídas ("out", com sinal negativo). */
export function mesesPadrao(blocks: { key: string; totals: PR }[], variation: PR, closing: PR): CaixaMes[] {
  const blk = (k: string) => blocks.find((b) => b.key === k)?.totals;
  const entradas = blk("in"), saidas = blk("out");
  return Array.from({ length: 12 }, (_, i) => ({
    entradasPrevisto: r2(entradas?.expected[i]), entradasRealizado: r2(entradas?.realized[i]),
    saidasPrevisto: r2(-(saidas?.expected[i] ?? 0)), saidasRealizado: r2(-(saidas?.realized[i] ?? 0)),
    variacaoPrevisto: r2(variation.expected[i]), variacaoRealizado: r2(variation.realized[i]),
    saldoPrevisto: r2(closing.expected[i]), saldoRealizado: r2(closing.realized[i]),
  }));
}

/** Empresa com caixa do Bling: resumo do snapshot concluído. */
export function mesesBling(s: Record<"inflow" | "outflow" | "variation" | "balance", MonthCell[]>): CaixaMes[] {
  return Array.from({ length: 12 }, (_, i) => ({
    entradasPrevisto: r2(s.inflow[i]?.expected), entradasRealizado: r2(s.inflow[i]?.realized),
    saidasPrevisto: r2(s.outflow[i]?.expected), saidasRealizado: r2(s.outflow[i]?.realized),
    variacaoPrevisto: r2(s.variation[i]?.expected), variacaoRealizado: r2(s.variation[i]?.realized),
    saldoPrevisto: r2(s.balance[i]?.expected), saldoRealizado: r2(s.balance[i]?.realized),
  }));
}

/** Mês em foco, como no Cockpit: o mês atual se tiver movimento; senão o último com movimento. */
export function mesFoco(meses: CaixaMes[], mesAtual: number): number {
  const tem = (i: number) => {
    const m = meses[i];
    return !!m && [m.entradasPrevisto, m.entradasRealizado, m.saidasPrevisto, m.saidasRealizado].some((v) => v !== 0);
  };
  if (tem(mesAtual)) return mesAtual;
  for (let i = 11; i >= 0; i--) if (tem(i)) return i;
  return mesAtual;
}
