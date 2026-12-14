# Análise geral do AQUINO Barbearia & Estética

**Data:** 11/12/2026
**Escopo:** revisão estática do frontend React/Vite, do backend Google Apps Script, da documentação e dos fluxos de administração, cliente e barbeiro. Este documento propõe correções; não altera regras de negócio nem valida a implantação real.

## Síntese

O projeto já cobre muitas áreas da barbearia: agenda, cadastro e relacionamento com clientes, caixa, fidelidade, fila, relatórios, agendamento online e integrações previstas. Há decisões boas no código, como recalcular preço e duração no servidor, proteger operações administrativas selecionadas e rejeitar injeção de fórmulas no Google Sheets.

Apesar da amplitude, o estado atual ainda é de protótipo avançado, não de sistema pronto para operar dados reais com segurança. Os principais bloqueios são a falta de autenticação efetiva do cliente, operações sensíveis expostas pela API pública, um comando de instalação que apaga dados existentes e regras de agenda que não são validadas por completo no momento da gravação. Há também informações demonstrativas e métricas fixas misturadas à interface operacional.

**Recomendação:** corrigir segurança, integridade de agenda e proteção de dados antes de conectar a planilha real ou ativar WhatsApp/Pix. Depois, tornar explícita a fronteira entre demonstração e operação, cobrir fluxos com testes e só então investir no polimento visual mais amplo.

## Achados prioritários

### P0 — Bloquear antes de usar com dados reais

1. **Telefone é tratado como identidade do cliente.** O portal consulta cadastro e agendamentos apenas com o número informado; a resposta de `verificarCliente` inclui nome, nascimento, e-mail, dependentes, foto, visitas, score e status. A sessão local persiste somente o telefone por 24 horas. Não há OTP ou prova de posse do número; o backlog do próprio painel marca OTP como pendente. Além disso, `cancelar` e `reagendar` localizam pelo ID sem conferir que o telefone informado pertence ao agendamento. `atualizarPerfil` também aceita telefone como chave. Isso permite exposição ou alteração de dados e operações de terceiros se alguém souber ou adivinhar o telefone/ID.
   **Correção proposta:** autenticar o cliente com código de uso único enviado ao canal verificado; emitir sessão curta, revogável e validada no servidor; exigir autorização de propriedade em cada leitura e mutação; trocar IDs curtos por IDs não enumeráveis; limitar quais dados cada endpoint devolve.

2. **`setupSheets()` apaga o conteúdo das planilhas.** A rotina chama `clearContents()` em todas as abas existentes e recria os cabeçalhos. O guia de configuração manda executá-la, mas não alerta que uma segunda execução remove cadastros, agendamentos e financeiro.
   **Correção proposta:** separar criação inicial de migrações; recusar execução se houver dados; fazer backup verificável e pedir confirmação explícita para qualquer operação destrutiva. Não executar essa função em uma planilha de produção como está.

### P1 — Corrigir antes de abrir a operação

3. **A API pública permite ações e mensagens sem autorização administrativa.** O `SITE_TOKEN` é enviado pelo frontend e, por ser `VITE_*`, fica no JavaScript público. Mesmo assim, `enviarLembrete` e `enviarSinal` aparecem no roteador antes das rotas com `requireRole_`; `uploadFoto`, atualização de perfil, cancelamento e reagendamento também aceitam chamadas sem identidade do cliente. Algumas dessas ações escrevem dados, criam Pix ou enviam WhatsApp.
   **Correção proposta:** autenticar toda operação administrativa no servidor; deixar públicas apenas operações estritamente necessárias ao agendamento; proteger mutações de cliente com a sessão verificada; aplicar limites por IP e por conta em um gateway confiável.

4. **Links públicos de barbeiro não protegem os indicadores que prometem proteger.** O token é calculado como os primeiros 12 caracteres hexadecimais de `SHA-256(id + SITE_TOKEN)`. O ID do barbeiro é sequencial e a lista pública de barbeiros informa IDs; o `SITE_TOKEN` precisa estar no bundle do site. Com esses dados, os links dos demais barbeiros podem ser calculados e a rota pública devolve faturamento, meta, posição e atendimentos.
   **Correção proposta:** gerar credenciais aleatórias de alta entropia, armazená-las em segredo no servidor, permitir rotação/revogação e conferir autorização antes de devolver métricas individuais.

5. **A reserva é validada de forma diferente na consulta e na gravação.** `actionSlots_` considera horário de funcionamento e eventos do Google Calendar, mas `actionAgendamento_` não confirma que a data/hora pertence aos horários abertos nem reconsulta o Calendar antes de gravar. O conflito é verificado sem `LockService`, abrindo corrida para duas reservas simultâneas. A seleção de barbeiro existe no portal, mas a consulta de slots não recebe o barbeiro e os conflitos são globais; com mais de um profissional ativo, a agenda bloqueia capacidade que poderia ser usada por outro barbeiro. `reagendar` também não revalida horário de funcionamento, bloqueios e janela de antecedência.
   **Correção proposta:** centralizar a regra de disponibilidade em uma função usada pela consulta, agendamento e reagendamento; validar profissional, duração, expediente, feriados, Calendar e política de cancelamento no servidor; serializar a verificação e gravação com lock ou armazenamento transacional.

6. **O aceite de privacidade não é registrado e as campanhas não respeitam o opt-out.** A caixa `aceito` do portal apenas habilita o botão; o payload de agendamento não envia consentimento e o schema não guarda versão/data/hora. O backend guarda `optout_<telefone>` para mensagens automáticas, mas `actionCampanha_` filtra cliente bloqueado e não consulta `optOut_`. A política e os termos prometem respeito ao opt-out. Também há campos usados pelo sistema, como dependentes e foto, que não aparecem na tabela de dados da política. Isso é uma inconsistência técnica e documental que precisa de revisão com o responsável e assessoria jurídica; esta análise não conclui conformidade legal.
   **Correção proposta:** persistir o aceite e sua versão; separar consentimento operacional de marketing; filtrar opt-out em todo envio promocional; manter histórico de revogação; alinhar documentos ao tratamento real e à retenção praticada.

7. **A rota pública recebe a configuração completa e a limitação de chamadas é frágil.** `getConfig` devolve o objeto inteiro, embora o portal use apenas alguns campos; esse objeto inclui alvos, comissões e outras configurações internas. Várias requisições GET sem telefone compartilham a chave `get_anon` no rate limit, e POST sem telefone compartilha `post_anon`; o identificador pode ser escolhido pelo chamador. A verificação HMAC da Meta aceita chamadas sem assinatura quando o modo estrito não está ativo, e o setup não o ativa por padrão.
   **Correção proposta:** criar uma configuração pública por allowlist, separar dados públicos e administrativos, limitar por origem/identidade confiável e configurar verificação de webhook que falhe fechada antes de habilitar integrações.

8. **A interface pode apresentar números de demonstração como indicadores operacionais.** A página CRM define retenção, reativações, no-show e automações como constantes fixas. A busca global é gerada de `DB_RAW`, não dos dados ativos; pode listar exemplos e omitir clientes reais. O briefing remove o cartão e mostra “ação registrada” sem realizar a ação indicada.
   **Correção proposta:** conectar cada número e botão a uma operação real; apresentar período, origem e horário de atualização; remover o cartão somente após sucesso; rotular simulações e desabilitar no modo demo ações que pareçam reais.

### P2 — Preparar para uso sustentável

9. **Dados padrão divergem entre administração, portal e documentos.** O painel/backend usam “Av. 28 de Abril, 1200”; o portal e documentos legais usam “R. Carlos Gomes, 256”. Os serviços de demonstração também divergem: “Corte” aparece como R$ 45/45 min na configuração administrativa e R$ 40/60 min no portal; “Barba” aparece como R$ 30/30 min contra R$ 35/35 min. É preciso confirmar os dados oficiais com o responsável e definir uma fonte única; no demo, clientes e equipe não devem receber catálogos diferentes.

10. **A documentação de instalação aponta para um arquivo inexistente.** O README orienta `cp .env.example .env.local`, mas não existe `.env.example` versionado. Também há sinais de documentação de versões diferentes: o README menciona v9.3, enquanto o código declara endpoints/versões posteriores.
    **Correção proposta:** adicionar um `.env.example` sem segredos, documentar valores necessários e opcionais, modo demo, migração não destrutiva, publicação e rollback; atualizar versões e contratos a partir do código vigente.

11. **A validação automática é pequena para o risco e o tamanho do sistema.** `package.json` só define `dev`, `build` e `preview`; não há scripts de teste/lint nem arquivos de teste identificados. O build do Vite passou, mas produziu um bundle de 547,48 kB sem gzip e avisou que ultrapassa 500 kB. `npm audit` encontrou 8 vulnerabilidades no conjunto de desenvolvimento (5 altas, 2 moderadas, 1 baixa); `npm audit --omit=dev` encontrou zero vulnerabilidades de produção no momento da checagem. O backend passou apenas por parse sintático em Node; APIs do Google Apps Script e integrações externas não foram executadas.
    **Correção proposta:** criar testes para regras de agenda, preço, status, fidelidade, permissões e pagamentos; adicionar lint e CI; atualizar dependências de desenvolvimento com avaliação de compatibilidade; separar bundles por rota e carregar telas sob demanda.

12. **Módulos grandes dificultam corrigir sem regressões.** `src/App.jsx` tem 5.738 linhas, `src/BookingPortal.jsx` 2.271 e `backend/Codigo.gs` 2.817. Estado, apresentação, validação e chamadas de API se misturam. Há interação real, mock e toast no mesmo fluxo.
    **Correção proposta:** refatorar gradualmente por domínio (agenda, clientes, CRM, caixa, financeiro, configurações) e separar serviços/API, modelos e componentes. Fazer isso após criar testes de caracterização, não numa reescrita de uma vez.

13. **Dados de privacidade e retenção precisam ser reconciliados com o código.** A política declara retenção de até 30 dias depois da relação, enquanto a exclusão de cliente conserva agendamentos e histórico financeiro. Fotos ficam em link do Google Drive configurado para “anyone with link”. A tabela de dados não inclui dependentes/fotos. Definir, documentar e implementar retenção, acesso, exportação e exclusão coerentes; revisar textos jurídicos antes de publicação.

## Revisão visual e de interação

A crítica Impeccable foi feita por avaliação de código independente do detector. Não houve screenshot: o navegador não permitiu anexar ou abrir abas novas nesta sessão por exigir uma política de rede do app desktop. As respostas HTTP 200 confirmam apenas que Vite devolveu o shell SPA, não que as telas foram renderizadas.

**Pontuação heurística:** 23/40 (57,5%). Visibilidade de estado 2/4; correspondência com o mundo real 3/4; controle e liberdade 3/4; consistência 2/4; prevenção de erros 2/4; reconhecimento 3/4; flexibilidade 2/4; estética/minimalismo 2/4; recuperação de erros 2/4; ajuda 2/4.

**O que funciona:** o portal usa uma identidade AQUINO própria; a reserva é dividida em etapas com resumo de preço/duração e retorno; a agenda, os clientes em risco e a fila são conceitos úteis para o trabalho da barbearia.

**Problemas prioritários de UX:**

- **P1:** ações do briefing como “Ativar sinal” e “Disparar para waitlist” apenas dispensam o cartão e mostram confirmação. Ligar ao fluxo real e confirmar sucesso antes de dizer que foi feito.
- **P1:** navegação e seleção de serviço, barbeiro, data e horário usam elementos `div` clicáveis sem semântica de botão/seleção. Migrar para controles nativos, estado selecionado acessível e foco visível.
- **P1:** busca administrativa está ligada a dados fixos, não aos registros atuais.
- **P2:** há 11 opções na navegação desktop, 9 em “Mais” no celular e 10 serviços demo sem agrupamento. Agrupar por tarefa/categoria e destacar opções frequentes.
- **P2:** erros da visão do barbeiro pedem nova tentativa, mas não têm botão “Tentar novamente”; a página também diz que atualiza sozinha, embora faça apenas uma leitura inicial.
- **P2:** idioma adicional está incompleto; alguns estados e mensagens dinâmicas continuam em português.
- **P3:** detector encontrou 5 avisos em 2 regras: uma curva de easing elástica (`src/App.jsx:20`) e quatro transições de propriedade de layout em barras/gráficos (`src/App.jsx:1014, 1936, 4014`; `src/BookingPortal.jsx:1728`). O impacto provável está localizado nos indicadores; rever a curva de animação no admin.

## Limites do RBAC de navegação (issue #6)

O painel usa `perfil` e `permissoes` retornados por `actionDashboard_` para filtrar menus, atalhos e páginas diretas. Hoje, a matriz do servidor libera `dashboard` e `morningBriefing` para os três perfis, `metricas` para administração e recepção, e configuração/serviços apenas para administração. Financeiro usa a permissão `verMetricas`; Relatórios permanece exclusivo da administração porque também consulta `resumoMensal`/`comissao`, sem concessão explícita para recepção. A maior parte das demais ações não tem entrada explícita em `RBAC` e, por isso, `requireRole_` as restringe à administração.

Isso deixa lacunas que a navegação não pode corrigir sozinha:

- `actionDashboard_` aceita os três perfis e devolve a agenda global do dia e campos de clientes. O frontend oculta esses dados para barbeiro, mas a resposta ainda chega ao navegador; o servidor precisa filtrar a resposta para garantir autorização de dados.
- A chave `BARBEIRO_KEY` representa um perfil compartilhado, sem vínculo com um barbeiro específico. Não há base para filtrar a agenda por profissional nem para conceder acesso individual.
- A recusa de páginas diretas no painel é uma proteção de interface. A autorização efetiva continua dependendo de cada endpoint; não existe autorização de página ou sessão persistente no servidor.

Para liberar agenda, clientes, caixa, relatórios ou outras áreas à recepção/barbeiro, o backend precisa declarar permissões para as operações correspondentes e filtrar os dados por perfil antes de a navegação expor essas áreas.

## Plano recomendado

1. **Segurança e proteção de dados:** OTP/sessões de cliente, autorização de propriedade, RBAC completo, proteção das ações de envio e dos dados de barbeiro, allowlist da configuração pública, hardening dos webhooks, opt-out e consentimento registrável.
2. **Integridade operacional:** rotina de migração segura; validação central de agenda; conflitos por profissional/recurso; locks/transações; rastreio confiável de presença, falta, pagamentos e caixa.
3. **Verdade dos dados:** uma fonte única para serviços, preços, horários e endereço; remover KPIs e ações simuladas do modo real; indicar demo/produção e falhas de integração sem ambiguidade.
4. **Verificação e manutenção:** testes de regras críticas no frontend/backend, lint, CI, atualização de dependências e divisão gradual dos módulos.
5. **UX e acessibilidade:** botões/seletores nativos, foco e teclado, menos opções por tela, erros com recuperação, busca por dados ativos e redução de texto/indicadores decorativos.
6. **Expansão de produto:** priorizar o backlog que afeta a operação desejada, como visão mensal de agenda, automações configuráveis e recursos/salas para estética. Itens como multiunidade exigem arquitetura própria e não devem ser tratados como simples extensão.

## Evidências e limites da checagem

- `npm run build`: passou; bundle único de 547,48 kB (154,34 kB gzip), com aviso de chunk grande.
- `node --check < backend/Codigo.gs`: passou no parse sintático; isso não simula APIs do Apps Script.
- `npm audit`: 8 vulnerabilidades na árvore incluindo dependências de desenvolvimento; `npm audit --omit=dev`: zero na árvore de produção.
- Rotas `/`, `/agendar` e `/barbeiro?b=demo`: HTTP 200 no servidor local, mas sem inspeção visual do DOM por bloqueio de navegador.
- Não há `.env.local`; o projeto local está sem backend configurado e funciona em modo demonstração. Meta, Mercado Pago, Calendar e planilha não foram conectados nem exercitados.
- Não foram encontrados scripts de teste/lint, testes automatizados ou workflow de CI no repositório revisado.
- Nenhum endpoint externo ou planilha real foi alterado. As vulnerabilidades de autorização são achados de leitura de código, não um teste de invasão.
