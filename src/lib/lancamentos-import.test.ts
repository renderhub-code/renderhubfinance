import { describe, it } from "node:test";
import { expect } from "./test-expect";
import { parseRows } from "./lancamentos-import";

const accounts = [{ id: "a1", code: "1.01", name: "Receita de Serviços", type: "entrada" as const }];
const H = ["Data do Documento", "Nº do Documento", "Data do Pagamento", "Valor Pago", "Histórico", "Descrição", "Categoria", "Conta Financeira", "Banco", "Conta"];

describe("importação de lançamentos", () => {
  it("aceita linha só com Data do Pagamento e Conta Financeira", () => {
    const r = parseRows([H, ["", "", "05/01/2026", "", "", "", "", "1.01", "", ""]], accounts, []);
    expect(r.rejected).toHaveLength(0);
    expect(r.ok[0]).toMatchObject({ entry_date: "2026-01-05", settled_date: "2026-01-05", amount: 0, description: null });
  });
  it("recusa linha sem Data do Pagamento", () => {
    const r = parseRows([H, ["05/01/2026", "1", "", "10", "", "", "", "1.01", "", ""]], accounts, []);
    expect(r.ok).toHaveLength(0);
    expect(r.rejected[0].reason).toBe("Data do Pagamento vazia");
  });
  it("recusa linha sem Conta Financeira", () => {
    const r = parseRows([H, ["", "", "05/01/2026", "10", "", "", "", "", "", ""]], accounts, []);
    expect(r.rejected[0].reason).toBe("Conta Financeira vazia");
  });
  it("recusa conta inexistente", () => {
    const r = parseRows([H, ["", "", "05/01/2026", "10", "", "", "", "9.99", "", ""]], accounts, []);
    expect(r.ok).toHaveLength(0);
  });
  it("encontra conta pelo De-Para", () => {
    const r = parseRows([H, ["", "", "05/01/2026", "1.234,56", "", "", "", "X-100", "", ""]], accounts, [{ source_code: "X-100", source_name: null, account_id: "a1" }]);
    expect(r.ok[0]).toMatchObject({ account_id: "a1", amount: 1234.56 });
  });
});

describe("sinal dos valores", () => {
  const accs = [
    { id: "r", code: "1.01", name: "Receita", type: "entrada" as const },
    { id: "d", code: "5.01", name: "Despesa", type: "saida" as const },
  ];
  const row = (acc: string, v: string) => parseRows([H, ["", "", "05/01/2026", v, "", "", "", acc, "", ""]], accs, []).ok[0].amount;
  it("receita positiva", () => expect(row("1.01", "1.000,00")).toBe(1000));
  it("receita negativa vira dedução", () => expect(row("1.01", "-200,00")).toBe(-200));
  it("despesa negativa é despesa normal", () => expect(row("5.01", "-380,00")).toBe(380));
  it("despesa positiva vira dedução", () => expect(row("5.01", "50,00")).toBe(-50));
});

describe("planilha de 17 colunas (Data Pagamento … Observações)", () => {
  const accs = [
    { id: "r", code: "1.01", name: "Venda de produtos", type: "entrada" as const },
    { id: "d", code: "5.11", name: "Outras despesas com pessoal", type: "saida" as const },
  ];
  const H17 = ["Data Pagamento", "Vencimento", "Código Conta", "Conta Financeira", "Categoria", "Unidade", "Centro de Custo", "Tipo", "Status", "Valor Previsto", "Valor Realizado", "Descrição", "Documento", "Banco", "Conta Bancária", "Forma Pagamento", "Observações"];
  const refs = { units: [{ id: "u1", name: "Fábrica" }], costCenters: [{ id: "c1", code: "ADM", name: "Administrativo" }] };
  const parse = (...rows: string[][]) => parseRows([H17, ...rows], accs, [], refs);

  it("lê todas as colunas de uma despesa realizada", () => {
    const r = parse(["02/01/2026", "13/01/2026", "5.11", "Outras despesas com pessoal", "Despesas de Pessoal", "Fábrica", "ADM", "Saída", "realizado", "1000,00", "1000,00", "Processo 508", "PIX 123", "Caixa", "0797", "PIX", "ILMA"]);
    expect(r.rejected).toHaveLength(0);
    expect(r.ok[0]).toMatchObject({
      account_id: "d", type: "saida", status: "realizado",
      settled_date: "2026-01-02", due_date: "2026-01-13", entry_date: "2026-01-02",
      amount_expected: 1000, amount_realized: 1000,
      business_unit_id: "u1", cost_center_id: "c1",
      description: "Processo 508", document_number: "PIX 123", bank: "Caixa", bank_account: "0797", payment_method: "PIX", notes: "ILMA",
    });
  });
  it("entrada negativa é dedução da receita", () => {
    const r = parse(["06/01/2026", "06/01/2026", "1.01", "Venda de produtos", "", "", "", "Entrada", "realizado", "-551,13", "-551,13", "", "", "", "", "", ""]);
    expect(r.ok[0]).toMatchObject({ type: "entrada", amount_realized: -551.13 });
  });
  it("entrada lançada em conta de despesa vira estorno da despesa", () => {
    const r = parse(["06/01/2026", "06/01/2026", "5.11", "", "", "", "", "Entrada", "realizado", "200,00", "200,00", "", "", "", "", "", ""]);
    expect(r.ok[0]).toMatchObject({ type: "saida", amount_realized: -200 });
  });
  it("previsto entra pelo vencimento, sem baixa nem valor realizado", () => {
    const r = parse(["", "20/02/2026", "5.11", "", "", "", "", "Saída", "previsto", "300,00", "", "", "", "", "", "", ""]);
    expect(r.ok[0]).toMatchObject({ status: "previsto", settled_date: null, due_date: "2026-02-20", amount_expected: 300, amount_realized: 0 });
  });
  it("realizado sem Data Pagamento é recusado", () => {
    const r = parse(["", "20/02/2026", "5.11", "", "", "", "", "Saída", "realizado", "300,00", "300,00", "", "", "", "", "", ""]);
    expect(r.rejected[0].reason).toBe("Data do Pagamento vazia");
  });
  it("usa o nome da conta quando o código não existe", () => {
    const r = parse(["02/01/2026", "02/01/2026", "99.99", "Venda de produtos", "", "", "", "Entrada", "realizado", "10,00", "10,00", "", "", "", "", "", ""]);
    expect(r.ok[0]).toMatchObject({ account_id: "r" });
  });
  it("unidade não cadastrada importa a linha e avisa", () => {
    const r = parse(["02/01/2026", "02/01/2026", "1.01", "", "", "Loja X", "", "Entrada", "realizado", "10,00", "10,00", "", "", "", "", "", ""]);
    expect(r.ok[0]).toMatchObject({ business_unit_id: null });
    expect(r.warnings).toHaveLength(1);
  });
  it("o nome da conta prevalece quando o código do arquivo é de outra conta", () => {
    const r = parse(["02/01/2026", "02/01/2026", "5.11", "Venda de produtos", "", "", "", "Entrada", "realizado", "10,00", "10,00", "", "", "", "", "", ""]);
    expect(r.ok[0]).toMatchObject({ account_id: "r", type: "entrada", amount_realized: 10 });
  });
  it("conta com nome desconhecido é recusada mesmo que o código exista", () => {
    const r = parse(["02/01/2026", "02/01/2026", "5.11", "Conta de outro plano", "", "", "", "Saída", "realizado", "10,00", "10,00", "", "", "", "", "", ""]);
    expect(r.ok).toHaveLength(0);
    expect(r.rejected).toHaveLength(1);
  });
});
