<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep stock totals (closing cash balances) separate from flow totals in the cashflow totals helper: summing monthly balances misstates the end-of-period cash position.
- Cashflow uses completed company/year snapshots of Bling cash movements plus open-balance forecasts; invoice realized amounts never substitute actual cash dates or duplicate settlements.
- Sync cash and forecast pages in resumable phases, publishing a snapshot only after all phases finish, so partial API failures preserve the last complete cashflow.
- Derive install icons and favicon from the existing `RenderMark` artwork; store install images as asset pointers and keep the favicon local so browser and installed app identities stay aligned.

## render.os

Este repositório está sendo remodelado no **render.os**, o sistema único do Grupo Render Hub.

- Operações e marcas: `src/os/companies.ts` é a fonte única. `GROUP_OPERATIONS` lista as operações e cada marca em `GROUP_COMPANIES` aponta a sua em `operation`; telas agrupam marcas por operação a partir daí, sem listas próprias, para o agrupamento nunca divergir. Ids e slugs das marcas são as chaves dos dados e não mudam. Use Noronha (id `noronha`, slug `use-noronha`) e Nortrip (id `nortrip`, slug `nortrip`) são empresas separadas desde 07/12/2026; a Use Noronha tem o caixa e os lançamentos do Bling. A&F foi reativada em 04/12/2026.
- Módulos: `src/os/modules.ts` define o trilho de ícones e o menu de cada módulo. Módulo novo = entrada `status: "soon"` até ter rotas próprias.
- Workspace ativo (grupo ou empresa): `useHubStore` em `src/lib/hub-store.ts`; o shell (`src/components/AppShell.tsx`) sincroniza a empresa do financeiro a partir dele.
- Visual: referência de painel claro com trilho escuro, painel cinza e conteúdo em cartão branco; primitivas de página em `src/components/os/page.tsx`.

- Import Union exports through authenticated, accounting-admin-only server functions; sanitize fields and map source identities server-side to preserve ownership without copying credentials.
- Keep source records in protected accounting archive rows and project supported entities into the existing accounting tables; idempotent inserts preserve render.os edits on retries.
- Prepare imported email accounts unconfirmed, without bulk emails or passwords; first access requires email verification and new-password setup before using their mapped records.
- Admin-set provisional passwords go through controller-only server functions that confirm the account and flag it in `app_metadata`; the authenticated layout blocks the app until the person replaces it, so shared passwords never stay in use.
- Public booking pages reach the Contábil agenda only through the two anon-executable SQL functions (list slots, reserve), called from server functions with the publishable key; tables stay closed to visitors so client contact data never leaks.
- One confirmed reservation per slot is enforced by a partial unique index, not by app code, so simultaneous bookings cannot double-book.
- Agenda times are Recife wall-clock (fixed UTC-3) converted in `src/os/contabil/agenda.ts`; never format them with the viewer's timezone.
- Generate agenda slots through the shared interval helper and enforce spacing in database triggers with an agenda-level transaction lock, so manual edits and simultaneous bookings obey the same rule.
- The brand/module picker in Pessoas › Usuários is a shortcut over `os_acessos` (via `acessosDaSelecao` in `src/os/usuarios.ts`), never a second permission store, so Usuários and Acessos cannot disagree.
- Keep the permission catalog in `src/os/recursos.ts` free of React and database imports; `src/os/acessos.ts` re-exports it, so server functions and tests can read the same catalog.
- Brand managers (`pes.gestor` = Editar) manage people only inside their brands: RLS on `os_acessos` and the server functions in `src/os/usuarios.functions.ts` both enforce it, and they reset passwords only for accounts whose every access is within those brands (`gerivelPorGestor`), so a manager can never take over an account that reaches another brand.
- Adapt financial updates from hub-finance-master into standard-company components, never replace the shell, credentials, company identities or Use Noronha cash snapshots; this preserves render.os and its reconciled data.
- Financial analyses reuse `fin.dashboard` access: standard companies read cashflow blocks and the Bling cash company reads realized account leaves from its cash tree; this keeps analyses on the same cash source as each company's flow without a second permission store.
- All financial dashboards share the `Cockpit` presentation; standard companies supply opening-adjusted cashflow blocks and the Bling cash company supplies its completed cash snapshot, with its additional Bling panels below, so visual updates never replace reconciled cash data.
- Bling: cada empresa com `blingConexao` em `src/os/companies.ts` conecta a própria conta (`bling_tokens` tem uma linha por empresa). A importação para Lançamentos e a sincronização do caixa só existem para a Use Noronha. A rotina diária (`/api/public/hooks/bling-daily-import`, chamada pelo pg_cron a cada 5 min das 3h às 7h59 de Brasília) faz um passo por chamada: renova os tokens, importa os lançamentos uma vez por dia e avança uma página da sincronização do caixa.

- Cashflow pages share `FluxoCaixaRelatorio`; the Bling adapter only reshapes completed snapshot values, keeping shareholders and bank adjustments separate, so presentation never changes reconciled cash.
- Bank integration keeps sync (raw Malvo copies) apart from closing (`fechar` in `src/lib/banco-fechamento.ts`, pure): closing reruns without calling Malvo, writes only through the server, and never overwrites rows flagged `bank_manual_edit`.
- The phone app (`expo/`) reaches data only through operations in `src/routes/api/public/app.*.ts`, which check access with the same `os_acessos` rules and reuse the web's pure cash helpers (`cashflow-blocks`, `cashflow-summary`); phone and web can never disagree on numbers or permissions.
- Malvo keys live in `bank_credentials`, a table with no policies that only server code reads after a controller check; they override the server secrets, are validated against Malvo before saving and the secret is never returned to the browser.
