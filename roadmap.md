# Correção do Fluxo de Caixa

## Lançamentos financeiros da Union

- [x] Importar o CSV enviado (1.154 linhas, janeiro a outubro de 2026), preservando datas, valores e repetições legítimas; vincular pelas contas e categorias, sem usar códigos divergentes como identidade.
- [x] Conferir quantidades e totais e validar a leitura nas páginas financeiras da Union.

Importação identificada por SHA-256 do arquivo e linha em `external_id`/`csv_union`, sem duplicação em novas tentativas. Incluídas seis contas ausentes na categoria correta, sem alterar contas existentes. Preservadas 549 linhas zeradas e 38 valores negativos; totais por mês e categoria conferem com o CSV. Receita operacional R$ 2.136.018,72, despesas operacionais R$ 1.609.598,78, resultado operacional R$ 526.419,94 e variação de caixa R$ 102.233,07 (sem saldo inicial informado no arquivo). Leitura de 1.154 lançamentos, filtro/subtotal, dashboard anual, fluxo e tela de simulações verificados com conta temporária limitada à Union, sem erros de navegador; acessos temporários removidos. Nenhum orçamento criado e nenhuma outra marca alterada.

## Atualizações do financeiro externo

- [x] Trazer o desenho do Fluxo de Caixa do GitHub para a Use Noronha e a Dom Pablyto, sem alterar fontes, cálculos ou o restante do financeiro.

- [x] Comparar o Cockpit e as Análises da Use Noronha e da Dom Pablyto com o hub-finance-master (e06c0bba); compartilhar o desenho e manter os quadros adicionais do Bling abaixo, conforme confirmado pelo usuário. Preservados os dados e os ajustes de saldo do caixa.

Conferência autenticada das duas marcas: Cockpit mensal/anual e Análises carregam com os dados reais; tela móvel de Análises sem transbordamento. Sete testes financeiros passaram. Não há identidade visual de 100%: cores, moldura do render.os e seletor global de ano foram preservados; a Use mantém os quadros extras do Bling. Nenhum dado financeiro foi importado ou alterado neste ajuste. Publicação não realizada.

- [x] Comparar e copiar as atualizações financeiras de renderhub-code/hub-finance-master (main e06c0bba): visão anual do dashboard, indicadores do fluxo, análises acima de 20%, filtros por coluna, orçamento Union 2027 e aceitação de sugestões no De/Para. Preservados shell, marcas, acessos e caixa da Nortrip; DRE não reintroduzida.

Validação com conta temporária limitada à Union: importação de três lançamentos, filtro e subtotal, dashboard anual, análise de +50%, orçamento salvo/reaberto/aplicado no fluxo/revertido e sugestão de De/Para aceita/reaberta. Registros e acessos de teste removidos. As outras cinco marcas permanecem sem lançamentos: código do GitHub não inclui os dados do outro banco. Publicação não realizada.

- [x] Mostrar endpoints e campos atuais e futuros antes de alterar o cálculo.
- [x] Aprovar a mudança das fontes e dos cálculos apresentada no plano.
- [x] Importar baixas reais e parciais; previsto pelo vencimento e saldo em aberto.
- [x] Corrigir categorias operacionais, nome e destaque de Sem categoria e De/Para editável.
- [x] Separar ajustes, transferências e movimentações de sócios.
- [x] Corrigir Total do saldo acumulado para o saldo final, com teste.
- [ ] Configurar saldo inicial.
- [x] Conciliação mensal com referências enviadas e testes dos critérios de aceite.

## Bloqueio

A reconexão foi validada e a sincronização completa contém 2.069 movimentos e 190 saldos em aberto. Janeiro a setembro conferem com as referências. Outubro tem R$ 52.682,16 operacionais e R$ 7.000,00 em aportes; diferença de R$ 371,23 frente à referência recebida, preservada sem forçar os dados. A origem exata dessa diferença exige o detalhamento do relatório de referência do usuário.

Saldo inicial depende do valor confirmado de 01/01/2026 informado pelo usuário; não há histórico comprovado. O controle manual está disponível e a tela identifica variação acumulada enquanto o saldo estiver pendente.

Publicação não realizada. A rotina diária existente importa contas a pagar/receber; a nova sincronização de movimentos de caixa é retomável pelo botão Sincronizar caixa.

## Bases da Union no Contábil

- [x] Conferir e filtrar os arquivos enviados, preservando dados e vínculos originais.
- [x] Importar clientes, setores, tipos, atividades e ciências no módulo existente.
- [x] Preservar as bases adicionais e identificar cadastros de pessoas sem conta correspondente.
- [x] Validar quantidades, relações e leitura/edição no Contábil com sessão real.
- [ ] Validar o primeiro acesso das 12 pessoas ainda sem e-mail confirmado — depende de cada pessoa abrir seu link e definir a senha.

Importados 6.775 registros nas 16 bases; 174 clientes, 656 atividades e 661 ciências disponíveis no Contábil. Treze identidades mapeadas, com três administradores e dez analistas preservados. Históricos adicionais consultáveis em Bases da Union, com busca, paginação e detalhes. Criação, leitura, edição e exclusão de atividade temporária verificadas; nenhum registro de teste restante. Formulário de ativação disponível, sem envio de e-mails em massa. Publicação não realizada.

## Agenda de reuniões no Contábil

- [x] Disponibilizar Online/Presencial para o cliente e intervalo de 30 minutos entre reuniões, com oito testes e reserva pública presencial verificada; reserva temporária removida.
- [x] Agenda do Caio Oliveira com calendário, abertura de horários (um ou vários), edição, remoção e cancelamento.
- [x] Link público para o cliente escolher um horário; horário escolhido fica esgotado.
- [ ] Caio informar o link da videochamada e o endereço do escritório em Configurar — depende dele.
- [ ] Ligação com o Google Agenda — adiada a pedido do usuário.

## Empresas e módulos por usuário

- [x] Regra "marcas + módulos" → telas liberadas, com testes.
- [x] Gravação só por administrador; janela Empresas e módulos, resumo na lista e mesmas opções em Novo usuário.
- [x] Só as duas contas do Syer continuam administradoras; as outras 12 veem o que está marcado.
- [ ] Conferir a janela entrando como administrador — depende de o usuário abrir Pessoas › Usuários no preview (a conta do Lovable não corresponde a nenhuma conta do app).

## Integração bancária (Malvo / Open Finance)

- [x] Tabelas por marca com leitura restrita à aba "Integração bancária", servidor (conexão, cópia, fechamento), tela em Financeiro e rotina agendada.
- [x] Quadro "Chaves do Malvo" na Integração bancária, só para o administrador: confere as chaves no Malvo antes de gravar; quem não é administrador não vê (conferido com usuário de teste; chaves inválidas recusadas).
- [ ] O administrador cadastrar o Client ID e o Client Secret na tela — aguarda a conta no Malvo. Depois disso, conectar um banco e conferir os dados brutos com o extrato (nada foi testado com chaves válidas).

Adaptações ao render.os: sem cadastro de despesa fixa/fornecedor, esses passos viram regras; categoria do banco usa o De/Para; Use Noronha fica de fora (caixa do Bling).

## Aplicativo de celular

Compartilha contas, permissões e dados do render.os; cada pessoa vê só as marcas e telas liberadas para ela (resposta do usuário em 21/12/2026).

- [x] Criar o aplicativo ao lado do sistema, com as cores e o R do render.os (ícone com fundo escuro, pois as lojas não aceitam ícone transparente) e a tela de abertura.
- [x] Leituras do aplicativo no servidor: quem sou e minhas marcas (`getEu`), caixa da marca com os mesmos números do Cockpit (`getCaixa`) e lançamentos (`listLancamentos`), com testes de acesso e de caixa.
- [ ] Entrada com a conta do render.os e troca de senha provisória — a peça de entrada do aplicativo só fica disponível na próxima mensagem; instalar com o passo do supabase-auth-expo e conferir as três leituras com uma conta real.
- [ ] Telas: marcas liberadas (abre direto quando há só uma), caixa da marca, lançamentos e conta (sair, política de privacidade, exclusão de conta exigida pelas lojas).
- [ ] Demais módulos no celular (agenda e atividades do Contábil, RH, IA) — a definir com o usuário.
- [ ] Publicar o sistema antes de gerar a versão para as lojas; lojas exigem contas pagas de desenvolvedor Apple e Google.

