// Formatos que o aplicativo de celular recebe. Builds instalados dependem deles: só acrescente campos.
import { z } from "zod/v4";

export const Marca = z.object({
  id: z.string(), nome: z.string(), operacao: z.string(), setor: z.string(), cor: z.string(), iniciais: z.string(),
  caixa: z.boolean(), lancamentos: z.boolean(),
});

export const Eu = z.object({
  nome: z.string().nullable(), email: z.string().nullable(), administrador: z.boolean(), marcas: z.array(Marca),
});

export const CaixaMes = z.object({
  entradasPrevisto: z.number(), entradasRealizado: z.number(),
  saidasPrevisto: z.number(), saidasRealizado: z.number(),
  variacaoPrevisto: z.number(), variacaoRealizado: z.number(),
  saldoPrevisto: z.number(), saldoRealizado: z.number(),
});

export const Caixa = z.object({
  marca: z.string(), ano: z.number().int(),
  /** Índice (0–11) do mês em foco. */
  mesFoco: z.number().int(),
  meses: z.array(CaixaMes),
  saldoInicialInformado: z.boolean(),
  atualizadoEm: z.string().nullable(),
});

export const Lancamento = z.object({
  id: z.string(), data: z.string(), vencimento: z.string().nullable(), descricao: z.string().nullable(),
  conta: z.string().nullable(), tipo: z.enum(["entrada", "saida"]),
  status: z.enum(["previsto", "realizado", "cancelado", "atrasado"]), valor: z.number(),
});

export const Lancamentos = z.object({ itens: z.array(Lancamento), proximo: z.number().int().nullable() });
