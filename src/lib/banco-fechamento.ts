/**
 * Fechamento da integração bancária: decide o que cada transação do banco vira.
 * Módulo puro (sem banco de dados nem rede) — pode rodar de novo a qualquer momento.
 *
 * Sinal do valor bruto: conta = débito negativo, crédito positivo;
 * cartão = compra positiva, pagamento ou estorno negativo.
 */

export const ACOES = ["ignorar", "despesa", "despesa_fixa", "receita", "retirada", "aporte", "investimento"] as const;
export type Acao = (typeof ACOES)[number];
export type Direcao = "saida" | "entrada";

export const ACAO_LABEL: Record<Acao, string> = {
  ignorar: "Ignorar",
  despesa: "Despesa",
  despesa_fixa: "Despesa fixa",
  receita: "Receita",
  retirada: "Retirada de sócio",
  aporte: "Aporte de sócio",
  investimento: "Investimento",
};

export interface BancoTx {
  id: string;
  accountId: string;
  data: string; // AAAA-MM-DD
  descricao: string;
  valor: number;
  status: string | null;
  categoria: string | null;
}

export interface BancoConta {
  id: string;
  type: "BANK" | "CREDIT";
  lancarDesde: string;
  /** Dia do fechamento da fatura (cartão). */
  diaFechamento: number | null;
}

export interface BancoRegra {
  id: string;
  padrao: string;
  direcao: "saida" | "entrada" | "ambas";
  acao: Acao;
  /** Conta do plano de contas. */
  accountId: string | null;
  bankTransactionId: string | null;
  limiteMensal: number | null;
}

/** Lançamento que já existe na plataforma (digitado, importado ou previsto). */
export interface LancamentoExistente {
  id: string;
  accountId: string;
  tipo: Direcao;
  valor: number;
  data: string;
}

export interface Contexto {
  contas: BancoConta[];
  regras: BancoRegra[];
  /** De/Para: categoria informada pelo banco (minúsculas) → conta do plano. */
  categoriaParaConta: Map<string, string>;
  /** Conta "A classificar" de saída; sem ela, a saída fica só pendente. */
  contaAClassificar: string | null;
  /** Realizados que não vieram do banco (para não relançar). */
  manuais: LancamentoExistente[];
  /** Previstos em aberto (para confirmar ou substituir). */
  previstos: LancamentoExistente[];
}

export interface LancamentoDesejado {
  tipo: Direcao;
  accountId: string;
  valor: number;
  /** Mês em que entra no caixa (cartão: fechamento da fatura). */
  data: string;
  /** Previsto que este lançamento confirma ou substitui. */
  previstoId: string | null;
}

export interface Decisao {
  txId: string;
  acao: Acao;
  motivo: string;
  pendente: boolean;
  ruleId: string | null;
  lancamento: LancamentoDesejado | null;
}

export const semAcento = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const RE_FATURA = /fatura|pagamento de cartao|pagto cartao|pgto cartao|pag cartao|cartao de credito|credit card payment/;
const RE_INVESTIMENTO = /invest|fixed income|renda fixa|tesouro|cdb|lci|lca|fundo|aplicacao|resgate|poupanca/;
const RE_ESTORNO = /estorno|devoluc|reembolso|cancel|refund/;

const centavos = (v: number) => Math.round(Math.abs(v) * 100);
const dias = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** Compras do cartão entram no mês de fechamento da fatura. */
export function dataDoCartao(data: string, diaFechamento: number | null): string {
  if (!diaFechamento) return data;
  let ano = Number(data.slice(0, 4));
  let mes = Number(data.slice(5, 7));
  if (Number(data.slice(8, 10)) > diaFechamento) {
    mes += 1;
    if (mes > 12) { mes = 1; ano += 1; }
  }
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const dia = Math.min(diaFechamento, ultimo);
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

export function direcaoDe(tx: BancoTx, conta: BancoConta): Direcao {
  if (conta.type === "CREDIT") return tx.valor > 0 ? "saida" : "entrada";
  return tx.valor < 0 ? "saida" : "entrada";
}

function regraDe(tx: BancoTx, dir: Direcao, regras: BancoRegra[]): BancoRegra | null {
  // A regra de uma transação só vence as regras por texto.
  const unica = regras.find((r) => r.bankTransactionId === tx.id);
  if (unica) return unica;
  const desc = semAcento(tx.descricao);
  let melhor: BancoRegra | null = null;
  for (const r of regras) {
    if (r.bankTransactionId || !r.padrao.trim()) continue;
    if (r.direcao !== "ambas" && r.direcao !== dir) continue;
    const p = semAcento(r.padrao);
    if (!desc.includes(p)) continue;
    if (!melhor || p.length > semAcento(melhor.padrao).length) melhor = r;
  }
  return melhor;
}

type Parcial = Omit<Decisao, "txId">;
const ignora = (motivo: string, ruleId: string | null = null): Parcial =>
  ({ acao: "ignorar", motivo, pendente: false, ruleId, lancamento: null });

function decidir(tx: BancoTx, conta: BancoConta, ctx: Contexto, temCartao: boolean): Parcial {
  const dir = direcaoDe(tx, conta);
  const valor = Math.abs(tx.valor);
  const data = conta.type === "CREDIT" ? dataDoCartao(tx.data, conta.diaFechamento) : tx.data;
  const lanca = (accountId: string): LancamentoDesejado => ({ tipo: dir, accountId, valor, data, previstoId: null });

  if (tx.data < conta.lancarDesde) return ignora("Anterior à data de início dos lançamentos desta conta");
  if (!valor) return ignora("Valor zerado");
  if (tx.status === "PENDING") return ignora("Aguardando confirmação do banco");

  // 1. Crédito no cartão (pagamento ou estorno).
  if (conta.type === "CREDIT" && dir === "entrada") return ignora("Pagamento ou estorno no cartão");

  // 2. Regra do usuário.
  const regra = regraDe(tx, dir, ctx.regras);
  if (regra) {
    if (regra.acao === "ignorar") return ignora("Regra: ignorar", regra.id);
    if (regra.accountId) {
      return { acao: regra.acao, motivo: "Regra do usuário", pendente: false, ruleId: regra.id, lancamento: lanca(regra.accountId) };
    }
  }

  const desc = semAcento(tx.descricao);
  const cat = semAcento(tx.categoria ?? "");

  // 3. Pagamento da fatura saindo da conta: as compras já entram pelo cartão.
  if (conta.type === "BANK" && dir === "saida" && temCartao && (RE_FATURA.test(desc) || RE_FATURA.test(cat))) {
    return ignora("Pagamento da fatura do cartão");
  }

  const contaDaCategoria = cat ? (ctx.categoriaParaConta.get(cat) ?? null) : null;

  // 4. Investimento: aplicação lança, resgate é ignorado.
  if (conta.type === "BANK" && (RE_INVESTIMENTO.test(cat) || /aplicacao|resgate|tesouro direto/.test(desc))) {
    if (dir === "entrada") return ignora("Resgate de investimento");
    const alvo = contaDaCategoria ?? ctx.contaAClassificar;
    return {
      acao: "investimento", motivo: "Aplicação financeira", pendente: !contaDaCategoria, ruleId: null,
      lancamento: alvo ? lanca(alvo) : null,
    };
  }

  // 5 e 6 (despesa fixa e fornecedor cadastrados) não existem nesta plataforma: use regras.
  // 7. Categoria informada pelo banco, pelo De/Para do plano de contas.
  if (contaDaCategoria) {
    return {
      acao: dir === "saida" ? "despesa" : "receita", motivo: `Categoria do banco: ${tx.categoria}`,
      pendente: false, ruleId: null, lancamento: lanca(contaDaCategoria),
    };
  }

  // 8 e 9. Nada casou: saída entra como despesa "A classificar"; entrada fica fora até classificar.
  if (dir === "saida") {
    return {
      acao: "despesa", motivo: "A classificar", pendente: true, ruleId: null,
      lancamento: ctx.contaAClassificar ? lanca(ctx.contaAClassificar) : null,
    };
  }
  return { acao: "receita", motivo: "Entrada a classificar", pendente: true, ruleId: null, lancamento: null };
}

export function fechar(txs: BancoTx[], ctx: Contexto): Decisao[] {
  const contas = new Map(ctx.contas.map((c) => [c.id, c]));
  const temCartao = ctx.contas.some((c) => c.type === "CREDIT");
  const ordenadas = [...txs].sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id));
  const txPorId = new Map(ordenadas.map((t) => [t.id, t]));
  const decisoes: Decisao[] = [];
  for (const tx of ordenadas) {
    const conta = contas.get(tx.accountId);
    if (!conta) continue;
    decisoes.push({ txId: tx.id, ...decidir(tx, conta, ctx, temCartao) });
  }

  // Limite mensal das regras: o que passa do limite volta para "A classificar".
  const regras = new Map(ctx.regras.map((r) => [r.id, r]));
  const usado = new Map<string, number>();
  for (const d of decisoes) {
    const regra = d.ruleId ? regras.get(d.ruleId) : undefined;
    if (!regra?.limiteMensal || !d.lancamento) continue;
    const chave = `${regra.id}|${d.lancamento.data.slice(0, 7)}`;
    const total = (usado.get(chave) ?? 0) + d.lancamento.valor;
    usado.set(chave, total);
    if (total > regra.limiteMensal + 0.005) {
      d.pendente = true;
      d.motivo = "Acima do limite mensal da regra";
      if (d.lancamento.tipo === "saida" && ctx.contaAClassificar) d.lancamento.accountId = ctx.contaAClassificar;
      else if (d.lancamento.tipo === "entrada") d.lancamento = null;
    }
  }

  // Compra e estorno do mesmo valor se anulam.
  const usadas = new Set<string>();
  for (const d of decisoes) {
    if (!d.lancamento || d.lancamento.tipo !== "saida") continue;
    const compra = txPorId.get(d.txId)!;
    const conta = contas.get(compra.accountId)!;
    const par = ordenadas.find((t) => {
      if (usadas.has(t.id) || t.id === compra.id || t.accountId !== compra.accountId) return false;
      if (direcaoDe(t, conta) !== "entrada" || centavos(t.valor) !== centavos(compra.valor)) return false;
      if (t.data < compra.data || dias(t.data, compra.data) > 60) return false;
      const dt = semAcento(t.descricao);
      return RE_ESTORNO.test(dt) || dt === semAcento(compra.descricao);
    });
    if (!par) continue;
    usadas.add(par.id);
    d.acao = "ignorar"; d.motivo = "Compra e estorno anulados"; d.pendente = false; d.lancamento = null;
    const dp = decisoes.find((x) => x.txId === par.id);
    if (dp) { dp.acao = "ignorar"; dp.motivo = "Compra e estorno anulados"; dp.pendente = false; dp.lancamento = null; }
  }

  // Não relança o que já veio de lançamento manual ou importado (mesmo valor, até 3 dias).
  const manuaisLivres = [...ctx.manuais];
  for (const d of decisoes) {
    if (!d.lancamento) continue;
    const tx = txPorId.get(d.txId)!;
    const l = d.lancamento;
    const i = manuaisLivres.findIndex((m) => m.tipo === l.tipo && centavos(m.valor) === centavos(l.valor) && dias(m.data, tx.data) <= 3);
    if (i < 0) continue;
    manuaisLivres.splice(i, 1);
    d.acao = "ignorar"; d.motivo = "Já lançado manualmente"; d.pendente = false; d.lancamento = null;
  }

  // Casa com o previsto da mesma conta no mês: valor igual confirma, diferente substitui.
  const previstosLivres = [...ctx.previstos];
  for (const d of decisoes) {
    const l = d.lancamento;
    if (!l || d.pendente) continue;
    const candidatos = previstosLivres.filter((p) => p.accountId === l.accountId && p.tipo === l.tipo && p.data.slice(0, 7) === l.data.slice(0, 7));
    if (!candidatos.length) continue;
    candidatos.sort((a, b) => Math.abs(a.valor - l.valor) - Math.abs(b.valor - l.valor));
    const escolhido = candidatos[0]!;
    previstosLivres.splice(previstosLivres.indexOf(escolhido), 1);
    l.previstoId = escolhido.id;
  }

  return decisoes;
}

export interface ResumoFechamento {
  transacoes: number;
  lancadas: number;
  ignoradas: number;
  aClassificar: number;
}

export function resumir(decisoes: Decisao[]): ResumoFechamento {
  return {
    transacoes: decisoes.length,
    lancadas: decisoes.filter((d) => d.lancamento).length,
    ignoradas: decisoes.filter((d) => d.acao === "ignorar").length,
    aClassificar: decisoes.filter((d) => d.pendente).length,
  };
}
