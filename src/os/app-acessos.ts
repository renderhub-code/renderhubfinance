import { GROUP_COMPANIES, GROUP_OPERATIONS } from "./companies";
import type { AcessoRow } from "./recursos";

/**
 * O que cada pessoa vê no aplicativo de celular. Módulo puro: lê os mesmos acessos de
 * Pessoas › Acessos (`os_acessos`), sem lista própria, para o celular nunca liberar mais que o sistema.
 */
export interface MarcaDoApp {
  id: string;
  nome: string;
  operacao: string;
  setor: string;
  cor: string;
  iniciais: string;
  /** Pode ver o caixa (aba Cockpit e análises). */
  caixa: boolean;
  /** Pode ver os lançamentos. */
  lancamentos: boolean;
}

/** Marcas que aparecem no aplicativo: só as que a pessoa tem liberadas, na ordem das operações. */
export function marcasDoApp(admin: boolean, rows: AcessoRow[], slugsAtivos?: ReadonlySet<string>): MarcaDoApp[] {
  const nivel = (empresa: string, recurso: string) =>
    admin ? 2 : (rows.find((r) => r.empresa === empresa && r.recurso === recurso)?.nivel ?? 0);
  return GROUP_OPERATIONS.flatMap((op) =>
    GROUP_COMPANIES.filter((c) => c.operation === op.id && (!slugsAtivos || slugsAtivos.has(c.slug))).map((c) => ({
      id: c.id,
      nome: c.name,
      operacao: op.name,
      setor: c.sector,
      cor: c.color,
      iniciais: c.initials,
      caixa: nivel(c.id, "fin.dashboard") >= 1,
      lancamentos: nivel(c.id, "fin.lancamentos") >= 1,
    })),
  ).filter((m) => m.caixa || m.lancamentos);
}
