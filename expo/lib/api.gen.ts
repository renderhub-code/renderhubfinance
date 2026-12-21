// lovable-skill: expo-backend-api@14. Generated from src/routes/api/public/ by `bun run gen:api`; do not edit.
import { api, setTokenProvider } from "./lovable-api";
import { getAccessToken } from "./api-auth";

export { ApiError } from "./lovable-api";

setTokenProvider(getAccessToken);

// An enum value in a response that this build was not generated with reaches screens as this literal.
export const UNKNOWN_ENUM_VALUE = "__unknown__";

interface EnumShape {
  enum?: unknown[];
  props?: Record<string, EnumShape>;
  items?: EnumShape;
  anyOf?: Record<string, EnumShape>;
}

function _knownEnums(value: unknown, shape: EnumShape): unknown {
  if (shape.enum) return shape.enum.includes(value) ? value : UNKNOWN_ENUM_VALUE;
  if (shape.anyOf) {
    const branch = shape.anyOf[value === null ? "null" : Array.isArray(value) ? "array" : typeof value];
    return branch ? _knownEnums(value, branch) : value;
  }
  if (Array.isArray(value)) {
    const items = shape.items;
    return items ? value.map((item) => _knownEnums(item, items)) : value;
  }
  if (value !== null && typeof value === "object" && shape.props) {
    const record = value as Record<string, unknown>;
    for (const [key, prop] of Object.entries(shape.props)) {
      if (Object.prototype.hasOwnProperty.call(record, key)) record[key] = _knownEnums(record[key], prop);
    }
  }
  return value;
}

export interface GetCaixaInput {
  marca: string;
  ano?: number;
}
export interface GetCaixaOutput {
  marca: string;
  ano: number;
  mesFoco: number;
  meses: {
    entradasPrevisto: number;
    entradasRealizado: number;
    saidasPrevisto: number;
    saidasRealizado: number;
    variacaoPrevisto: number;
    variacaoRealizado: number;
    saldoPrevisto: number;
    saldoRealizado: number;
  }[];
  saldoInicialInformado: boolean;
  atualizadoEm: string | null;
}
export function getCaixa(input: GetCaixaInput): Promise<GetCaixaOutput> {
  return api.get<GetCaixaOutput>(`/api/public/app/caixa` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface GetEuOutput {
  nome: string | null;
  email: string | null;
  administrador: boolean;
  marcas: {
    id: string;
    nome: string;
    operacao: string;
    setor: string;
    cor: string;
    iniciais: string;
    caixa: boolean;
    lancamentos: boolean;
  }[];
}
export function getEu(): Promise<GetEuOutput> {
  return api.get<GetEuOutput>(`/api/public/app/eu`);
}

export interface ListLancamentosInput {
  marca: string;
  aPartirDe?: number;
}
export interface ListLancamentosOutput {
  itens: {
    id: string;
    data: string;
    vencimento: string | null;
    descricao: string | null;
    conta: string | null;
    tipo: "entrada" | "saida" | "__unknown__";
    status: "previsto" | "realizado" | "cancelado" | "atrasado" | "__unknown__";
    valor: number;
  }[];
  proximo: number | null;
}
export function listLancamentos(input: ListLancamentosInput): Promise<ListLancamentosOutput> {
  return api.get<ListLancamentosOutput>(`/api/public/app/lancamentos` + "?input=" + encodeURIComponent(JSON.stringify(input))).then((data) => _knownEnums(data, {"props":{"itens":{"items":{"props":{"tipo":{"enum":["entrada","saida"]},"status":{"enum":["previsto","realizado","cancelado","atrasado"]}}}}}}) as ListLancamentosOutput);
}
