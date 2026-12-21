import { describe, test } from "node:test";
import { expect } from "./test-expect";
import { dataDoCartao, fechar, type BancoTx, type Contexto } from "./banco-fechamento";

const conta = { id: "cc", type: "BANK" as const, lancarDesde: "2026-01-01", diaFechamento: null };
const cartao = { id: "card", type: "CREDIT" as const, lancarDesde: "2026-01-01", diaFechamento: 25 };
const ctx = (over: Partial<Contexto> = {}): Contexto => ({
  contas: [conta, cartao], regras: [], categoriaParaConta: new Map(), contaAClassificar: "ACLASS",
  manuais: [], previstos: [], ...over,
});
const tx = (id: string, accountId: string, valor: number, descricao: string, data = "2026-03-10", extra: Partial<BancoTx> = {}): BancoTx =>
  ({ id, accountId, valor, descricao, data, status: "POSTED", categoria: null, ...extra });
const um = (t: BancoTx, c: Contexto) => fechar([t], c)[0]!;

describe("fechamento bancário", () => {
  test("crédito no cartão é ignorado antes de qualquer regra", () => {
    const d = um(tx("1", "card", -500, "PAGAMENTO RECEBIDO"), ctx({
      regras: [{ id: "r", padrao: "pagamento", direcao: "ambas", acao: "receita", accountId: "A", bankTransactionId: null, limiteMensal: null }],
    }));
    expect(d.acao).toBe("ignorar");
    expect(d.lancamento).toBe(null);
  });

  test("regra de uma transação só vence a regra por texto", () => {
    const d = um(tx("1", "cc", -80, "POSTO SHELL"), ctx({ regras: [
      { id: "texto", padrao: "posto", direcao: "saida", acao: "despesa", accountId: "COMB", bankTransactionId: null, limiteMensal: null },
      { id: "unica", padrao: "", direcao: "ambas", acao: "retirada", accountId: "SOCIO", bankTransactionId: "1", limiteMensal: null },
    ] }));
    expect(d.ruleId).toBe("unica");
    expect(d.lancamento).toMatchObject({ tipo: "saida", accountId: "SOCIO", valor: 80 });
  });

  test("pagamento da fatura saindo da conta é ignorado só quando o cartão está conectado", () => {
    const pagamento = tx("1", "cc", -900, "PAGAMENTO FATURA CARTAO");
    expect(um(pagamento, ctx()).acao).toBe("ignorar");
    const semCartao = um(pagamento, ctx({ contas: [conta] }));
    expect(semCartao.lancamento).toMatchObject({ accountId: "ACLASS", valor: 900 });
    expect(semCartao.pendente).toBe(true);
  });

  test("aplicação vira investimento e resgate é ignorado", () => {
    expect(um(tx("1", "cc", -1000, "APLICACAO CDB"), ctx()).acao).toBe("investimento");
    expect(um(tx("2", "cc", 1000, "RESGATE CDB"), ctx()).acao).toBe("ignorar");
  });

  test("categoria do banco usa o De/Para; sem nada, saída vai para A classificar e entrada fica fora", () => {
    const comCategoria = um(tx("1", "cc", -50, "UBER", "2026-03-10", { categoria: "Táxi e apps" }), ctx({ categoriaParaConta: new Map([["taxi e apps", "TRANSP"]]) }));
    expect(comCategoria.lancamento?.accountId).toBe("TRANSP");
    expect(comCategoria.pendente).toBe(false);
    const saida = um(tx("2", "cc", -50, "LOJA X"), ctx());
    expect(saida).toMatchObject({ pendente: true, acao: "despesa" });
    expect(saida.lancamento?.accountId).toBe("ACLASS");
    const entrada = um(tx("3", "cc", 300, "PIX RECEBIDO"), ctx());
    expect(entrada.pendente).toBe(true);
    expect(entrada.lancamento).toBe(null);
  });

  test("não lança antes da data de início da conta nem transação ainda pendente no banco", () => {
    expect(um(tx("1", "cc", -50, "LOJA", "2025-12-31"), ctx()).lancamento).toBe(null);
    expect(um(tx("2", "card", 50, "LOJA", "2026-03-10", { status: "PENDING" }), ctx()).lancamento).toBe(null);
  });

  test("compra e estorno do mesmo valor se anulam", () => {
    const ds = fechar([tx("1", "card", 120, "LOJA Y", "2026-03-05"), tx("2", "card", -120, "ESTORNO LOJA Y", "2026-03-08")], ctx());
    expect(ds.every((d) => d.acao === "ignorar" && !d.lancamento)).toBe(true);
  });

  test("não relança o que já foi lançado à mão com o mesmo valor em até 3 dias", () => {
    const manual = { id: "m", accountId: "X", tipo: "saida" as const, valor: 250, data: "2026-03-12" };
    expect(um(tx("1", "cc", -250, "ALUGUEL", "2026-03-10"), ctx({ manuais: [manual] })).motivo).toBe("Já lançado manualmente");
    expect(um(tx("2", "cc", -250, "ALUGUEL", "2026-03-05"), ctx({ manuais: [manual] })).lancamento?.valor).toBe(250);
  });

  test("lançamento classificado assume o previsto da mesma conta no mês, mesmo com valor diferente", () => {
    const regras = [{ id: "r", padrao: "aluguel", direcao: "saida" as const, acao: "despesa_fixa" as const, accountId: "ALUG", bankTransactionId: null, limiteMensal: null }];
    const previstos = [{ id: "p1", accountId: "ALUG", tipo: "saida" as const, valor: 3000, data: "2026-03-05" }];
    const d = um(tx("1", "cc", -3100, "ALUGUEL SALA"), ctx({ regras, previstos }));
    expect(d.lancamento).toMatchObject({ previstoId: "p1", valor: 3100 });
  });

  test("o que passa do limite mensal da regra volta para A classificar", () => {
    const regras = [{ id: "r", padrao: "pix socio", direcao: "saida" as const, acao: "retirada" as const, accountId: "SOCIO", bankTransactionId: null, limiteMensal: 1000 }];
    const ds = fechar([tx("1", "cc", -800, "PIX SOCIO", "2026-03-02"), tx("2", "cc", -800, "PIX SOCIO", "2026-03-20")], ctx({ regras }));
    expect(ds[0]).toMatchObject({ pendente: false });
    expect(ds[1]).toMatchObject({ pendente: true });
    expect(ds[1]!.lancamento?.accountId).toBe("ACLASS");
  });

  test("compra do cartão entra no mês de fechamento da fatura", () => {
    expect(dataDoCartao("2026-03-10", 25)).toBe("2026-03-25");
    expect(dataDoCartao("2026-03-28", 25)).toBe("2026-04-25");
    expect(dataDoCartao("2026-12-28", 25)).toBe("2027-01-25");
    expect(dataDoCartao("2026-01-31", 30)).toBe("2026-02-28");
    expect(um(tx("1", "card", 90, "MERCADO", "2026-03-28"), ctx()).lancamento?.data).toBe("2026-04-25");
  });
});
