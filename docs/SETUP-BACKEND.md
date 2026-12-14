# AQUINO — Backend (Google Apps Script)

Guia de configuração do backend. Schemas, payloads, respostas e segurança do
sistema de agendamento.

## Estrutura
- **Schemas EXATOS** (PARTE 6.9/6.10):
  - Clientes: ClienteID · Telefone · Nome · NomeAbreviado · UltimoAgendamento ·
    TotalAgendamentos · IntervaloDias · Nascimento · UltimoLembrete · Email · Dependentes ·
    Foto · Bloqueado · Pontos · MescladoPara
  - Agendamentos: ID · Nome · NomeAbreviado · Telefone · ClienteID · Servico ·
    Duracao · Data · Horario · Preco · Status · CriadoEm · SinalStatus ·
    Barbeiro · Para · Observacao · HistoricoPresenca · BarbeiroID
  - Financeiro: Data · Tipo · Categoria · Descricao · Valor · Profissional ·
    AgendamentoID · FormaPagamento · Status
- **Respostas canônicas**: `{success,error}` / `{encontrado,...}` exatamente como
  6.4 e 6.5 (inclui erros "Horário não disponível", "Já cancelado",
  "Agendamento já realizado", "Agendamento não encontrado").
- **IDs**: ClienteID `CLI-001` sequencial (com LockService); Agendamento UUID 8 hex.
- **Status**: confirmado · presenca_confirmada · cancelado · faltou · realizado.
- **Anti-spam**: `UltimoLembrete` (col I) gravado SEPARADO de `UltimoAgendamento`
  (col E) — o bug nº 1 da v1.0, agora garantido.
- **IntervaloDias** validado 1–365. **NomeAbreviado** gerado automaticamente.
- **Segurança P0/P1** (PARTE 11/17): SITE_TOKEN + ADMIN_KEY server-side,
  comparação tempo-constante (timing-safe), sanitização anti formula-injection
  (= + - @), rate limit 15/min via CacheService, HMAC-SHA256 do webhook,
  erros genéricos (sem stack trace), rota admin ofuscada, Log via appendRow.


## Novas Script Properties (cobrança / Mercado Pago) — v9.3
- `COBRANCA_MODO` = `desativado` (MVP/Modelo A). Outros: `universal`, `novatos`,
  `reincidentes`, `premium`, `longos`, `score` (SEÇÃO 34).
- `COBRANCA_PERCENTUAL` = `30` · `COBRANCA_DURACAO_MIN` = `60` ·
  `COBRANCA_SCORE_LIMITE` = `5` · `COBRANCA_HORARIOS_PREMIUM` = `sabado,domingo`.
- `MP_ACCESS_TOKEN` (Mercado Pago) · `GAS_WEBHOOK_URL` (= URL /exec, para o
  notification_url do Pix) · `SITE_URL`. Preencher para ativar o Pix do sinal.

> Configure o webhook do Mercado Pago apontando para a URL /exec com `?source=mp`.
> O sinal só é exigido quando `COBRANCA_MODO` ≠ `desativado` e `deveExigirSinal()`
> retorna true; o agendamento fica `aguardando_sinal` até o pagamento ser aprovado.

## Financeiro V2

O painel usa `metricas` com `visao: "financeiro"`, disponível para os mesmos
perfis das métricas administrativas. Série e totais cobrem os últimos 7, 30
ou 90 dias corridos, incluindo hoje no fuso do projeto Apps Script
(`America/Sao_Paulo` é o fuso de referência da operação). Configure também
esse fuso na planilha para manter as datas de calendário consistentes.

- **Recebido** soma comandas pagas pela data de fechamento e valores confirmados
  na aba Financeiro, como gorjetas, quitações de fiado e sinais Pix. O lançamento
  de serviço gerado pela própria comanda é contado uma vez. Sinais Pix usam a
  data de aprovação informada pelo Mercado Pago ou a data do webhook, se ausente.
  Quando houver sinal já pago, registre na comanda o saldo cobrado no caixa para
  que os dois recebimentos correspondam ao valor total da venda.
- **Saídas** incluem sangrias pela data da retirada e lançamentos de saída
  confirmados, incluindo estornos pela data da devolução. Saídas são exibidas
  como valores positivos. Uma entrada negativa é tratada como saída. O saldo
  da movimentação é recebido menos saídas, excluindo valores de abertura e
  fechamento do turno. A conferência com o Caixa usa os lançamentos do turno.
  O campo «Vendas» do Caixa soma comandas fechadas, inclusive fiado, e as
  gorjetas e quitações ficam em lançamentos separados.
- **Previsto a receber** soma os valores de agendamentos confirmados, com
  presença confirmada ou aguardando sinal, pela data do atendimento e
  descontando o sinal que continua pago. Soma também o fiado ainda em aberto
  lançado no intervalo. A quitação sai da previsão e entra no recebido pelo
  dia do pagamento. Cancelamentos, faltas e atendimentos já realizados saem da
  previsão. Um cancelamento de agenda preserva a entrada de um sinal pago até
  que haja um estorno registrado como saída.
- **Histórico** reconhece quitações antigas pela data em `Metricas`. Para
  estornos antigos, usa a data do evento e o valor do sinal em `Financeiro`,
  pois o evento gravava o preço do serviço. Sinais antigos gravados com
  a data do agendamento e quitações sem data de pagamento confirmada ficam
  fora do recebido e geram um aviso de conciliação.

## Preço e duração por profissional

Em Configurações → Serviços & Preços, edite o serviço, escolha o profissional
e preencha os campos individuais. Um campo em branco herda o padrão do catálogo.
Use **Salvar no servidor** para publicar a configuração no Apps Script.

O portal consulta `slots` com a data, os IDs dos serviços e o `barbeiroId`.
O painel faz a mesma consulta autenticada via `slotsAdmin`. A resposta contém
os horários e a cotação calculada no servidor. No portal, o desconto vigente
para múltiplos serviços incide sobre os valores já ajustados. A gravação recalcula
a cotação e usa a mesma regra de disponibilidade. Se a cotação mudou, é preciso
consultar os horários novamente antes de confirmar.

Reservas de profissionais diferentes podem coincidir. Bloqueios da barbearia,
eventos externos com horário no Google Agenda e reservas sem profissional
identificável ocupam a agenda de todos. Reservas antigas com nome reconhecível
ocupam o horário daquele profissional. O administrador continua dispensado de
antecedência e sinal e também escolhe os horários dentro do expediente, respeitando
os bloqueios. Se um Google Agenda vinculado ficar indisponível, a consulta e a
gravação informam o erro. No reagendamento, valem os valores gravados na reserva original.

O cadastro interno em etapas utiliza os contratos atuais de `slotsAdmin` e
`agendamento` para cliente, serviço, profissional, data e horário. A integração
de recursos permanece pendente da issue #9. Os intervalos são calculados no servidor.

## Intervalo operacional entre atendimentos

Em Configurações → Serviços & Preços, informe o intervalo após o serviço em
minutos. O intervalo individual do profissional prevalece sobre o padrão do
serviço; vazio herda o padrão e zero desativa a folga. Em uma reserva com vários
serviços, usa-se o maior intervalo, uma única vez ao final. A duração comercial
continua separada, inclusive no portal, nas mensagens e no Google Agenda.

A consulta de horários, a gravação e a remarcação reservam atendimento e folga
no mesmo profissional, dentro do expediente, e verificam também bloqueios e
eventos externos. Reservas sem profissional identificável bloqueiam a equipe.
A folga é gravada com a reserva e permanece igual após mudanças na configuração;
reservas anteriores à coluna usam zero. Cancelamento e falta liberam a ocupação.
A agenda administrativa indica a folga junto ao atendimento.

A primeira nova reserva verifica a coluna S inteira antes de criar o cabeçalho
`IntervaloMin`; se houver dados incompatíveis, recusa a gravação. Confira a
planilha e faça backup antes da atualização do Apps Script. Não execute
`setupSheets` em dados existentes como forma de migração.

A versão do site e a do Apps Script precisam oferecer o mesmo contrato. A
primeira gravação adiciona o cabeçalho `BarbeiroID` na coluna R, se livre, e
preserva as linhas anteriores. Se a coluna R já contém dados personalizados,
ajuste a estrutura da planilha antes de habilitar a gravação. A atualização
dispensa `setupSheets`, que limpa as abas existentes.

## Recursos compartilhados (issue #9)

Em **Configurações → Recursos**, cadastre ou edite salas, cadeiras e
equipamentos. A capacidade representa o número de reservas simultâneas.
O expediente aceita um intervalo por dia da semana no fuso da operação,
com abertura e fechamento no mesmo dia. O formulário de cadastro começa com
uma cópia do expediente da barbearia, que pode ser ajustada por recurso.
Vincule os serviços compatíveis pelo catálogo. É possível guardar um recurso
inativo ou sem vínculos. Em demonstração, o cadastro fica no navegador.

No painel conectado, **Salvar recurso** grava diretamente no servidor.
`recursosListar` e `recursoSalvar` são ações POST para administradores e
usam o mesmo token, chave e controle de acesso das demais ações do painel.
Cada recurso ocupa uma Script Property `AQ_RECURSO_<uuid>` e tem
`id`, `nome`, `ativo`, `capacidade`, sete `horarios` no formato
`{ dia, fechado, abre, fecha }`, `servicoIds` (IDs do catálogo em texto)
e `versao` (0 na criação). Reenvios iguais são aceitos e uma edição
concorrente exige recarregar. O cadastro de recursos funciona em instalações
existentes sem mudanças nas abas. Para remover um serviço do catálogo,
desvincule-o de todos os recursos, inclusive inativos.

### Disponibilidade e ocupação

Um serviço vinculado exige um recurso compatível e ativo. Para um agendamento
com vários serviços, o servidor reserva um recurso para cada necessidade e
reutiliza o mesmo recurso quando ele atende a mais de um serviço. Cada recurso
alocado ocupa uma unidade de capacidade pela duração total da reserva, mais
a folga determinada pela regra da issue #10. A capacidade é compartilhada
entre profissionais. Serviços sem vínculos continuam agendáveis.

A consulta e a gravação verificam todo o intervalo, inclusive a folga. A
ocupação é gravada sob a trava da agenda. A remarcação procura uma alocação
para os serviços exigidos na reserva original e preserva preço, duração e
folga. Cancelamentos, faltas e expirações de sinal que cancelam a reserva
liberam capacidade. O painel exibe o nome registrado na reserva.

A primeira gravação com recurso prepara a coluna T (`RecursosReserva`)
quando ela está vazia. Se a coluna tiver dados ou outro cabeçalho, a reserva
é recusada até ajustar a planilha. Reservas anteriores à alocação de recursos
continuam com a ocupação original por profissional. Alterações de vínculo,
status e expediente valem para novas consultas e remarcações. A redução de
capacidade exige liberar as reservas em aberto do dia atual e futuras que
já usam o recurso.

## Ações implementadas
- GET: `ping`, `getConfig`, `listarServicos`, `verificarCliente`, `slots`,
  `meusAgendamentos`, verificação de webhook (`hub.challenge`).
- POST: `agendamento`, `cancelar`, `confirmarPresenca`, `reagendar`,
  `enviarLembrete`, `enviarSinal`; painel: `slotsAdmin`, `dashboard`, `morningBriefing`,
  `salvarConfig`, `servicoCreate/Update/Delete`; webhook Meta (`entry[]`).

## Menu interativo do WhatsApp (V2)

- **Agendar** abre o link do portal, **Consultar** mostra os agendamentos e
  **Falar com equipe** usa o fluxo de atendimento existente.
- Digite `MENU TEXTO` para ver as seis opções numeradas. `AGENDAR`, `CONSULTAR`
  e `ATENDENTE` continuam disponíveis. Se a Meta rejeitar o formato interativo
  na janela de atendimento, o bot tenta o menu em texto. Timeout e falhas
  ambíguas encerram a tentativa para evitar um segundo envio.
- A aba `WhatsAppEventos` é criada sob demanda. A chave derivada de cada
  `wamid` é gravada sob lock antes da ação, sem armazenar o remetente ou o
  conteúdo da mensagem. Preserve essa aba para manter o histórico de
  deduplicação. Se a ação falhar depois da gravação, uma reentrega do mesmo
  evento não repete a ação.
- A janela de 24h considera o horário da mensagem recebido da Meta. Eventos
  atrasados além da janela são ignorados. O webhook responde a mensagens do
  cliente e não inicia conversas com modelos. Fora da janela, qualquer envio
  de menu exigirá um modelo aprovado e um fluxo explícito de disparo. Respostas
  a botões de um modelo são reconhecidas pelos payloads `aqv2_menu_agendar`,
  `aqv2_menu_consultar` e `aqv2_menu_atendente`.
- Rode `node --test tests/whatsapp-menu.test.mjs` para validar com payloads
  fictícios. A homologação precisa confirmar a assinatura do webhook, a
  entrega e os callbacks no WhatsApp, inclusive falhas assíncronas indicadas
  por eventos de status. O fallback local cobre rejeições síncronas da API.

## Setup
1. Planilha Google → Extensões → Apps Script → cole o `Codigo.gs`.
2. Rode `setupScriptProperties` → **altere** SITE_TOKEN e ADMIN_KEY; preencha as
   chaves da Meta (WHATSAPP_TOKEN, PHONE_NUMBER_ID, VERIFY_TOKEN, META_APP_SECRET,
   SAC_NUMERO) em Projeto → Propriedades do script.
3. Em uma planilha nova, rode `setupSheets` para criar as abas com os cabeçalhos
   canônicos e o catálogo inicial. A rotina apaga o conteúdo das abas existentes.
4. (Opcional) Rode `criarTriggers` para os gatilhos de tempo. Agora inclui também
   `reenviarPendentes` (a cada 30 min — fila de reenvio) e `backupSemanal`
   (segunda 3h — backup JSON no Drive, pasta `AQUINO_Backups`, retém 8).
5. **Permissão do Calendar:** na 1ª execução o GAS pedirá autorização de acesso
   ao Google Calendar — aceite. Para enviar **convite ao cliente** (`sendInvites:true`,
   SEÇÃO 32) é preciso o escopo `https://www.googleapis.com/auth/calendar`; ao ativar
   o e-mail/convite, **re-autorize** o script na primeira execução seguinte. Opcional:
   defina `CALENDAR_ID` nas Script Properties. Sem esse ID, a disponibilidade usa
   os agendamentos e bloqueios da planilha.
   - **E-mail (opcional):** o convite do Calendar já manda um e-mail ao cliente. Para um
     e-mail extra com a sua marca, defina `EMAIL_ATIVO=1` (cuidado: cota MailApp = 100/dia;
     o código pula o envio se restarem < 10). `EMAIL_DONO` recebe alerta se o token Meta expirar.
   - **RBAC (opcional):** defina `BARBEIRO_KEY` e/ou `RECEPCAO_KEY` para perfis com acesso
     reduzido. Sem essas chaves, só existe o perfil admin (comportamento idêntico ao anterior).
6. Implantar → App da Web → Executar como **Eu** · Acesso **Qualquer pessoa** →
   copie a URL `/exec` para `VITE_GAS_URL`. `VITE_SITE_TOKEN` = `SITE_TOKEN`.

## Preferências de mensagens (AQ-V2-03)

| Categoria | Canais | Padrão sem escolha registrada |
| --- | --- | --- |
| Atendimento, incluindo confirmações, lembretes de reserva, cobrança de sinal e avisos de vaga | WhatsApp | Ativo |
| Atendimento, incluindo confirmação e convite do Google Calendar | E-mail | Ativo quando a integração correspondente estiver configurada |
| Pesquisa após atendimento concluído | WhatsApp | Ativo |
| Marketing, incluindo campanhas, aniversários e convites de retorno | WhatsApp | Bloqueado até haver escolha afirmativa |

Respostas a mensagens recebidas e alertas internos seguem seus próprios fluxos.
O painel recebe só o resultado operacional dos disparos. Os lembretes manuais
e o envio de sinal exigem credencial de administrador ou recepção.

A aba `PreferenciasMensagens` é criada na primeira gravação e guarda telefone
normalizado, horário, origem e escolhas em uma única linha por alteração. A
última linha representa a escolha vigente. Os vetos `optout_<telefone>=1`
continuam valendo para marketing. Preserve essas propriedades em bases existentes.
O comando **SAIR** no WhatsApp registra o bloqueio promocional quando a assinatura
do webhook é verificada. A confirmação é enviada depois da gravação.

`MensagensPendentes` ganha a coluna I `Categoria` no primeiro enfileiramento.
O reenvio lê a decisão vigente antes de cada tentativa e finaliza como
`suprimido` o item cuja categoria ou canal estiver bloqueado. Pendências
legadas sem categoria também ficam suprimidas, pois texto e nome de modelo
podem ter vindo de campanhas. A fila conserva as linhas para revisão.
A regra de e-mail vale para novos envios e convites. Convites já emitidos
continuam sob controle do Google Calendar.

O portal depende de sessão verificada no servidor para disponibilizar
preferências ao cliente. Ao integrar essa sessão, derive o telefone da
identidade verificada e trate a reativação após um descadastro legado como
novo consentimento explícito. Para validar com dados fictícios, rode
`node --test tests/preferencias-mensagens.test.mjs`.

## Revisão de cadastros duplicados (AQ-V2-17)

Em **Clientes → Revisar duplicatas**, um administrador pode partir de uma coincidência
de telefone, e-mail ou nome normalizado, ou selecionar manualmente os dois cadastros.
A prévia compara os valores e apresenta os vínculos a migrar. A gravação exige a
confirmação da identidade e usa a prévia assinada pelo backend. Se os dados revisados
mudarem, gere uma nova prévia.

- O cadastro principal conserva seu ID e seus campos preenchidos. Campos vazios do
  perfil recebem os valores disponíveis no duplicado. O resultado reúne os dependentes,
  soma os saldos de pontos e contadores existentes, conserva o bloqueio mais restritivo
  e adota as datas mais recentes de agendamento e lembrete entre os cadastros.
- Os vínculos explícitos ao ID duplicado passam para o ID principal em Agendamentos,
  Comandas, FilaEspera, Feedbacks e Pontos. Os registros conservam seus IDs e contatos.
  Financeiro e Caixa já referenciam agendamentos e comandas pelos respectivos IDs.
  Registros sem ID de cliente permanecem disponíveis nas origens para revisão individual.
- As evidências de comparecimento e os cupons já usados permanecem nas linhas
  originais de agenda e comanda. Marcadores de emissão legada dos cadastros
  arquivados também mantêm o marco em revisão na ficha principal.
- O duplicado fica na própria aba Clientes com a coluna O `MescladoPara` preenchida.
  A lista ativa e a busca por telefone pulam essa linha. Telefones históricos permanecem
  nas reservas originais e um número diferente do principal não vira um meio de acessar
  o perfil consolidado pelo portal. A ficha administrativa mostra o histórico completo
  de visitas e as comandas vinculadas.

### Configuração e recuperação

Para homologar a gravação, use um Apps Script ligado a uma **cópia isolada com dados
fictícios**. Adicione o [serviço avançado Google Sheets](https://developers.google.com/apps-script/advanced/sheets)
com o identificador `Sheets`. A coluna de arquivamento e a aba `MesclagensClientes`
são preparadas pelo primeiro lote confirmado, quando necessário. Evite edições manuais
na estrutura da cópia durante a operação. `setupSheets()` limpa abas existentes.

O [lote atômico do Sheets](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate)
grava os vínculos, os campos reconciliados, o arquivamento e a auditoria juntos.
O intervalo nomeado `AQ_Mesclagem_CLI_…` impede que o mesmo cadastro seja arquivado
outra vez pelo lote. A auditoria registra a operação, horário, perfil autenticado, IDs,
contagens e nomes dos campos atualizados. O perfil é `admin` porque o painel usa uma
chave compartilhada, sem identificação individual do operador.

Se a confirmação perder a resposta, use **Verificar e tentar novamente**. Ela reenvia
a mesma operação. Um lote aplicado devolve o recibo existente, e um lote rejeitado pode
ser aplicado novamente se a prévia ainda for válida. O registro recente no painel e a aba
`MesclagensClientes` permitem consultar o resultado após recarregar. Para investigar
uma confirmação equivocada, compare uma cópia anterior à mesclagem com a auditoria,
confira as alterações posteriores e preserve os registros adicionados após a operação.

O ensaio local usa somente memória e simula falhas antes da gravação e após o commit.

```bash
node --test tests/cliente-mesclagem.test.mjs
```

## Origem dos clientes e indicação (AQ-V2-18)

O cadastro registra um canal de origem e, quando há um código válido, o ID interno
de quem indicou. A área **Clientes** mostra os totais por canal e período sem
retornar nome, telefone ou e-mail de quem compartilhou o código. A consulta e as
alterações exigem `ADMIN_KEY`.

- O campo de código no primeiro agendamento online é opcional. Sem código, o
  cliente entra pelo canal `portal` e conclui o cadastro normalmente. Um código
  `AQ-XXXXXXXXXXXX` válido vincula a indicação uma vez; código inválido, bloqueado,
  próprio ou já usado por um cadastro existente retorna uma mensagem clara. A
  resposta nunca revela a identidade do indicador.
- Novos clientes criados pelo painel recebem a origem `painel`; novos registros
  adicionados por CSV recebem `importacao`. Atualizações via CSV preservam a origem
  já registrada. Importações antigas e cadastros anteriores sem origem continuam
  sem atribuição retroativa; o resumo mostra a contagem desses cadastros ativos à parte.
- Códigos novos são aleatórios e únicos. O painel pode gerar um código para um
  cadastro antigo quando ele precisar ser compartilhado. Se um cadastro for
  mesclado, o código do arquivado continua válido e passa a apontar para o ID
  principal; o resumo conta somente o cliente ativo.
- Na mesclagem, uma atribuição preenchida no principal prevalece. Se o principal
  não tiver canal ou indicador, o valor disponível do arquivado é levado para ele.
  A linha arquivada mantém os dados anteriores para consulta administrativa.
- Para corrigir a origem, um administrador salva o novo canal; para marcar ou
  corrigir uma indicação, informa um código válido. A correção recebe a data atual
  e gera uma métrica de auditoria com IDs internos, sem contatos. O resumo usa a
  data da atribuição/correção atual; assim, corrigir uma origem pode movê-la para
  outro período. Cadastros legados só entram em um período quando forem corrigidos.

As colunas `Origem`, `IndicadorID`, `OrigemEm`, `CodigoIndicacao` e `IndicacaoEm`
ocupam P:T na aba `Clientes`. O backend preenche esses cabeçalhos quando estão
vazios e preserva as demais colunas; se encontrar dados ou títulos conflitantes,
interrompe a operação para revisão manual. Não execute `setupSheets()` numa base
com dados, pois essa rotina apaga o conteúdo das abas.

## Implementado x Pendente (espelha PARTE 19 do master)
- ✅ Implementado aqui (núcleo + bot completo):
  - Site/API: agendar, cancelar, confirmarPresenca, slots, meusAgendamentos, CRM.
  - Schemas canônicos + segurança P0/P1 + CRUD de serviços + config completa.
  - **Motor de conversa do bot** (PARTE 7/8): máquina de estados em CacheService
    (TTL 6h) — menu principal personalizado, fluxo de cancelamento 0/1/2+
    (CONFIRMAR_CANCELAMENTO / ESCOLHER_CANCELAMENTO), confirmação C/SIM,
    escalada ATENDENTE, "Meus agendamentos", lista de serviços, e NPS pós-atendimento.
  - **Regra das 24h** (PARTE 9): `clienteAtivouJanela_` decide texto livre x template.
  - **Triggers reais** (PARTE 5.3): `verificarLembretes` (24h/1h),
    `verificarLembrete5Dias`, `verificarReativacao` (inativo + aniversário ANIV10),
    `registrarFaltas`, `verificarFeedback` (NPS) — todos com anti-duplicata.
  - **5 templates Meta** nomeados (lembrete_24h, lembrete_1h, reativacao_cliente,
    lembrete_5dias, aniversario) + envio livre e via template (`enviarWhatsAppTemplate_`).
  - **Google Calendar** (PARTE 5/19): cria evento ao agendar, remove ao
    cancelar (mapa agendamentoID→eventID em Script Properties) e alimenta a
    disponibilidade em tempo real do `slots` (eventos/folgas/feriados bloqueiam horários).
- ⏳ Pendente — operacional/integração externa (não é lógica de código):
  - **Mercado Pago** (sinal/cobrança) em `enviarSinal` — comentado.
  - **Credenciais Meta**: gerar token permanente + submeter os 5 templates p/
    aprovação (1–3 dias úteis) e setar `TEMPLATES_ATIVOS=1`.
  - HMAC: o GAS não expõe headers em `doPost(e)`; a função está pronta e ativa
    quando `META_APP_SECRET` + assinatura (via proxy/param) existem.

> Nada inventado: o que resta é exatamente o que o master marca como
> integração externa / V2. O site + CRM + segurança + bot estão completos e fiéis.

### Cupom individual do sorteio (AQ-V2-12)

- **Fidelização → Sorteio** começa com a campanha desligada. Quando ligada, o
  sorteio usa os pesos cadastrados se a primeira resposta à pesquisa
  pós-atendimento for de 4 ou 5 estrelas. Cada atendimento gera uma participação.
  O WhatsApp informa o prêmio.
- Configure resgate por cupom somente para um benefício aprovado sobre o total
  da comanda. Informe o desconto em reais ou em percentual e quantos dias após
  o sorteio o código vale. A data final é inclusiva no fuso do script. O WhatsApp
  informa o código e a validade. Prêmios sem configuração de cupom mantêm o
  resgate manual.
- No **Caixa**, abra a comanda pelo telefone do cliente para vinculá-la ao
  cadastro. Adicione os itens, aplique o código e confira os pagamentos. O
  servidor revalida o cliente, a validade, o uso anterior e o valor do benefício
  no fechamento. O código aparece como resgatado na comanda encerrada.
- Em planilhas existentes, confira as colunas reservadas G de `Feedbacks`
  (`ResultadoSorteio`), I de `Cupons` (`ParticipacaoSorteio`) e M de `Comandas`
  (`CupomSorteio`). O fluxo acrescenta os cabeçalhos no primeiro uso. O
  fechamento também valida o cabeçalho L de `Comandas` (`CupomMarco`).

Confirme a validade e o benefício de cada prêmio antes de ativar a emissão.
Prêmios restritos a serviços ou combos e premiações manuais anteriores dependem
de regra comercial aprovada. A emissão automática cobre descontos sobre o
total da comanda. Para ativá-la, configure `META_APP_SECRET` e valide o repasse
da assinatura pelo proxy descrito acima. O NPS de uma campanha ativa com
cupons exige assinatura válida, inclusive em ambientes com webhook permissivo.

### Marcos por atendimento concluído (AQ-V2-11)

- Na **Agenda**, use **Concluir** depois do fim do horário reservado. A confirmação
  de presença da reserva continua sendo uma intenção de comparecer. O NPS parte
  da conclusão feita no painel. Revisões com evidência ficam fora do envio do NPS.
- **Fidelização → Marcos por cliente** e o portal usam o mesmo total de conclusões
  verificadas. O próximo marco é a 5ª, a 10ª ou a 20ª visita. Esse total é
  independente de `TotalAgendamentos`, do nível por frequência e dos pontos.
- No **Caixa**, configure os códigos `FIEL5`, `OURO10` e `VIP20` com os benefícios
  aprovados. O portal lista os cupons ativos, válidos e com uso disponível para
  aquele cliente. A comanda deve estar vinculada ao cadastro. O fechamento
  revalida a elegibilidade e grava o código junto com o fechamento. Cada código
  pode ser resgatado uma vez por cliente.

#### Reconciliação e correções

1. Revise o histórico com evidência de atendimento, como comanda identificada ou
   registro operacional. O gatilho antigo promovia reservas a `realizado` pelo
   horário. As linhas legadas ficam fora dos marcos até revisão individual.
   Resolva IDs duplicados antes de revisar os atendimentos correspondentes.
2. Em **Marcos por cliente**, informe o ID do agendamento, o resultado e a
   referência da evidência. Evite registrar dados pessoais no motivo. A revisão
   preserva a sequência de estados, os motivos e as datas em `HistoricoPresenca`
   (coluna Q de Agendamentos). A coluna `CupomMarco` (L de Comandas) guarda o
   resgate. As colunas são adicionadas ao primeiro uso. Em uma instalação
   existente, preserve as abas e confira se essas posições estão livres.
3. A implementação local recalcula o saldo de visitas após a correção e suspende
   recompensas ainda sem uso quando o total cai abaixo do marco. Uma conquista
   posterior pode reativar esse mesmo direito se ele estiver sem uso. O resgate
   anterior continua registrado e impede um segundo uso do código.

**Decisões pendentes de aprovação.** Validar a regra de suspensão e reativação
acima. Definir o tratamento comercial quando uma recompensa já usada perde a
elegibilidade, inclusive eventual estorno ou compensação. Definir como
honrar os cupons anunciados antes da V2. O marcador antigo `done_marco_*`
indica que houve uma emissão, com uso individual desconhecido. Por isso, a V2
mantém o marco correspondente em revisão até uma decisão. A implantação
também depende da confirmação das fontes aceitas para evidência histórica.

Verificação local com dados fictícios: `node --test tests/marcos-fidelidade.test.mjs`.
