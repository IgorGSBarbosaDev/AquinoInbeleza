/**
 * ════════════════════════════════════════════════════════════════════════
 *  AQUINO Barbearia & Estética — Backend (Google Apps Script)
 *
 *  Agendamento, CRM, fidelidade, financeiro e integração com WhatsApp.
 *
 *   • Planilhas: Clientes / Agendamentos / Financeiro / Serviços / Fila / Métricas
 *   • Respostas: {success,error} e {encontrado,...}
 *   • IDs: ClienteID CLI-001 sequencial · Agendamento UUID 8 hex
 *   • Status: confirmado | presenca_confirmada | cancelado | faltou | realizado
 *   • Segurança: SITE_TOKEN, ADMIN_KEY validada no servidor, sanitização,
 *     rate limit, HMAC-SHA256 nos webhooks
 *   • Anti-spam: UltimoLembrete (col I) separado de UltimoAgendamento (col E)
 *
 *  SETUP (rode 1x no editor): setupScriptProperties → setupSheets → (opcional) criarTriggers
 *  Deploy: Implantar → App da Web → Executar como Eu · Acesso: Qualquer pessoa
 *
 *  © AQUINO. Todos os direitos reservados.
 * ════════════════════════════════════════════════════════════════════════
 */

// ─── PLANILHAS + SCHEMAS CANÔNICOS (PARTE 6.9 / 6.10) ──────────────────────
var SHEETS = { CLIENTES:'Clientes', AGENDAMENTOS:'Agendamentos', FINANCEIRO:'Financeiro', SERVICOS:'Servicos', FEEDBACKS:'Feedbacks', FILA_ESPERA:'FilaEspera', PENDENTES:'MensagensPendentes', METRICAS:'Metricas', LOG:'Log', CAIXA:'Caixa', COMANDAS:'Comandas', CUPONS:'Cupons', PONTOS:'Pontos', BLOQUEIOS:'Bloqueios', WA_EVENTOS:'WhatsAppEventos', PREFERENCIAS:'PreferenciasMensagens' };

var HEADERS = {
  // Email, dependentes, foto, bloqueio, pontos, mesclagem e indicação são append-only.
  // Dependentes (col K) também é append-only: JSON [{nome,nascimento}] dos filhos/dependentes.
  // Foto (col L) também é append-only: link da foto do cliente (no Google Drive).
  // Pontos (col N) e MescladoPara (col O) são append-only.
  // Origem, indicador, datas de atribuição e código também são append-only (P:T).
  CLIENTES:     ['ClienteID','Telefone','Nome','NomeAbreviado','UltimoAgendamento','TotalAgendamentos','IntervaloDias','Nascimento','UltimoLembrete','Email','Dependentes','Foto','Bloqueado','Pontos','MescladoPara','Origem','IndicadorID','OrigemEm','CodigoIndicacao','IndicacaoEm'],
  // Para (col O) também é append-only: nome do dependente quando o atendimento é p/ um filho.
  AGENDAMENTOS: ['ID','Nome','NomeAbreviado','Telefone','ClienteID','Servico','Duracao','Data','Horario','Preco','Status','CriadoEm','SinalStatus','Barbeiro','Para','Observacao','HistoricoPresenca','BarbeiroID','IntervaloMin'],
  FINANCEIRO:   ['Data','Tipo','Categoria','Descricao','Valor','Profissional','AgendamentoID','FormaPagamento','Status'],
  SERVICOS:     ['ID','Nome','Preco','Duracao','Ativo'],
  FEEDBACKS:    ['Timestamp','ClienteID','Telefone','AgendamentoID','Nota','Comentario','ResultadoSorteio'],
  FILA_ESPERA:  ['ID','ClienteID','Telefone','Nome','Servico','DataDesejada','HorarioDesejado','FlexibilidadeData','Status','NotificadoEm','ExpiraEm','CriadoEm'],
  // Fila de reenvio (SEÇÃO 39 — robustez): mensagens que falharam após retry
  PENDENTES:    ['ID','Timestamp','Tipo','Destino','Conteudo','Tentativas','UltimoErro','Status','Categoria'],
  PREFERENCIAS: ['Telefone','AlteradoEm','Origem','Escolhas'],
  // Observabilidade de negócio (SEÇÃO 41.4): log append-only de eventos
  METRICAS:     ['Timestamp','Tipo','Valor','Contexto'],
  LOG:          ['Timestamp','Nivel','Evento','Detalhe'],
  WA_EVENTOS:   ['ChaveEvento','RecebidoEm'],
  // ERP (v6): caixa, comandas e cupons
  CAIXA:        ['ID','AbertoEm','FechadoEm','ValorAbertura','ValorFechamento','TotalVendas','Sangrias','Status','Operador'],
  COMANDAS:     ['ID','CaixaID','ClienteID','Nome','Itens','Desconto','Total','FormaPagamento','Status','AbertaEm','FechadaEm','CupomMarco','CupomSorteio'],
  CUPONS:       ['Codigo','Tipo','Valor','Validade','UsoMax','UsoCount','Ativo','CriadoEm','ParticipacaoSorteio'],
  PONTOS:       ['Timestamp','ClienteID','Delta','Saldo','Motivo'],
  BLOQUEIOS:    ['ID','DataIni','DataFim','HoraIni','HoraFim','Tipo','Motivo','CriadoEm'],
};

// Índices de coluna (0-based) — espelham os mnemônicos do master
var CLI = { ID:0, TEL:1, NOME:2, ABREV:3, ULTIMO_AG:4, TOTAL:5, INTERVALO:6, NASC:7, ULTIMO_LEM:8, EMAIL:9, DEP:10, FOTO:11, BLOQ:12, PONTOS:13, MESCLADO:14, ORIGEM:15, INDICADOR_ID:16, ORIGEM_EM:17, CODIGO_INDICACAO:18, INDICACAO_EM:19 };
var AG  = { ID:0, NOME:1, ABREV:2, TEL:3, CLI_ID:4, SERV:5, DUR:6, DATA:7, HORA:8, PRECO:9, STATUS:10, CRIADO:11, SINAL:12, BARBEIRO:13, PARA:14, OBS:15, PRESENCA_HIST:16, BARBEIRO_ID:17, INTERVALO:18, RECURSOS:19 };
var MP_ = { ID:0, TS:1, TIPO:2, DESTINO:3, CONTEUDO:4, TENTATIVAS:5, ERRO:6, STATUS:7, CATEGORIA:8 };
var PREFERENCIAS_PADRAO = { atendimento_whatsapp:true, atendimento_email:true, avaliacao_whatsapp:true, marketing_whatsapp:false };

var STATUS = { CONFIRMADO:'confirmado', PRESENCA:'presenca_confirmada', CANCELADO:'cancelado', FALTOU:'faltou', REALIZADO:'realizado', AGUARDANDO:'aguardando_sinal' };
var AG_SINAL = 12; // coluna 13 (append-only) — SinalStatus: ''|pendente|pago|dispensado
var FE = { ID:0, CLI_ID:1, TEL:2, NOME:3, SERV:4, DATA:5, HORA:6, FLEX:7, STATUS:8, NOTIF:9, EXPIRA:10, CRIADO:11 };
var FB = { CLI_ID:1, TEL:2, AG_ID:3, NOTA:4, RESULTADO_SORTEIO:6 };
var FILA_STATUS = { AGUARDANDO:'aguardando', NOTIFICADO:'notificado', CONVERTIDO:'convertido', EXPIRADO:'expirado', RECUSOU:'recusou' };
// ERP (v6) — índices de coluna
var CX = { ID:0, ABERTO:1, FECHADO:2, V_ABRE:3, V_FECHA:4, TOTAL:5, SANGRIAS:6, STATUS:7, OPERADOR:8 };
var CM = { ID:0, CAIXA:1, CLI_ID:2, NOME:3, ITENS:4, DESCONTO:5, TOTAL:6, PAGAMENTO:7, STATUS:8, ABERTA:9, FECHADA:10, CUPOM_MARCO:11, CUPOM_SORTEIO:12 };
var CP = { CODIGO:0, TIPO:1, VALOR:2, VALIDADE:3, USO_MAX:4, USO_COUNT:5, ATIVO:6, CRIADO:7, PARTICIPACAO:8 };
var BL = { ID:0, DATA_INI:1, DATA_FIM:2, HORA_INI:3, HORA_FIM:4, TIPO:5, MOTIVO:6, CRIADO:7 };

var PROP = {
  SITE_TOKEN:'SITE_TOKEN', ADMIN_KEY:'ADMIN_KEY', CONFIG_JSON:'CONFIG_JSON',
  WHATSAPP_TOKEN:'WHATSAPP_TOKEN', PHONE_NUMBER_ID:'PHONE_NUMBER_ID', VERIFY_TOKEN:'VERIFY_TOKEN',
  META_APP_SECRET:'META_APP_SECRET', SAC_NUMERO:'SAC_NUMERO', TEMPLATES_ATIVOS:'TEMPLATES_ATIVOS', GOOGLE_MAPS_LINK:'GOOGLE_MAPS_LINK',
  CALENDAR_ID:'CALENDAR_ID',
  // Cobrança / sinal (SEÇÃO 34) + Mercado Pago
  COBRANCA_MODO:'COBRANCA_MODO', COBRANCA_PERCENTUAL:'COBRANCA_PERCENTUAL',
  COBRANCA_DURACAO_MIN:'COBRANCA_DURACAO_MIN', COBRANCA_SCORE_LIMITE:'COBRANCA_SCORE_LIMITE',
  COBRANCA_HORARIOS_PREMIUM:'COBRANCA_HORARIOS_PREMIUM',
  MP_ACCESS_TOKEN:'MP_ACCESS_TOKEN', SITE_URL:'SITE_URL',
  // RBAC (SEÇÃO 23) — chaves opcionais por perfil. ADMIN_KEY = perfil admin.
  BARBEIRO_KEY:'BARBEIRO_KEY', RECEPCAO_KEY:'RECEPCAO_KEY',
  // E-mail transacional (SEÇÃO 32) + alerta de token Meta expirado (SEÇÃO 39)
  EMAIL_ATIVO:'EMAIL_ATIVO', EMAIL_DONO:'EMAIL_DONO',
  // Hardening: '1' exige assinatura HMAC válida no webhook Meta (precisa de proxy que repasse ?sig=)
  HMAC_OBRIGATORIO:'HMAC_OBRIGATORIO',
};

var KEYWORDS = {
  CONFIRMAR: ['c','sim','confirmo','confirmar','ok','s'],
  CANCELAR:  ['cancelar','cancel','cancelamento'],
  REAGENDAR: ['reagendar','remarcar'],
  AGENDAR:   ['agendar','horario','horário','marcar','quero agendar'],
  HUMANO:    ['atendente','humano','pessoa','falar com alguem','falar com alguém'],
};

function defaultConfig_() {
  return {
    barbearia: { nome:'Aquino Barbearia & Estética', cidade:'Ipatinga · MG', endereco:'Av. 28 de Abril, 1200 — Centro', telefone:'(31) 99999-0000', logoUrl:'', instagram:'', google:'', facebook:'' },
    servicos: [
      { id:1, nome:'Corte', preco:45, duracao:45, ativo:true },
      { id:2, nome:'Corte + Barba', preco:65, duracao:90, ativo:true },
      { id:3, nome:'Barba', preco:30, duracao:30, ativo:true },
      { id:4, nome:'Combo VIP', preco:90, duracao:120, ativo:true },
      { id:5, nome:'Sobrancelha', preco:20, duracao:15, ativo:true },
    ],
    horarios: [
      { dia:'Segunda', abre:'09:00', fecha:'19:00', fechado:false },
      { dia:'Terça',   abre:'09:00', fecha:'19:00', fechado:false },
      { dia:'Quarta',  abre:'09:00', fecha:'19:00', fechado:false },
      { dia:'Quinta',  abre:'09:00', fecha:'20:00', fechado:false },
      { dia:'Sexta',   abre:'09:00', fecha:'20:00', fechado:false },
      { dia:'Sábado',  abre:'08:00', fecha:'18:00', fechado:false },
      { dia:'Domingo', abre:'—', fecha:'—', fechado:true },
    ],
    operacao: { slotMin:15, antecedencia:60, sinalPct:30, cancelamentoH:12, intervaloRetornoDias:15, antecedenciaMaxDias:365, comissaoPct:50 },
    descontos: descontosDefault_(),
    metas: metasDefault_(),
    fidelidade: fidelidadeDefault_(),
    sorteio: sorteioDefault_(),
    // Barbeiros/profissionais — editáveis no painel admin (add/editar/excluir).
    // Começa só com o dono; o cliente escolhe o barbeiro no agendamento online.
    barbeiros: [
      { id:1, nome:'Vinícius Aquino', ativo:true },
    ],
  };
}

// ─── DESCONTO POR MÚLTIPLOS SERVIÇOS (escada % editável no painel → aba "Descontos") ──────
// Recompensa o cliente que soma serviços avulsos. Calculado SEMPRE no servidor (sobre os
// preços do config, depois do C1) — o portal só espelha. As % saem da média dos combos reais
// do AQUINO: 2 serviços ~10-13%, 3 serviços ~15-17%. Os combos de preço fixo (ex.: "Corte e
// Barba" R$65) continuam sendo o melhor preço; a escada é um desconto automático mais suave
// para qualquer combinação avulsa, sem nunca acumular.
function descontosDefault_() {
  return {
    ativo: true,            // liga/desliga o desconto por múltiplos serviços
    mostrarCliente: true,   // mostra a economia (R$ e %) no portal do cliente
    excluirVariaveis: true, // serviços "a partir de"/"sob consulta" não contam nem recebem desconto
    teto: 20,               // % máximo de desconto
    escada: [               // por nº de serviços elegíveis no mesmo agendamento
      { qtd:2, pct:10 },
      { qtd:3, pct:15 },
      { qtd:4, pct:18 },
    ],
  };
}
function servicoVariavel_(nome) { return /a partir de|sob consulta|consultar/i.test(String(nome || '')); }
// % de desconto para uma quantidade de serviços, segundo a escada configurada (respeita o teto).
function descontoPctPorQtd_(qtd, dcfg) {
  if (!dcfg || dcfg.ativo === false) return 0;
  var escada = (dcfg.escada || []).slice().sort(function(a, b){ return (Number(a.qtd) || 0) - (Number(b.qtd) || 0); });
  var pct = 0;
  for (var i = 0; i < escada.length; i++) { if (qtd >= (Number(escada[i].qtd) || 0)) pct = Number(escada[i].pct) || 0; }
  var teto = Number(dcfg.teto);
  if (!isNaN(teto) && teto > 0) pct = Math.min(pct, teto);
  return Math.max(0, pct);
}
// Aplica o desconto a uma lista de serviços JÁ resolvidos (pós-C1). Retorna { bruto, total, pct,
// economia, qtd }. Serviços de preço variável são cobrados cheios e não contam (se excluirVariaveis).
function calcularDescontoMulti_(fonte, dcfg) {
  var arr = Array.isArray(fonte) ? fonte : [];
  var bruto = Math.round(arr.reduce(function(t, s){ return t + (parseFloat(s.preco) || 0); }, 0) * 100) / 100;
  if (!dcfg || dcfg.ativo === false) return { bruto: bruto, total: bruto, pct: 0, economia: 0, qtd: arr.length };
  var excluir   = dcfg.excluirVariaveis !== false;
  var elegiveis = excluir ? arr.filter(function(s){ return !servicoVariavel_(s.nome); }) : arr;
  var fixos     = excluir ? arr.filter(function(s){ return  servicoVariavel_(s.nome); }) : [];
  var pct       = descontoPctPorQtd_(elegiveis.length, dcfg);
  var baseEleg  = elegiveis.reduce(function(t, s){ return t + (parseFloat(s.preco) || 0); }, 0);
  var baseFixa  = fixos.reduce(function(t, s){ return t + (parseFloat(s.preco) || 0); }, 0);
  var total     = Math.round((baseEleg * (100 - pct) / 100 + baseFixa) * 100) / 100;
  return { bruto: bruto, total: total, pct: pct, economia: Math.round((bruto - total) * 100) / 100, qtd: elegiveis.length };
}

// ─── METAS DE VENDAS DA EQUIPE (config editável no painel → aba "Metas") ──────────────────
// Meta mensal da loja + meta por barbeiro, níveis (Bronze/Prata/Ouro como % da meta) e ranking.
// Faturamento = soma do preço dos agendamentos REALIZADOS do mês, agrupado por barbeiro (mesma
// base do relatório de comissão). O link público de cada barbeiro usa um token determinístico
// (id + SITE_TOKEN), então funciona sem login e sem precisar guardar token nenhum.
function metasDefault_() {
  return {
    ativo: true,
    metaLojaMes: 0,       // meta de faturamento da loja no mês (R$); 0 = sem meta da loja
    metaBarbeiroMes: 0,   // meta padrão por barbeiro (R$) quando o barbeiro não tem meta própria
    niveis: [ { nome:'Bronze', pct:60 }, { nome:'Prata', pct:85 }, { nome:'Ouro', pct:100 } ],
    premios: { Bronze:'', Prata:'', Ouro:'' },
  };
}
// Token público estável do barbeiro (não precisa armazenar): SHA-256 de "id|SITE_TOKEN".
function tokenBarbeiro_(id) {
  var seed = String(id) + '|' + (getSecret_(PROP.SITE_TOKEN) || 'aquino');
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed);
  return raw.map(function(x){ return ('0' + (x & 0xFF).toString(16)).slice(-2); }).join('').slice(0, 12);
}
// Núcleo: calcula faturamento × meta × nível × ranking de todos os barbeiros ativos no mês.
function calcularMetas_(mes) {
  var cfg = getConfig_();
  var metas = cfg.metas || metasDefault_();
  var niveisDesc = (metas.niveis || []).slice().sort(function(a, c){ return (Number(c.pct) || 0) - (Number(a.pct) || 0); });
  var barbeiros = (cfg.barbeiros || []).filter(function(bb){ return bb && bb.ativo !== false; });
  var ags = getAgendamentos_().filter(function(a){ return a[AG.STATUS] === STATUS.REALIZADO && String(a[AG.DATA]).slice(0, 7) === mes; });
  var fat = {}, atend = {};
  ags.forEach(function(a){ var n = String(a[AG.BARBEIRO] || '').trim() || '(sem barbeiro)'; fat[n] = (fat[n] || 0) + (Number(a[AG.PRECO]) || 0); atend[n] = (atend[n] || 0) + 1; });
  function nivelDe(pct){ for (var i = 0; i < niveisDesc.length; i++) { if (pct >= (Number(niveisDesc[i].pct) || 0)) return niveisDesc[i].nome; } return ''; }
  var lista = barbeiros.map(function(bb){
    var nome = String(bb.nome || '').trim();
    var meta = Number((bb.metaMes != null && bb.metaMes !== '') ? bb.metaMes : metas.metaBarbeiroMes) || 0;
    var f = Math.round((fat[nome] || 0) * 100) / 100;
    var pct = meta > 0 ? Math.round(f / meta * 100) : 0;
    return { id:bb.id, barbeiro:nome, token:tokenBarbeiro_(bb.id), meta:meta, faturado:f, atendimentos:atend[nome] || 0, pct:pct, nivel: meta > 0 ? nivelDe(pct) : '' };
  });
  lista.sort(function(x, y){ return y.faturado - x.faturado; });
  lista.forEach(function(x, i){ x.posicao = i + 1; });
  var totalFat = Math.round(lista.reduce(function(s, x){ return s + x.faturado; }, 0) * 100) / 100;
  var metaLoja = Number(metas.metaLojaMes) || 0;
  return { success:true, mes:mes, ativo: metas.ativo !== false,
    metas:{ metaLojaMes:metaLoja, niveis:niveisDesc, premios:metas.premios || {} },
    loja:{ meta:metaLoja, faturado:totalFat, pct: metaLoja > 0 ? Math.round(totalFat / metaLoja * 100) : 0 },
    barbeiros:lista };
}
// Próximo nível a alcançar + quanto falta em R$ (null = já no topo).
function proximoNivel_(eu, niveis) {
  if (!eu.meta) return null;
  var asc = (niveis || []).slice().sort(function(a, b){ return (Number(a.pct) || 0) - (Number(b.pct) || 0); });
  for (var i = 0; i < asc.length; i++) {
    if (eu.pct < (Number(asc[i].pct) || 0)) {
      var faltaR = Math.max(0, Math.round((eu.meta * (asc[i].pct / 100) - eu.faturado) * 100) / 100);
      return { nome:asc[i].nome, pct:asc[i].pct, faltaR:faltaR };
    }
  }
  return null;
}
// Mensagem motivacional gerada dos números REAIS do barbeiro (sem custo de IA; offline).
// Para IA generativa de verdade, plugar um LLM aqui (precisa de chave/API nas Script Properties).
function mensagemMotivacional_(eu, niveis) {
  if (!eu.meta) return 'Bora vender! Cada atendimento conta. 💈';
  var prox = proximoNivel_(eu, niveis);
  if (!prox) return '🏆 Topo batido! R$ ' + eu.faturado + ' faturados no mês. Lendário!';
  if (eu.pct >= 100) return '🔥 Meta batida (R$ ' + eu.faturado + ')! Daqui pra cima é puro bônus.';
  return 'Faltam R$ ' + prox.faltaR + ' para o ' + prox.nome + ' — você está em ' + eu.pct + '% da meta. Bora! 💪';
}
// Admin: painel de metas do mês (faturamento × meta × nível × ranking de todos os barbeiros).
function actionMetasPainel_(b) { return calcularMetas_(String(b.mes || hojeISO_().slice(0, 7))); }
// Público: o barbeiro abre o próprio link (?action=metaBarbeiro&b=token) e vê SÓ os números dele.
function actionMetaBarbeiro_(p) {
  var token = String(p.b || '');
  if (!token) return respostaErro_('nao_autorizado');
  var dados = calcularMetas_(String(p.mes || hojeISO_().slice(0, 7)));
  var eu = (dados.barbeiros || []).filter(function(x){ return x.token === token; })[0];
  if (!eu) return respostaErro_('nao_autorizado');
  return { success:true, mes:dados.mes, barbearia:(getConfig_().barbearia || {}).nome || 'AQUINO',
    barbeiro:eu.barbeiro, meta:eu.meta, faturado:eu.faturado, atendimentos:eu.atendimentos,
    pct:eu.pct, nivel:eu.nivel, posicao:eu.posicao, totalBarbeiros:dados.barbeiros.length,
    metaLoja:dados.loja, premios:dados.metas.premios, niveis:dados.metas.niveis,
    proximoNivel:proximoNivel_(eu, dados.metas.niveis), mensagem:mensagemMotivacional_(eu, dados.metas.niveis) };
}

// ─── FIDELIDADE DO CLIENTE POR FREQUÊNCIA (janela móvel + queda por sumiço) ───────────────
// Modelo: o nível é medido pela frequência REAL nos últimos `janelaDias` (não pelo total
// acumulado — assim sobe quem mantém a rotina e CAI quem começa a faltar). Cada nível tem um
// `intervaloDias` (rotina): Bronze 30 (mensal), Prata 15 (quinzenal), Ouro 7 (semanal). O nº de
// visitas exigido = floor(janela / intervalo). Regra extra: sumiu > `quedaSumicoDias` → cai 1 nível.
function fidelidadeDefault_() {
  return {
    ativo: true,
    rebaixamentoAtivo: true,
    janelaDias: 90,          // janela móvel de medição
    quedaSumicoDias: 30,     // sumiu mais que isso sem vir → cai 1 nível
    niveis: [                // intervaloDias = rotina alvo; do mais exigente p/ o menos
      { id:3, label:'Ouro',   icon:'✦', cor:'#C18A3D', intervaloDias:7,  beneficios:['Fila VIP','Bônus 5%','Desconto na barba'] },
      { id:2, label:'Prata',  icon:'◆', cor:'#9aa0a6', intervaloDias:15, beneficios:['Desconto 5%','Bônus mensal'] },
      { id:1, label:'Bronze', icon:'○', cor:'#B0814F', intervaloDias:30, beneficios:['Programa básico'] },
    ],
    recompensas: [
      { id:1, marco:'5ª visita',  descricao:'Sobrancelha grátis', icon:'🎁', ativo:true },
      { id:2, marco:'10ª visita', descricao:'20% off no Combo',    icon:'✦',  ativo:true },
      { id:3, marco:'20ª visita', descricao:'Corte cortesia',      icon:'👑', ativo:true },
    ],
  };
}
// Sorteio de prêmios por avaliação (ideia do BarberMeta) — começa DESLIGADO; o dono cadastra
// os prêmios e pesos. Sorteio ponderado disparado quando o cliente avalia com 4-5 estrelas.
function sorteioDefault_() {
  return { ativo:false, premios:[
    { nome:'10% de desconto no próximo corte', peso:50 },
    { nome:'Sobrancelha grátis',               peso:30 },
    { nome:'Combo com 20% off',                peso:15 },
    { nome:'Corte cortesia',                   peso:5  },
  ] };
}
// Calcula o nível de fidelidade a partir de uma lista de agendamentos JÁ do cliente.
function nivelFidelidade_(appts, fid) {
  fid = fid || getConfig_().fidelidade || fidelidadeDefault_();
  if (fid.ativo === false) return null;
  var janela = Number(fid.janelaDias) || 90;
  var corte = Date.now() - janela * 86400000;
  var n = 0, ultMs = 0;
  (appts || []).forEach(function(a){
    if (a[AG.STATUS] !== STATUS.REALIZADO && a[AG.STATUS] !== STATUS.PRESENCA) return;
    var dt = parseDataHora_(a[AG.DATA], a[AG.HORA] || '12:00'); if (!dt) return;
    if (dt.getTime() >= corte) n++;
    if (dt.getTime() > ultMs) ultMs = dt.getTime();
  });
  var niveis = (fid.niveis || []).slice().sort(function(a, b){ return (Number(a.intervaloDias) || 999) - (Number(b.intervaloDias) || 999); }); // mais exigente primeiro
  if (!niveis.length) return null;
  var req = function(nv){ return Math.max(1, Math.floor(janela / (Number(nv.intervaloDias) || 30))); };
  var idx = -1;
  for (var i = 0; i < niveis.length; i++) { if (n >= req(niveis[i])) { idx = i; break; } }
  if (idx === -1 && n >= 1) idx = niveis.length - 1; // tem visita, mas pouca → nível base
  var diasUltima = ultMs ? Math.floor((Date.now() - ultMs) / 86400000) : null;
  var caiu = false;
  if (idx >= 0 && fid.rebaixamentoAtivo !== false && diasUltima != null && diasUltima > (Number(fid.quedaSumicoDias) || 30)) {
    if (idx < niveis.length - 1) { idx++; caiu = true; } else { idx = -1; caiu = true; }
  }
  var atual = idx >= 0 ? niveis[idx] : null;
  var prox = (idx > 0) ? niveis[idx - 1] : ((idx === -1) ? niveis[niveis.length - 1] : null);
  var faltam = prox ? Math.max(0, req(prox) - n) : 0;
  var manterAte = ultMs ? Utilities.formatDate(new Date(ultMs + (Number(fid.quedaSumicoDias) || 30) * 86400000), 'America/Sao_Paulo', 'dd/MM') : null;
  return { nivel: atual ? atual.label : null, icon: atual ? atual.icon : '', cor: atual ? atual.cor : '',
    visitasJanela:n, diasUltima:diasUltima, janelaDias:janela, caiuPorSumico:caiu,
    proximoNivel: prox ? prox.label : null, faltamVisitas:faltam, manterAte:manterAte };
}
function nivelFidelidadeDe_(tel) {
  var telN = telLimpo_(tel);
  var meus = getAgendamentos_().filter(function(a){ return telLimpo_(a[AG.TEL]) === telN; });
  return nivelFidelidade_(meus, getConfig_().fidelidade || fidelidadeDefault_());
}
// Sorteio ponderado: escolhe um prêmio respeitando os pesos.
function sortearPremio_(premios) {
  var lista = (premios || []).filter(function(p){ return p && p.nome; });
  if (!lista.length) return null;
  var total = lista.reduce(function(s, p){ return s + (Number(p.peso) || 1); }, 0);
  var r = Math.random() * total, acc = 0;
  for (var i = 0; i < lista.length; i++) { acc += (Number(lista[i].peso) || 1); if (r <= acc) return lista[i]; }
  return lista[lista.length - 1];
}
// Resumo mensal (BarberMeta) — números do mês + texto pronto p/ o dono. Sem IA externa.
function actionResumoMensal_(b) { return resumoMensal_(String((b && b.mes) || hojeISO_().slice(0, 7))); }
function resumoMensal_(mes) {
  var doMes = getAgendamentos_().filter(function(a){ return String(a[AG.DATA]).slice(0, 7) === mes; });
  var realizados = doMes.filter(function(a){ return a[AG.STATUS] === STATUS.REALIZADO || a[AG.STATUS] === STATUS.PRESENCA; });
  var faturamento = Math.round(realizados.reduce(function(s, a){ return s + (Number(a[AG.PRECO]) || 0); }, 0) * 100) / 100;
  var atendimentos = realizados.length;
  var faltas = doMes.filter(function(a){ return a[AG.STATUS] === STATUS.FALTOU; }).length;
  var cancelados = doMes.filter(function(a){ return a[AG.STATUS] === STATUS.CANCELADO; }).length;
  var ticket = atendimentos ? Math.round(faturamento / atendimentos * 100) / 100 : 0;
  var porServico = {}; realizados.forEach(function(a){ var s = String(a[AG.SERV] || '').trim() || '(sem serviço)'; porServico[s] = (porServico[s] || 0) + 1; });
  var topServicos = Object.keys(porServico).map(function(k){ return { servico:k, qtd:porServico[k] }; }).sort(function(a, b){ return b.qtd - a.qtd; }).slice(0, 5);
  var porCli = {}; realizados.forEach(function(a){ var n = String(a[AG.NOME] || a[AG.ABREV] || '').trim() || '(?)'; porCli[n] = (porCli[n] || 0) + (Number(a[AG.PRECO]) || 0); });
  var topClientes = Object.keys(porCli).map(function(k){ return { cliente:k, gasto:Math.round(porCli[k] * 100) / 100 }; }).sort(function(a, b){ return b.gasto - a.gasto; }).slice(0, 5);
  var resumo = 'Em ' + mes + ': R$ ' + faturamento + ' em ' + atendimentos + ' atendimentos (ticket médio R$ ' + ticket + '). ' + faltas + ' faltas e ' + cancelados + ' cancelamentos no mês.';
  return { success:true, mes:mes, faturamento:faturamento, atendimentos:atendimentos, faltas:faltas, cancelados:cancelados, ticket:ticket, topServicos:topServicos, topClientes:topClientes, resumo:resumo };
}

// PÚBLICA: rode UMA vez no editor (seletor Executar) para carregar os DADOS REAIS
// (P0-6). Sobrescreve a config de demonstração: endereço/telefone reais, 19 serviços
// com preços/durações corretos, e fechado Domingo E Segunda. Pode rodar de novo sem problema.
function seedDadosReais() {
  var cfg = {
    barbearia: { nome:'AQUINO | Barbearia & Estética', cidade:'Ipatinga · MG', endereco:'R. Carlos Gomes, 256 — Ideal, Ipatinga/MG, CEP 35162-165', telefone:'(31) 98698-8939', logoUrl:'', instagram:'https://www.instagram.com/aquino.inbeleza', google:'https://maps.app.goo.gl/ZPYyxRyc32MxKHCT7', facebook:'https://www.facebook.com/aquino.inbeleza/' },
    servicos: [
      { id:1,  nome:'Corte', preco:40, duracao:60, ativo:true },
      { id:2,  nome:'Barba (navalha + toalha quente)', preco:35, duracao:35, ativo:true },
      { id:3,  nome:'Acabamento (pescoço e entorno)', preco:15, duracao:15, ativo:true },
      { id:4,  nome:'Sobrancelha Navalha', preco:15, duracao:15, ativo:true },
      { id:5,  nome:'Sobrancelha Pinça', preco:35, duracao:45, ativo:true },
      { id:6,  nome:'Corte e Barba', preco:65, duracao:90, ativo:true },
      { id:7,  nome:'Corte + Barba + Sobrancelha Navalha', preco:75, duracao:105, ativo:true },
      { id:8,  nome:'Corte e Sobrancelha', preco:50, duracao:75, ativo:true },
      { id:9,  nome:'Barba + Sobrancelha + Acabamento', preco:55, duracao:45, ativo:true },
      { id:10, nome:'Barba + Sobrancelha ou Acabamento', preco:45, duracao:40, ativo:true },
      { id:11, nome:'Relaxamento (a partir de)', preco:40, duracao:30, ativo:true },
      { id:12, nome:'Hidratação (a partir de)', preco:35, duracao:45, ativo:true },
      { id:13, nome:'Corte e Relaxamento (a partir de R$ 70)', preco:75, duracao:90, ativo:true },
      { id:14, nome:'Barboterapia (sob consulta)', preco:0, duracao:60, ativo:false },
      { id:15, nome:'Botox Capilar (sob consulta)', preco:0, duracao:120, ativo:false },
      { id:16, nome:'Selagem (sob consulta)', preco:0, duracao:180, ativo:false },
      { id:17, nome:'Barba e Botox (sob consulta)', preco:0, duracao:120, ativo:false },
      { id:18, nome:'Corte e Botox (sob consulta)', preco:0, duracao:180, ativo:false },
      { id:19, nome:'Corte e Selagem (sob consulta)', preco:0, duracao:240, ativo:false }
    ],
    horarios: [
      { dia:'Segunda', abre:'—',     fecha:'—',     fechado:true  },
      { dia:'Terça',   abre:'08:00', fecha:'19:00', fechado:false },
      { dia:'Quarta',  abre:'08:00', fecha:'19:00', fechado:false },
      { dia:'Quinta',  abre:'08:00', fecha:'19:00', fechado:false },
      { dia:'Sexta',   abre:'08:00', fecha:'19:00', fechado:false },
      { dia:'Sábado',  abre:'08:00', fecha:'19:00', fechado:false },
      { dia:'Domingo', abre:'—',     fecha:'—',     fechado:true  }
    ],
    operacao: { slotMin:15, antecedencia:60, sinalPct:30, cancelamentoH:12, intervaloRetornoDias:15, antecedenciaMaxDias:365, comissaoPct:50 },
    descontos: descontosDefault_(),
    metas: metasDefault_(),
    fidelidade: fidelidadeDefault_(),
    sorteio: sorteioDefault_(),
    barbeiros: [ { id:1, nome:'Vinícius Aquino', ativo:true } ]
  };
  var r = comLockOperacao_(function(){ return actionSalvarConfig_({ config: cfg }); });
  if (!r.success) return r;
  // v12: garante o cupom ANIV10 no motor de cupons — o bot promete "ANIV10 = 10%"
  // na mensagem de aniversário; sem esta linha o código não seria resgatável na comanda.
  try {
    if (!findRow_(SHEETS.CUPONS, CP.CODIGO, 'ANIV10')) {
      sheet_(SHEETS.CUPONS).appendRow(['ANIV10', 'percent', 10, '', 0, 0, '1', nowISO_()]);
      Logger.log('Cupom ANIV10 criado (10%, sem validade, uso ilimitado).');
    }
  } catch (e) { Logger.log('ANIV10: ' + e); }
  Logger.log('Dados reais carregados (P0-6). ' + JSON.stringify(r));
  return r;
}

// ─── ROTEADOR doGet ─────────────────────────────────────────────────────────
function doGet(e) {
  try {
    var p = (e && e.parameter) ? e.parameter : {};
    // 1) Verificação do webhook Meta (hub challenge) — antes do token de site
    if (p['hub.mode'] === 'subscribe') {
      if (p['hub.verify_token'] === getSecret_(PROP.VERIFY_TOKEN)) {
        return ContentService.createTextOutput(p['hub.challenge'] || '');
      }
      return ContentService.createTextOutput('');
    }
    // 1b) Link público do barbeiro (sem login): ?action=metaBarbeiro&b=<token>. NÃO usa o token
    // de site — é autenticado pelo token do próprio barbeiro (id + SITE_TOKEN). Devolve só os
    // números DELE (faturamento/meta/nível/posição), nunca os dos colegas.
    if (p.action === 'metaBarbeiro') {
      if (!checarRateLimit_('barb_' + (p.b || 'anon'))) return json_(respostaErro_('rate_limit'));
      return json_(actionMetaBarbeiro_(p));
    }
    // 2) Token de site obrigatório
    if (!validarSiteToken_(p.token)) return json_(respostaErro_('nao_autorizado'));
    if (!checarRateLimit_('get_' + (p.tel || 'anon'))) return json_(respostaErro_('rate_limit'));

    switch (p.action) {
      case 'ping':             return json_({ ok:true, ts: now_(), versao:'v14' });
      case 'getConfig':        return json_({ ok:true, config: getConfig_() });
      case 'statusSinal':      return json_(actionStatusSinal_(p));
      case 'listarServicos':   return json_({ ok:true, servicos: getConfig_().servicos });
      case 'listarBarbeiros':  return json_({ ok:true, barbeiros: (getConfig_().barbeiros||[]).filter(function(b){ return b.ativo !== false; }) });
      case 'verificarCliente': return json_(actionVerificarCliente_(p));
      case 'slots':            return json_(actionSlots_(p));
      case 'meusAgendamentos': return json_(actionMeusAgendamentos_(p));
      default:                 return json_(respostaErro_('acao_desconhecida')); // rota admin ofuscada
    }
  } catch (err) { logErro_('doGet', err); return json_(respostaErro_('erro_interno')); }
}

// ─── ROTEADOR doPost ────────────────────────────────────────────────────────
function doPost(e) {
  try {
    var body = parseBody_(e);

    // 0) Webhook Mercado Pago (notification_url ?source=mp)
    if ((e && e.parameter && e.parameter.source === 'mp') || (body && (body.type === 'payment' || body.action === 'payment.updated'))) {
      processarWebhookMP_(e, body);
      return ContentService.createTextOutput('');
    }

    // 1) Webhook Meta (mensagens recebidas) — valida HMAC antes de processar
    if (body && body.object === 'whatsapp_business_account') {
      var assinatura = validarAssinaturaMeta_(e);
      if (!assinatura) return ContentService.createTextOutput('');
      processarWebhook_(body, assinatura === 'verificada');
      return ContentService.createTextOutput(''); // 200 vazio p/ a Meta
    }

    // 2) Chamadas do site — SITE_TOKEN obrigatório no body
    if (!validarSiteToken_(body.token)) return json_(respostaErro_('nao_autorizado'));
    if (!checarRateLimit_('post_' + (body.telefone || body.tel || 'anon'))) return json_(respostaErro_('rate_limit'));

    switch (body.action) {
      case 'slotsAdmin':       return requireRole_(body, 'dashboard', function(perfil){ return actionSlots_(body, perfil === 'admin'); });
      case 'agendamento':      return json_(actionAgendamento_(body));
      case 'cancelar':         return json_(actionCancelar_(body));
      case 'confirmarPresenca':return json_(actionConfirmarPresenca_(body));
      case 'registrarFila':    return json_(actionRegistrarFila_(body));
      case 'reagendar':        return json_(actionReagendar_(body));
      case 'atualizarPerfil':  return json_(comLockOperacao_(function(){ return actionAtualizarPerfil_(body); }));
      case 'uploadFoto':       return json_(actionUploadFoto_(body));
      case 'enviarLembrete':   return requireRole_(body, 'enviarLembrete', function(){ return actionEnviarLembrete_(body); });
      case 'enviarSinal':      return requireRole_(body, 'enviarSinal', function(){ return actionEnviarSinal_(body); });
      // ADMIN / RBAC — exigem perfil autorizado (admin · recepcao · barbeiro)
      case 'concluirAtendimento': return requireRole_(body, 'concluirAtendimento', function(){ return actionConcluirAtendimento_(body); });
      case 'marcarPresenca':   return requireRole_(body, 'marcarPresenca',  function(){ return actionMarcarPresenca_(body); });
      case 'marcarFalta':      return requireRole_(body, 'marcarFalta',     function(){ return actionMarcarFalta_(body); });
      case 'dashboard':
      case 'validarSenha':     return requireRole_(body, 'dashboard',       function(perfil){ return actionDashboard_(perfil); });
      case 'morningBriefing':  return requireRole_(body, 'morningBriefing', function(){ return actionMorningBriefing_(); });
      case 'metricas':         return requireRole_(body, 'metricas',        function(){ return actionMetricas_(body); });
      case 'salvarConfig':     return requireRole_(body, 'salvarConfig',    function(){ return comLockOperacao_(function(){ return actionSalvarConfig_(body); }); });
      case 'servicoCreate':    return requireRole_(body, 'servicoCreate',   function(){ return comLockOperacao_(function(){ return actionServicoCreate_(body); }); });
      case 'servicoUpdate':    return requireRole_(body, 'servicoUpdate',   function(){ return comLockOperacao_(function(){ return actionServicoUpdate_(body); }); });
      case 'servicoDelete':    return requireRole_(body, 'servicoDelete',   function(){ return comLockOperacao_(function(){ return actionServicoDelete_(body); }); });
      case 'barbeiroCreate':   return requireRole_(body, 'barbeiroCreate',  function(){ return comLockOperacao_(function(){ return actionBarbeiroCreate_(body); }); });
      case 'barbeiroUpdate':   return requireRole_(body, 'barbeiroUpdate',  function(){ return comLockOperacao_(function(){ return actionBarbeiroUpdate_(body); }); });
      case 'barbeiroDelete':   return requireRole_(body, 'barbeiroDelete',  function(){ return comLockOperacao_(function(){ return actionBarbeiroDelete_(body); }); });
      case 'recursosListar':   return requireRole_(body, 'recursosListar',  function(){ return comLockOperacao_(actionRecursosListar_); });
      case 'recursoSalvar':    return requireRole_(body, 'recursoSalvar',   function(){ return comLockOperacao_(function(){ return actionRecursoSalvar_(body); }); });
      case 'clienteBloquear':  return requireRole_(body, 'clienteBloquear', function(){ return comLockOperacao_(function(){ return actionClienteBloquear_(body); }); });
      case 'clienteExcluir':   return requireRole_(body, 'clienteExcluir',  function(){ return comLockOperacao_(function(){ return actionClienteExcluir_(body); }); });
      case 'clienteIndicacaoResumo': return requireAdmin_(body, function(){ return actionClienteIndicacaoResumo_(body); });
      case 'clienteOrigemAtualizar': return requireAdmin_(body, function(){ return comLockOperacao_(function(){ return actionClienteOrigemAtualizar_(body); }); });
      case 'clienteCodigoIndicacao': return requireAdmin_(body, function(){ return comLockOperacao_(function(){ return actionClienteCodigoIndicacao_(body); }); });
      case 'clienteMesclagemListar': return requireAdmin_(body, actionClienteMesclagemListar_);
      case 'clienteMesclagemPrevia': return requireAdmin_(body, function(){ return comLockOperacao_(function(){ return actionClienteMesclagemPrevia_(body); }); });
      case 'clienteMesclagemConfirmar': return requireAdmin_(body, function(){ return comLockOperacao_(function(){ return actionClienteMesclagemConfirmar_(body); }); });
      case 'clienteComandas':  return requireAdmin_(body, function(){ return actionClienteComandas_(body); });
      case 'clienteHistorico': return requireAdmin_(body, function(){ return actionClienteHistorico_(body); });
      case 'listarFila':       return requireRole_(body, 'listarFila',      function(){ return { success:true, fila: listarFilaAtiva_() }; });
      case 'campanha':         return requireRole_(body, 'campanha',        function(){ return actionCampanha_(body); });
      case 'importarClientes': return requireRole_(body, 'importarClientes', function(){ return comLockOperacao_(function(){ return importarClientes_(body); }); });
      case 'estornarSinal':    return requireRole_(body, 'estornarSinal',    function(){ return estornarSinal_(body); });
      case 'caixaStatus':      return requireRole_(body, 'caixaStatus',      function(){ return actionCaixaStatus_(); });
      case 'caixaAbrir':       return requireRole_(body, 'caixaAbrir',       function(){ return actionCaixaAbrir_(body); });
      case 'caixaFechar':      return requireRole_(body, 'caixaFechar',      function(){ return actionCaixaFechar_(body); });
      case 'caixaSangria':     return requireRole_(body, 'caixaSangria',     function(){ return actionCaixaSangria_(body); });
      case 'comandaCriar':     return requireRole_(body, 'comandaCriar',     function(){ return comLockOperacao_(function(){ return actionComandaCriar_(body); }); });
      case 'comandaAtualizar': return requireRole_(body, 'comandaAtualizar', function(){ return actionComandaAtualizar_(body); });
      case 'comandaFechar':    return requireRole_(body, 'comandaFechar',    function(){ return actionComandaFechar_(body); });
      case 'fiadoListar':      return requireRole_(body, 'comandaFechar',    function(){ return actionFiadoListar_(); });
      case 'fiadoQuitar':      return requireRole_(body, 'comandaFechar',    function(){ return actionFiadoQuitar_(body); });
      case 'comandaListar':    return requireRole_(body, 'comandaListar',    function(){ return actionComandaListar_(); });
      case 'cupomListar':      return requireRole_(body, 'cupomListar',      function(){ return actionCupomListar_(); });
      case 'cupomSalvar':      return requireRole_(body, 'cupomSalvar',      function(){ return actionCupomSalvar_(body); });
      case 'cupomValidar':     return requireRole_(body, 'cupomValidar',     function(){ return actionCupomValidar_(body); });
      case 'comissao':         return requireRole_(body, 'comissao',         function(){ return actionComissao_(body); });
      case 'metasPainel':      return requireRole_(body, 'comissao',         function(){ return actionMetasPainel_(body); });
      case 'resumoMensal':     return requireRole_(body, 'comissao',         function(){ return actionResumoMensal_(body); });
      case 'pontosResgatar':   return requireRole_(body, 'pontosResgatar',   function(){ return comLockOperacao_(function(){ return actionPontosResgatar_(body); }); });
      case 'bloqueioListar':   return requireRole_(body, 'bloqueioListar',   function(){ return actionBloqueioListar_(); });
      case 'bloqueioCriar':    return requireRole_(body, 'bloqueioCriar',    function(){ return actionBloqueioCriar_(body); });
      case 'bloqueioRemover':  return requireRole_(body, 'bloqueioRemover',  function(){ return actionBloqueioRemover_(body); });
      case 'calendarioGet':    return requireRole_(body, 'calendarioGet',    function(){ return actionCalendarioGet_(); });
      case 'calendarioSalvar': return requireRole_(body, 'calendarioSalvar', function(){ return actionCalendarioSalvar_(body); });
      default:                 return json_(respostaErro_('acao_desconhecida'));
    }
  } catch (err) { logErro_('doPost', err); return json_(respostaErro_('erro_interno')); }
}

// ─── SEGURANÇA (P0/P1) ──────────────────────────────────────────────────────
function getSecret_(key) { return props_().getProperty(key) || ''; }
function validarSiteToken_(t) { var exp = getSecret_(PROP.SITE_TOKEN); return !!exp && timingSafeEqual_(String(t||''), exp); }
function validarAdmin_(k)     { var exp = getSecret_(PROP.ADMIN_KEY);  return !!exp && timingSafeEqual_(String(k||''), exp); }
function requireAdmin_(body, fn) { if (!validarAdmin_(body.key)) return json_(respostaErro_('admin_invalido')); return json_(fn()); }

// ─── RBAC (SEÇÃO 23) — admin · recepcao · barbeiro ──────────────────────────
// Resolve o perfil a partir da key enviada. ADMIN_KEY → 'admin'. Chaves de
// recepção/barbeiro são opcionais (se não configuradas, só existe admin).
function resolverPerfil_(key) {
  var k = String(key || '');
  if (!k) return null;
  if (validarAdmin_(k)) return 'admin';
  var rec = getSecret_(PROP.RECEPCAO_KEY); if (rec && timingSafeEqual_(k, rec)) return 'recepcao';
  var bar = getSecret_(PROP.BARBEIRO_KEY); if (bar && timingSafeEqual_(k, bar)) return 'barbeiro';
  return null;
}
// Matriz de permissões por ação (quem pode o quê)
var RBAC = {
  dashboard:       ['admin','recepcao','barbeiro'],
  morningBriefing: ['admin','recepcao','barbeiro'],
  metricas:        ['admin','recepcao'],
  salvarConfig:    ['admin'],
  servicoCreate:   ['admin'],
  servicoUpdate:   ['admin'],
  servicoDelete:   ['admin'],
  recursosListar:  ['admin'],
  recursoSalvar:   ['admin'],
  campanha:        ['admin'],   // F.5: disparo de campanha em lote
  enviarLembrete:  ['admin','recepcao'],
  enviarSinal:     ['admin','recepcao'],
  importarClientes:['admin'],   // v5: importação de clientes (CSV)
  estornarSinal:   ['admin'],   // v5: estorno do sinal (Mercado Pago)
};
// Exige um perfil autorizado para a ação; injeta o perfil resolvido em fn(perfil)
function requireRole_(body, acao, fn) {
  var perfil = resolverPerfil_(body.key);
  if (!perfil) return json_(respostaErro_('admin_invalido'));
  var permitidos = RBAC[acao] || ['admin'];
  if (permitidos.indexOf(perfil) === -1) return json_(respostaErro_('sem_permissao'));
  return json_(fn(perfil));
}

// comparação tempo-constante (anti timing attack) — GAS não tem timingSafeEqual nativo
function timingSafeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var r = 0;
  for (var i = 0; i < a.length; i++) r |= (a.charCodeAt(i) ^ b.charCodeAt(i));
  return r === 0;
}

// HMAC-SHA256 do webhook Meta (X-Hub-Signature-256). GAS não lê headers em
// doPost(e); a assinatura precisa chegar por proxy/param (?sig=). Por padrão
// (dev) não bloqueia quando não dá pra validar. Para PRODUÇÃO, ligue a Script
// Property HMAC_OBRIGATORIO='1' DEPOIS de pôr um proxy que repassa o ?sig= —
// aí qualquer webhook sem assinatura válida é rejeitado (anti-spoofing).
function validarAssinaturaMeta_(e) {
  var secret = getSecret_(PROP.META_APP_SECRET);
  var estrito = /^(1|true|sim)$/i.test(getSecret_(PROP.HMAC_OBRIGATORIO));
  var assinada = (e && e.parameter && e.parameter.sig) ? e.parameter.sig : '';
  if (!secret || !assinada) return estrito ? null : 'sem_assinatura';
  var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '';
  var bytes = Utilities.computeHmacSha256Signature(raw, secret);
  var hex = bytes.map(function(b){ var v=(b<0?b+256:b).toString(16); return v.length===1?'0'+v:v; }).join('');
  return timingSafeEqual_('sha256=' + hex, assinada) ? 'verificada' : null;
}

// rate limit 15 req/min por identificador (CacheService)
function checarRateLimit_(id) {
  var cache = CacheService.getScriptCache();
  var k = 'rl_' + id;
  var n = parseInt(cache.get(k) || '0', 10);
  if (n >= 15) return false;
  cache.put(k, String(n + 1), 60);
  return true;
}

// sanitização anti formula-injection no Sheets (=, +, -, @)
function sanitizar_(v) {
  if (v === null || v === undefined) return '';
  var s = String(v);
  if (/^[=+\-@]/.test(s)) return "'" + s;
  return s;
}

function respostaErro_(code) {
  var msgs = {
    nao_autorizado:'Não autorizado', admin_invalido:'Senha incorreta', rate_limit:'Muitas requisições',
    acao_desconhecida:'Ação não reconhecida', erro_interno:'Erro interno', dados_invalidos:'Dados inválidos',
    sem_permissao:'Seu perfil não tem permissão para esta ação',
    barbeiro_invalido:'Profissional indisponível. Atualize a página e escolha um profissional da lista.',
    servico_invalido:'Serviço indisponível. Atualize a página e escolha um serviço da lista.',
    codigo_indicacao_invalido:'Código de indicação inválido ou indisponível.',
    indicacao_apenas_novo_cadastro:'A indicação só pode ser associada ao primeiro cadastro.',
    estrutura_origem_clientes_incompativel:'As colunas de origem ou indicação estão ocupadas. Revise a estrutura da planilha.',
    origem_invalida:'Origem de cadastro inválida.', periodo_invalido:'Período inválido.',
  };
  return { success:false, code:code, error: msgs[code] || 'Erro' };
}

// ─── AÇÕES DO SITE (respostas canônicas do master) ─────────────────────────
// ─── BLACKLIST (F.3) + LEITURA DA FILA (F.2) ───────────────────────────────
function ehBloqueado_(o){ var v=o&&o[CLI.BLOQ]; return v===true||v===1||v==='1'||v==='true'||v==='TRUE'||v==='sim'||v==='SIM'; }
function actionClienteBloquear_(b){
  var tel = telLimpo_(b.tel || b.telefone);
  var r = findClienteByTel_(tel);
  if (!r) return { success:false, error:'Cliente não encontrado' };
  var novo = (b.bloquear===undefined || b.bloquear===null) ? !ehBloqueado_(r.obj) : !!b.bloquear;
  setCell_(SHEETS.CLIENTES, r.rowIndex, CLI.BLOQ, novo ? 'true' : '');
  return { success:true, clienteID:r.obj[CLI.ID], bloqueado:novo };
}
// v10: exclui o cliente da aba Clientes (LGPD / limpeza de cadastro).
// Os agendamentos e lançamentos financeiros ficam (são histórico do negócio).
function actionClienteExcluir_(b){
  var tel = telLimpo_(b.tel || b.telefone);
  var r = findClienteByTel_(tel);
  if (!r) return { success:false, error:'Cliente não encontrado' };
  var id = r.obj[CLI.ID], nome = r.obj[CLI.NOME];
  sheet_(SHEETS.CLIENTES).deleteRow(r.rowIndex);
  try { logErro_('clienteExcluir', 'Excluído pelo painel: ' + id + ' — ' + nome); } catch(e){}
  return { success:true, clienteID:id };
}
function listarFilaAtiva_(){
  return getRowsData_(SHEETS.FILA_ESPERA).filter(function(f){
    return f[FE.STATUS]===FILA_STATUS.AGUARDANDO || f[FE.STATUS]===FILA_STATUS.NOTIFICADO;
  }).map(function(f){
    return { id:f[FE.ID], clienteID:f[FE.CLI_ID], telefone:f[FE.TEL], nome:f[FE.NOME], servico:f[FE.SERV],
             data:f[FE.DATA], horario:f[FE.HORA], flexibilidade:f[FE.FLEX], status:f[FE.STATUS],
             notificadoEm:f[FE.NOTIF], expiraEm:f[FE.EXPIRA], criadoEm:f[FE.CRIADO] };
  });
}
// Run-once (opcional): rotula a coluna M "Bloqueado" sem apagar dados (setupSheets é destrutivo).
function prepararColunaBloqueado(){ var sh=ss_().getSheetByName(SHEETS.CLIENTES); if(!sh) return 'sem aba Clientes'; sh.getRange(1, CLI.BLOQ+1).setValue('Bloqueado'); return 'OK'; }

function actionVerificarCliente_(p) {
  var tel = telLimpo_(p.tel);
  var r = findClienteByTel_(tel);
  if (!r) return { encontrado:false };
  var o = r.obj;
  var cls = classificarCliente_(o[CLI.ID]);
  return {
    encontrado:true,
    clienteID:o[CLI.ID], nome:o[CLI.NOME], nomeAbreviado:o[CLI.ABREV],
    nascimento:o[CLI.NASC], email:o[CLI.EMAIL], dependentes:parseDependentes_(o[CLI.DEP]), foto:o[CLI.FOTO]||'', totalVisitas:Number(o[CLI.TOTAL])||0,
    ultimaVisita:dataBR_(o[CLI.ULTIMO_AG]), diasDesde:diasDesde_(o[CLI.ULTIMO_AG]),
    intervaloDias:Number(o[CLI.INTERVALO])||15,
    score:cls.score, nivel:cls.nivel, nivelEmoji:cls.nivelEmoji,
    status:cls.statusLabel, statusLabel:cls.statusLabel, statusCor:cls.statusCor,
    cancelamentos:contarCancelamentos_(o[CLI.ID]), bloqueado:ehBloqueado_(o),
    marcosFidelidade: progressoMarcos_(o[CLI.ID], dadosMarcos_(getAgendamentos_())),
    fidelidade: nivelFidelidadeDe_(tel), // nível por frequência (janela móvel) p/ o cliente ver no portal
  };
}

// ─── REVISÃO ADMINISTRATIVA DE DUPLICATAS ────────────────────────────────────────
var MESCLAGENS_ABA = 'MesclagensClientes';
var MESCLAGENS_CAB = ['OperacaoID','ConfirmadoEm','Perfil','PrincipalID','ArquivadoID','Vinculos','CamposAlterados'];
var MESCLAGEM_VINCULOS = [
  { aba:SHEETS.AGENDAMENTOS, coluna:AG.CLI_ID },
  { aba:SHEETS.COMANDAS, coluna:CM.CLI_ID },
  { aba:SHEETS.FILA_ESPERA, coluna:FE.CLI_ID },
  { aba:SHEETS.FEEDBACKS, coluna:1 },
  { aba:SHEETS.PONTOS, coluna:1 },
];

function linhasExistentes_(nome) {
  var aba = ss_().getSheetByName(nome);
  return aba ? aba.getDataRange().getValues() : [];
}

function registroMesclagem_(row) {
  return {
    operacaoId:row[0], confirmadoEm:row[1], perfil:row[2], principalId:row[3], duplicadoId:row[4],
    vinculos:parseJSON_(row[5], {}), camposAlterados:parseJSON_(row[6], []),
  };
}

function actionClienteMesclagemListar_() {
  var clientes = linhasExistentes_(SHEETS.CLIENTES).slice(1).filter(clienteAtivo_);
  var grupos = new Map();
  clientes.forEach(function(c) {
    var nome = String(c[CLI.NOME] || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
    var campos = [['Telefone',telLimpo_(c[CLI.TEL])], ['E-mail',emailLimpo_(c[CLI.EMAIL])], ['Nome',nome]];
    campos.forEach(function(campo) {
      if (!campo[1]) return;
      var chave = campo.join(':');
      if (!grupos.has(chave)) grupos.set(chave, { motivo:campo[0], clientes:[] });
      grupos.get(chave).clientes.push({ id:c[CLI.ID], nome:c[CLI.NOME] });
    });
  });
  var sugestoes = Array.from(grupos.values()).filter(function(g){ return g.clientes.length > 1; });
  sugestoes.sort(function(a,b){ return Number(a.motivo === 'Nome') - Number(b.motivo === 'Nome'); });
  return {
    success:true, sugestoes:sugestoes.slice(0, 30).map(function(g){
      return { motivo:g.motivo, clientes:g.clientes.slice(0, 10), total:g.clientes.length };
    }),
    totalSugestoes:sugestoes.length,
    recentes:linhasExistentes_(MESCLAGENS_ABA).slice(1).slice(-10).reverse().map(registroMesclagem_),
  };
}

function clienteAtivo_(row) { return !!row[CLI.ID] && !row[CLI.MESCLADO]; }

function dataVisitaMesclagem_(v) {
  return v instanceof Date ? Utilities.formatDate(v, tz_(), 'yyyy-MM-dd') : String(v || '').slice(0, 10);
}

function perfilMesclagem_(row) {
  return {
    id:row[CLI.ID], nome:row[CLI.NOME], telefone:String(row[CLI.TEL] || ''), email:row[CLI.EMAIL] || '',
    nascimento:row[CLI.NASC] instanceof Date ? Utilities.formatDate(row[CLI.NASC], tz_(), 'dd/MM/yyyy') : row[CLI.NASC] || '',
    dependentes:parseDependentes_(row[CLI.DEP]), foto:!!row[CLI.FOTO], bloqueado:ehBloqueado_(row),
    pontos:Number(row[CLI.PONTOS]) || 0, agendamentos:Number(row[CLI.TOTAL]) || 0,
    ultimoAgendamento:dataVisitaMesclagem_(row[CLI.ULTIMO_AG]), intervaloDias:row[CLI.INTERVALO] || 15,
    origem:origemClienteEfetiva_(row), temIndicacao:!!row[CLI.INDICADOR_ID],
    codigoIndicacao:String(row[CLI.CODIGO_INDICACAO] || ''),
  };
}

function planoMesclagem_(principalId, duplicadoId) {
  if (!/^CLI-\d+$/.test(principalId) || !/^CLI-\d+$/.test(duplicadoId) || principalId === duplicadoId)
    return respostaErro_('par_invalido');
  var clientes = linhasExistentes_(SHEETS.CLIENTES);
  var colunaArquivo = clientes[0] && clientes[0][CLI.MESCLADO];
  if ((colunaArquivo && colunaArquivo !== 'MescladoPara') ||
      (!colunaArquivo && clientes.slice(1).some(function(row){ return row[CLI.MESCLADO]; })))
    return respostaErro_('estrutura_clientes_incompativel');
  for (var colunaOrigem = CLI.ORIGEM; colunaOrigem <= CLI.INDICACAO_EM; colunaOrigem++) {
    var cabecalhoOrigem = clientes[0] && clientes[0][colunaOrigem];
    if ((cabecalhoOrigem && cabecalhoOrigem !== HEADERS.CLIENTES[colunaOrigem]) ||
        (!cabecalhoOrigem && clientes.slice(1).some(function(row){ return row[colunaOrigem]; })))
      return respostaErro_('estrutura_origem_clientes_incompativel');
  }
  var principal, duplicado;
  for (var i = 1; i < clientes.length; i++) {
    var row = clientes[i];
    if (row[CLI.ID] === principalId) {
      if (principal) return respostaErro_('id_cliente_duplicado');
      principal = { row:row, index:i };
    }
    if (row[CLI.ID] === duplicadoId) {
      if (duplicado) return respostaErro_('id_cliente_duplicado');
      duplicado = { row:row, index:i };
    }
  }
  if (!principal || !duplicado || !clienteAtivo_(principal.row) || !clienteAtivo_(duplicado.row))
    return respostaErro_('cadastro_indisponivel');
  var a = principal.row, b = duplicado.row;
  var perfil = a.slice();
  var campos = {};
  // O principal prevalece quando já tem atribuição. Um campo vazio herda o valor
  // do arquivado; os dados originais do arquivado continuam preservados na linha histórica.
  if (!a[CLI.ORIGEM] && b[CLI.ORIGEM]) {
    perfil[CLI.ORIGEM] = b[CLI.ORIGEM];
    campos[CLI.ORIGEM] = 'Origem do cadastro';
  }
  if (!a[CLI.ORIGEM_EM] && b[CLI.ORIGEM_EM]) {
    perfil[CLI.ORIGEM_EM] = b[CLI.ORIGEM_EM];
    campos[CLI.ORIGEM_EM] = 'Data da origem';
  }
  if (!a[CLI.INDICADOR_ID] && b[CLI.INDICADOR_ID]) {
    perfil[CLI.INDICADOR_ID] = b[CLI.INDICADOR_ID];
    campos[CLI.INDICADOR_ID] = 'Atribuição de indicação';
  }
  if (!a[CLI.INDICACAO_EM] && b[CLI.INDICACAO_EM]) {
    perfil[CLI.INDICACAO_EM] = b[CLI.INDICACAO_EM];
    campos[CLI.INDICACAO_EM] = 'Data da indicação';
  }
  [
    [CLI.NOME,'Nome'], [CLI.TEL,'Telefone'], [CLI.EMAIL,'E-mail'], [CLI.NASC,'Nascimento'],
    [CLI.FOTO,'Foto'], [CLI.INTERVALO,'Intervalo de retorno'],
  ].forEach(function(campo) {
    var col = campo[0];
    if (a[col] || !b[col]) return;
    perfil[col] = b[col] instanceof Date && col === CLI.NASC ? perfilMesclagem_(b).nascimento : b[col];
    campos[col] = campo[1];
  });
  if (campos[CLI.NOME]) {
    perfil[CLI.ABREV] = formatarNomeAbrev_(perfil[CLI.NOME]);
    campos[CLI.ABREV] = 'Nome abreviado';
  }
  if (!ehBloqueado_(a) && ehBloqueado_(b)) {
    perfil[CLI.BLOQ] = 'true';
    campos[CLI.BLOQ] = 'Bloqueio';
  }
  perfil[CLI.PONTOS] = (Number(a[CLI.PONTOS]) || 0) + (Number(b[CLI.PONTOS]) || 0);
  if (perfil[CLI.PONTOS] !== (Number(a[CLI.PONTOS]) || 0)) campos[CLI.PONTOS] = 'Saldo de pontos';

  var deps = parseDependentes_(a[CLI.DEP]), vistos = new Set(deps.map(function(d){ return JSON.stringify(d); }));
  var incluidos = 0;
  parseDependentes_(b[CLI.DEP]).forEach(function(d) {
    var chave = JSON.stringify(d);
    if (vistos.has(chave)) return;
    vistos.add(chave);
    deps.push(d);
    incluidos++;
  });
  if (incluidos) {
    // A mesclagem conserva a união inteira, inclusive cadastros legados acima do limite do formulário.
    perfil[CLI.DEP] = JSON.stringify(deps);
    if (perfil[CLI.DEP].length > 50000) return respostaErro_('dependentes_excedem_limite');
    campos[CLI.DEP] = 'Dependentes';
  }
  var lembreteA = a[CLI.ULTIMO_LEM] instanceof Date ? dataVisitaMesclagem_(a[CLI.ULTIMO_LEM]) : String(a[CLI.ULTIMO_LEM] || '');
  var lembreteB = b[CLI.ULTIMO_LEM] instanceof Date ? dataVisitaMesclagem_(b[CLI.ULTIMO_LEM]) : String(b[CLI.ULTIMO_LEM] || '');
  if (lembreteB > lembreteA) {
    perfil[CLI.ULTIMO_LEM] = lembreteB;
    campos[CLI.ULTIMO_LEM] = 'Último lembrete';
  }

  perfil[CLI.TOTAL] = (Number(a[CLI.TOTAL]) || 0) + (Number(b[CLI.TOTAL]) || 0);
  if (perfil[CLI.TOTAL] !== (Number(a[CLI.TOTAL]) || 0)) campos[CLI.TOTAL] = 'Total de agendamentos';
  if (dataVisitaMesclagem_(b[CLI.ULTIMO_AG]) > dataVisitaMesclagem_(a[CLI.ULTIMO_AG])) {
    perfil[CLI.ULTIMO_AG] = dataVisitaMesclagem_(b[CLI.ULTIMO_AG]);
    campos[CLI.ULTIMO_AG] = 'Último agendamento';
  }
  var alteracoes = [], vinculos = {};
  for (var v of MESCLAGEM_VINCULOS) {
    var rows = linhasExistentes_(v.aba);
    if (rows.length > 1 && rows[0][v.coluna] !== 'ClienteID') return respostaErro_('estrutura_vinculos_incompativel');
    vinculos[v.aba] = 0;
    for (var j = 1; j < rows.length; j++) {
      var r = rows[j], id = r[v.coluna];
      if (id !== duplicadoId) continue;
      vinculos[v.aba]++;
      alteracoes.push({ aba:v.aba, coluna:v.coluna, index:j, row:r });
    }
  }
  return {
    success:true, principal:principal, duplicado:duplicado, perfil:perfil, campos:campos,
    colunaArquivo:colunaArquivo, vinculos:vinculos, alteracoes:alteracoes,
  };
}

function assinaturaMesclagem_(op, plano) {
  var dados = JSON.stringify([op, plano.principal, plano.duplicado, plano.perfil, plano.campos, plano.alteracoes]);
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(dados, getSecret_(PROP.ADMIN_KEY)));
}

function actionClienteMesclagemPrevia_(b) {
  var plano = planoMesclagem_(String(b.principalId || ''), String(b.duplicadoId || ''));
  if (!plano.success) return plano;
  var op = Utilities.getUuid();
  return {
    success:true, operacaoId:op, assinatura:assinaturaMesclagem_(op, plano),
    principal:perfilMesclagem_(plano.principal.row), duplicado:perfilMesclagem_(plano.duplicado.row),
    resultado:perfilMesclagem_(plano.perfil), vinculos:plano.vinculos,
    camposAlterados:Object.values(plano.campos),
  };
}

function linhaCellsMesclagem_(valores) {
  return { values:valores.map(function(v) {
    if (typeof v === 'number') return { userEnteredValue:{ numberValue:v } };
    return { userEnteredValue:{ stringValue:String(v == null ? '' : v) } };
  }) };
}

function celulaMesclagem_(sheetId, rowIndex, columnIndex, valor) {
  return { updateCells:{
    start:{ sheetId:sheetId, rowIndex:rowIndex, columnIndex:columnIndex },
    rows:[linhaCellsMesclagem_([valor])], fields:'userEnteredValue',
  } };
}

function actionClienteMesclagemConfirmar_(b) {
  var op = String(b.operacaoId || ''), principalId = String(b.principalId || ''), duplicadoId = String(b.duplicadoId || '');
  if (b.confirmado !== true || !/^[0-9a-f-]{36}$/i.test(op) || typeof b.assinatura !== 'string')
    return respostaErro_('revisao_obrigatoria');
  var anterior = linhasExistentes_(MESCLAGENS_ABA).slice(1).find(function(r){ return r[0] === op; });
  if (anterior) {
    if (anterior[3] !== principalId || anterior[4] !== duplicadoId) return respostaErro_('operacao_incompativel');
    return { success:true, registro:registroMesclagem_(anterior) };
  }
  var plano = planoMesclagem_(principalId, duplicadoId);
  if (!plano.success) return plano;
  if (!timingSafeEqual_(b.assinatura, assinaturaMesclagem_(op, plano))) return respostaErro_('previa_desatualizada');
  if (typeof Sheets === 'undefined') return respostaErro_('mesclagem_indisponivel');

  var ss = ss_(), sh = ss.getSheetByName(SHEETS.CLIENTES), clienteSheetId = sh.getSheetId();
  var requests = [];
  if (sh.getMaxColumns() <= CLI.MESCLADO) requests.push({ appendDimension:{ sheetId:clienteSheetId, dimension:'COLUMNS', length:CLI.MESCLADO + 1 - sh.getMaxColumns() } });
  if (!plano.colunaArquivo) requests.push(celulaMesclagem_(clienteSheetId, 0, CLI.MESCLADO, 'MescladoPara'));
  Object.keys(plano.campos).forEach(function(col) {
    requests.push(celulaMesclagem_(clienteSheetId, plano.principal.index, Number(col), plano.perfil[col]));
  });
  var idsAbas = {};
  plano.alteracoes.forEach(function(v) {
    if (idsAbas[v.aba] == null) idsAbas[v.aba] = ss.getSheetByName(v.aba).getSheetId();
    requests.push(celulaMesclagem_(idsAbas[v.aba], v.index, v.coluna, principalId));
  });
  requests.push(celulaMesclagem_(clienteSheetId, plano.duplicado.index, CLI.MESCLADO, principalId));

  // O ID único também barra a repetição do lote no Sheets após uma resposta perdida.
  var marcador = 'AQ_Mesclagem_' + duplicadoId.replace('-', '_');
  requests.push({ addNamedRange:{ namedRange:{
    namedRangeId:marcador, name:marcador,
    range:{ sheetId:clienteSheetId, startRowIndex:plano.duplicado.index, endRowIndex:plano.duplicado.index + 1,
      startColumnIndex:CLI.MESCLADO, endColumnIndex:CLI.MESCLADO + 1 },
  } } });

  var auditoria = ss.getSheetByName(MESCLAGENS_ABA);
  if (auditoria && JSON.stringify(linhasExistentes_(MESCLAGENS_ABA)[0]) !== JSON.stringify(MESCLAGENS_CAB))
    return respostaErro_('estrutura_auditoria_incompativel');
  var auditId = auditoria ? auditoria.getSheetId() : 1;
  var logs = [];
  if (!auditoria) {
    var ids = new Set(ss.getSheets().map(function(sheet){ return sheet.getSheetId(); }));
    while (ids.has(auditId)) auditId++;
    requests.push({ addSheet:{ properties:{ sheetId:auditId, title:MESCLAGENS_ABA } } });
    logs.push(linhaCellsMesclagem_(MESCLAGENS_CAB));
  }
  var registro = [op, nowISO_(), 'admin', principalId, duplicadoId, JSON.stringify(plano.vinculos), JSON.stringify(Object.values(plano.campos))];
  logs.push(linhaCellsMesclagem_(registro));
  requests.push({ appendCells:{ sheetId:auditId, rows:logs, fields:'userEnteredValue' } });
  try {
    Sheets.Spreadsheets.batchUpdate({ requests:requests }, ss.getId());
  } catch (e) {
    // A resposta pode se perder após o commit. A UI reapresenta a mesma confirmação.
    return respostaErro_('resultado_mesclagem_incerto');
  }
  return { success:true, registro:registroMesclagem_(registro) };
}

function actionClienteComandas_(b) {
  var id = String(b.clienteId || '');
  if (!id || !linhasExistentes_(SHEETS.CLIENTES).slice(1).some(function(r){ return clienteAtivo_(r) && r[CLI.ID] === id; }))
    return respostaErro_('cadastro_indisponivel');
  var comandas = linhasExistentes_(SHEETS.COMANDAS).slice(1).filter(function(r){ return r[CM.CLI_ID] === id; })
    .reverse().map(function(r){
      return { id:r[CM.ID], caixaId:r[CM.CAIXA], status:r[CM.STATUS], total:Number(r[CM.TOTAL]) || 0, abertaEm:r[CM.ABERTA] };
    });
  return { success:true, comandas:comandas };
}

function actionClienteHistorico_(b) {
  var id = String(b.clienteId || '');
  if (!id || !linhasExistentes_(SHEETS.CLIENTES).slice(1).some(function(r){ return clienteAtivo_(r) && r[CLI.ID] === id; }))
    return respostaErro_('cadastro_indisponivel');
  var historico = linhasExistentes_(SHEETS.AGENDAMENTOS).slice(1).filter(function(a) {
    return a[AG.CLI_ID] === id && (a[AG.STATUS] === STATUS.REALIZADO || a[AG.STATUS] === STATUS.FALTOU);
  }).sort(function(a,b) {
    return (dataVisitaMesclagem_(b[AG.DATA]) + b[AG.HORA]).localeCompare(dataVisitaMesclagem_(a[AG.DATA]) + a[AG.HORA]);
  }).map(function(a) {
    return { data:dataVisitaMesclagem_(a[AG.DATA]), servico:a[AG.SERV], preco:Number(a[AG.PRECO]) || 0, status:a[AG.STATUS] };
  });
  return { success:true, historico:historico };
}

var ORIGENS_CLIENTE = ['portal','indicacao','instagram','google','whatsapp','presencial','painel','importacao','outro'];
var ORIGENS_CLIENTE_ROTULOS = {
  portal:'Portal', indicacao:'Indicação', instagram:'Instagram', google:'Google', whatsapp:'WhatsApp',
  presencial:'Presencial', painel:'Painel', importacao:'Importação', outro:'Outro',
};

function diaISOIndicacao_(valor) {
  if (valor instanceof Date) return Utilities.formatDate(valor, tz_(), 'yyyy-MM-dd');
  var dia = String(valor || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return '';
  var data = new Date(dia + 'T00:00:00Z');
  return !isNaN(data.getTime()) && data.toISOString().slice(0, 10) === dia ? dia : '';
}

function origemClienteEfetiva_(row) {
  if (row && row[CLI.INDICADOR_ID]) return 'indicacao';
  var origem = String(row && row[CLI.ORIGEM] || '').toLowerCase();
  return ORIGENS_CLIENTE.indexOf(origem) >= 0 ? origem : '';
}

function actionClienteIndicacaoResumo_(b) {
  var inicioInformado = String(b.inicio || '').trim(), fimInformado = String(b.fim || '').trim();
  var inicio = diaISOIndicacao_(inicioInformado), fim = diaISOIndicacao_(fimInformado);
  if (!inicioInformado && !fimInformado) {
    var dias = Math.min(365, Math.max(1, parseInt(b.dias, 10) || 30));
    fim = hojeISO_();
    var fimDate = new Date(fim + 'T00:00:00Z');
    fimDate.setUTCDate(fimDate.getUTCDate() - (dias - 1));
    inicio = fimDate.toISOString().slice(0, 10);
  }
  if (!inicio || !fim || inicio > fim) return respostaErro_('periodo_invalido');
  var intervalo = Math.floor((new Date(fim + 'T00:00:00Z') - new Date(inicio + 'T00:00:00Z')) / 86400000) + 1;
  if (intervalo > 366) return respostaErro_('periodo_invalido');

  var contagens = {};
  ORIGENS_CLIENTE.forEach(function(origem){ contagens[origem] = 0; });
  var semOrigemLegada = 0;
  linhasExistentes_(SHEETS.CLIENTES).slice(1).filter(clienteAtivo_).forEach(function(row) {
    var origem = origemClienteEfetiva_(row);
    if (!origem) { semOrigemLegada++; return; }
    var dataAtribuicao = row[CLI.INDICADOR_ID]
      ? (diaISOIndicacao_(row[CLI.INDICACAO_EM]) || diaISOIndicacao_(row[CLI.ORIGEM_EM]))
      : diaISOIndicacao_(row[CLI.ORIGEM_EM]);
    if (!dataAtribuicao || dataAtribuicao < inicio || dataAtribuicao > fim) return;
    contagens[origem]++;
  });
  var canais = ORIGENS_CLIENTE.map(function(origem){
    return { origem:origem, rotulo:ORIGENS_CLIENTE_ROTULOS[origem], total:contagens[origem] };
  });
  return {
    success:true, inicio:inicio, fim:fim,
    total:canais.reduce(function(total, canal){ return total + canal.total; }, 0),
    semOrigemLegada:semOrigemLegada, canais:canais,
  };
}

function actionClienteOrigemAtualizar_(b) {
  if (!garantirSchemaClienteIndicacao_()) return respostaErro_('estrutura_origem_clientes_incompativel');
  var id = String(b.clienteId || ''), origem = String(b.origem || '').toLowerCase();
  if (!id || !findRow_(SHEETS.CLIENTES, CLI.ID, id)) return respostaErro_('cadastro_indisponivel');
  if (origem && ORIGENS_CLIENTE.indexOf(origem) < 0) return respostaErro_('origem_invalida');
  var cliente = findRow_(SHEETS.CLIENTES, CLI.ID, id), row = cliente.obj;
  var origemAnterior = origemClienteEfetiva_(row), indicadorAnterior = String(row[CLI.INDICADOR_ID] || '');
  var indicadorNovo = '';
  if (origem === 'indicacao') {
    if (origemAnterior === 'indicacao' && indicadorAnterior && !String(b.codigoIndicacao || '').trim()) {
      indicadorNovo = indicadorAnterior;
    } else {
      var indicador = resolverIndicadorPorCodigo_(b.codigoIndicacao);
      if (!indicador) return respostaErro_('codigo_indicacao_invalido');
      if (indicador.clienteId === id) return respostaErro_('codigo_indicacao_invalido');
      indicadorNovo = indicador.clienteId;
    }
  }
  var dataAnterior = row[CLI.ORIGEM_EM], indicacaoDataAnterior = row[CLI.INDICACAO_EM];
  if (origemAnterior === origem && indicadorAnterior === indicadorNovo) {
    return { success:true, origem:origem, origemEm:dataAnterior || '', temIndicacao:!!indicadorNovo, unchanged:true };
  }
  var agora = origem ? nowISO_() : '';
  var mudouIndicador = indicadorAnterior !== indicadorNovo;
  setCell_(SHEETS.CLIENTES, cliente.rowIndex, CLI.ORIGEM, origem);
  setCell_(SHEETS.CLIENTES, cliente.rowIndex, CLI.INDICADOR_ID, indicadorNovo);
  setCell_(SHEETS.CLIENTES, cliente.rowIndex, CLI.ORIGEM_EM, agora);
  setCell_(SHEETS.CLIENTES, cliente.rowIndex, CLI.INDICACAO_EM,
    indicadorNovo ? (mudouIndicador ? agora : (indicacaoDataAnterior || agora)) : '');
  registrarMetrica_('origem_cliente_corrigida', 1, {
    clienteId:id, origemAnterior:origemAnterior, origemNova:origem,
    indicadorAnterior:indicadorAnterior, indicadorNovo:indicadorNovo,
    origemEmAnterior:dataAnterior || '', indicacaoEmAnterior:indicacaoDataAnterior || '',
  });
  return { success:true, origem:origem, origemEm:agora, temIndicacao:!!indicadorNovo };
}

function actionClienteCodigoIndicacao_(b) {
  if (!garantirSchemaClienteIndicacao_()) return respostaErro_('estrutura_origem_clientes_incompativel');
  var id = String(b.clienteId || ''), cliente = findRow_(SHEETS.CLIENTES, CLI.ID, id);
  if (!cliente) return respostaErro_('cadastro_indisponivel');
  var codigo = String(cliente.obj[CLI.CODIGO_INDICACAO] || '');
  if (!codigo) {
    codigo = gerarCodigoIndicacaoUnico_();
    setCell_(SHEETS.CLIENTES, cliente.rowIndex, CLI.CODIGO_INDICACAO, codigo);
  }
  return { success:true, codigo:codigo };
}

// ─── ATUALIZAR PERFIL DO CLIENTE (R2 estendido / Fatia A) ───────────────────
// O próprio cliente pode atualizar Nome, Sobrenome, Data de nascimento e Email
// na tela de perfil do portal. Todos obrigatórios. Telefone NÃO muda (chave).
// O backend grava Nome como "${nome} ${sobrenome}" (a coluna é única) e atualiza
// NomeAbreviado, Nascimento e Email. Retorna o cliente atualizado.
function actionAtualizarPerfil_(p) {
  var tel = telLimpo_(p.tel || p.telefone);
  var nome = String(p.nome || '').trim();
  var sobrenome = String(p.sobrenome || '').trim();
  var nascimento = String(p.nascimento || '').trim(); // DD/MM/AAAA
  var email = String(p.email || '').trim();

  if (!tel) return respostaErro_('telefone_invalido');
  if (!nome || !sobrenome) return respostaErro_('nome_invalido');
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(nascimento)) return respostaErro_('nascimento_invalido');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return respostaErro_('email_invalido');

  var r = findClienteByTel_(tel);
  if (!r) return respostaErro_('cliente_nao_encontrado');

  var nomeCompleto = sanitizar_(nome + ' ' + sobrenome);
  var abrev = sanitizar_(formatarNomeAbrev_(nomeCompleto));
  var depJSON = serializarDependentes_(p.dependentes); // [] → '' (limpa) | lista válida
  var sh = sheet_(SHEETS.CLIENTES);
  // Atualiza as 4 colunas do perfil + dependentes (1-indexed em getRange)
  sh.getRange(r.rowIndex, CLI.NOME + 1).setValue(nomeCompleto);
  sh.getRange(r.rowIndex, CLI.ABREV + 1).setValue(abrev);
  sh.getRange(r.rowIndex, CLI.NASC + 1).setValue(nascimento);
  sh.getRange(r.rowIndex, CLI.EMAIL + 1).setValue(sanitizar_(email));
  sh.getRange(r.rowIndex, CLI.DEP + 1).setValue(depJSON);
  if (typeof p.foto === 'string' && p.foto) sh.getRange(r.rowIndex, CLI.FOTO + 1).setValue(p.foto);

  return {
    success: true,
    cliente: {
      clienteID: r.obj[CLI.ID],
      nome: nomeCompleto,
      nomeAbreviado: abrev,
      nascimento: nascimento,
      email: email,
      dependentes: parseDependentes_(depJSON),
      foto: (typeof p.foto === 'string' && p.foto) ? p.foto : (r.obj[CLI.FOTO] || ''),
    }
  };
}

// ─── FOTO DO CLIENTE (Google Drive) ─────────────────────────────────────────
// O app reduz a foto p/ ~512px antes de enviar (data URL base64). Aqui ela é
// salva numa pasta do Drive do dono e devolvemos um link exibível em <img>.
function actionUploadFoto_(b) {
  var dataUrl = String(b.imagem || '');
  var m = dataUrl.match(/^data:(image\/[\w+.-]+);base64,([\s\S]+)$/);
  if (!m) return respostaErro_('imagem_invalida');
  try {
    var contentType = m[1];
    var bytes = Utilities.base64Decode(m[2]);
    var ext = (contentType.split('/')[1] || 'jpg').replace('jpeg','jpg');
    var blob = Utilities.newBlob(bytes, contentType, 'cliente_' + Date.now() + '.' + ext);
    var folder = getPastaFotos_();
    var file = folder.createFile(blob);
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    var id = file.getId();
    var url = 'https://drive.google.com/thumbnail?id=' + id + '&sz=w512';
    return { success:true, url:url, fileId:id };
  } catch (err) {
    logErro_('uploadFoto', err);
    return respostaErro_('falha_upload');
  }
}
// Pasta única no Drive (id guardado em Script Property p/ não procurar toda vez)
function getPastaFotos_() {
  var p = props_();
  var fid = p.getProperty('FOTOS_FOLDER_ID');
  if (fid) { try { return DriveApp.getFolderById(fid); } catch (e) {} }
  var folder = DriveApp.createFolder('AQUINO_FotosClientes');
  p.setProperty('FOTOS_FOLDER_ID', folder.getId());
  return folder;
}

// PÚBLICA: rode UMA vez no editor (seletor Executar) para autorizar o Drive e
// criar a pasta de fotos. Não termina com "_", então aparece na lista de funções.
function autorizarDriveFotos() {
  var pasta = getPastaFotos_();
  Logger.log('Drive OK. Pasta de fotos: ' + pasta.getName() + ' — ' + pasta.getUrl());
  return pasta.getUrl();
}

function nomeProfissional_(nome) {
  return String(nome || '').trim().toLowerCase();
}

function profissionalReserva_(b, cfg) {
  var ativos = (cfg.barbeiros || []).filter(function(p){ return p.ativo !== false; });
  if (b.barbeiroId != null && b.barbeiroId !== '') {
    return ativos.find(function(p){ return String(p.id) === String(b.barbeiroId); });
  }
  var nome = nomeProfissional_(b.barbeiro);
  if (!nome) return null;
  var matches = ativos.filter(function(p){ return nomeProfissional_(p.nome) === nome; });
  return matches.length === 1 ? matches[0] : undefined;
}

function cotacaoReserva_(b, cfg, profissional, manual, exigencias) {
  var lista = Array.isArray(b.servicos) && b.servicos.length ? b.servicos : [
    typeof b.servico === 'object' && b.servico ? b.servico :
      { nome:b.servico, preco:b.preco || b.valor, duracao:b.duracao },
  ];
  var fonte = lista.map(function(item){
    if (!item) return null;
    var servico = (cfg.servicos || []).find(function(s){
      return item.id != null ? String(s.id) === String(item.id) :
        item.nome && nomeProfissional_(s.nome) === nomeProfissional_(item.nome);
    });
    // Mantém a entrada manual avulsa do contrato legado (sem ID de catálogo).
    if (!servico) return manual && item.id == null && item.nome
      ? { nome:item.nome, preco:item.preco, duracao:item.duracao, intervalo:0 }
      : null;
    if (!manual && servico.ativo === false) return null;
    if (exigencias) exigencias.add(String(servico.id));
    var ajuste = profissional && (servico.porProfissional || {})[profissional.id];
    return {
      nome:servico.nome,
      preco:ajuste && ajuste.preco != null ? ajuste.preco : servico.preco,
      duracao:ajuste && ajuste.duracao != null ? ajuste.duracao : servico.duracao,
      intervalo:ajuste && ajuste.intervalo != null ? ajuste.intervalo : (servico.intervalo || 0),
    };
  });
  if (!fonte.every(Boolean)) return null;
  var nome = fonte.map(function(s){ return String(s.nome || '').trim(); }).filter(Boolean).join(' + ');
  var duracao = fonte.reduce(function(t,s){
    var minutos = parseInt(s.duracao, 10);
    return t + (minutos > 0 ? minutos : 45);
  }, 0);
  if (!nome || duracao < 1 || duracao > 1440) return null;
  var intervalo = fonte.reduce(function(max, s){ return Math.max(max, Number(s.intervalo) || 0); }, 0);
  var desconto = calcularDescontoMulti_(fonte, !manual && lista.length > 1 ? cfg.descontos : null);
  return { servico:nome, duracao:duracao, intervalo:intervalo, preco:desconto.total, bruto:desconto.bruto, pct:desconto.pct, economia:desconto.economia };
}

function celulaAgenda_(v, formato) {
  return v instanceof Date ? Utilities.formatDate(v, tz_(), formato) : String(v || '');
}

function agendaDoDia_(data, cfg, profissional, ignorarId, recursos, exigencias) {
  var dia = /^\d{4}-\d{2}-\d{2}$/.test(data) && parseDataHora_(data, '00:00');
  if (!dia || celulaAgenda_(dia, 'yyyy-MM-dd') !== data) return { fechado:true };
  var expediente = (cfg.horarios || []).find(function(h){ return h.dia === diaSemana_(data); });
  var fechado = !expediente || expediente.fechado || !/^\d{1,2}:\d{2}$/.test(expediente.abre) || !/^\d{1,2}:\d{2}$/.test(expediente.fecha);
  if (fechado) return { fechado:true };
  var ags = getAgendamentos_();
  var reservasDia = ags.filter(function(a){
    return String(a[AG.ID]) !== String(ignorarId || '') && celulaAgenda_(a[AG.DATA], 'yyyy-MM-dd') === data &&
      a[AG.STATUS] !== STATUS.CANCELADO && a[AG.STATUS] !== STATUS.FALTOU;
  });
  var ocupados = reservasDia.filter(function(a){
    if (!profissional) return true;
    if (a[AG.BARBEIRO_ID]) return String(a[AG.BARBEIRO_ID]) === String(profissional.id);
    // Nomes antigos reconhecidos ainda indicam o profissional. Sem vínculo confiável, o bloqueio é geral.
    var nome = nomeProfissional_(a[AG.BARBEIRO]);
    return nome === nomeProfissional_(profissional.nome) ||
      !(cfg.barbeiros || []).some(function(p){ return nomeProfissional_(p.nome) === nome; });
  }).map(ocupacaoReserva_);
  var bloqueios = bloqueiosDoDia_(data);
  if (!bloqueios) return { erro:'Não foi possível verificar os bloqueios da agenda. Tente novamente.' };
  var eventos = intervalosOcupadosCalendar_(data, ags);
  if (!eventos) return { erro:'Não foi possível consultar o Google Agenda vinculado. Tente novamente.' };
  var passo = Number((cfg.operacao || {}).slotMin);
  return {
    abre:toMin_(expediente.abre), fecha:toMin_(expediente.fecha),
    passo:Number.isInteger(passo) && passo > 0 ? passo : 15,
    ocupados:ocupados.concat(bloqueios, eventos),
    recursos:exigencias && exigencias.length ? recursosDoDia_(data, recursos, reservasDia) : [],
    exigencias:exigencias || [],
  };
}

function horarioDisponivel_(agenda, data, horario, duracao, cfg, manual, agora, intervalo, resultado) {
  if (agenda.fechado || !/^([01]\d|2[0-3]):[0-5]\d$/.test(horario)) return false;
  if (!manual) {
    var op = cfg.operacao || {};
    var inicio = parseDataHora_(data, horario).getTime();
    if (inicio < agora + (Number(op.antecedencia) || 0) * 60000 ||
        inicio > agora + (Number(op.antecedenciaMaxDias) || 60) * 86400000) return false;
  }
  var ini = toMin_(horario), fim = ini + duracao + (Number(intervalo) || 0);
  if (!(ini >= agenda.abre && fim <= agenda.fecha &&
    (ini - agenda.abre) % agenda.passo === 0 &&
    !agenda.ocupados.some(function(i){ return ini < i.fim && fim > i.ini; }))) return false;
  var alocacao = alocarRecursos_(agenda, ini, fim);
  if (resultado) Object.assign(resultado, alocacao);
  return !alocacao.motivo;
}

function ocupacaoReserva_(a) {
  var ini = toMin_(celulaAgenda_(a[AG.HORA], 'HH:mm'));
  return { ini:ini, fim:ini + (Number(a[AG.DUR]) || 45) + (Number(a[AG.INTERVALO]) || 0) };
}

function temColunaRecursos_() {
  var sh = sheet_(SHEETS.AGENDAMENTOS);
  return sh.getMaxColumns() > AG.RECURSOS && sh.getRange(1, AG.RECURSOS + 1).getValue() === 'RecursosReserva';
}

function alocacaoDaLinha_(a) {
  return a[AG.RECURSOS] ? JSON.parse(a[AG.RECURSOS]) : { servicoIds:[], recursos:[] };
}

function recursosDoDia_(data, recursos, reservas) {
  var ocupacoes = new Map();
  if (temColunaRecursos_()) reservas.forEach(function(a){
    var ocupacao = ocupacaoReserva_(a);
    alocacaoDaLinha_(a).recursos.forEach(function(r){
      if (!ocupacoes.has(r.id)) ocupacoes.set(r.id, []);
      ocupacoes.get(r.id).push(ocupacao);
    });
  });
  var dia = diaSemana_(data);
  return recursos.filter(function(r){ return r.ativo; }).sort(function(a,b){ return a.id.localeCompare(b.id); }).map(function(r){
    return { id:r.id, nome:r.nome, servicoIds:r.servicoIds, capacidade:r.capacidade,
      expediente:r.horarios.find(function(h){ return h.dia === dia; }), ocupados:ocupacoes.get(r.id) || [] };
  });
}

function recursoTemVaga_(recurso, ini, fim) {
  var eventos = [];
  recurso.ocupados.forEach(function(i){
    if (i.ini < fim && i.fim > ini) {
      eventos.push([Math.max(ini, i.ini), 1], [Math.min(fim, i.fim), -1]);
    }
  });
  eventos.sort(function(a,b){ return a[0] - b[0] || a[1] - b[1]; });
  var ocupacao = 0;
  return !eventos.some(function(e){ ocupacao += e[1]; return ocupacao >= recurso.capacidade; });
}

function alocarRecursos_(agenda, ini, fim) {
  if (!agenda.exigencias.length) return { recursos:[] };
  var ativos = agenda.recursos;
  var abertos = ativos.filter(function(r){
    var exp = r.expediente;
    return exp && !exp.fechado && ini >= toMin_(exp.abre) && fim <= toMin_(exp.fecha);
  });
  var livres = abertos.filter(function(r){ return recursoTemVaga_(r, ini, fim); });
  var escolhidos = new Map();
  for (var id of agenda.exigencias) {
    var compativel = function(r){ return r.servicoIds.indexOf(id) !== -1; };
    var recurso = Array.from(escolhidos.values()).find(compativel) || livres.find(compativel);
    if (!recurso) {
      if (!ativos.some(compativel)) return { motivo:'Nenhum recurso ativo é compatível com o serviço.' };
      if (!abertos.some(compativel)) return { motivo:'O recurso compatível está fora do expediente nesse horário.' };
      return { motivo:'Os recursos compatíveis atingiram a capacidade nesse horário.' };
    }
    escolhidos.set(recurso.id, recurso);
  }
  return { recursos:Array.from(escolhidos.values()).map(function(r){ return { id:r.id, nome:r.nome }; }) };
}

function exigenciasRecursos_(recursos, ids) {
  return Array.from(ids).filter(function(id){
    return recursos.some(function(r){ return r.servicoIds.indexOf(id) !== -1; });
  });
}

function profissionalDaLinha_(r, cfg) {
  if (r[AG.BARBEIRO_ID]) return { id:r[AG.BARBEIRO_ID], nome:r[AG.BARBEIRO] };
  var nome = nomeProfissional_(r[AG.BARBEIRO]);
  var matches = (cfg.barbeiros || []).filter(function(p){ return nome && nomeProfissional_(p.nome) === nome; });
  return matches.length === 1 ? matches[0] : null;
}

function actionSlots_(p, manual) {
  var data = String(p.data || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return respostaErro_('dados_invalidos');
  var cfg = getConfig_();
  var profissional, cotacao = null;
  var recursos = listarRecursos_(), idsServicos = new Set(), exigencias;
  if (p.agendamentoId) {
    var r = findRow_(SHEETS.AGENDAMENTOS, AG.ID, p.agendamentoId);
    if (!r || !telLimpo_(p.tel) || telLimpo_(r.obj[AG.TEL]) !== telLimpo_(p.tel)) return respostaErro_('nao_autorizado');
    if (!podeReagendar_(r.obj[AG.STATUS])) return { success:false, error:'Este agendamento não pode ser reagendado' };
    profissional = profissionalDaLinha_(r.obj, cfg);
    cotacao = { preco:Number(r.obj[AG.PRECO]) || 0, duracao:Number(r.obj[AG.DUR]) || 45 };
    if (Number(r.obj[AG.INTERVALO])) cotacao.intervalo = Number(r.obj[AG.INTERVALO]);
    if (temColunaRecursos_()) exigencias = alocacaoDaLinha_(r.obj).servicoIds;
  } else {
    profissional = profissionalReserva_(p, cfg);
    if (profissional === undefined) return respostaErro_('barbeiro_invalido');
    if (typeof p.servicos === 'string') {
      try { p.servicos = JSON.parse(p.servicos); } catch (e) { return respostaErro_('servico_invalido'); }
    }
    if (p.servicos != null || p.servico != null || profissional) {
      cotacao = cotacaoReserva_(p, cfg, profissional, manual, idsServicos);
      if (!cotacao) return respostaErro_('servico_invalido');
    }
  }
  // Consultas legadas sem serviço ou profissional continuam aceitas.
  var duracao = cotacao ? cotacao.duracao : Math.max(1, parseInt(p.duracao, 10) || 45);
  var agenda = agendaDoDia_(data, cfg, profissional, p.agendamentoId, recursos, exigencias || exigenciasRecursos_(recursos, idsServicos));
  if (agenda.erro) return { success:false, error:agenda.erro };
  var slots = [], agora = Date.now(), motivo;
  for (var t = agenda.abre; t + duracao <= agenda.fecha; t += agenda.passo) {
    var hora = fromMin_(t);
    var resultado = {};
    if (horarioDisponivel_(agenda, data, hora, duracao, cfg, manual, agora, cotacao && cotacao.intervalo, resultado)) slots.push(hora);
    else motivo = resultado.motivo || motivo;
  }
  var resposta = { slots:slots, fechado:!!agenda.fechado, cotacao:cotacao };
  if (!slots.length && motivo) resposta.motivo = motivo;
  return resposta;
}

function actionMeusAgendamentos_(p) {
  var tel = telLimpo_(p.tel);
  var todos = getAgendamentos_();
  var ags = todos
    .filter(function(a){ return telLimpo_(a[AG.TEL]) === tel && (a[AG.STATUS] === STATUS.CONFIRMADO || a[AG.STATUS] === STATUS.PRESENCA || a[AG.STATUS] === STATUS.AGUARDANDO); })
    .map(function(a){ return { id:a[AG.ID], servico:a[AG.SERV], duracao:Number(a[AG.DUR])||0, data:a[AG.DATA], horario:a[AG.HORA], preco:Number(a[AG.PRECO])||0, dataBR:dataBR_(a[AG.DATA]), para:a[AG.PARA]||'', status:a[AG.STATUS], aguardandoSinal: a[AG.STATUS] === STATUS.AGUARDANDO }; }); // C4: inclui aguardando_sinal
  var cliente = tel && findClienteByTel_(tel);
  return { agendamentos:ags, clienteID:cliente ? cliente.obj[CLI.ID] : null,
    marcosFidelidade:cliente ? progressoMarcos_(cliente.obj[CLI.ID], dadosMarcos_(todos)) : null };
}
// B6: o portal consulta este endpoint no passo do sinal p/ saber se o pagamento já confirmou.
function actionStatusSinal_(p) {
  var r = findRow_(SHEETS.AGENDAMENTOS, AG.ID, String(p.id || ''));
  if (!r) return { success:false, error:'nao_encontrado' };
  return { success:true, sinalStatus:r.obj[AG.SINAL] || '', status:r.obj[AG.STATUS] || '' };
}

function actionAgendamento_(b) {
  var cache = CacheService.getScriptCache();
  var chave = b.requestId ? 'req_' + b.requestId : '';
  var gravacao = comLockOperacao_(function(){
    if (chave) {
      var anterior = cache.get(chave);
      if (anterior) {
        try { return { resposta:JSON.parse(anterior) }; } catch (e) {}
      }
    }
    var resultado = gravarAgendamento_(b);
    if (resultado.success && chave) {
      // A reserva já ocupa o horário enquanto a resposta de pagamento é preparada.
      cache.put(chave, JSON.stringify({ success:false, code:'ocupado', error:'Reserva em processamento. Tente novamente.' }), 120);
    }
    return resultado;
  });
  if (gravacao.resposta) return gravacao.resposta;
  if (!gravacao.success) return gravacao;

  // As integrações externas rodam depois da gravação e da liberação do lock de operação.
  var ag = gravacao.agendamento;
  var resposta = { success:true, id:ag.id, clienteID:gravacao.clienteId,
    requiresSinal:gravacao.exigeSinal, preco:ag.preco, duracao:ag.duracao };
  if (gravacao.exigeSinal) {
    resposta.sinalPct = parseInt(getSecret_(PROP.COBRANCA_PERCENTUAL) || '30', 10);
    resposta.valorSinal = Math.round(ag.preco * resposta.sinalPct) / 100;
    resposta.pix = gerarPixSinal_(ag.id, resposta.valorSinal, ag.nome, ag.tel, b.email);
  } else {
    registrarFinanceiro_(ag.data, ag.preco, ag.servico, ag.abrev, ag.id);
    criarEventoCalendar_(ag.id, ag.data, ag.horario, ag.duracao, ag.nome, ag.servico, ag.tel, b.email);
    enviarConfirmacaoWhatsApp_(ag.tel, ag.nome, ag.servico, ag.data, ag.horario, ag.duracao, ag.preco);
    enviarEmailConfirmacao_(ag.tel, b.email, ag.nome, ag.servico, ag.data, ag.horario, ag.duracao, ag.preco);
    notificarDonoNovoAgendamento_(ag.nome, ag.servico, ag.data, ag.horario, ag.para);
    registrarMetrica_('agendamento_criado', 1, { servico:ag.servico, canal:'site', preco:ag.preco });
  }
  if (chave) cache.put(chave, JSON.stringify(resposta), 21600);
  return resposta;
}

function gravarAgendamento_(b) {
  var nome = String(b.nome || '').trim();
  var tel = telLimpo_(b.telefone || b.tel);
  var data = b.data, horario = b.horario || b.hora;
  // Agendamento MANUAL pelo painel (admin): pula a antecedência mín/máx e dispensa o sinal.
  var ehAdminManual = (b.origem === 'admin') && validarAdmin_(b.key);
  var cfg = getConfig_();
  var profissional = profissionalReserva_(b, cfg);
  if (profissional === undefined) return respostaErro_('barbeiro_invalido');
  var idsServicos = new Set();
  var cotacao = cotacaoReserva_(b, cfg, profissional, ehAdminManual, idsServicos);
  if (!cotacao) return respostaErro_('servico_invalido');
  var servico = cotacao.servico, duracao = cotacao.duracao, preco = cotacao.preco;
  if (b.cotacao && (Number(b.cotacao.preco) !== preco || Number(b.cotacao.duracao) !== duracao || (b.cotacao.intervalo != null && Number(b.cotacao.intervalo) !== cotacao.intervalo))) {
    return { success:false, error:'O preço, a duração ou o intervalo mudou. Consulte os horários novamente.' };
  }
  var observacao = sanitizar_(String(b.observacao || '')).slice(0, 280);
  if (!nome || !tel || !/^\d{4}-\d{2}-\d{2}$/.test(data) || !horario) return respostaErro_('dados_invalidos');

  var cliBloq = findClienteByTel_(tel);
  if (cliBloq && ehBloqueado_(cliBloq.obj)) return { success:false, error:'cliente_bloqueado' };
  var codigoIndicacao = String(b.codigoIndicacao || '').trim();
  var indicador = null;
  if (codigoIndicacao) {
    indicador = resolverIndicadorPorCodigo_(codigoIndicacao);
    if (!indicador || (cliBloq && cliBloq.obj) || ehAdminManual || indicador.clienteId === (cliBloq && cliBloq.obj[CLI.ID]))
      return respostaErro_((cliBloq && cliBloq.obj) ? 'indicacao_apenas_novo_cadastro' : 'codigo_indicacao_invalido');
  }
  var recursos = listarRecursos_();
  var exigencias = exigenciasRecursos_(recursos, idsServicos);
  var agenda = agendaDoDia_(data, cfg, profissional, null, recursos, exigencias);
  if (agenda.erro) return { success:false, error:agenda.erro };
  var alocacao = {};
  if (!horarioDisponivel_(agenda, data, horario, duracao, cfg, ehAdminManual, Date.now(), cotacao.intervalo, alocacao)) {
    return { success:false, error:alocacao.motivo ? 'Horário não disponível. ' + alocacao.motivo : 'Horário não disponível' };
  }

  var planilha = sheet_(SHEETS.AGENDAMENTOS);
  var colunaId = (exigencias.length ? AG.RECURSOS : AG.INTERVALO) + 1;
  if (planilha.getMaxColumns() < colunaId) {
    var ultima = planilha.getMaxColumns();
    planilha.insertColumnsAfter(ultima, colunaId - ultima);
  }
  var colunasReserva = [[AG.BARBEIRO_ID + 1, 'BarbeiroID'], [AG.INTERVALO + 1, 'IntervaloMin']];
  if (exigencias.length) colunasReserva.push([AG.RECURSOS + 1, 'RecursosReserva']);
  for (var c = 0; c < colunasReserva.length; c++) {
    var coluna = colunasReserva[c][0], titulo = colunasReserva[c][1];
    var valorCabecalho = planilha.getRange(1, coluna).getValue();
    if (valorCabecalho !== titulo && (valorCabecalho || !planilha.getRange(1, coluna, Math.max(1, planilha.getLastRow()), 1).isBlank()))
      return { success:false, error:'A coluna de ' + titulo + ' está ocupada. Confira a planilha de agendamentos.' };
  }
  colunasReserva.forEach(function(item){ if (!planilha.getRange(1, item[0]).getValue()) planilha.getRange(1, item[0]).setValue(item[1]); });

  var cli = upsertCliente_(nome, tel, data, b.nascimento, b.intervaloDias, b.email,
    serializarDependentes_(b.dependentes), b.foto,
    ehAdminManual ? 'painel' : (indicador ? 'indicacao' : 'portal'), indicador && indicador.clienteId);
  if (cli && cli.success === false) return cli;
  var id = gerarIdAgendamento_();
  var abrev = formatarNomeAbrev_(nome);
  var barbeiro = profissional ? sanitizar_(profissional.nome) : '';
  var para = sanitizar_(String(b.para || '').trim()).slice(0,60);
  var ag = { id:id, nome:nome, abrev:abrev, tel:tel, para:para, data:data, horario:horario,
    servico:servico, duracao:duracao, preco:preco };
  var clienteObj = findClienteByTel_(tel);
  var exigeSinal = !ehAdminManual && preco > 0 && deveExigirSinal_(clienteObj ? clienteObj.obj : null, ag);
  var linha = [
    id, sanitizar_(nome), sanitizar_(abrev), tel, cli.id, sanitizar_(servico),
    duracao, data, horario, preco, exigeSinal ? STATUS.AGUARDANDO : STATUS.CONFIRMADO,
    nowISO_(), exigeSinal ? 'pendente' : '', barbeiro, para, observacao, '', profissional ? profissional.id : '', cotacao.intervalo || 0,
  ];
  if (exigencias.length) linha.push(JSON.stringify({ servicoIds:exigencias, recursos:alocacao.recursos }));
  planilha.appendRow(linha);
  return { success:true, agendamento:ag, clienteId:cli.id, exigeSinal:exigeSinal };
}

function actionCancelar_(b) {
  return comLockOperacao_(function() { return actionCancelarComLock_(b); });
}
function actionCancelarComLock_(b) {
  var id = b.agendamentoId;
  if (!id) return respostaErro_('dados_invalidos');
  var r = findRow_(SHEETS.AGENDAMENTOS, AG.ID, id);
  if (!r) return { success:false, error:'Agendamento não encontrado' };
  var st = r.obj[AG.STATUS];
  if (st === STATUS.CANCELADO) return { success:false, error:'Já cancelado' };
  if (st === STATUS.REALIZADO) return { success:false, error:'Agendamento já realizado' };
  // regra mínima de cancelamento (config.operacao.cancelamentoH) — B1: o DONO (origem
  // admin + key válida) ignora a regra, senão não consegue cancelar um no-show no mesmo
  // dia pela interface. A regra continua valendo para o cliente no portal.
  var ehAdminCancel = (b.origem === 'admin') && validarAdmin_(b.key);
  var minH = Number(getConfig_().operacao.cancelamentoH) || 0;
  if (minH > 0 && !ehAdminCancel) {
    var ini = parseDataHora_(r.obj[AG.DATA], r.obj[AG.HORA]);
    if (ini && (ini.getTime() - Date.now()) < minH * 3600000)
      return { success:false, error:'Cancelamento exige no mínimo ' + minH + 'h de antecedência. Fale com o atendente.' };
  }
  setCell_(SHEETS.AGENDAMENTOS, r.rowIndex, AG.STATUS, STATUS.CANCELADO);
  removerEventoCalendar_(id); // libera o slot imediatamente
  verificarFilaEspera_(r.obj[AG.DATA], r.obj[AG.HORA]); // notifica o 1º da fila
  // Sinal pago: o sistema não estorna automaticamente — avisa cliente e dono p/
  // tratarem devolução/crédito conforme a Política de Cancelamento.
  if (String(r.obj[AG.SINAL]) === 'pago') {
    var quando_ = dataBR_(r.obj[AG.DATA]) + ' às ' + r.obj[AG.HORA];
    var telCli_ = telLimpo_(r.obj[AG.TEL]);
    if (telCli_) enviarWhatsApp_(telCli_, '❌ Seu agendamento de ' + r.obj[AG.SERV] + ' em ' + quando_ + ' foi cancelado. Como havia um sinal pago, o valor segue a nossa Política de Cancelamento — fale com a gente por aqui para usar como crédito num novo horário ou tirar dúvidas. 💈', 'atendimento');
    notificarDono_('⚠️ Cancelamento COM sinal pago: ' + r.obj[AG.NOME] + ' — ' + r.obj[AG.SERV] + ' em ' + quando_ + '. Definir devolução/crédito.');
  }
  return { success:true };
}

function actionConfirmarPresenca_(b) {
  return comLockOperacao_(function() { return actionConfirmarPresencaComLock_(b); });
}
function actionConfirmarPresencaComLock_(b) {
  var tel = telLimpo_(b.tel || b.telefone);
  var futuros = getAgendamentos_().filter(function(a){ return telLimpo_(a[AG.TEL])===tel && a[AG.STATUS]===STATUS.CONFIRMADO; });
  if (!futuros.length) return { success:false, error:'Nenhum agendamento a confirmar' };
  // confirma o mais próximo
  var alvo = futuros.sort(function(x,y){ return (x[AG.DATA]+x[AG.HORA]).localeCompare(y[AG.DATA]+y[AG.HORA]); })[0];
  var r = findRow_(SHEETS.AGENDAMENTOS, AG.ID, alvo[AG.ID]);
  setCell_(SHEETS.AGENDAMENTOS, r.rowIndex, AG.STATUS, STATUS.PRESENCA);
  registrarMetrica_('presenca_confirmada', 1, { clienteID: alvo[AG.CLI_ID] });
  return { success:true };
}

// Confirmar a presença antes do horário continua sendo uma confirmação de reserva.
function actionMarcarPresenca_(b) {
  return comLockOperacao_(function() {
    var r = findRow_(SHEETS.AGENDAMENTOS, AG.ID, b.agendamentoId);
    if (!r || r.obj[AG.STATUS] !== STATUS.CONFIRMADO)
      return { success:false, error:'A reserva precisa estar confirmada' };
    setCell_(SHEETS.AGENDAMENTOS, r.rowIndex, AG.STATUS, STATUS.PRESENCA);
    registrarMetrica_('presenca_confirmada', 1, { clienteID:r.obj[AG.CLI_ID], origem:'admin' });
    return { success:true };
  });
}

function actionConcluirAtendimento_(b) {
  return registrarComparecimento_(b, STATUS.REALIZADO);
}

function actionMarcarFalta_(b) {
  var result = registrarComparecimento_(b, STATUS.FALTOU);
  if (result.success && result.alterado) {
    removerEventoCalendar_(b.agendamentoId);
    registrarMetrica_('falta_registrada', 1, { clienteID:result.clienteId, origem:'admin' });
  }
  return result;
}

function registrarComparecimento_(b, destino) {
  if (!b.agendamentoId) return respostaErro_('dados_invalidos');
  return comLockOperacao_(function() {
    var encontrados = [];
    getAgendamentos_().forEach(function(a, i) {
      if (String(a[AG.ID]) === String(b.agendamentoId)) encontrados.push({ rowIndex:i+2, obj:a });
    });
    if (encontrados.length !== 1)
      return { success:false, error:encontrados.length ? 'ID duplicado. Revise o cadastro do agendamento' : 'Agendamento não encontrado' };
    var r = encontrados[0];
    var o = r.obj, anterior = o[AG.STATUS];
    if ([STATUS.CONFIRMADO, STATUS.PRESENCA, STATUS.FALTOU, STATUS.REALIZADO].indexOf(anterior) === -1)
      return { success:false, error:'O estado atual não permite registrar comparecimento' };
    var eventos = o[AG.PRESENCA_HIST] ? parseJSON_(o[AG.PRESENCA_HIST], null) : [];
    if (!Array.isArray(eventos)) return { success:false, error:'Histórico de presença inválido' };
    if (anterior === destino && (destino === STATUS.FALTOU || realizadoVerificado_(o)))
      return respostaComparecimento_(o[AG.CLI_ID], destino, false);
    var data = diaFinanceiro_(o[AG.DATA], tz_());
    var hora = o[AG.HORA] instanceof Date ? Utilities.formatDate(o[AG.HORA], tz_(), 'HH:mm') : String(o[AG.HORA]);
    var inicio = data && /^([01]\d|2[0-3]):[0-5]\d$/.test(hora) ? parseDataHora_(data, hora) : null;
    if (!inicio) return { success:false, error:'Revise a data e a hora do agendamento' };
    var duracao = Number(o[AG.DUR]);
    if (Date.now() < inicio.getTime() + (duracao > 0 ? duracao : 45) * 60000)
      return { success:false, error:'Aguarde o fim do horário reservado' };
    var revisao = anterior === STATUS.REALIZADO || anterior === STATUS.FALTOU || data < hojeISO_();
    var motivo = String(b.motivo || '').trim().slice(0, 300);
    if (revisao && !motivo) return { success:false, error:'Informe o motivo da revisão e a evidência consultada' };

    eventos.push({ em:nowISO_(), de:anterior, para:destino, motivo:motivo, revisao:revisao || !!motivo });
    var sh = sheet_(SHEETS.AGENDAMENTOS);
    garantirColuna_(sh, AG.PRESENCA_HIST, HEADERS.AGENDAMENTOS[AG.PRESENCA_HIST]);
    var valores = sh.getRange(r.rowIndex, AG.STATUS + 1, 1, AG.PRESENCA_HIST - AG.STATUS + 1).getValues()[0];
    valores[0] = destino;
    valores[AG.PRESENCA_HIST - AG.STATUS] = JSON.stringify(eventos);
    sh.getRange(r.rowIndex, AG.STATUS + 1, 1, valores.length).setValues([valores]);
    SpreadsheetApp.flush();
    return respostaComparecimento_(o[AG.CLI_ID], destino, true);
  });
}

function respostaComparecimento_(clienteId, status, alterado) {
  return { success:true, status:status, alterado:alterado, clienteId:clienteId,
    marcosFidelidade: progressoMarcos_(clienteId, dadosMarcos_(getAgendamentos_())) };
}

function comLockOperacao_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { success:false, code:'ocupado', error:'Operação em andamento. Tente novamente.' };
  try {
    return fn();
  } finally {
    try { SpreadsheetApp.flush(); }
    finally { lock.releaseLock(); }
  }
}

function garantirColuna_(sh, indice, titulo) {
  var cel = sh.getRange(1, indice + 1);
  var atual = cel.getValue();
  if (!atual) cel.setValue(titulo);
  else if (atual !== titulo) throw new Error('Coluna reservada para ' + titulo + ' já está ocupada');
}

function podeReagendar_(status) {
  return [STATUS.CONFIRMADO, STATUS.PRESENCA, STATUS.AGUARDANDO].indexOf(status) !== -1;
}

function actionReagendar_(b) {
  return comLockOperacao_(function(){
    var id = b.agendamentoId, novo = b.novoHorario || {};
    var r = findRow_(SHEETS.AGENDAMENTOS, AG.ID, id);
    if (!r) return { success:false, error:'Agendamento não encontrado' };
    var perfil = b.origem === 'admin' && resolverPerfil_(b.key);
    var tel = telLimpo_(b.tel);
    if (!perfil && (!tel || telLimpo_(r.obj[AG.TEL]) !== tel)) return respostaErro_('nao_autorizado');
    if (!podeReagendar_(r.obj[AG.STATUS])) return { success:false, error:'Este agendamento não pode ser reagendado' };
    var data = novo.data || b.data || celulaAgenda_(r.obj[AG.DATA], 'yyyy-MM-dd');
    var hora = novo.hora || b.horario || b.hora || celulaAgenda_(r.obj[AG.HORA], 'HH:mm');
    var duracao = Number(r.obj[AG.DUR]) || 45;
    var cfg = getConfig_();
    var exigencias = temColunaRecursos_() ? alocacaoDaLinha_(r.obj).servicoIds : [];
    var agenda = agendaDoDia_(data, cfg, profissionalDaLinha_(r.obj, cfg), id, listarRecursos_(), exigencias);
    if (agenda.erro) return { success:false, error:agenda.erro };
    var alocacao = {};
    if (!horarioDisponivel_(agenda, data, hora, duracao, cfg, perfil === 'admin', Date.now(), r.obj[AG.INTERVALO], alocacao)) {
      return { success:false, error:alocacao.motivo ? 'Horário não disponível. ' + alocacao.motivo : 'Horário não disponível' };
    }

    removerEventoCalendar_(id);
    // O sinal pendente e os valores aceitos continuam vinculados à mesma reserva.
    if (exigencias.length) {
      var trecho = r.obj.slice(AG.DATA, AG.RECURSOS + 1);
      trecho[0] = data;
      trecho[AG.HORA - AG.DATA] = hora;
      trecho[AG.RECURSOS - AG.DATA] = JSON.stringify({ servicoIds:exigencias, recursos:alocacao.recursos });
      if (r.obj[AG.STATUS] !== STATUS.AGUARDANDO) trecho[AG.STATUS - AG.DATA] = STATUS.CONFIRMADO;
      sheet_(SHEETS.AGENDAMENTOS).getRange(r.rowIndex, AG.DATA + 1, 1, trecho.length).setValues([trecho]);
    } else {
      setCell_(SHEETS.AGENDAMENTOS, r.rowIndex, AG.DATA, data);
      setCell_(SHEETS.AGENDAMENTOS, r.rowIndex, AG.HORA, hora);
      if (r.obj[AG.STATUS] !== STATUS.AGUARDANDO) setCell_(SHEETS.AGENDAMENTOS, r.rowIndex, AG.STATUS, STATUS.CONFIRMADO);
    }
    if (r.obj[AG.STATUS] !== STATUS.AGUARDANDO) {
      criarEventoCalendar_(id, data, hora, duracao, r.obj[AG.NOME], r.obj[AG.SERV], r.obj[AG.TEL], b.email || '');
    }
    var resposta = { success:true, id:id, data:data, horario:hora };
    if (perfil) {
      resposta.naAgendaHoje = data === hojeISO_();
      resposta.status = r.obj[AG.STATUS] === STATUS.AGUARDANDO ? STATUS.AGUARDANDO : STATUS.CONFIRMADO;
      resposta.recursos = alocacao.recursos.map(function(item){ return item.nome; });
    }
    return resposta;
  });
}

// anti-spam: grava UltimoLembrete (col I) — NUNCA UltimoAgendamento (col E)
function actionEnviarLembrete_(b) {
  var registro = comLockOperacao_(function() {
    var r = b.clienteId ? findRow_(SHEETS.CLIENTES, CLI.ID, b.clienteId) : findClienteByTel_(telLimpo_(b.tel));
    if (!r) return { success:false, error:'Cliente não encontrado' };
    if (ehBloqueado_(r.obj) || !podeEnviarMensagem_(r.obj[CLI.TEL], 'marketing', 'whatsapp')) {
      return { success:false, error:'Envio promocional indisponível para este contato.' };
    }
    var marca = hojeISO_() + '_manual';
    setCell_(SHEETS.CLIENTES, r.rowIndex, CLI.ULTIMO_LEM, marca);
    return { success:true, cliente:r.obj, marca:marca };
  });
  if (!registro.success) return registro;
  // A3: o botão do painel realmente envia (antes só gravava UltimoLembrete e o toast
  // dizia "WhatsApp ✓" sem enviar nada). No-op seguro se a Meta não estiver configurada.
  var siteUrl = getSecret_('SITE_URL') || '';
  var enviado = enviarWhatsApp_(registro.cliente[CLI.TEL], 'Olá ' + formatarNomeAbrev_(registro.cliente[CLI.NOME]) + '! 💈 Sentimos sua falta na AQUINO. Que tal agendar seu próximo horário?' + (siteUrl ? ('\n' + siteUrl) : ''), 'marketing');
  return { success:true, clienteID:registro.cliente[CLI.ID], enviado:!!enviado, ultimoLembrete:registro.marca };
}

function actionEnviarSinal_(b) {
  var r = b.clienteId ? findRow_(SHEETS.CLIENTES, CLI.ID, b.clienteId) : findClienteByTel_(telLimpo_(b.tel));
  if (!r) return { success:false, error:'Cliente não encontrado' };
  var pct = parseFloat(b.valor) || getConfig_().operacao.sinalPct || 30;
  var base = parseFloat(b.preco) || 0;
  var valorSinal = base ? Math.round(base * pct) / 100 : 0;
  if (b.agendamentoId && valorSinal > 0) {
    var pix = gerarPixSinal_(b.agendamentoId, valorSinal, r.obj[CLI.NOME], r.obj[CLI.TEL], b.email);
    // B3: entrega o copia-e-cola ao cliente por WhatsApp (antes o Pix só voltava p/ o
    // painel e o cliente não recebia nada, apesar do toast "Sinal enviado · WhatsApp ✓").
    var enviadoSinal = false;
    if (pix && !pix.erro && pix.copiaECola) {
      enviadoSinal = !!enviarWhatsApp_(r.obj[CLI.TEL], '💳 Para garantir seu horário na AQUINO, pague o sinal de R$ ' + valorSinal.toFixed(2).replace('.', ',') + ' via Pix (copia e cola):\n\n' + pix.copiaECola + '\n\nAssim que o pagamento for confirmado, seu horário fica garantido. 💈', 'atendimento');
    }
    return { success: !pix.erro, clienteID:r.obj[CLI.ID], sinalPct:pct, valorSinal:valorSinal, pix:pix, enviado: enviadoSinal };
  }
  return { success:true, clienteID:r.obj[CLI.ID], sinalPct:pct, info:'informe agendamentoId e preco para gerar o Pix' };
}

// F.5 — Campanha em lote por segmento. O painel (admin) resolve o segmento e manda
// mensagens já prontas [{tel, texto}]; aqui validamos, filtramos p/ telefones de
// clientes REAIS e não bloqueados (anti-spam) e disparamos no WhatsApp. Há um teto
// por chamada p/ caber no tempo de execução do GAS (lote maior = V2 com cursor).
function actionCampanha_(b) {
  var msgs = Array.isArray(b.mensagens) ? b.mensagens : [];
  var totalReq = msgs.length;
  if (!totalReq) return { success:false, error:'sem_destinatarios' };
  var MAX = 120;
  if (msgs.length > MAX) msgs = msgs.slice(0, MAX);
  var validos = {};
  getClientes_().forEach(function(c){ if (!ehBloqueado_(c)) validos[telLimpo_(c[CLI.TEL])] = true; });
  // C6: fora da janela de 24h a Meta BLOQUEIA texto livre (justo o caso da reativação de sumidos).
  // Se houver um template de campanha aprovado (prop CAMPANHA_TEMPLATE) e templates ativos, manda
  // por TEMPLATE (o texto vira o parâmetro {{1}}); senão cai no texto livre (vale dentro das 24h).
  var tplCampanha = getSecret_('CAMPANHA_TEMPLATE');
  var usaTplCampanha = getSecret_(PROP.TEMPLATES_ATIVOS) === '1' && !!tplCampanha;
  var enviados = 0, ignorados = 0;
  for (var i = 0; i < msgs.length; i++) {
    var tel = telLimpo_(msgs[i] && msgs[i].tel);
    var texto = String((msgs[i] && msgs[i].texto) || '').slice(0, 900).trim();
    if (!tel || !texto || !validos[tel]) { ignorados++; continue; }
    var tipo = usaTplCampanha ? 'template:' + tplCampanha : 'texto';
    var resultado = entregarWhatsApp_(tel, tipo, usaTplCampanha ? [texto] : texto, 'marketing', true);
    if (resultado === 'enviado') enviados++;
    if (resultado === 'suprimido') ignorados++;
  }
  registrarMetrica_('campanha_disparada', enviados, { totalReq: totalReq, ignorados: ignorados });
  return { success:true, enviados: enviados, ignorados: ignorados, truncado: (totalReq > MAX) };
}

// v5 — Importação de clientes (CSV) pelo painel. Faz upsert SEM contar visita nem
// disparar marco de fidelidade (é uma lista de contatos, não atendimentos). Em
// cliente já existente, só preenche campos vazios (não sobrescreve nome/email/nasc).
function importarClientes_(b) {
  var lista = Array.isArray(b.clientes) ? b.clientes : [];
  if (!lista.length) return { success:false, error:'lista_vazia' };
  if (!garantirSchemaClienteIndicacao_()) return respostaErro_('estrutura_origem_clientes_incompativel');
  var MAX = 500; if (lista.length > MAX) lista = lista.slice(0, MAX);
  var rows = getRowsData_(SHEETS.CLIENTES);
  var idx = {}, maxId = maiorClienteId_(rows);
  for (var i = 0; i < rows.length; i++) {
    if (clienteAtivo_(rows[i])) idx[telLimpo_(rows[i][CLI.TEL])] = { rowIndex: i + 2, obj: rows[i] };
  }
  var novos = 0, atualizados = 0, ignorados = 0;
  for (var j = 0; j < lista.length; j++) {
    var c = lista[j] || {};
    var nome = sanitizar_(String(c.nome || '').trim());
    var tel = telLimpo_(c.telefone || c.tel);
    if (!nome || tel.length < 8) { ignorados++; continue; }
    var nasc = String(c.nascimento || '').trim();
    var email = String(c.email || '').trim();
    var ex = idx[tel];
    if (ex) {
      if (ex.obj) {
        if (nasc && !ex.obj[CLI.NASC]) setCell_(SHEETS.CLIENTES, ex.rowIndex, CLI.NASC, sanitizar_(nasc));
        if (email && validarEmail_(email) && !ex.obj[CLI.EMAIL]) setCell_(SHEETS.CLIENTES, ex.rowIndex, CLI.EMAIL, email);
      }
      atualizados++;
    } else {
      maxId++;
      var id = 'CLI-' + String(maxId).padStart(3, '0');
      sheet_(SHEETS.CLIENTES).appendRow([
        id, tel, nome, sanitizar_(formatarNomeAbrev_(nome)), '', 0, validarIntervalo_(null), sanitizar_(nasc), '',
        (email && validarEmail_(email)) ? email : '', '', '', '', 0, '',
        'importacao', '', nowISO_(), gerarCodigoIndicacaoUnico_(), '',
      ]);
      idx[tel] = { rowIndex: -1, obj: null }; // evita duplicar o mesmo telefone dentro do lote
      novos++;
    }
  }
  registrarMetrica_('clientes_importados', novos, { atualizados: atualizados, ignorados: ignorados });
  return { success:true, novos: novos, atualizados: atualizados, ignorados: ignorados, total: lista.length };
}

// v5 — Estorno do sinal pelo painel (admin). Chama o refund do Mercado Pago no
// pagamento salvo (pay_<agId>), marca SinalStatus='estornado' e avisa o cliente.
function estornarSinal_(b) {
  var agId = b.agendamentoId;
  if (!agId) return { success:false, error:'dados_invalidos' };
  var r = findRow_(SHEETS.AGENDAMENTOS, AG.ID, agId);
  if (!r) return { success:false, error:'Agendamento não encontrado' };
  if (String(r.obj[AG.SINAL]) !== 'pago') return { success:false, error:'Este agendamento não tem sinal pago' };
  var payId = props_().getProperty('pay_' + agId);
  if (!payId) return { success:false, error:'Pagamento do sinal não encontrado (sem ID do Mercado Pago)' };
  var token = getSecret_(PROP.MP_ACCESS_TOKEN);
  if (!token) return { success:false, error:'mp_nao_configurado' };
  try {
    var resp = UrlFetchApp.fetch('https://api.mercadopago.com/v1/payments/' + payId + '/refunds', {
      method:'post', contentType:'application/json',
      headers:{ Authorization:'Bearer '+token, 'X-Idempotency-Key':'refund_'+agId },
      payload: '{}', muteHttpExceptions:true,
    });
    var code = resp.getResponseCode();
    var data = {}; try { data = JSON.parse(resp.getContentText()); } catch(e){}
    if (code >= 200 && code < 300 && (data.status === 'approved' || (!data.status && data.id))) {
      var valor = Number(data.amount);
      if (valor > 0) {
        var diaEstorno = diaFinanceiro_(data.date_created, tz_()) || hojeISO_();
        sheet_(SHEETS.FINANCEIRO).appendRow([diaEstorno, 'saida', 'estorno_sinal', 'Estorno de sinal', valor, 'Aquino', agId, 'pix', 'pago']);
      }
      setCell_(SHEETS.AGENDAMENTOS, r.rowIndex, AG_SINAL, 'estornado');
      registrarMetrica_('sinal_estornado', valor > 0 ? valor : 0, { agendamentoId:agId });
      var tel = telLimpo_(r.obj[AG.TEL]);
      if (tel) enviarWhatsApp_(tel, '💸 O sinal do seu agendamento de ' + r.obj[AG.SERV] + ' foi estornado. O valor volta pela mesma forma de pagamento em alguns dias úteis. Qualquer dúvida, fale com a gente.', 'atendimento');
      return { success:true, refundId: data.id || '', status: data.status || 'ok' };
    }
    logErro_('estornarSinal', 'MP refund falhou: ' + code + ' ' + resp.getContentText());
    return { success:false, error:'O Mercado Pago recusou o estorno (' + code + ').' };
  } catch (e) { logErro_('estornarSinal', e); return { success:false, error:'falha_mp' }; }
}

// ═══ ERP (v6) — CAIXA · COMANDA · CUPONS ════════════════════════════════════
function parseJSON_(s, fb) { try { var v = JSON.parse(s); return v == null ? fb : v; } catch (e) { return fb; } }
function nowCompact_() { return Utilities.formatDate(new Date(), tz_(), 'yyyyMMddHHmmss') + Math.floor(Math.random()*900+100); }
function ehVerdadeiro_(v) { return v===true || v===1 || v==='1' || v==='true' || v==='TRUE' || v==='sim'; }

// CAIXA ──────────────────────────────────────────────────────────────────────
function caixaAberto_() {
  var rows = getRowsData_(SHEETS.CAIXA);
  for (var i = rows.length-1; i >= 0; i--) { if (rows[i][CX.STATUS] === 'aberto') return { rowIndex:i+2, obj:rows[i] }; }
  return null;
}
function actionCaixaStatus_() {
  var c = caixaAberto_();
  if (!c) return { success:true, aberto:false };
  var comandas = getRowsData_(SHEETS.COMANDAS).filter(function(r){ return String(r[CM.CAIXA]) === String(c.obj[CX.ID]); });
  var vendas = comandas.filter(function(r){ return r[CM.STATUS]==='fechada'; }).reduce(function(s,r){ return s + (Number(r[CM.TOTAL])||0); }, 0);
  var sangrias = parseJSON_(c.obj[CX.SANGRIAS], []);
  var totalSangria = sangrias.reduce(function(s,x){ return s + (Number(x.valor)||0); }, 0);
  return { success:true, aberto:true, caixa:{
    id:c.obj[CX.ID], abertoEm:String(c.obj[CX.ABERTO]), valorAbertura:Number(c.obj[CX.V_ABRE])||0,
    vendas:vendas, sangrias:sangrias, totalSangria:totalSangria,
    saldoEsperado:(Number(c.obj[CX.V_ABRE])||0) + vendas - totalSangria,
  }, comandas: comandas.map(mapComanda_) };
}
function actionCaixaAbrir_(b) {
  if (caixaAberto_()) return { success:false, error:'Já existe um caixa aberto' };
  var id = 'CX-' + nowCompact_();
  sheet_(SHEETS.CAIXA).appendRow([id, nowISO_(), '', Number(b.valorAbertura)||0, '', 0, '[]', 'aberto', sanitizar_(String(b.operador||'admin'))]);
  return { success:true, id:id };
}
function actionCaixaSangria_(b) {
  var c = caixaAberto_(); if (!c) return { success:false, error:'Nenhum caixa aberto' };
  var valor = Number(b.valor)||0; if (valor <= 0) return { success:false, error:'Valor inválido' };
  var sangrias = parseJSON_(c.obj[CX.SANGRIAS], []);
  sangrias.push({ valor:valor, motivo:sanitizar_(String(b.motivo||'')).slice(0,120), ts:nowISO_() });
  setCell_(SHEETS.CAIXA, c.rowIndex, CX.SANGRIAS, JSON.stringify(sangrias));
  return { success:true };
}
function actionCaixaFechar_(b) {
  var c = caixaAberto_(); if (!c) return { success:false, error:'Nenhum caixa aberto' };
  var st = actionCaixaStatus_();
  setCell_(SHEETS.CAIXA, c.rowIndex, CX.FECHADO, nowISO_());
  setCell_(SHEETS.CAIXA, c.rowIndex, CX.V_FECHA, Number(b.valorFechamento)||0);
  setCell_(SHEETS.CAIXA, c.rowIndex, CX.TOTAL, st.caixa.vendas);
  setCell_(SHEETS.CAIXA, c.rowIndex, CX.STATUS, 'fechado');
  return { success:true, vendas:st.caixa.vendas, saldoEsperado:st.caixa.saldoEsperado, diferenca:(Number(b.valorFechamento)||0) - st.caixa.saldoEsperado };
}

// COMANDA ─────────────────────────────────────────────────────────────────────
function mapComanda_(r) {
  return { id:r[CM.ID], clienteId:r[CM.CLI_ID]||'', nome:r[CM.NOME], itens:parseJSON_(r[CM.ITENS], []), desconto:Number(r[CM.DESCONTO])||0, total:Number(r[CM.TOTAL])||0, formaPagamento:r[CM.PAGAMENTO]||'', status:r[CM.STATUS], cupomSorteio:r[CM.CUPOM_SORTEIO]||'' };
}
function comandaTotal_(itens, desconto) {
  var bruto = (itens||[]).reduce(function(s,it){ return s + (Number(it.preco)||0) * (Number(it.qtd)||1); }, 0);
  return Math.max(0, bruto - (Number(desconto)||0));
}
function actionComandaCriar_(b) {
  var c = caixaAberto_(); if (!c) return { success:false, error:'Abra o caixa antes de criar comandas' };
  var id = 'CM-' + nowCompact_();
  var clienteId = String(b.clienteId||'');
  if (clienteId && !findRow_(SHEETS.CLIENTES, CLI.ID, clienteId)) return respostaErro_('cadastro_indisponivel');
  var nome = sanitizar_(String(b.nome||'Cliente').trim()).slice(0,60) || 'Cliente';
  var tel = telLimpo_(b.telefone || b.tel);
  if (!clienteId && tel) { var rc = findClienteByTel_(tel); if (rc) { clienteId = rc.obj[CLI.ID]; if (rc.obj[CLI.NOME]) nome = rc.obj[CLI.NOME]; } }
  sheet_(SHEETS.COMANDAS).appendRow([id, c.obj[CX.ID], clienteId, nome, '[]', 0, 0, '', 'aberta', nowISO_(), '']);
  return { success:true, id:id, clienteId:clienteId, nome:nome };
}
function actionComandaAtualizar_(b) {
  return comLockOperacao_(function() { return actionComandaAtualizarComLock_(b); });
}
function actionComandaAtualizarComLock_(b) {
  var r = findRow_(SHEETS.COMANDAS, CM.ID, b.id); if (!r) return { success:false, error:'Comanda não encontrada' };
  if (r.obj[CM.STATUS] !== 'aberta') return { success:false, error:'Comanda já fechada' };
  var itens = Array.isArray(b.itens) ? b.itens.map(function(it){ var o = { nome:sanitizar_(String(it.nome||'')).slice(0,80), preco:Number(it.preco)||0, qtd:Math.max(1, parseInt(it.qtd,10)||1) }; if (it.produtoId != null) o.produtoId = it.produtoId; return o; }) : parseJSON_(r.obj[CM.ITENS], []);
  var desconto = Number(b.desconto)||0;
  var total = comandaTotal_(itens, desconto);
  setCell_(SHEETS.COMANDAS, r.rowIndex, CM.ITENS, JSON.stringify(itens));
  setCell_(SHEETS.COMANDAS, r.rowIndex, CM.DESCONTO, desconto);
  setCell_(SHEETS.COMANDAS, r.rowIndex, CM.TOTAL, total);
  return { success:true, total:total };
}
function actionComandaFechar_(b) {
  return comLockOperacao_(function() { return actionComandaFecharComLock_(b); });
}
function actionComandaFecharComLock_(b) {
  var r = findRow_(SHEETS.COMANDAS, CM.ID, b.id); if (!r) return { success:false, error:'Comanda não encontrada' };
  if (r.obj[CM.STATUS] !== 'aberta') return { success:false, error:'Comanda já fechada' };
  var itens = parseJSON_(r.obj[CM.ITENS], []);
  if (!itens.length) return { success:false, error:'Comanda sem itens' };
  var total = Number(r.obj[CM.TOTAL]) || comandaTotal_(itens, r.obj[CM.DESCONTO]);
  var pgto = b.fiado ? 'fiado' : (b.formaPagamento && typeof b.formaPagamento === 'object')
    ? JSON.stringify(b.formaPagamento) : String(b.formaPagamento||'dinheiro');
  var codigo = String(b.cupom || '').trim().toUpperCase();
  var marco = ehCupomMarco_(codigo);
  var cupom = codigo && findRow_(SHEETS.CUPONS, CP.CODIGO, codigo);
  var sorteio = cupom ? !!cupom.obj[CP.PARTICIPACAO] : ehCodigoSorteio_(codigo);
  if (marco || sorteio) {
    var validacao = validarCupom_(cupom, codigo, r, comandaTotal_(itens, 0));
    if (!validacao.success) return Object.assign(validacao, { reaplicarCupom:true });
    total = Math.round(comandaTotal_(itens, validacao.desconto) * 100) / 100;
    var descontoConfirmado = Number(sorteio ? b.descontoSorteio : b.descontoMarco);
    var totalConfirmado = Number(sorteio ? b.totalSorteio : b.totalMarco);
    if (!(validacao.desconto > 0) || descontoConfirmado !== validacao.desconto || totalConfirmado !== total)
      return { success:false, reaplicarCupom:true, error:'Reaplique o cupom e confira os pagamentos antes de fechar a comanda' };
    var sh = sheet_(SHEETS.COMANDAS);
    var coluna = sorteio ? CM.CUPOM_SORTEIO : CM.CUPOM_MARCO;
    if (sorteio) garantirColuna_(sh, CM.CUPOM_MARCO, HEADERS.COMANDAS[CM.CUPOM_MARCO]);
    garantirColuna_(sh, coluna, HEADERS.COMANDAS[coluna]);
    var fechamento = [validacao.desconto, total, pgto, 'fechada', r.obj[CM.ABERTA], nowISO_(),
      marco ? codigo : (r.obj[CM.CUPOM_MARCO] || '')];
    if (sorteio) fechamento.push(codigo);
    sh.getRange(r.rowIndex, CM.DESCONTO + 1, 1, fechamento.length).setValues([fechamento]);
  } else {
    setCell_(SHEETS.COMANDAS, r.rowIndex, CM.PAGAMENTO, pgto);
    setCell_(SHEETS.COMANDAS, r.rowIndex, CM.STATUS, 'fechada');
    setCell_(SHEETS.COMANDAS, r.rowIndex, CM.FECHADA, nowISO_());
  }
  if (total > 0) {
    // FIADO: registra o total como conta A RECEBER (categoria/Status 'fiado'/'aberto') em vez de
    // entrada recebida; quita depois em fiadoQuitar. Sem fiado = entrada normal.
    if (b.fiado) sheet_(SHEETS.FINANCEIRO).appendRow([ hojeISO_(), 'entrada', 'fiado', sanitizar_('Fiado — ' + r.obj[CM.NOME]), total, 'Aquino', r.obj[CM.ID], 'fiado', 'aberto' ]);
    else registrarFinanceiro_(hojeISO_(), total, 'Comanda ' + r.obj[CM.ID], r.obj[CM.NOME], r.obj[CM.ID]);
  }
  // GORJETA (opcional): lançada à parte, não entra no total da comanda nem nos pontos.
  var gorjeta = Number(b.gorjeta) || 0;
  if (gorjeta > 0) { sheet_(SHEETS.FINANCEIRO).appendRow([ hojeISO_(), 'entrada', 'gorjeta', sanitizar_('Gorjeta — ' + r.obj[CM.NOME]), gorjeta, 'Aquino', r.obj[CM.ID], 'recebido', 'pago' ]); registrarMetrica_('gorjeta', gorjeta, { comandaId:r.obj[CM.ID] }); }
  // ESTOQUE: dá baixa nos itens que são produtos (têm produtoId) no config.produtos.
  try {
    var cfgE = getConfig_(); var mudouEstoque = false;
    itens.forEach(function(it){ if (it && it.produtoId != null) { var p = (cfgE.produtos || []).filter(function(x){ return String(x.id) === String(it.produtoId); })[0]; if (p) { p.estoque = Math.max(0, (Number(p.estoque) || 0) - (Number(it.qtd) || 1)); mudouEstoque = true; } } });
    if (mudouEstoque) saveConfig_(cfgE);
  } catch (e) { logErro_('estoque_baixa', e); }
  var pontosGanhos = 0;
  if (r.obj[CM.CLI_ID] && total > 0 && !b.fiado) { pontosGanhos = Math.floor(total); addPontos_(r.obj[CM.CLI_ID], pontosGanhos, 'Comanda ' + r.obj[CM.ID]); } // 1 ponto por R$1 (no fiado, credita ao quitar)
  if (codigo && !marco && !sorteio) incrementarUsoCupom_(codigo); // A2
  registrarMetrica_('comanda_fechada', total, { comandaId:r.obj[CM.ID], itens:itens.length, fiado:!!b.fiado, gorjeta:gorjeta });
  var result = { success:true, total:total, pontosGanhos:pontosGanhos, fiado:!!b.fiado, gorjeta:gorjeta };
  if (marco) {
    SpreadsheetApp.flush();
    result.clienteId = r.obj[CM.CLI_ID];
    result.marcosFidelidade = progressoMarcos_(result.clienteId, dadosMarcos_(getAgendamentos_()));
  }
  return result;
}
// FIADO (v16): lista as contas em aberto e quita (vira entrada recebida).
function actionFiadoListar_() {
  var rows = getRowsData_(SHEETS.FINANCEIRO); var out = [];
  for (var i = 0; i < rows.length; i++) { var r = rows[i]; if (String(r[2]) === 'fiado' && String(r[8]) === 'aberto') out.push({ data:r[0], descricao:r[3], valor:Number(r[4]) || 0, comandaId:r[6] }); }
  return { success:true, fiados:out, total: out.reduce(function(s, x){ return s + x.valor; }, 0) };
}
function actionFiadoQuitar_(b) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { success:false, error:'ocupado' };
  try {
    var result = quitarFiado_(b);
    SpreadsheetApp.flush();
    return result;
  } finally { lock.releaseLock(); }
}
function quitarFiado_(b) {
  var sh = ss_().getSheetByName(SHEETS.FINANCEIRO); if (!sh) return { success:false, error:'sem_financeiro' };
  var vals = sh.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) {
    if (String(vals[i][6]) === String(b.comandaId) && String(vals[i][2]) === 'fiado' && String(vals[i][8]) === 'aberto') {
      var row = vals[i].slice(0, HEADERS.FINANCEIRO.length);
      row[0] = hojeISO_();
      row[2] = 'quitacao_fiado';
      row[7] = sanitizar_(String(b.formaPagamento || 'dinheiro'));
      row[8] = 'pago';
      sh.getRange(i + 1, 1, 1, row.length).setValues([row]);
      registrarMetrica_('fiado_quitado', Number(vals[i][4]) || 0, { comandaId:b.comandaId }); return { success:true };
    }
  }
  return { success:false, error:'fiado_nao_encontrado' };
}
// A2: incrementa UsoCount do cupom ao fechar a comanda (antes nunca era escrito → usoMax inócuo).
function incrementarUsoCupom_(cod) {
  cod = String(cod || '').trim().toUpperCase(); if (!cod) return;
  var r = findRow_(SHEETS.CUPONS, CP.CODIGO, cod); if (!r) return;
  setCell_(SHEETS.CUPONS, r.rowIndex, CP.USO_COUNT, (Number(r.obj[CP.USO_COUNT]) || 0) + 1);
}
function actionComandaListar_() {
  var c = caixaAberto_();
  var rows = getRowsData_(SHEETS.COMANDAS);
  rows = c ? rows.filter(function(r){ return String(r[CM.CAIXA]) === String(c.obj[CX.ID]); }) : rows.slice(-20);
  return { success:true, comandas: rows.map(mapComanda_) };
}

// CUPONS ──────────────────────────────────────────────────────────────────────
function actionCupomListar_() {
  var cupons = cuponsComResgates_(getRowsData_(SHEETS.COMANDAS));
  return { success:true, cupons: Object.keys(cupons).map(function(codigo){ var r = cupons[codigo]; return {
    codigo:r[CP.CODIGO], tipo:r[CP.TIPO], valor:Number(r[CP.VALOR])||0, validade:diaFinanceiro_(r[CP.VALIDADE], tz_()),
    usoMax:Number(r[CP.USO_MAX])||0, usoCount:Number(r[CP.USO_COUNT])||0, ativo:ehVerdadeiro_(r[CP.ATIVO]), sorteio:!!r[CP.PARTICIPACAO] };
  }) };
}
function actionCupomSalvar_(b) {
  return comLockOperacao_(function() { return actionCupomSalvarComLock_(b); });
}
function actionCupomSalvarComLock_(b) {
  var cod = String(b.codigo||'').trim().toUpperCase(); if (!cod) return { success:false, error:'Código vazio' };
  var r = findRow_(SHEETS.CUPONS, CP.CODIGO, cod);
  if (r ? r.obj[CP.PARTICIPACAO] : ehCodigoSorteio_(cod))
    return { success:false, error:'Este código é reservado para cupons emitidos pelo sorteio' };
  var tipo = (b.tipo === 'fixo') ? 'fixo' : 'percent';
  var valor = Number(b.valor)||0;
  var validade = String(b.validade||'').slice(0,10);
  var usoMax = parseInt(b.usoMax,10)||0;
  var ativo = (b.ativo === false) ? '0' : '1';
  if (r) {
    setCell_(SHEETS.CUPONS, r.rowIndex, CP.TIPO, tipo); setCell_(SHEETS.CUPONS, r.rowIndex, CP.VALOR, valor);
    setCell_(SHEETS.CUPONS, r.rowIndex, CP.VALIDADE, validade); setCell_(SHEETS.CUPONS, r.rowIndex, CP.USO_MAX, usoMax);
    setCell_(SHEETS.CUPONS, r.rowIndex, CP.ATIVO, ativo);
  } else {
    sheet_(SHEETS.CUPONS).appendRow([cod, tipo, valor, validade, usoMax, 0, ativo, nowISO_()]);
  }
  return { success:true, codigo:cod };
}
function actionCupomValidar_(b) {
  var cod = String(b.codigo||'').trim().toUpperCase();
  var r = findRow_(SHEETS.CUPONS, CP.CODIGO, cod);
  var comanda = r && (r.obj[CP.PARTICIPACAO] || ehCupomMarco_(cod)) && b.comandaId
    ? findRow_(SHEETS.COMANDAS, CM.ID, b.comandaId) : null;
  return validarCupom_(r, cod, comanda, Number(b.total)||0);
}

function validarCupom_(r, cod, comanda, total) {
  if (!r) return { success:false, error:'Cupom não encontrado' };
  var o = r.obj, marco = ehCupomMarco_(cod), sorteio = !!o[CP.PARTICIPACAO], premio = '';
  if (marco || sorteio) {
    if (!comanda || comanda.obj[CM.STATUS] !== 'aberta' || !comanda.obj[CM.CLI_ID])
      return { success:false, error:'Vincule uma comanda aberta ao cliente para usar este cupom' };
  }
  if (sorteio) {
    var participacao = findRow_(SHEETS.FEEDBACKS, FB.AG_ID, o[CP.PARTICIPACAO]);
    var resultado = participacao && parseJSON_(participacao.obj[FB.RESULTADO_SORTEIO], null);
    if (!resultado || !resultado.cupom) return { success:false, error:'Participação do sorteio indisponível' };
    if (String(participacao.obj[FB.CLI_ID]) !== String(comanda.obj[CM.CLI_ID]))
      return { success:false, error:'Este cupom pertence a outro cliente' };
    if (Number(o[CP.USO_COUNT]) > 0 || getRowsData_(SHEETS.COMANDAS).some(function(c) {
      return c[CM.STATUS] === 'fechada' && c[CM.CUPOM_SORTEIO] === cod;
    })) return { success:false, error:'Cupom já usado' };
    premio = resultado.nome;
    total = Math.round(total * 100) / 100;
  }
  if (marco) {
    var dados = dadosMarcos_(getAgendamentos_());
    var recompensa = progressoMarcos_(comanda.obj[CM.CLI_ID], dados).recompensas.find(function(m){ return m.codigo === cod; });
    if (!recompensa || recompensa.status !== 'disponivel')
      return { success:false, error:'Recompensa indisponível para o cliente desta comanda' };
    o = dados.cupons[cod];
  }
  if (!ehVerdadeiro_(o[CP.ATIVO])) return { success:false, error:'Cupom inativo' };
  var validade = o[CP.VALIDADE] ? diaFinanceiro_(o[CP.VALIDADE], tz_()) : '';
  if (sorteio && !validade) return { success:false, error:'Cupom sem validade cadastrada' };
  if (validade && validade < hojeISO_()) return { success:false, error:'Cupom vencido' };
  var usoMax = Number(o[CP.USO_MAX])||0, usoCount = Number(o[CP.USO_COUNT])||0;
  if (usoMax > 0 && usoCount >= usoMax) return { success:false, error:'Cupom esgotado' };
  var desconto = (o[CP.TIPO] === 'percent') ? Math.round(total * (Number(o[CP.VALOR])||0)) / 100 : (Number(o[CP.VALOR])||0);
  desconto = Math.min(desconto, total);
  if (sorteio && (!Number.isFinite(desconto) || desconto <= 0))
    return { success:false, error:'Inclua itens com valor suficiente para aplicar o cupom' };
  return { success:true, codigo:cod, marco:marco, sorteio:sorteio, premio:premio, tipo:o[CP.TIPO], valor:Number(o[CP.VALOR])||0, desconto:desconto };
}

// PONTOS (v7) — saldo na coluna CLI.PONTOS + histórico append-only no sheet Pontos
function addPontos_(clienteId, delta, motivo) {
  if (!clienteId || !delta) return;
  var r = findRow_(SHEETS.CLIENTES, CLI.ID, clienteId); if (!r) return;
  var saldo = (Number(r.obj[CLI.PONTOS])||0) + Number(delta); if (saldo < 0) saldo = 0;
  setCell_(SHEETS.CLIENTES, r.rowIndex, CLI.PONTOS, saldo);
  sheet_(SHEETS.PONTOS).appendRow([nowISO_(), clienteId, Number(delta), saldo, sanitizar_(String(motivo||'')).slice(0,80)]);
  return saldo;
}
function getPontos_(clienteId) { var r = findRow_(SHEETS.CLIENTES, CLI.ID, clienteId); return r ? (Number(r.obj[CLI.PONTOS])||0) : 0; }
function actionPontosResgatar_(b) {
  var clienteId = b.clienteId;
  var pts = Math.abs(parseInt(b.pontos,10)||0);
  if (!clienteId || pts <= 0) return { success:false, error:'dados_invalidos' };
  var saldo = getPontos_(clienteId);
  if (saldo < pts) return { success:false, error:'Saldo insuficiente (' + saldo + ' pts)' };
  return { success:true, saldo: addPontos_(clienteId, -pts, b.motivo || 'Resgate') };
}

// COMISSÃO (v7) — atendimentos REALIZADOS do mês por barbeiro × operacao.comissaoPct
function actionComissao_(b) {
  var cfg = getConfig_();
  var pctGlobal = Number(cfg.operacao.comissaoPct) || 0;
  var pctPorNome = {};
  (cfg.barbeiros||[]).forEach(function(bb){ if (bb && bb.nome != null) pctPorNome[String(bb.nome).trim()] = (bb.comissao != null && bb.comissao !== '') ? Number(bb.comissao) : null; });
  var mes = String(b.mes || hojeISO_().slice(0,7));
  var ags = getAgendamentos_().filter(function(a){ return a[AG.STATUS]===STATUS.REALIZADO && String(a[AG.DATA]).slice(0,7)===mes; });
  var porBarb = {};
  ags.forEach(function(a){
    var nome = String(a[AG.BARBEIRO]||'').trim() || '(sem barbeiro)';
    if (!porBarb[nome]) porBarb[nome] = { barbeiro:nome, atendimentos:0, faturado:0 };
    porBarb[nome].atendimentos++;
    porBarb[nome].faturado += Number(a[AG.PRECO])||0;
  });
  var lista = Object.keys(porBarb).map(function(k){ var x = porBarb[k]; var pct = (pctPorNome[k] != null) ? pctPorNome[k] : pctGlobal; x.pct = pct; x.comissao = Math.round(x.faturado * pct) / 100; return x; });
  return { success:true, mes:mes, pct:pctGlobal, barbeiros:lista,
    totalFaturado: lista.reduce(function(s,x){ return s + x.faturado; }, 0),
    totalComissao: lista.reduce(function(s,x){ return s + x.comissao; }, 0) };
}

// BLOQUEIOS (v8) — folgas/feriados/reuniões por período (dia inteiro quando sem hora)
function bloqueiosDoDia_(data) {
  var out = [];
  try {
    var sh = ss_().getSheetByName(SHEETS.BLOQUEIOS); // NÃO cria a aba aqui (evita estourar o limite de células e derrubar os horários)
    if (!sh) return out;
    var rows = sh.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      var di = celulaAgenda_(r[BL.DATA_INI], 'yyyy-MM-dd'); var df = celulaAgenda_(r[BL.DATA_FIM], 'yyyy-MM-dd') || di;
      if (!di || data < di || data > df) continue;
      var hi = celulaAgenda_(r[BL.HORA_INI], 'HH:mm'), hf = celulaAgenda_(r[BL.HORA_FIM], 'HH:mm');
      if (hi && hf) out.push({ ini: toMin_(hi), fim: toMin_(hf) });
      else out.push({ ini: 0, fim: 1440 }); // dia inteiro
    }
  } catch (e) { logErro_('bloqueiosDoDia', e); return null; }
  return out;
}
function actionBloqueioListar_() {
  return { success:true, bloqueios: getRowsData_(SHEETS.BLOQUEIOS).map(function(r){ return {
    id:r[BL.ID], dataIni:String(r[BL.DATA_INI]||''), dataFim:String(r[BL.DATA_FIM]||''),
    horaIni:String(r[BL.HORA_INI]||''), horaFim:String(r[BL.HORA_FIM]||''), tipo:r[BL.TIPO]||'folga', motivo:r[BL.MOTIVO]||'' };
  }) };
}
function actionBloqueioCriar_(b) {
  var di = String(b.dataIni||'').slice(0,10); if (!di) return { success:false, error:'Informe a data inicial' };
  var df = String(b.dataFim||'').slice(0,10) || di;
  if (df < di) { var tmp = di; di = df; df = tmp; }
  var id = 'BLK-' + nowCompact_();
  sheet_(SHEETS.BLOQUEIOS).appendRow([id, di, df, String(b.horaIni||'').slice(0,5), String(b.horaFim||'').slice(0,5), sanitizar_(String(b.tipo||'folga')).slice(0,20), sanitizar_(String(b.motivo||'')).slice(0,120), nowISO_()]);
  return { success:true, id:id };
}
function actionBloqueioRemover_(b) {
  var r = findRow_(SHEETS.BLOQUEIOS, BL.ID, b.id); if (!r) return { success:false, error:'Bloqueio não encontrado' };
  sheet_(SHEETS.BLOQUEIOS).deleteRow(r.rowIndex);
  return { success:true };
}

// ─── AÇÕES ADMIN ────────────────────────────────────────────────────────────
function actionDashboard_(perfil) {
  perfil = perfil || 'admin';
  var ags = getAgendamentos_();
  var temRecursos = temColunaRecursos_();
  var hoje = hojeISO_();
  var doDia = ags.filter(function(a){ return a[AG.DATA] === hoje; });
  var faturadoHoje = doDia.filter(function(a){ return a[AG.STATUS]===STATUS.REALIZADO; })
                          .reduce(function(s,a){ return s + (Number(a[AG.PRECO])||0); }, 0);
  // F.4: índice por cliente → gasto acumulado, próximo agendamento e histórico (visíveis no admin)
  var porCliente_ = {};
  ags.forEach(function(a){ var cid = a[AG.CLI_ID]; if (cid==null||cid==='') return; (porCliente_[cid] = porCliente_[cid] || []).push(a); });
  var gastoDe_ = function(cid){ return (porCliente_[cid]||[]).filter(function(a){ return a[AG.STATUS]===STATUS.REALIZADO; }).reduce(function(s,a){ return s + (Number(a[AG.PRECO])||0); }, 0); };
  var proximoDe_ = function(cid){
    var fut = (porCliente_[cid]||[]).filter(function(a){ return a[AG.DATA] >= hoje && (a[AG.STATUS]===STATUS.CONFIRMADO || a[AG.STATUS]===STATUS.PRESENCA || a[AG.STATUS]===STATUS.AGUARDANDO); })
      .sort(function(a,b){ return (a[AG.DATA]+a[AG.HORA]) < (b[AG.DATA]+b[AG.HORA]) ? -1 : 1; });
    return fut.length ? { data:fut[0][AG.DATA], horario:fut[0][AG.HORA], servico:fut[0][AG.SERV] } : null;
  };
  var historicoDe_ = function(cid){
    return (porCliente_[cid]||[]).filter(function(a){ return a[AG.STATUS]===STATUS.REALIZADO || a[AG.STATUS]===STATUS.FALTOU; })
      .sort(function(a,b){ return (a[AG.DATA]+a[AG.HORA]) < (b[AG.DATA]+b[AG.HORA]) ? 1 : -1; })
      .slice(0,20)
      .map(function(a){ return { data:a[AG.DATA], horario:a[AG.HORA], servico:a[AG.SERV], preco:Number(a[AG.PRECO])||0, status:a[AG.STATUS] }; });
  };
  var fidCfg = getConfig_().fidelidade || fidelidadeDefault_();
  var dadosMarcos = dadosMarcos_(ags);
  var clientes = getClientes_().map(function(c){
    var cls = classificarCliente_(c[CLI.ID]);
    return { clienteID:c[CLI.ID], nome:c[CLI.NOME], telefone:c[CLI.TEL], totalVisitas:Number(c[CLI.TOTAL])||0,
             ultimoAgendamento:c[CLI.ULTIMO_AG], ultimoLembrete:c[CLI.ULTIMO_LEM], intervaloDias:Number(c[CLI.INTERVALO])||15, diasDesde:diasDesde_(c[CLI.ULTIMO_AG]),
             score:cls.score, nivel:cls.nivel, nivelEmoji:cls.nivelEmoji, status:cls.statusLabel, statusCor:cls.statusCor, risco:shouldFlagRisk_(c[CLI.ID]), cancelamentos:contarCancelamentos_(c[CLI.ID]),
             gasto:gastoDe_(c[CLI.ID]), proximo:proximoDe_(c[CLI.ID]), historico:historicoDe_(c[CLI.ID]), bloqueado:ehBloqueado_(c), pontos:Number(c[CLI.PONTOS])||0,
             marcosFidelidade: progressoMarcos_(c[CLI.ID], dadosMarcos),
             fidelidade: nivelFidelidade_(porCliente_[c[CLI.ID]]||[], fidCfg),
             origem:perfil === 'admin' ? origemClienteEfetiva_(c) : '',
             origemEm:perfil === 'admin' ? (c[CLI.INDICADOR_ID] ? (c[CLI.INDICACAO_EM] || c[CLI.ORIGEM_EM] || '') : (c[CLI.ORIGEM_EM] || '')) : '',
             temIndicacao:perfil === 'admin' && !!c[CLI.INDICADOR_ID],
             codigoIndicacao:perfil === 'admin' ? String(c[CLI.CODIGO_INDICACAO] || '') : '' };
  }).sort(function(a,b){ return a.score - b.score; }); // piores primeiro (ação imediata)
  return {
    success:true, autenticado:true,
    perfil: perfil, // RBAC: 'admin' | 'recepcao' | 'barbeiro' — front adapta a UI
    permissoes: { editarConfig: perfil==='admin', verMetricas: perfil!=='barbeiro', editarServicos: perfil==='admin' },
    clientes: clientes, // front (MUDANÇA 1): if (d.clientes) setAdminAuth(true)
    kpis: { agendamentosHoje:doDia.length, confirmados:doDia.filter(function(a){return a[AG.STATUS]===STATUS.CONFIRMADO;}).length, faturadoHoje:faturadoHoje, totalClientes:clientes.length },
    agenda: doDia.map(function(a){ return { id:a[AG.ID], clienteId:a[AG.CLI_ID]||null, horario:a[AG.HORA], nome:a[AG.NOME], servico:a[AG.SERV], status:a[AG.STATUS], duracao:Number(a[AG.DUR])||45, intervalo:Number(a[AG.INTERVALO])||0, preco:Number(a[AG.PRECO])||0, sinalStatus:a[AG.SINAL]||'', obs:a[AG.OBS]||'',
      recursos:temRecursos ? alocacaoDaLinha_(a).recursos.map(function(r){ return r.nome; }) : [] }; }),
  };
}

function actionMorningBriefing_() {
  var hojeStr = hojeISO_();
  var hoje = new Date(hojeStr + 'T00:00:00');
  var eventos = [];
  var clientes = getClientes_();
  var ags = getAgendamentos_();

  // EVENTO 1 — faltas prováveis hoje (clientes em risco com agendamento hoje)
  ags.forEach(function(a){
    if (a[AG.DATA] === hojeStr && a[AG.STATUS] === STATUS.CONFIRMADO) {
      var cid = a[AG.CLI_ID];
      if (cid && shouldFlagRisk_(cid)) {
        var preco = Number(a[AG.PRECO]) || 0;
        eventos.push({ tipo:'faltaHoje', cliente:a[AG.ABREV] || a[AG.NOME], horario:a[AG.HORA], servico:a[AG.SERV], preco:preco,
          motivo:'Score ' + calcularScore_(cid) + ' · ' + contarCancelamentos_(cid) + ' cancel.',
          acao:'Ativar sinal de R$ ' + Math.round(preco * 0.3), rank:ipeRank_('faltaHoje') });
      }
    }
  });

  // EVENTO 2 — VIPs (20+ visitas) há mais de 30 dias sem visitar
  clientes.forEach(function(c){
    var dd = diasDesde_(c[CLI.ULTIMO_AG]);
    if ((Number(c[CLI.TOTAL])||0) >= 20 && dd !== null && dd > 30) {
      eventos.push({ tipo:'vipReativacao', cliente:c[CLI.ABREV] || c[CLI.NOME], motivo:'VIP 💎 há ' + dd + ' dias sem visitar',
        acao:'Contato direto + oferta especial', rank:ipeRank_('vipReativacao') });
    }
  });

  // EVENTO 3 — aniversariantes de hoje
  var dHoje = hoje.getDate(), mHoje = hoje.getMonth() + 1;
  clientes.forEach(function(c){
    var p = String(c[CLI.NASC] || '').split('/');
    if (p.length === 3 && parseInt(p[0],10) === dHoje && parseInt(p[1],10) === mHoje) {
      eventos.push({ tipo:'aniversariante', cliente:c[CLI.ABREV] || c[CLI.NOME], motivo:'Aniversário hoje 🎂',
        acao:'Enviar mensagem com cupom ANIV10', rank:ipeRank_('aniversariante') });
    }
  });

  // Ordena por IPE rank e pega top 3
  eventos.sort(function(a,b){ return b.rank - a.rank; });
  var top3 = eventos.slice(0, 3);

  // KPIs do dia
  var agHoje = 0, faturEsperado = 0, faturRealizado = 0, cancelHoje = 0;
  ags.forEach(function(a){
    if (a[AG.DATA] !== hojeStr) return;
    var preco = Number(a[AG.PRECO]) || 0;
    if (a[AG.STATUS] === STATUS.CONFIRMADO || a[AG.STATUS] === STATUS.PRESENCA) {
      agHoje++; faturEsperado += preco;
      var hm = String(a[AG.HORA] || '').split(':');
      var dataAg = new Date(hoje); dataAg.setHours(parseInt(hm[0],10)||0, parseInt(hm[1],10)||0);
      if (dataAg < new Date()) faturRealizado += preco;
    } else if (a[AG.STATUS] === STATUS.CANCELADO) { cancelHoje++; }
  });

  return {
    success:true, data:hojeStr, diaSemana:diaSemana_(hojeStr), dataExtenso:dataBR_(hojeStr),
    eventos:top3, totalEventos:eventos.length,
    kpis:{ agendamentosHoje:agHoje, cancelamentosHoje:cancelHoje, faturamentoEsperado:faturEsperado,
           faturamentoRealizado:faturRealizado, ocupacao: agHoje > 0 ? Math.round((agHoje/12)*100) : 0 },
  };
}

// ─── MÉTRICAS DE NEGÓCIO (SEÇÃO 41) — séries p/ gráficos + DRE ───────────────
// Alimenta o dashboard Recharts: faturamento/dia, agendamentos/dia, taxa de
// comparecimento, receita por serviço e DRE básico (ticket médio, no-show).
function actionMetricas_(b) {
  var dias = Math.min(90, Math.max(7, parseInt(b && b.dias, 10) || 30));
  if (b && b.visao === 'financeiro') return metricasFinanceiras_(dias);
  var ags = getAgendamentos_();
  var hoje = new Date(hojeISO_() + 'T00:00:00');

  // monta o eixo de datas (dias-1 .. hoje)
  var labels = [], mapa = {};
  for (var i = dias - 1; i >= 0; i--) {
    var d = new Date(hoje); d.setDate(d.getDate() - i);
    var iso = Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
    labels.push(iso);
    mapa[iso] = { data:iso, faturamento:0, agendamentos:0, comparecimentos:0, faltas:0, cancelamentos:0 };
  }

  var porServico = {}, totalRealizado = 0, totalReceita = 0, totalFaltas = 0, totalCancel = 0, totalAg = 0;
  ags.forEach(function(a){
    var dia = String(a[AG.DATA] || '').substring(0,10);
    var st = a[AG.STATUS], preco = Number(a[AG.PRECO]) || 0;
    if (mapa[dia]) {
      mapa[dia].agendamentos++;
      if (st === STATUS.REALIZADO || st === STATUS.PRESENCA) { mapa[dia].comparecimentos++; mapa[dia].faturamento += preco; }
      else if (st === STATUS.FALTOU)    mapa[dia].faltas++;
      else if (st === STATUS.CANCELADO) mapa[dia].cancelamentos++;
    }
    if (st === STATUS.REALIZADO || st === STATUS.PRESENCA) {
      totalRealizado++; totalReceita += preco;
      var sv = String(a[AG.SERV] || '—');
      porServico[sv] = porServico[sv] || { servico:sv, receita:0, qtd:0 };
      porServico[sv].receita += preco; porServico[sv].qtd++;
    } else if (st === STATUS.FALTOU)    totalFaltas++;
    else if (st === STATUS.CANCELADO)   totalCancel++;
    if (mapa[dia]) totalAg++;
  });

  var serie = labels.map(function(iso){ var m = mapa[iso]; m.dataBR = iso.substring(8,10) + '/' + iso.substring(5,7); return m; });
  var receitaServico = Object.keys(porServico).map(function(k){ return porServico[k]; })
                             .sort(function(x,y){ return y.receita - x.receita; });

  // DRE básico do período coberto pela planilha Financeiro
  var fin = getRowsData_(SHEETS.FINANCEIRO);
  var entradas = 0, saidas = 0;
  fin.forEach(function(r){ var v = Number(r[4]) || 0; if (String(r[1]).toLowerCase()==='saida') saidas += v; else entradas += v; });

  var taxaComparecimento = (totalRealizado + totalFaltas) > 0 ? Math.round(totalRealizado / (totalRealizado + totalFaltas) * 100) : 0;
  var taxaNoShow         = (totalRealizado + totalFaltas) > 0 ? Math.round(totalFaltas / (totalRealizado + totalFaltas) * 100) : 0;

  // eventos da aba Metricas (SEÇÃO 41) que não se derivam dos agendamentos
  var corteISO = labels[0] + 'T00:00:00.000Z';
  var reativacoes = 0, optOuts = 0, lembretes = 0;
  getRowsData_(SHEETS.METRICAS).forEach(function(m){
    if (String(m[0]) < corteISO) return;
    if (m[1] === 'reativacao_enviada') reativacoes += Number(m[2]) || 1;
    else if (m[1] === 'opt_out')        optOuts     += Number(m[2]) || 1;
    else if (m[1] === 'lembrete_enviado') lembretes  += Number(m[2]) || 1;
  });

  return {
    success:true, dias:dias,
    serie: serie,                       // [{dataBR,faturamento,agendamentos,comparecimentos,faltas,cancelamentos}]
    receitaServico: receitaServico,     // [{servico,receita,qtd}]
    eventos: { reativacoesEnviadas:reativacoes, optOuts:optOuts, lembretesEnviados:lembretes,
               taxaOptOut: lembretes>0 ? Math.round(optOuts/lembretes*100) : 0 },
    dre: {
      receita: Math.round(totalReceita*100)/100,
      entradasFinanceiro: Math.round(entradas*100)/100,
      saidasFinanceiro: Math.round(saidas*100)/100,
      resultado: Math.round((entradas - saidas)*100)/100,
      ticketMedio: totalRealizado ? Math.round(totalReceita/totalRealizado*100)/100 : 0,
      atendimentos: totalRealizado,
    },
    funil: { agendados:totalAg, comparecimentos:totalRealizado, faltas:totalFaltas, cancelamentos:totalCancel,
             taxaComparecimento:taxaComparecimento, taxaNoShow:taxaNoShow },
  };
}

function diaFinanceiro_(value, fuso) {
  if (value instanceof Date) return Utilities.formatDate(value, fuso, 'yyyy-MM-dd');
  var text = String(value || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  if (!/^\d{4}-\d{2}-\d{2}T/.test(text)) return '';
  var date = new Date(text);
  return isNaN(date.getTime()) ? '' : Utilities.formatDate(date, fuso, 'yyyy-MM-dd');
}

function metricasFinanceiras_(dias) {
  var fuso = tz_();
  var hoje = hojeISO_();
  var base = ss_();
  var fusoPlanilha = base.getSpreadsheetTimeZone();
  function ler(nome, opcional) {
    var aba = base.getSheetByName(nome);
    if (!aba && opcional) return [];
    if (!aba) throw new Error('Aba financeira ausente: ' + nome);
    return aba.getDataRange().getValues().slice(1);
  }
  var fin = ler(SHEETS.FINANCEIRO);
  var comandas = ler(SHEETS.COMANDAS);
  var agendas = ler(SHEETS.AGENDAMENTOS);
  var caixas = ler(SHEETS.CAIXA);
  var eventos = ler(SHEETS.METRICAS, true);
  var mapa = Object.create(null), datas = [];
  var fim = Date.parse(hoje + 'T00:00:00Z');
  for (var i = dias - 1; i >= 0; i--) {
    var data = new Date(fim - i * 86400000).toISOString().slice(0, 10);
    datas.push(data);
    mapa[data] = { recebido:0, saidas:0, agendaPrevista:0, fiadoAberto:0 };
  }
  var pendencias = 0;
  var idsComandas = new Set(comandas.map(function(r){ return String(r[CM.ID]); }));
  var idsFiados = new Set();
  var quitacoes = new Map(), estornosLegados = new Map(), estornos = new Map(), sinais = new Map();
  function centavos(valor) { return Number.isFinite(Number(valor)) ? Math.round(Number(valor) * 100) : 0; }
  function registrar(dia, campo, valor) {
    if (!valor) return;
    if (!dia) pendencias++;
    else if (mapa[dia]) mapa[dia][campo] += valor;
  }
  function entrada(dia, valor) {
    registrar(dia, valor < 0 ? 'saidas' : 'recebido', Math.abs(valor));
  }
  eventos.forEach(function(e){
    if (e[1] !== 'fiado_quitado' && e[1] !== 'sinal_estornado') return;
    var contexto = parseJSON_(e[3], {});
    var id = String(contexto.comandaId || contexto.agendamentoId || '');
    var dia = diaFinanceiro_(e[0], fuso);
    var destino = e[1] === 'fiado_quitado' ? quitacoes : estornosLegados;
    if (id && dia && (!destino.has(id) || dia < destino.get(id))) destino.set(id, dia);
  });
  fin.forEach(function(r){
    var id = String(r[6] || '');
    var tipo = String(r[1]).trim().toLowerCase();
    var categoria = String(r[2]).trim().toLowerCase();
    var status = String(r[8]).trim().toLowerCase();
    if (categoria === 'fiado' || categoria === 'quitacao_fiado') idsFiados.add(id);
    if (status === 'cancelado' || status === 'cancelada' || status === 'estornado') return;
    var dia = diaFinanceiro_(r[0], fusoPlanilha);
    var valor = centavos(r[4]);
    if (categoria === 'fiado' && status === 'aberto') {
      registrar(dia, 'fiadoAberto', Math.max(0, valor));
    } else if (categoria === 'fiado' && status === 'pago') {
      if (quitacoes.has(id)) entrada(quitacoes.get(id), valor);
      else pendencias++;
    } else if (categoria === 'sinal' || (categoria === 'servico' && status === 'pendente' && String(r[3]).includes(' (sinal) — '))) {
      if (sinais.has(id) && sinais.get(id).confirmado) return;
      var confirmado = categoria === 'sinal' && status === 'pago';
      sinais.set(id, { valor:valor, confirmado:confirmado });
      if (confirmado) entrada(dia, valor);
      else pendencias++;
    } else if (status === 'pago' || status === 'recebido') {
      if (categoria === 'estorno_sinal') {
        if (estornos.has(id)) return;
        estornos.set(id, Math.abs(valor));
      }
      if (tipo === 'saida' || tipo === 'saída' || tipo === 'estorno') registrar(dia, 'saidas', Math.abs(valor));
      else if (tipo === 'entrada' && !(categoria === 'servico' && idsComandas.has(id))) entrada(dia, valor);
    }
  });
  estornosLegados.forEach(function(dia, id){
    if (estornos.has(id)) return;
    var sinal = sinais.get(id);
    if (sinal) {
      estornos.set(id, Math.abs(sinal.valor));
      registrar(dia, 'saidas', Math.abs(sinal.valor));
    } else if (mapa[dia]) pendencias++;
  });
  comandas.forEach(function(r){
    if (r[CM.STATUS] !== 'fechada' || !r[CM.PAGAMENTO] || r[CM.PAGAMENTO] === 'fiado' || idsFiados.has(String(r[CM.ID]))) return;
    var total = Number(r[CM.TOTAL]) || comandaTotal_(parseJSON_(r[CM.ITENS], []), r[CM.DESCONTO]);
    entrada(diaFinanceiro_(r[CM.FECHADA], fuso), centavos(total));
  });
  caixas.forEach(function(r){
    var sangrias = parseJSON_(r[CX.SANGRIAS] || '[]', null);
    if (!Array.isArray(sangrias)) throw new Error('Sangrias inválidas');
    sangrias.forEach(function(s){
      registrar(diaFinanceiro_(s.ts, fuso), 'saidas', Math.abs(centavos(s.valor)));
    });
  });
  agendas.forEach(function(a){
    var id = String(a[AG.ID]);
    var sinal = sinais.get(id);
    if (a[AG.SINAL] === 'pago' && !sinal) pendencias++;
    if ([STATUS.CONFIRMADO, STATUS.PRESENCA, STATUS.AGUARDANDO].indexOf(a[AG.STATUS]) < 0) return;
    var credito = sinal && a[AG.SINAL] !== 'estornado' ? Math.max(0, sinal.valor - (estornos.get(id) || 0)) : 0;
    registrar(diaFinanceiro_(a[AG.DATA], fusoPlanilha), 'agendaPrevista', Math.max(0, centavos(a[AG.PRECO]) - credito));
  });
  var totais = { recebido:0, saidas:0, agendaPrevista:0, fiadoAberto:0 };
  var serie = datas.map(function(data){
    var dia = { data:data };
    Object.keys(totais).forEach(function(campo){
      totais[campo] += mapa[data][campo];
      dia[campo] = mapa[data][campo] / 100;
    });
    return dia;
  });
  totais.saldo = totais.recebido - totais.saidas;
  totais.previsto = totais.agendaPrevista + totais.fiadoAberto;
  Object.keys(totais).forEach(function(campo){ totais[campo] /= 100; });
  return { success:true, dias:dias, inicio:datas[0], fim:hoje, fuso:fuso, totais:totais, serie:serie, pendencias:pendencias };
}

function actionSalvarConfig_(b) {
  var cfg = b.config;
  if (typeof cfg === 'string') { try { cfg = JSON.parse(cfg); } catch (e) {} }
  if (!cfg || typeof cfg !== 'object') return { success:false, error:'config_invalida' };
  var premios = cfg.sorteio && cfg.sorteio.premios;
  if (Array.isArray(premios) && premios.some(function(p) {
    return p && p.cupom != null && (!String(p.nome || '').trim() || !regraCupomSorteio_(p.cupom, hojeISO_()));
  })) return { success:false, error:'cupom_sorteio_invalido' };
  if (sorteioComCupomAtivo_(cfg.sorteio) && !getSecret_(PROP.META_APP_SECRET))
    return { success:false, error:'sorteio_webhook_sem_assinatura' };

  // Shape LEGADO do front real v6: { diasBloqueados:[0..6], horaInicio:8, horaFim:19, intervaloDias:15 }
  var ehLegado = (cfg.horarios === undefined && cfg.servicos === undefined &&
                  (cfg.horaInicio !== undefined || cfg.diasBloqueados !== undefined));
  if (ehLegado) {
    props_().setProperties({
      horaInicio: String(cfg.horaInicio != null ? cfg.horaInicio : 8),
      horaFim: String(cfg.horaFim != null ? cfg.horaFim : 19),
      intervaloDias: String(cfg.intervaloDias != null ? cfg.intervaloDias : 15),
      diasBloqueados: JSON.stringify(cfg.diasBloqueados || []),
    }, false);
    // espelha no CONFIG_JSON rico p/ o getConfig continuar coerente
    var atual = getConfig_();
    var nomesDias = ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
    atual.horarios = nomesDias.map(function(dia, idx){
      var bloq = (cfg.diasBloqueados || []).indexOf(idx) > -1;
      return { dia:dia, abre: bloq ? '—' : (cfg.horaInicio + ':00'), fecha: bloq ? '—' : (cfg.horaFim + ':00'), fechado: bloq };
    });
    atual.operacao = atual.operacao || {};
    atual.operacao.intervaloRetornoDias = Number(cfg.intervaloDias) || 15;
    props_().setProperty(PROP.CONFIG_JSON, JSON.stringify(atual));
    return { success:true, salvo:true, modo:'legado' };
  }

  var ids = new Set((cfg.barbeiros || []).map(function(p){ return String(p.id); }));
  var ajustesValidos = (cfg.servicos || []).every(function(s){
    if (s.intervalo != null && (!Number.isInteger(s.intervalo) || s.intervalo < 0 || s.intervalo > 1440)) return false;
    if (s.porProfissional == null) return true;
    if (typeof s.porProfissional !== 'object' || Array.isArray(s.porProfissional)) return false;
    return Object.keys(s.porProfissional).every(function(id){
      var ajuste = s.porProfissional[id];
      return ids.has(id) && ajuste && (ajuste.preco != null || ajuste.duracao != null || ajuste.intervalo != null) &&
        (ajuste.preco == null || (Number.isFinite(ajuste.preco) && ajuste.preco >= 0)) &&
        (ajuste.duracao == null || (Number.isInteger(ajuste.duracao) && ajuste.duracao > 0 && ajuste.duracao <= 1440)) &&
        (ajuste.intervalo == null || (Number.isInteger(ajuste.intervalo) && ajuste.intervalo >= 0 && ajuste.intervalo <= 1440));
    });
  });
  if (!ajustesValidos) return { success:false, error:'Confira os preços, as durações e os intervalos dos serviços.' };
  var erroVinculo = erroServicosVinculados_(cfg.servicos);
  if (erroVinculo) return erroVinculo;

  // Shape RICO do nosso admin: { barbearia, servicos, horarios, operacao }
  saveConfig_(cfg);
  var legacy = derivarLegacy_(cfg);
  props_().setProperties({ horaInicio:legacy.horaInicio, horaFim:legacy.horaFim, intervaloDias:String(legacy.intervaloDias), diasBloqueados:JSON.stringify(legacy.diasBloqueados) }, false);
  return { success:true, salvo:true, modo:'rico', servicos:(cfg.servicos||[]).length, legacy:legacy };
}

function actionServicoCreate_(b) {
  var cfg = getConfig_();
  var novo = { id: nextServicoId_(cfg.servicos), nome:b.nome||'Novo serviço', preco:parseFloat(b.preco)||0, duracao:parseInt(b.duracao,10)||30, ativo:b.ativo!==false };
  cfg.servicos.push(novo); saveConfig_(cfg);
  return { success:true, servico:novo };
}
function actionServicoUpdate_(b) {
  var cfg = getConfig_(); var id = parseInt(b.id,10);
  var i = cfg.servicos.map(function(s){return s.id;}).indexOf(id);
  if (i===-1) return { success:false, error:'servico_nao_encontrado' };
  var s = cfg.servicos[i];
  if (b.nome!=null) s.nome=b.nome; if (b.preco!=null) s.preco=parseFloat(b.preco);
  if (b.duracao!=null) s.duracao=parseInt(b.duracao,10); if (b.ativo!=null) s.ativo=(b.ativo===true||b.ativo==='true');
  saveConfig_(cfg); return { success:true, servico:s };
}
function actionServicoDelete_(b) {
  var cfg = getConfig_(); var id = parseInt(b.id,10); var antes = cfg.servicos.length;
  cfg.servicos = cfg.servicos.filter(function(s){ return s.id!==id; });
  if (cfg.servicos.length===antes) return { success:false, error:'servico_nao_encontrado' };
  var erroVinculo = erroServicosVinculados_(cfg.servicos);
  if (erroVinculo) return erroVinculo;
  saveConfig_(cfg); return { success:true, removido:id };
}

// ─── RECURSOS COMPARTILHADOS ──────────────────────────────────────────────
var RECURSO_PROP_PREFIXO = 'AQ_RECURSO_';
var RECURSO_DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

function listarRecursos_() {
  var propriedades = props_().getProperties();
  return Object.keys(propriedades).filter(function(key){
    return key.indexOf(RECURSO_PROP_PREFIXO) === 0;
  }).map(function(key){
    return JSON.parse(propriedades[key]);
  });
}

function erroServicosVinculados_(servicos) {
  var ids = new Set((servicos || []).map(function(s){ return String(s.id); }));
  var vinculado = listarRecursos_().some(function(r){
    return r.servicoIds.some(function(id){ return !ids.has(id); });
  });
  if (vinculado) return { success:false, code:'servico_vinculado',
    error:'Desvincule o serviço dos recursos em Configurações antes de removê-lo do catálogo.' };
}

function actionRecursosListar_() {
  var cfg = getConfig_();
  return { success:true, recursos:listarRecursos_(), horarios:cfg.horarios || [],
    servicos:(cfg.servicos || []).map(function(s){ return { id:s.id, nome:s.nome, ativo:s.ativo !== false }; }) };
}

function actionRecursoSalvar_(b) {
  var r = b.recurso;
  if (!r || typeof r.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(r.id) ||
      !Number.isSafeInteger(r.versao) || r.versao < 0) return respostaErro_('dados_invalidos');
  var nome = typeof r.nome === 'string' ? r.nome.trim() : '';
  if (!nome || nome.length > 80 || typeof r.ativo !== 'boolean' ||
      !Number.isSafeInteger(r.capacidade) || r.capacidade < 1) {
    return { success:false, error:'Informe um nome de até 80 caracteres, o status e uma capacidade inteira maior que zero.' };
  }

  var hora = /^([01]\d|2[0-3]):[0-5]\d$/;
  var horarios = Array.isArray(r.horarios) && RECURSO_DIAS.map(function(dia){
    var h = r.horarios.find(function(item){ return item && item.dia === dia; });
    if (!h || typeof h.fechado !== 'boolean') return null;
    if (h.fechado) return { dia:dia, fechado:true, abre:'', fecha:'' };
    if (typeof h.abre !== 'string' || typeof h.fecha !== 'string' ||
        !hora.test(h.abre) || !hora.test(h.fecha) || h.abre >= h.fecha) return null;
    return { dia:dia, fechado:false, abre:h.abre, fecha:h.fecha };
  });
  if (!horarios || r.horarios.length !== RECURSO_DIAS.length || !horarios.every(Boolean)) {
    return { success:false, error:'Confira os sete dias de expediente. Em cada dia aberto, o horário final deve ser depois do inicial.' };
  }

  var ids = new Set((getConfig_().servicos || []).map(function(s){ return String(s.id); }));
  if (!Array.isArray(r.servicoIds) || !r.servicoIds.every(function(id){ return typeof id === 'string' && ids.has(id); })) {
    return { success:false, error:'Selecione apenas serviços cadastrados no servidor.' };
  }

  var chave = RECURSO_PROP_PREFIXO + r.id;
  var raw = getSecret_(chave);
  var atual = raw ? JSON.parse(raw) : null;
  var salvo = { id:r.id, nome:nome, ativo:r.ativo, capacidade:r.capacidade, horarios:horarios,
    servicoIds:Array.from(new Set(r.servicoIds)).sort(), versao:r.versao + 1 };
  var valor = JSON.stringify(salvo);
  if (raw === valor) return { success:true, recurso:atual };
  if ((atual ? atual.versao : 0) !== r.versao) {
    return { success:false, code:'recurso_desatualizado',
      error:'O recurso foi alterado em outra sessão. Cancele a edição e atualize a lista antes de tentar novamente.' };
  }
  if (atual && salvo.capacidade < atual.capacidade && temColunaRecursos_()) {
    var hoje = hojeISO_();
    var temReservas = getAgendamentos_().some(function(a){
      return celulaAgenda_(a[AG.DATA], 'yyyy-MM-dd') >= hoje && podeReagendar_(a[AG.STATUS]) &&
        alocacaoDaLinha_(a).recursos.some(function(item){ return item.id === r.id; });
    });
    if (temReservas) return { success:false, error:'A capacidade só pode ser reduzida após liberar as reservas atuais e futuras deste recurso.' };
  }
  props_().setProperty(chave, valor);
  return { success:true, recurso:salvo };
}

// ─── BARBEIROS / PROFISSIONAIS (CRUD — editável no painel) ──────────────────
function nextBarbeiroId_(barbeiros) { return (barbeiros||[]).reduce(function(m,x){ return Math.max(m, x.id||0); }, Date.now()) + 1; }
function actionBarbeiroCreate_(b) {
  var cfg = getConfig_(); if (!Array.isArray(cfg.barbeiros)) cfg.barbeiros = [];
  var nome = sanitizar_(String(b.nome||'').trim());
  if (!nome) return { success:false, error:'nome_obrigatorio' };
  var novo = { id: nextBarbeiroId_(cfg.barbeiros), nome:nome, ativo:b.ativo!==false };
  cfg.barbeiros.push(novo); saveConfig_(cfg);
  return { success:true, barbeiro:novo };
}
function actionBarbeiroUpdate_(b) {
  var cfg = getConfig_(); if (!Array.isArray(cfg.barbeiros)) cfg.barbeiros = [];
  var id = parseInt(b.id,10);
  var i = cfg.barbeiros.map(function(x){return x.id;}).indexOf(id);
  if (i===-1) return { success:false, error:'barbeiro_nao_encontrado' };
  if (b.nome!=null) cfg.barbeiros[i].nome = sanitizar_(String(b.nome).trim());
  if (b.ativo!=null) cfg.barbeiros[i].ativo = (b.ativo===true||b.ativo==='true');
  saveConfig_(cfg); return { success:true, barbeiro:cfg.barbeiros[i] };
}
function actionBarbeiroDelete_(b) {
  var cfg = getConfig_(); if (!Array.isArray(cfg.barbeiros)) cfg.barbeiros = [];
  var id = parseInt(b.id,10); var antes = cfg.barbeiros.length;
  cfg.barbeiros = cfg.barbeiros.filter(function(x){ return x.id!==id; });
  if (cfg.barbeiros.length===antes) return { success:false, error:'barbeiro_nao_encontrado' };
  (cfg.servicos || []).forEach(function(s){ if (s.porProfissional) delete s.porProfissional[id]; });
  saveConfig_(cfg); return { success:true, removido:id };
}

// ─── WEBHOOK / BOT (esqueleto fiel ao master — integrações marcadas) ────────
// Roteia a mensagem recebida pela máquina de estados (PARTE 7/8).
function processarWebhook_(body, assinaturaVerificada) {
  try {
    var entries = body && Array.isArray(body.entry) ? body.entry : [];
    entries.forEach(function(entry){
      (entry.changes || []).forEach(function(change){
        var value = change.value || {};

        // COEXISTÊNCIA: eco de resposta enviada pelo app → pausa a automação.
        if (value.message_echoes && value.message_echoes.length) {
          value.message_echoes.forEach(function(ec){ if (ec.to) pausarBot_(telLimpo_(ec.to), 3); });
        }
        // A Meta pode agrupar mais de uma mensagem no mesmo webhook.
        (value.messages || []).forEach(function(msg) { processarMensagemWhatsApp_(msg, assinaturaVerificada); });
      });
    });
  } catch (e) { logErro_('processarWebhook', e); }
}

// Registra a mensagem antes da ação, sob lock, para tolerar reentregas e perda do cache.
function reservarMensagemWhatsApp_(id) {
  if (typeof id !== 'string' || !id) return false;
  var chave = 'msg_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, id));
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var sh = sheet_(SHEETS.WA_EVENTOS);
    var linhas = sh.getLastRow() - 1;
    if (linhas > 0 && sh.getRange(2, 1, linhas, 1).createTextFinder(chave).matchEntireCell(true).matchCase(true).findNext()) return false;
    sh.appendRow([chave, new Date()]);
    SpreadsheetApp.flush();
    return true;
  } finally { lock.releaseLock(); }
}

// Normaliza callbacks de reply buttons, listas e quick replies de templates.
// Só payloads próprios conhecidos viram ações; conteúdo desconhecido cai no menu.
function acaoMenuWhatsApp_(msg) {
  var payload = '';
  if (msg && msg.type === 'interactive' && msg.interactive) {
    if (msg.interactive.button_reply) payload = msg.interactive.button_reply.id;
    else if (msg.interactive.list_reply) payload = msg.interactive.list_reply.id;
  } else if (msg && msg.type === 'button' && msg.button) {
    payload = msg.button.payload;
  }
  var acoes = {
    aqv2_menu_agendar: 'agendar',
    aqv2_menu_consultar: 'consultar',
    aqv2_menu_atendente: 'atendente'
  };
  return Object.prototype.hasOwnProperty.call(acoes, payload) ? acoes[payload] : '';
}

function processarMensagemWhatsApp_(msg, assinaturaVerificada) {
  try {
    if (!msg) return;
    var from = telLimpo_(msg.from);
    var enviadaEm = Number(msg.timestamp) * 1000;
    var agora = Date.now();
    if (!from || !Number.isFinite(enviadaEm) || enviadaEm > agora || agora - enviadaEm >= 86400000) return;
    if (!reservarMensagemWhatsApp_(msg.id)) return;

    // Cliente interagiu → zera o controle antifadiga de sugestões.
    resetarSugestoes_(from);

    var acaoInterativa = acaoMenuWhatsApp_(msg);
    var bruto = (msg.text && msg.text.body ? msg.text.body : '').trim();
    var texto = acaoInterativa || bruto.toLowerCase();

    // A resposta do cliente abre (ou renova) a janela de atendimento de 24h.
    marcarMensagemRecebida_(from, enviadaEm);

    // O descadastro tem prioridade mesmo com o bot pausado ou uma conversa em andamento.
    if (msg.type === 'text' && ['sair', 'parar', 'stop', 'descadastrar'].indexOf(texto) >= 0) {
      if (!assinaturaVerificada) return;
      var preferencia = salvarPreferenciasMensagens_(from, { marketing_whatsapp:false }, 'whatsapp');
      if (!preferencia.success) return enviarWhatsApp_(from, 'Não consegui registrar seu descadastro. Envie SAIR novamente em instantes.');
      if (preferencia.alterada) registrarMetrica_('opt_out', 1);
      return enviarWhatsApp_(from, 'Descadastro confirmado. Você deixou de receber promoções por WhatsApp.');
    }

    // Se um humano assumiu a conversa, "menu" devolve o controle ao bot.
    var pediuMenu = msg.type === 'text' && ['menu', 'voltar', 'bot', 'menu texto'].indexOf(texto) >= 0;
    if (botPausado_(from)) {
      if (pediuMenu) retomarBot_(from);
      else return;
    }

    // Mantém os fluxos existentes para entradas em texto. Se o cliente escolheu
    // um botão, a ação de topo substitui uma etapa anterior da conversa.
    if (acaoInterativa || pediuMenu) limparEstado_(from);
    if (!acaoInterativa && msg.type !== 'text') return enviarMenuPrincipalWhatsApp_(from, '');

    var estado = getEstado_(from);

    // Estados em andamento têm prioridade sobre as demais palavras-chave.
    if (!acaoInterativa && estado && estado.etapa === 'CONFIRMAR_CANCELAMENTO') return fluxoConfirmarCancelamento_(from, texto, estado);
    if (!acaoInterativa && estado && estado.etapa === 'ESCOLHER_CANCELAMENTO')  return fluxoEscolherCancelamento_(from, texto, estado);
    if (!acaoInterativa && estado && estado.etapa === 'NPS')                     return fluxoNPS_(from, texto, estado, assinaturaVerificada);
    if (!acaoInterativa && estado && estado.etapa === 'AGUARDANDO_FILA')         return fluxoFilaEspera_(from, texto, estado);

    // Escalada para humano
    if (KEYWORDS.HUMANO.indexOf(texto) > -1) {
      if (getSecret_('MODO_COEXISTENCIA') === '1') {
        pausarBot_(from, 3); // bot silencia; dono atende no app, mesmo número
        notificarDono_('🙋 ' + (cliNome_(from) || from) + ' pediu atendimento humano. Responda pelo app.');
        return enviarWhatsApp_(from, 'Certo! Um atendente vai te responder por aqui em instantes. 💈\n(Atendimento: seg–sáb, 9h–19h)');
      }
      return enviarWhatsApp_(from, 'Claro! Falar com atendente: https://wa.me/' + getSecret_(PROP.SAC_NUMERO) + '\n\nAtendimento: seg–sáb, 9h–19h.');
    }

    // 3) Confirmar presença (C/SIM/...)
    if (KEYWORDS.CONFIRMAR.indexOf(texto) > -1) {
      var rc = actionConfirmarPresenca_({ tel: from });
      return enviarWhatsApp_(from, rc.success ? 'Presença confirmada! Te esperamos 💈' : 'Não encontrei agendamento pendente de confirmação.');
    }

    // 4) Cancelamento → ramifica 0 / 1 / 2+
    if (KEYWORDS.CANCELAR.indexOf(texto) > -1) return iniciarCancelamento_(from);

    // 5) Agendar / reagendar (MVP: site; V2: fluxo completo no WhatsApp)
    if (KEYWORDS.AGENDAR.indexOf(texto) > -1 || KEYWORDS.REAGENDAR.indexOf(texto) > -1 || texto === '1')
      return enviarWhatsApp_(from, 'Para agendar, é rapidinho pelo site: ' + linkAgendamento_());

    if (texto === 'consultar' || texto === 'consulta' || texto === 'meus agendamentos')
      return enviarWhatsApp_(from, meusAgendamentosTexto_(from));

    // 6) Opções numeradas do menu
    if (texto === '2') return enviarWhatsApp_(from, listarServicosTexto_());
    if (texto === '3') return enviarWhatsApp_(from, 'Combos e promoções 💈\n' + listarServicosTexto_() + '\nUse o site para garantir o seu: ' + linkAgendamento_());
    if (texto === '4') return enviarWhatsApp_(from, meusAgendamentosTexto_(from));
    if (texto === '5') {
      if (getSecret_('MODO_COEXISTENCIA') === '1') { pausarBot_(from, 3); notificarDono_('🙋 ' + (cliNome_(from) || from) + ' pediu atendimento (menu).'); return enviarWhatsApp_(from, 'Um atendente vai te responder por aqui. 💈'); }
      return enviarWhatsApp_(from, 'Falar com atendente: https://wa.me/' + getSecret_(PROP.SAC_NUMERO));
    }
    if (texto === '6') return iniciarCancelamento_(from);

    // 7) Fallback / primeiro contato → menu personalizado
    var cli = findClienteByTel_(from);
    return enviarMenuPrincipalWhatsApp_(from, cli ? cli.obj[CLI.NOME] : '', texto === 'menu texto');
  } catch (e) { logErro_('processarMensagemWhatsApp', e); }
}

// ── Fluxo de cancelamento (estado em CacheService, TTL 6h) ──────────────────
function iniciarCancelamento_(from) {
  var futuros = buscarAgendamentosFuturos_(from);
  if (futuros.length === 0) return enviarWhatsApp_(from, 'Não encontrei agendamentos futuros. Para agendar: ' + linkAgendamento_());
  if (futuros.length === 1) {
    var a = futuros[0];
    setEstado_(from, { etapa:'CONFIRMAR_CANCELAMENTO', agId:a[AG.ID] });
    return enviarWhatsApp_(from, 'Encontrei: ' + a[AG.SERV] + ' em ' + dataBR_(a[AG.DATA]) + ' às ' + a[AG.HORA] + '.\nDeseja cancelar? Responda SIM ou NÃO.');
  }
  // 2+ → listar numerado
  var lista = futuros.map(function(a, i){ return (i+1) + ') ' + a[AG.SERV] + ' — ' + dataBR_(a[AG.DATA]) + ' ' + a[AG.HORA]; }).join('\n');
  setEstado_(from, { etapa:'ESCOLHER_CANCELAMENTO', ids: futuros.map(function(a){ return a[AG.ID]; }) });
  return enviarWhatsApp_(from, 'Você tem mais de um agendamento:\n' + lista + '\n\nResponda com o número que deseja cancelar.');
}
function fluxoEscolherCancelamento_(from, texto, estado) {
  var n = parseInt(texto, 10);
  if (isNaN(n) || n < 1 || n > estado.ids.length)
    return enviarWhatsApp_(from, 'Número inválido. Escolha entre 1 e ' + estado.ids.length + '.');
  var agId = estado.ids[n-1];
  var r = findRow_(SHEETS.AGENDAMENTOS, AG.ID, agId);
  setEstado_(from, { etapa:'CONFIRMAR_CANCELAMENTO', agId: agId });
  return enviarWhatsApp_(from, 'Cancelar ' + r.obj[AG.SERV] + ' em ' + dataBR_(r.obj[AG.DATA]) + ' às ' + r.obj[AG.HORA] + '? Responda SIM ou NÃO.');
}
function fluxoConfirmarCancelamento_(from, texto, estado) {
  if (KEYWORDS.CONFIRMAR.indexOf(texto) > -1 || texto === 'sim') {
    var r = actionCancelar_({ agendamentoId: estado.agId });
    limparEstado_(from);
    return enviarWhatsApp_(from, r.success ? 'Agendamento cancelado! Para reagendar: ' + linkAgendamento_() : 'Não consegui cancelar: ' + (r.error || 'erro') + '.');
  }
  if (texto === 'não' || texto === 'nao' || texto === 'n') { limparEstado_(from); return enviarWhatsApp_(from, 'Tudo bem! Agendamento mantido 💈'); }
  return enviarWhatsApp_(from, 'Por favor, responda SIM ou NÃO.');
}

// ── NPS pós-atendimento (estado setado por verificarFeedback) ───────────────
function fluxoNPS_(from, texto, estado, assinaturaVerificada) {
  if (!/^[1-5]$/.test(texto)) return enviarWhatsApp_(from, 'Avalie de 1 a 5, por favor ⭐');
  var cfgNps = getConfig_();
  var gravado;
  try {
    gravado = comLockOperacao_(function() {
      return registrarAvaliacaoSorteio_(from, Number(texto), estado.agId, cfgNps.sorteio, assinaturaVerificada);
    });
  } catch (e) {
    logErro_('registrarAvaliacaoSorteio', e);
    return enviarWhatsApp_(from, 'Não consegui concluir a avaliação agora. Envie a nota novamente em instantes.');
  }
  if (!gravado.success) return gravado.error ? enviarWhatsApp_(from, gravado.error) : false;
  var nota = gravado.nota;
  limparEstado_(from);
  if (nota >= 4) {
    // 4+ estrelas → encaminha para a avaliação no Google (ideia do BarberMeta). O link é o
    // campo "Avaliação no Google" do painel (barbearia.google), com fallback p/ a Script
    // Property GOOGLE_MAPS_LINK. Nota baixa (<4) NÃO vai ao Google — vira atendimento humano.
    var review = ((cfgNps.barbearia || {}).google) || getSecret_(PROP.GOOGLE_MAPS_LINK) || '';
    enviarWhatsApp_(from, review
      ? '✨ Que bom que você gostou! Sua avaliação no Google ajuda muito a AQUINO — leva 30 segundinhos: ' + review
      : 'Que bom! 💈 Muito obrigado pela preferência!');
    if (gravado.premio) {
      if (gravado.novo) registrarMetrica_('premio_sorteado', 1, { premio:gravado.premio });
      var resgate = gravado.codigo
        ? '\nCupom *' + gravado.codigo + '*\nVálido até ' + gravado.validade.split('-').reverse().join('/') +
          ' para um resgate no caixa vinculado ao seu cadastro.'
        : '\nMostre esta mensagem no seu próximo atendimento para resgatar.';
      enviarWhatsApp_(from, '🎁 Você ganhou *' + gravado.premio + '*!' + resgate);
    }
    return true;
  }
  enviarWhatsApp_(from, 'Obrigado pelo retorno. Vamos melhorar! Um atendente vai te chamar.');
  if (gravado.novo) return enviarWhatsApp_(telLimpo_(getSecret_(PROP.SAC_NUMERO)), 'NPS baixo (' + nota + ') de ' + from + ' — verificar.');
}

function ehCodigoSorteio_(codigo) {
  return /^SORTEIO-[A-F0-9]{12}$/.test(codigo);
}

function sorteioComCupomAtivo_(campanha) {
  return campanha && campanha.ativo && Array.isArray(campanha.premios) &&
    campanha.premios.some(function(p) { return p && p.cupom != null; });
}

function regraCupomSorteio_(cupom, hoje) {
  if (!cupom || !Number.isSafeInteger(cupom.validadeDias) || cupom.validadeDias < 1 ||
      !Number.isFinite(cupom.valor) || cupom.valor < 0.01 || Number(cupom.valor.toFixed(2)) !== cupom.valor ||
      (cupom.tipo !== 'fixo' && (cupom.tipo !== 'percent' || cupom.valor > 100))) return null;
  // Soma dias do calendário local. UTC aqui serve só para operar sobre a data, sem horários.
  var dia = new Date(hoje + 'T00:00:00Z');
  dia.setUTCDate(dia.getUTCDate() + cupom.validadeDias);
  if (!Number.isFinite(dia.getTime()) || dia.getUTCFullYear() > 9999) return null;
  return { tipo:cupom.tipo, valor:cupom.valor, validade:dia.toISOString().slice(0, 10) };
}

// A conclusão gera uma pesquisa por agendamento. O nome, o benefício e a validade
// ficam fixos ao gravar a primeira resposta. Uma tentativa posterior completa a emissão
// a partir desse mesmo resultado, inclusive se a configuração da campanha já mudou.
function registrarAvaliacaoSorteio_(tel, nota, agId, campanha, assinaturaVerificada) {
  if (!assinaturaVerificada && sorteioComCupomAtivo_(campanha)) return { success:false };
  var registros = agId ? getAgendamentos_().filter(function(a) { return String(a[AG.ID]) === String(agId); }) : [];
  var ag = registros.length === 1 ? registros[0] : null;
  if (!ag || telLimpo_(ag[AG.TEL]) !== tel)
    return { success:false, error:'Não encontrei o atendimento desta avaliação. Fale com a equipe.' };
  var id = ag[AG.CLI_ID];
  var anterior = findRow_(SHEETS.FEEDBACKS, FB.AG_ID, agId);
  if (anterior && (telLimpo_(anterior.obj[FB.TEL]) !== tel || String(anterior.obj[FB.CLI_ID]) !== String(id)))
    return { success:false, error:'Não encontrei o atendimento desta avaliação. Fale com a equipe.' };

  var resultado;
  if (anterior) {
    nota = Number(anterior.obj[FB.NOTA]);
    resultado = parseJSON_(anterior.obj[FB.RESULTADO_SORTEIO], null);
    if (resultado && resultado.cupom && !assinaturaVerificada) return { success:false };
  } else {
    var conclusao = realizadoVerificado_(ag);
    var premio = nota >= 4 && conclusao && !conclusao.revisao && campanha && campanha.ativo && Array.isArray(campanha.premios)
      ? sortearPremio_(campanha.premios) : null;
    var linha = [now_(), id, tel, agId, nota, ''];
    var feedbacks = sheet_(SHEETS.FEEDBACKS);
    if (premio) {
      var cadastro = id && premio.cupom && findRow_(SHEETS.CLIENTES, CLI.ID, id);
      resultado = { nome:String(premio.nome), cupom:cadastro ? regraCupomSorteio_(premio.cupom, hojeISO_()) : null };
      garantirColuna_(feedbacks, FB.RESULTADO_SORTEIO, HEADERS.FEEDBACKS[FB.RESULTADO_SORTEIO]);
      linha.push(JSON.stringify(resultado));
    }
    feedbacks.appendRow(linha);
  }
  var resposta = { success:true, nota:nota, novo:!anterior };
  if (resultado) {
    resposta.premio = resultado.nome;
    if (resultado.cupom) {
      if (!anterior) SpreadsheetApp.flush(); // Persiste a participação antes de emitir o código.
      var cupom = emitirCupomSorteio_(agId, resultado.cupom);
      resposta.codigo = cupom.codigo;
      resposta.validade = resultado.cupom.validade;
      resposta.novo = cupom.novo;
    }
  }
  return resposta;
}

function emitirCupomSorteio_(participacao, regra) {
  var cupons = getRowsData_(SHEETS.CUPONS);
  var existente = cupons.find(function(c) { return String(c[CP.PARTICIPACAO]) === String(participacao); });
  if (existente) return { codigo:existente[CP.CODIGO], novo:false };
  var codigo;
  do {
    codigo = 'SORTEIO-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
  } while (cupons.some(function(c) { return String(c[CP.CODIGO]).toUpperCase() === codigo; }));
  var sh = sheet_(SHEETS.CUPONS);
  garantirColuna_(sh, CP.PARTICIPACAO, HEADERS.CUPONS[CP.PARTICIPACAO]);
  sh.appendRow([codigo, regra.tipo, regra.valor, regra.validade, 1, 0, '1', nowISO_(), participacao]);
  return { codigo:codigo, novo:true };
}

// ── Textos do bot ───────────────────────────────────────────────────────────
function menuPrincipal_(nome) {
  var saud = nome ? ('Olá, ' + nome + '! 👋') : 'Olá! 👋';
  return saud + '\nBem-vindo à ' + getConfig_().barbearia.nome + '.\n\n1️⃣ Agendar horário\n2️⃣ Ver serviços\n3️⃣ Promoções e combos\n4️⃣ Meus agendamentos\n5️⃣ Falar com atendente\n6️⃣ Cancelar agendamento\n\nVocê também pode digitar AGENDAR, CONSULTAR ou ATENDENTE.';
}
function payloadMenuInterativo_(tel, nome) {
  var saud = nome ? ('Olá, ' + nome + '!') : 'Olá!';
  return {
    messaging_product: 'whatsapp',
    to: telLimpo_(tel),
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: saud + ' Como podemos ajudar? Digite MENU TEXTO para ver todas as opções.' },
      action: { buttons: [
        { type: 'reply', reply: { id: 'aqv2_menu_agendar', title: 'Agendar' } },
        { type: 'reply', reply: { id: 'aqv2_menu_consultar', title: 'Consultar' } },
        { type: 'reply', reply: { id: 'aqv2_menu_atendente', title: 'Falar com equipe' } }
      ] }
    }
  };
}
function enviarMenuPrincipalWhatsApp_(tel, nome, somenteTexto) {
  if (!clienteAtivouJanela_(tel)) return false;
  var token = getSecret_(PROP.WHATSAPP_TOKEN), phoneId = getSecret_(PROP.PHONE_NUMBER_ID);
  if (!token || !phoneId) return false;

  if (!somenteTexto) {
    var resposta = fetchMeta_(phoneId, token, payloadMenuInterativo_(tel, nome));
    if (resposta.ok) return true;
    // Timeout ou falha de transporte não confirma que a Meta rejeitou a mensagem.
    if (resposta.code !== 400 || resposta.metaCode === 131047) return false;
    if (!clienteAtivouJanela_(tel)) return false;
  }
  return fetchMeta_(phoneId, token, {
    messaging_product: 'whatsapp', to: telLimpo_(tel), type: 'text', text: { body: menuPrincipal_(nome) }
  }).ok;
}
function listarServicosTexto_() {
  return getConfig_().servicos.filter(function(s){ return s.ativo !== false; })
    .map(function(s, i){ return (i+1) + ') ' + s.nome + ' — R$ ' + s.preco + ' (' + s.duracao + 'min)'; }).join('\n');
}
function meusAgendamentosTexto_(tel) {
  var r = actionMeusAgendamentos_({ tel: tel });
  if (!r.agendamentos.length) return 'Você não tem agendamentos futuros. Para marcar: ' + linkAgendamento_();
  return 'Seus agendamentos:\n' + r.agendamentos.map(function(a){ return '• ' + a.servico + ' — ' + a.dataBR + ' ' + a.horario; }).join('\n');
}
function linkAgendamento_() { return getConfig_().barbearia.linkAgendamento || getSecret_('SITE_URL') || '[link do site]'; }
function buscarAgendamentosFuturos_(tel) {
  var hoje = hojeISO_(); var t = telLimpo_(tel);
  return getAgendamentos_().filter(function(a){
    return telLimpo_(a[AG.TEL]) === t && (a[AG.STATUS] === STATUS.CONFIRMADO || a[AG.STATUS] === STATUS.PRESENCA) && String(a[AG.DATA]) >= hoje;
  }).sort(function(x,y){ return (x[AG.DATA]+x[AG.HORA]).localeCompare(y[AG.DATA]+y[AG.HORA]); });
}

// ── Estado de conversa (CacheService, TTL 6h = 21600s) ──────────────────────
function getEstado_(tel) { var s = CacheService.getScriptCache().get('estado_' + tel); if (!s) return null; try { return JSON.parse(s); } catch (e) { return null; } }
function setEstado_(tel, obj) { CacheService.getScriptCache().put('estado_' + tel, JSON.stringify(obj), 21600); }
function limparEstado_(tel) { CacheService.getScriptCache().remove('estado_' + tel); }

// ── Janela de 24h (PARTE 9) ─────────────────────────────────────────────────
function marcarMensagemRecebida_(tel, enviadaEm) {
  var cache = CacheService.getScriptCache(), chave = 'janela_' + tel;
  if (enviadaEm > Number(cache.get(chave))) cache.put(chave, String(enviadaEm), 86400);
}
function clienteAtivouJanela_(tel) { var t = CacheService.getScriptCache().get('janela_' + tel); return !!t && (Date.now() - parseInt(t,10) < 24*3600*1000); }
// Coexistência (mesmo número app + API): pausa do bot quando humano assume
function pausarBot_(tel, horas) { CacheService.getScriptCache().put('pausa_' + telLimpo_(tel), '1', (horas||3)*3600); }
function botPausado_(tel) { return CacheService.getScriptCache().get('pausa_' + telLimpo_(tel)) === '1'; }
function retomarBot_(tel) { CacheService.getScriptCache().remove('pausa_' + telLimpo_(tel)); }
function notificarDono_(msg) { var d = telLimpo_(getSecret_(PROP.SAC_NUMERO)); if (d) enviarWhatsApp_(d, msg); }
function cliNome_(tel) { var c = findClienteByTel_(telLimpo_(tel)); return c ? c.obj[CLI.NOME] : ''; }

// ─── SUGGESTION GOVERNANCE (antifadiga, SEÇÃO 20) ───────────────────────────
// Evita sobrecarregar o cliente com mensagens proativas: cooldown 4h entre
// sugestões, máx 3 ativas, silencia após 2 ignoradas. Zera quando o cliente responde.
function sugState_(tel) {
  var r = props_().getProperty('sug_' + telLimpo_(tel));
  if (!r) return { pending:0, ignored:0, last:0 };
  try { return JSON.parse(r); } catch (e) { return { pending:0, ignored:0, last:0 }; }
}
function sugSave_(tel, s) { props_().setProperty('sug_' + telLimpo_(tel), JSON.stringify(s)); }
function podeEnviarSugestao_(tel) {
  var s = sugState_(tel);
  if ((s.ignored||0) >= 2) return false;                       // silenciado
  if ((s.pending||0) >= 3) return false;                       // máx 3 ativas
  if (Date.now() - (s.last||0) < 4*3600*1000) return false;    // cooldown 4h
  return true;
}
function registrarSugestaoEnviada_(tel) {
  var s = sugState_(tel);
  s.last = Date.now(); s.pending = (s.pending||0) + 1; s.ignored = (s.ignored||0) + 1;
  sugSave_(tel, s);
}
function resetarSugestoes_(tel) { sugSave_(tel, { pending:0, ignored:0, last:0 }); }

// ── Preferências de mensagens ─────────────────────────────────────────────
// A última linha do telefone é o estado vigente e as anteriores formam a auditoria.
// Somente chamadores internos com identidade validada podem gravar.
function escolhasMensagens_(tel) {
  var sh = ss_().getSheetByName(SHEETS.PREFERENCIAS);
  if (!sh || sh.getLastRow() < 2) return {};
  var registros = sh.getRange(2, 1, sh.getLastRow() - 1, 1)
    .createTextFinder(tel).matchEntireCell(true).findAll();
  var ultima = registros.reduce(function(linha, registro){ return Math.max(linha, registro.getRow()); }, 0);
  if (!ultima) return {};
  var escolhas = JSON.parse(sh.getRange(ultima, 4).getValue());
  if (!escolhasMensagensValidas_(escolhas)) throw new Error('Registro de preferências inválido');
  return escolhas;
}

function escolhasMensagensValidas_(escolhas) {
  return escolhas && typeof escolhas === 'object' && !Array.isArray(escolhas) &&
    Object.keys(escolhas).every(function(chave){
      return Object.prototype.hasOwnProperty.call(PREFERENCIAS_PADRAO, chave) && typeof escolhas[chave] === 'boolean';
    });
}

function salvarPreferenciasMensagens_(tel, alteracoes, origem) {
  tel = telLimpo_(tel);
  if (!tel || !escolhasMensagensValidas_(alteracoes) || !Object.keys(alteracoes).length ||
      ['whatsapp', 'portal'].indexOf(origem) < 0) return respostaErro_('dados_invalidos');
  try {
    return comLockOperacao_(function(){
      var escolhas = escolhasMensagens_(tel);
      var chaves = Object.keys(alteracoes);
      if (chaves.every(function(chave){ return escolhas[chave] === alteracoes[chave]; }))
        return { success:true, alterada:false };
      Object.assign(escolhas, alteracoes);
      var sh = sheet_(SHEETS.PREFERENCIAS);
      if (!sh.getLastRow()) sh.appendRow(HEADERS.PREFERENCIAS);
      sh.appendRow(["'" + tel, nowISO_(), origem, JSON.stringify(escolhas)]);
      return { success:true, alterada:true };
    });
  } catch (e) {
    logErro_('salvarPreferenciasMensagens', 'Não foi possível gravar as preferências');
    return respostaErro_('erro_interno');
  }
}

function decisaoMensagem_(tel, categoria, canal) {
  tel = telLimpo_(tel);
  if (!tel) return 'suprimido';
  if (categoria === 'direta' && canal === 'whatsapp') return 'permitido';
  var chave = categoria + '_' + canal;
  if (!Object.prototype.hasOwnProperty.call(PREFERENCIAS_PADRAO, chave)) return 'suprimido';
  try {
    // Migração por leitura: o veto legado continua valendo sem copiar ou apagar propriedades.
    if (chave === 'marketing_whatsapp' && props_().getProperty('optout_' + tel) === '1') return 'suprimido';
    var escolhas = escolhasMensagens_(tel);
    return (escolhas[chave] ?? PREFERENCIAS_PADRAO[chave]) ? 'permitido' : 'suprimido';
  } catch (e) {
    logErro_('decisaoMensagem', 'Preferências indisponíveis');
    return 'indisponivel';
  }
}

function podeEnviarMensagem_(tel, categoria, canal) {
  return decisaoMensagem_(tel, categoria, canal) === 'permitido';
}

// ── Envio WhatsApp (texto livre e template) via Graph API v19.0 ─────────────
// Robustez (SEÇÃO 39): envia com retry+backoff exponencial; se falhar de vez,
// enfileira em MensagensPendentes p/ reenvio posterior. Detecta token 401.
function enviarWhatsApp_(tel, texto, categoria) {
  return entregarWhatsApp_(tel, 'texto', texto, categoria || 'direta', true) === 'enviado';
}
function enviarWhatsAppTemplate_(tel, template, params, categoria) {
  return entregarWhatsApp_(tel, 'template:' + template, params || [], categoria, true) === 'enviado';
}
function entregarWhatsApp_(tel, tipo, conteudo, categoria, permitirFila) {
  var destino = telLimpo_(tel);
  var token = getSecret_(PROP.WHATSAPP_TOKEN), phoneId = getSecret_(PROP.PHONE_NUMBER_ID);
  var payload = { messaging_product:'whatsapp', to:destino };
  if (tipo === 'texto' && typeof conteudo === 'string') {
    payload.type = 'text';
    payload.text = { body:conteudo };
  } else if (tipo.indexOf('template:') === 0 && Array.isArray(conteudo)) {
    payload.type = 'template';
    payload.template = { name:tipo.slice('template:'.length), language:{ code:'pt_BR' },
      components:[{ type:'body', parameters:conteudo.map(function(p){ return { type:'text', text:String(p) }; }) }] };
  } else {
    return 'invalido';
  }

  var maxTent = 3, espera = 500;
  for (var tent = 1; tent <= maxTent; tent++) {
    var decisao = decisaoMensagem_(destino, categoria, 'whatsapp');
    if (decisao !== 'permitido') return decisao;
    if (!token || !phoneId) return 'indisponivel';
    var r = fetchMeta_(phoneId, token, payload);
    if (r.ok) return 'enviado';
    if (r.code === 400 || r.code === 401 || r.code === 403) { // SEÇÃO 39.1: não-recuperáveis
      if (r.code === 401 || r.code === 403) alertarTokenExpirado_(r.code);
      else logErro_('entregarWhatsApp', 'HTTP 400 não-recuperável');
      break;
    }
    if (tent < maxTent) { Utilities.sleep(espera); espera *= 2; }
  }
  return permitirFila ? enfileirarPendente_(tipo, destino, conteudo, categoria) : 'falha';
}
function fetchMeta_(phoneId, token, payload) {
  try {
    var resp = UrlFetchApp.fetch('https://graph.facebook.com/v19.0/' + phoneId + '/messages',
      { method:'post', contentType:'application/json', headers:{ Authorization:'Bearer '+token }, payload:JSON.stringify(payload), muteHttpExceptions:true });
    var code = resp.getResponseCode();
    if (code >= 200 && code < 300) return { ok:true, code:code };
    logErro_('fetchMeta', 'HTTP ' + code + ' · ' + resp.getContentText().substring(0,200));
    var erroMeta = parseJSON_(resp.getContentText(), {}) || {};
    return { ok:false, code:code, metaCode:Number(erroMeta.error && erroMeta.error.code) };
  } catch (e) { logErro_('fetchMeta', e); return { ok:false, code:0 }; }
}

// alerta o dono UMA vez por dia quando o token Meta expira (401/403)
function alertarTokenExpirado_(code) {
  var chave = 'tokenalert_' + hojeISO_();
  if (jaProcessou_(chave)) return;
  marcarProcessado_(chave);
  var sac = getSecret_(PROP.SAC_NUMERO);
  var msg = '⚠️ AQUINO: o token do WhatsApp parou de funcionar (HTTP ' + code + '). '
          + 'As mensagens estão sendo enfileiradas. Renove o WHATSAPP_TOKEN no painel da Meta.';
  // tenta avisar por e-mail (não depende do mesmo token) e, se houver SAC, registra no Log
  var emailDono = getSecret_(PROP.EMAIL_DONO);
  if (emailDono) { try { MailApp.sendEmail(emailDono, 'AQUINO · Token WhatsApp expirado', msg); } catch (e) {} }
  logErro_('alertarTokenExpirado', 'HTTP ' + code + (sac ? (' · SAC ' + sac) : ''));
}

// ── Fila de reenvio (MensagensPendentes) ────────────────────────────────────
function enfileirarPendente_(tipo, destino, conteudo, categoria) {
  var decisao = decisaoMensagem_(destino, categoria, 'whatsapp');
  if (decisao !== 'permitido') return decisao;
  try {
    var sh = sheet_(SHEETS.PENDENTES);
    garantirColuna_(sh, MP_.CATEGORIA, HEADERS.PENDENTES[MP_.CATEGORIA]);
    sh.appendRow([ Utilities.getUuid(), now_(), tipo, "'" + destino, JSON.stringify(conteudo), 0, '', 'pendente', categoria ]);
    return 'pendente';
  } catch (e) { logErro_('enfileirarPendente', e); return 'falha'; }
}
// trigger a cada 30min: tenta reenviar pendentes (máx 5 tentativas, depois marca 'falha')
function reenviarPendentes() {
  var sh = ss_().getSheetByName(SHEETS.PENDENTES);
  if (!sh) return;
  var rows = getRowsRaw_(SHEETS.PENDENTES);
  var temCategoria = rows[0][MP_.CATEGORIA] === HEADERS.PENDENTES[MP_.CATEGORIA];
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][MP_.STATUS] !== 'pendente') continue;
    var processado = comLockOperacao_(function(){
      var row = sh.getRange(i+1, 1, 1, HEADERS.PENDENTES.length).getValues()[0];
      if (row[MP_.ID] !== rows[i][MP_.ID] || row[MP_.STATUS] !== 'pendente') return;
      var categoria = temCategoria && row[MP_.CATEGORIA];
      var tentativas = Number(row[MP_.TENTATIVAS]) || 0;
      var resultado = categoria
        ? entregarWhatsApp_(row[MP_.DESTINO], String(row[MP_.TIPO]), parseJSON_(row[MP_.CONTEUDO], null), categoria, false)
        : 'suprimido';
      if (resultado === 'indisponivel') return;
      var status = resultado, motivo = '';
      if (resultado === 'suprimido') motivo = categoria ? 'preferencia' : 'sem categoria';
      else if (resultado === 'invalido') { status = 'falha'; motivo = 'conteudo invalido'; }
      else {
        tentativas++;
        if (resultado === 'falha' && tentativas < 5) status = 'pendente';
        if (status === 'falha') motivo = 'esgotou tentativas';
      }
      sh.getRange(i+1, MP_.TENTATIVAS+1, 1, 3).setValues([[tentativas, motivo, status]]);
    });
    if (processado && processado.code === 'ocupado') return;
  }
}

// backup semanal: exporta cada aba como JSON num arquivo no Drive (pasta "AQUINO_Backups")
function backupSemanal() {
  try {
    var pastas = DriveApp.getFoldersByName('AQUINO_Backups');
    var pasta = pastas.hasNext() ? pastas.next() : DriveApp.createFolder('AQUINO_Backups');
    var dump = {};
    for (var k in SHEETS) dump[SHEETS[k]] = getRowsRaw_(SHEETS[k]);
    var nome = 'aquino_backup_' + Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd') + '.json';
    pasta.createFile(nome, JSON.stringify(dump), 'application/json');
    // retém apenas os 8 backups mais recentes
    var files = [], it = pasta.getFiles();
    while (it.hasNext()) files.push(it.next());
    files.sort(function(a,b){ return b.getDateCreated() - a.getDateCreated(); });
    for (var i = 8; i < files.length; i++) files[i].setTrashed(true);
    Logger.log('Backup criado: ' + nome);
  } catch (e) { logErro_('backupSemanal', e); }
}

// ─── TRIGGERS DE TEMPO (PARTE 5.3) ──────────────────────────────────────────
// Anti-duplicata por chave em Script Properties
function jaProcessou_(chave) { return props_().getProperty('done_' + chave) === '1'; }
function marcarProcessado_(chave) { props_().setProperty('done_' + chave, '1'); }

// A cada 1h: lembrete 24h antes e 1h antes (livre dentro da janela, senão template)
function verificarLembretes() {
  var agora = new Date();
  var ags = getAgendamentos_();
  ags.forEach(function(a) {
    if (a[AG.STATUS] !== STATUS.CONFIRMADO) return;
    var quando = new Date(a[AG.DATA] + 'T' + (a[AG.HORA].length===5 ? a[AG.HORA] : '00:00') + ':00');
    if (isNaN(quando.getTime())) return;
    var horas = (quando.getTime() - agora.getTime()) / 3600000;
    var tel = a[AG.TEL], nome = a[AG.NOME];
    if (horas > 23 && horas <= 24 && !jaProcessou_('lem24_' + a[AG.ID])) {
      if (clienteAtivouJanela_(tel)) enviarWhatsApp_(tel, 'Olá, ' + nome + '! 👋 Lembrete do seu horário amanhã: ' + dataBR_(a[AG.DATA]) + ' às ' + a[AG.HORA] + '. Responda C para confirmar ou CANCELAR. 💈', 'atendimento');
      else enviarWhatsAppTemplate_(tel, 'lembrete_24h', [nome, dataBR_(a[AG.DATA]), a[AG.HORA]], 'atendimento');
      marcarProcessado_('lem24_' + a[AG.ID]);
    }
    if (horas > 0 && horas <= 1 && !jaProcessou_('lem1_' + a[AG.ID])) {
      if (clienteAtivouJanela_(tel)) enviarWhatsApp_(tel, nome + ', estamos te esperando em 1 hora! 🔔', 'atendimento');
      else enviarWhatsAppTemplate_(tel, 'lembrete_1h', [nome], 'atendimento');
      marcarProcessado_('lem1_' + a[AG.ID]);
    }
  });
}

// Todo dia 9h: aviso 5 dias antes do retorno previsto (UltimoAgendamento + IntervaloDias)
function verificarLembrete5Dias() {
  var hoje = hojeISO_();
  getClientes_().forEach(function(c) {
    if (!podeEnviarMensagem_(c[CLI.TEL], 'marketing', 'whatsapp')) return;
    var ult = c[CLI.ULTIMO_AG]; if (!ult) return;
    var prev = new Date(String(ult).substring(0,10) + 'T12:00:00');
    if (isNaN(prev.getTime())) return;
    prev.setDate(prev.getDate() + (Number(c[CLI.INTERVALO]) || 15) - 5);
    var alvo = Utilities.formatDate(prev, tz_(), 'yyyy-MM-dd');
    var chave = '5dias_' + c[CLI.ID] + '_' + alvo;
    if (alvo === hoje && !jaProcessou_(chave)) {
      if (!podeEnviarSugestao_(c[CLI.TEL])) return; // antifadiga
      enviarWhatsAppTemplate_(c[CLI.TEL], 'lembrete_5dias', [c[CLI.NOME], linkAgendamento_()], 'marketing');
      registrarSugestaoEnviada_(c[CLI.TEL]);
      marcarProcessado_(chave);
    }
  });
}

// Todo dia 10h: reativação de inativos + aniversário (UltimoLembrete anti-spam)
function registrarUltimoLembrete_(id, anterior, marca) {
  return comLockOperacao_(function() {
    var atual = findRow_(SHEETS.CLIENTES, CLI.ID, id);
    if (atual && String(atual.obj[CLI.ULTIMO_LEM] || '') === String(anterior || ''))
      setCell_(SHEETS.CLIENTES, atual.rowIndex, CLI.ULTIMO_LEM, marca);
  });
}

function verificarReativacao() {
  var hoje = hojeISO_();
  var usaTemplate = getSecret_(PROP.TEMPLATES_ATIVOS) === '1';
  getClientes_().forEach(function(c) {
    if (!podeEnviarMensagem_(c[CLI.TEL], 'marketing', 'whatsapp')) return;
    // aniversário (col Nascimento DD/MM/AAAA)
    var nasc = String(c[CLI.NASC] || '');
    var ddmm = nasc.split('/').slice(0,2).join('/');
    var hojeBR = Utilities.formatDate(new Date(), tz_(), 'dd/MM');
    if (ddmm && ddmm === hojeBR && c[CLI.ULTIMO_LEM] !== (hoje + '_aniv')) {
      if (usaTemplate) enviarWhatsAppTemplate_(c[CLI.TEL], 'aniversario', [c[CLI.NOME], linkAgendamento_()], 'marketing');
      else enviarWhatsApp_(c[CLI.TEL], '🎂 Feliz aniversário, ' + c[CLI.NOME] + '! Use ANIV10 p/ 10% de desconto. ' + linkAgendamento_(), 'marketing');
      registrarUltimoLembrete_(c[CLI.ID], c[CLI.ULTIMO_LEM], hoje + '_aniv');
      return;
    }
    // aniversário de DEPENDENTE (filho) — felicita no WhatsApp do responsável.
    // Marca anti-spam por dependente: UltimoLembrete = "<hoje>_anivdep_<nome>".
    var deps = parseDependentes_(c[CLI.DEP]);
    for (var di = 0; di < deps.length; di++) {
      var dnasc = String(deps[di].nascimento || '');
      var dddmm = dnasc.split('/').slice(0,2).join('/');
      var marca = hoje + '_anivdep_' + deps[di].nome;
      if (dddmm && dddmm === hojeBR && c[CLI.ULTIMO_LEM] !== marca) {
        var primeiroDep = String(deps[di].nome).split(/\s+/)[0];
        enviarWhatsApp_(c[CLI.TEL], '🎂 Hoje é aniversário do(a) ' + primeiroDep + '! Que tal comemorar com um corte caprichado? ' + linkAgendamento_(), 'marketing');
        registrarUltimoLembrete_(c[CLI.ID], c[CLI.ULTIMO_LEM], marca);
        return;
      }
    }
    // reativação por intervalo
    var dias = diasDesde_(c[CLI.ULTIMO_AG]);
    var intervalo = Number(c[CLI.INTERVALO]) || 15;
    if (dias >= intervalo && c[CLI.ULTIMO_LEM] !== (hoje + '_reativ')) {
      if (!podeEnviarSugestao_(c[CLI.TEL])) return; // antifadiga (cooldown/silenciado)
      var enviado = usaTemplate
        ? enviarWhatsAppTemplate_(c[CLI.TEL], 'reativacao_cliente', [c[CLI.NOME], String(dias), linkAgendamento_()], 'marketing')
        : enviarWhatsApp_(c[CLI.TEL], 'Olá, ' + c[CLI.NOME] + '! Já faz ' + dias + ' dias desde o último corte. Que tal renovar o visual? 💈 ' + linkAgendamento_(), 'marketing');
      registrarSugestaoEnviada_(c[CLI.TEL]);
      registrarUltimoLembrete_(c[CLI.ID], c[CLI.ULTIMO_LEM], hoje + '_reativ');
      if (enviado) registrarMetrica_('reativacao_enviada', 1, { clienteID:c[CLI.ID], diasInativo:dias });
    }
  });
}

// Todo dia ao meio-dia: marca faltas (confirmado/presenca vencidos)
function registrarFaltas() {
  return comLockOperacao_(registrarFaltasComLock_);
}
function registrarFaltasComLock_() {
  var hoje = hojeISO_();
  var rows = getRowsRaw_(SHEETS.AGENDAMENTOS);
  for (var i = 1; i < rows.length; i++) {
    var st = rows[i][AG.STATUS], data = String(rows[i][AG.DATA]);
    if ((st===STATUS.CONFIRMADO || st===STATUS.PRESENCA) && data && data < hoje) {
      setCell_(SHEETS.AGENDAMENTOS, i+1, AG.STATUS, STATUS.FALTOU);
      registrarMetrica_('falta_registrada', 1, { clienteID: rows[i][AG.CLI_ID], impacto: Number(rows[i][AG.PRECO])||0 });
    }
  }
}

// NPS após conclusão registrada pelo painel. Revisões históricas não disparam pesquisa.
function verificarFeedback() {
  getAgendamentos_().forEach(function(a) {
    if (!npsDaConclusao_(a)) return;
    var alvo = comLockOperacao_(function() {
      var atual = findRow_(SHEETS.AGENDAMENTOS, AG.ID, a[AG.ID]);
      if (!atual || !npsDaConclusao_(atual.obj)) return null;
      if (!podeEnviarMensagem_(atual.obj[AG.TEL], 'avaliacao', 'whatsapp')) return null;
      var chave = 'nps_' + a[AG.ID];
      if (jaProcessou_(chave)) return null;
      marcarProcessado_(chave);
      return { tel:atual.obj[AG.TEL], id:a[AG.ID] };
    });
    if (!alvo || !alvo.tel) return;
    setEstado_(telLimpo_(alvo.tel), { etapa:'NPS', agId:alvo.id });
    enviarWhatsApp_(alvo.tel, 'Obrigado pela preferência 💈 Como foi sua experiência hoje? Avalie de 1 a 5 ⭐', 'avaliacao');
  });
}

function npsDaConclusao_(a) {
  var evento = realizadoVerificado_(a);
  return evento && !evento.revisao && Date.now() - Date.parse(evento.em) <= 86400000;
}

// ─── SCORE DE CONFIANÇA ─────────────────────────────────────────────────────
// Base 10 (começa confiável e DIMINUI). Penaliza ausência e cancelamentos,
// bonifica fidelidade.
function contarCancelamentos_(clienteId) {
  return getAgendamentos_().filter(function(a){ return a[AG.CLI_ID]===clienteId && a[AG.STATUS]===STATUS.CANCELADO; }).length;
}
function totalVisitas_(clienteId) {
  return getAgendamentos_().filter(function(a){ return a[AG.CLI_ID]===clienteId && (a[AG.STATUS]===STATUS.REALIZADO || a[AG.STATUS]===STATUS.PRESENCA); }).length;
}
function contarFaltas_(clienteId) {
  return getAgendamentos_().filter(function(a){ return a[AG.CLI_ID]===clienteId && a[AG.STATUS]===STATUS.FALTOU; }).length;
}
// aceita clienteId; monta {cancelamentos, diasDesde, totalVisitas} do cliente
function calcularScore_(clienteId) {
  var r = findRow_(SHEETS.CLIENTES, CLI.ID, clienteId);
  var dias = r ? diasDesde_(r.obj[CLI.ULTIMO_AG]) : null;
  var visitas = r ? (Number(r.obj[CLI.TOTAL])||0) : 0;
  var cancelamentos = contarCancelamentos_(clienteId);
  var score = 10;
  if (dias !== null && dias !== undefined) { if (dias > 60) score -= 4; else if (dias > 30) score -= 2; }
  if (cancelamentos > 2) score -= 3; else if (cancelamentos > 0) score -= 1;
  if (visitas > 20) score += 2; else if (visitas > 10) score += 1;
  return Math.max(0, Math.min(10, score));
}
// Dois eixos (como na produção): nível de fidelidade (visitas) + status de confiança (score)
function getNivel_(visitas)   { if (visitas>=20) return 'VIP'; if (visitas>=12) return 'Ouro'; if (visitas>=6) return 'Prata'; return 'Bronze'; }
function getEmojiNivel_(nivel){ return ({VIP:'💎',Ouro:'🥇',Prata:'🥈',Bronze:'🥉'})[nivel] || ''; }
function getStatusScore_(score){
  if (score>=8) return { label:'Confiável', cor:'#22C55E' };
  if (score>=6) return { label:'Normal',    cor:'#38BDF8' };
  if (score>=4) return { label:'Atenção',   cor:'#F59E0B' };
  if (score>=2) return { label:'Risco',     cor:'#EF4444' };
  return           { label:'Crítico',   cor:'#DC2626' };
}
// helper combinado p/ os endpoints (nível + status num objeto só)
function classificarCliente_(clienteId) {
  var visitas = totalVisitas_(clienteId);
  var nivel = getNivel_(visitas);
  var score = calcularScore_(clienteId);
  var st = getStatusScore_(score);
  return { score:score, nivel:nivel, nivelEmoji:getEmojiNivel_(nivel), statusLabel:st.label, statusCor:st.cor };
}

// Disparadores de decisão — thresholds REAIS de produção
function shouldActivateSinal_(clienteId)   { return contarCancelamentos_(clienteId) >= 2 || calcularScore_(clienteId) < 4; }
function shouldFlagRisk_(clienteId)        { return calcularScore_(clienteId) < 5; }
function shouldSuggestRecurrence_(cliente) { if (!cliente) return false; return calcularScore_(cliente[CLI.ID]) >= 7 && diasDesde_(cliente[CLI.ULTIMO_AG]) > 25 && (Number(cliente[CLI.TOTAL])||0) >= 5; }

// ─── INFORMATION PRIORITY ENGINE (IPE) — pesos REAIS de produção ────────────
var IPE_WEIGHTS = {
  faltaHoje:      { score:95, financial:65, label:'risco financeiro direto', icon:'⚠️' },
  vagoPremium:    { score:80, financial:90, label:'receita não capturada',   icon:'📅' },
  vipReativacao:  { score:70, financial:80, label:'LTV em risco',            icon:'💎' },
  waitlistAtiva:  { score:65, financial:55, label:'conversão disponível',    icon:'👥' },
  aniversariante: { score:40, financial:30, label:'fidelização',            icon:'🎂' },
};
function ipeRank_(tipo) { var w = IPE_WEIGHTS[tipo]; return w ? (w.score*0.4 + w.financial*0.6) : 0; }


// ─── COBRANÇA / SINAL (SEÇÃO 34) — modelos A..G via COBRANCA_MODO ────────────
function deveExigirSinal_(cliente, ag) {
  var modo = getSecret_(PROP.COBRANCA_MODO) || 'desativado';
  switch (modo) {
    case 'universal':    return true;
    case 'novatos':      return !cliente || (Number(cliente[CLI.TOTAL])||0) === 0;
    case 'reincidentes': return cliente ? contarFaltas_(cliente[CLI.ID]) >= 1 : false;
    case 'longos':       return (ag.duracao || 0) >= (parseInt(getSecret_(PROP.COBRANCA_DURACAO_MIN)||'60',10));
    case 'premium':      return horarioPremium_(ag.data);
    case 'score':        return cliente ? calcularScore_(cliente[CLI.ID]) < (parseInt(getSecret_(PROP.COBRANCA_SCORE_LIMITE)||'5',10)) : true;
    case 'desativado':
    default:             return false;
  }
}
function horarioPremium_(data) {
  var premium = (getSecret_(PROP.COBRANCA_HORARIOS_PREMIUM) || 'sabado,domingo').toLowerCase();
  var dow = diaSemana_(data).toLowerCase().replace('á','a').replace('ç','c'); // sabado/domingo
  return premium.indexOf(dow) > -1;
}

// ─── MERCADO PAGO — Pix do sinal (POST /v1/payments) + webhook ──────────────
function gerarPixSinal_(agId, valor, nome, tel, email) {
  var token = getSecret_(PROP.MP_ACCESS_TOKEN);
  if (!token) { logErro_('gerarPixSinal', 'MP_ACCESS_TOKEN ausente'); return { erro:'mp_nao_configurado' }; }
  var payload = {
    transaction_amount: Number(valor),
    description: 'Sinal de agendamento — ' + nome,
    payment_method_id: 'pix',
    payer: { email: email || (telLimpo_(tel) + '@cliente.aquino'), first_name: nome },
    external_reference: agId,
    notification_url: (getSecret_('GAS_WEBHOOK_URL') || '') + '?source=mp',
  };
  try {
    var resp = UrlFetchApp.fetch('https://api.mercadopago.com/v1/payments', {
      method:'post', contentType:'application/json',
      headers:{ Authorization:'Bearer '+token, 'X-Idempotency-Key': agId },
      payload: JSON.stringify(payload), muteHttpExceptions:true,
    });
    var data = JSON.parse(resp.getContentText());
    var tdata = data.point_of_interaction && data.point_of_interaction.transaction_data;
    salvarPagamentoId_(agId, String(data.id || ''));
    return {
      paymentId: data.id, status: data.status,
      qrCode: tdata ? tdata.qr_code : null,            // copia-e-cola (nome interno)
      copiaECola: tdata ? tdata.qr_code : null,        // A1: alias que o portal e o WhatsApp leem
      qrCodeBase64: tdata ? tdata.qr_code_base64 : null,
      ticketUrl: tdata ? tdata.ticket_url : null,
    };
  } catch (e) { logErro_('gerarPixSinal', e); return { erro:'falha_mp' }; }
}
function salvarPagamentoId_(agId, payId) { props_().setProperty('pay_' + agId, payId); }

// Webhook do Mercado Pago (notification_url): confirma pagamento → libera agendamento
function processarWebhookMP_(e, body) {
  try {
    var payId = (body && body.data && body.data.id) || (e && e.parameter && e.parameter['data.id']) || (e && e.parameter && e.parameter.id);
    if (!payId) return;
    var token = getSecret_(PROP.MP_ACCESS_TOKEN); if (!token) return;
    var resp = UrlFetchApp.fetch('https://api.mercadopago.com/v1/payments/' + payId,
      { headers:{ Authorization:'Bearer '+token }, muteHttpExceptions:true });
    var pay = JSON.parse(resp.getContentText());
    if (pay.status !== 'approved') return;
    var agId = pay.external_reference;
    // Idempotência: o Mercado Pago reenvia o MESMO webhook várias vezes. Serializa
    // com lock e processa uma só vez — senão duplica financeiro/Calendar/WhatsApp/e-mail.
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) return; // outra execução já está cuidando deste pagamento
    try {
      var r = findRow_(SHEETS.AGENDAMENTOS, AG.ID, agId);
      if (!r) return;
      var o = r.obj;
      if (['pago', 'estornado'].indexOf(String(o[AG_SINAL])) >= 0) return;
      var valorSinal = Number(pay.transaction_amount);
      if (!(valorSinal > 0)) return;
      var sinalRegistrado = getRowsData_(SHEETS.FINANCEIRO).some(function(f){
        return f[2] === 'sinal' && String(f[6]) === String(agId) && f[8] === 'pago';
      });
      if (!sinalRegistrado) {
        var diaRecebimento = diaFinanceiro_(pay.date_approved, tz_()) || hojeISO_();
        sheet_(SHEETS.FINANCEIRO).appendRow([diaRecebimento, 'entrada', 'sinal', 'Sinal recebido', valorSinal, 'Aquino', agId, 'pix', 'pago']);
      }
      // B2: sinal pago em ATRASO de um agendamento já CANCELADO (o sinal expirou, a fila
      // converteu outro cliente, e só então o cliente pagou o Pix antigo). NÃO reconfirma
      // (evita dois confirmados no mesmo horário); marca pago p/
      // idempotência e avisa o dono para tratar estorno/crédito.
      if ([STATUS.CANCELADO, STATUS.FALTOU, STATUS.REALIZADO].indexOf(o[AG.STATUS]) !== -1) {
        setCell_(SHEETS.AGENDAMENTOS, r.rowIndex, AG_SINAL, 'pago');
        notificarDono_('⚠️ Pix pago de agendamento que já saiu da espera de sinal: ' + o[AG.NOME] + ' — ' + o[AG.SERV] + ' em ' + dataBR_(o[AG.DATA]) + ' às ' + o[AG.HORA] + '. Avaliar devolução/crédito do sinal.');
        return;
      }
      if (o[AG.STATUS] === STATUS.AGUARDANDO) setCell_(SHEETS.AGENDAMENTOS, r.rowIndex, AG.STATUS, STATUS.CONFIRMADO);
      setCell_(SHEETS.AGENDAMENTOS, r.rowIndex, AG_SINAL, 'pago');
      var emailCli = '';
      var rc = findClienteByTel_(telLimpo_(o[AG.TEL])); if (rc) emailCli = rc.obj[CLI.EMAIL] || '';
      criarEventoCalendar_(agId, o[AG.DATA], o[AG.HORA], Number(o[AG.DUR])||45, o[AG.NOME], o[AG.SERV], o[AG.TEL], emailCli);
      enviarConfirmacaoWhatsApp_(o[AG.TEL], o[AG.NOME], o[AG.SERV], o[AG.DATA], o[AG.HORA], Number(o[AG.DUR])||45, Number(o[AG.PRECO])||0);
      enviarEmailConfirmacao_(o[AG.TEL], emailCli, o[AG.NOME], o[AG.SERV], o[AG.DATA], o[AG.HORA], Number(o[AG.DUR])||45, Number(o[AG.PRECO])||0);
      notificarDonoNovoAgendamento_(o[AG.NOME], o[AG.SERV], o[AG.DATA], o[AG.HORA]);
    } finally { lock.releaseLock(); }
  } catch (err) { logErro_('processarWebhookMP', err); }
}

// Notifica o dono (SAC_NUMERO) sobre novo agendamento
function notificarDonoNovoAgendamento_(nome, servico, data, horario, para) {
  var dono = telLimpo_(getSecret_(PROP.SAC_NUMERO)); if (!dono) return;
  var quem = (para && String(para).trim()) ? (nome + ' (p/ ' + String(para).trim() + ')') : nome;
  enviarWhatsApp_(dono, '📅 Novo agendamento: ' + quem + ' — ' + servico + ' em ' + dataBR_(data) + ' às ' + horario);
}


// Agenda visual: cria evento ao agendar, remove ao cancelar, e alimenta a
// verificação de disponibilidade em tempo real (folgas/feriados = eventos).

// ─── FILA DE ESPERA INTELIGENTE (SEÇÃO 33) ─────────────────────────────────
function actionRegistrarFila_(b) {
  return comLockOperacao_(function(){ return registrarFilaComCliente_(b); });
}

function registrarFilaComCliente_(b) {
  var tel = telLimpo_(b.telefone || b.tel);
  var data = b.dataDesejada || b.data, hora = b.horarioDesejado || b.horario;
  var servico = (b.servico && typeof b.servico === 'object') ? b.servico.nome : b.servico;
  if (!tel || !data || !hora || !servico) return respostaErro_('dados_invalidos');
  var fila = getRowsData_(SHEETS.FILA_ESPERA);
  var ativas = fila.filter(function(f){ return telLimpo_(f[FE.TEL])===tel && (f[FE.STATUS]===FILA_STATUS.AGUARDANDO || f[FE.STATUS]===FILA_STATUS.NOTIFICADO); });
  if (ativas.length >= 3) return { success:false, error:'Você já tem 3 entradas ativas na fila' };
  var dup = fila.some(function(f){ return telLimpo_(f[FE.TEL])===tel && f[FE.DATA]===data && f[FE.HORA]===hora && (f[FE.STATUS]===FILA_STATUS.AGUARDANDO || f[FE.STATUS]===FILA_STATUS.NOTIFICADO); });
  if (dup) return { success:false, error:'Você já está na fila para este horário' };
  var cli = findClienteByTel_(tel);
  var nome = b.nome || (cli ? cli.obj[CLI.NOME] : '');
  var id = gerarIdFila_();
  sheet_(SHEETS.FILA_ESPERA).appendRow([
    id, cli ? cli.obj[CLI.ID] : '', tel, sanitizar_(nome), sanitizar_(servico),
    data, hora, b.flexibilidadeData || 'mesmo_dia', FILA_STATUS.AGUARDANDO, '', '', nowISO_(),
  ]);
  var posicao = filaInteressados_(data, hora).length;
  return { success:true, posicao:posicao, mensagem:'Você está em ' + posicao + 'º na lista de espera' };
}
function filaInteressados_(data, hora) {
  return getRowsData_(SHEETS.FILA_ESPERA).filter(function(f){
    if (f[FE.STATUS] !== FILA_STATUS.AGUARDANDO) return false;
    var flex = f[FE.FLEX] || 'mesmo_dia';
    if (flex === 'mesmo_dia')    return f[FE.DATA] === data; // F.2: qualquer horário liberado nesse dia conta
    if (flex === 'mesma_semana') return mesmaSemana_(f[FE.DATA], data);
    return true;
  });
}
function mesmaSemana_(d1, d2) {
  var a = new Date(d1 + 'T12:00:00'), b = new Date(d2 + 'T12:00:00');
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return false;
  return Math.abs((a - b) / 86400000) <= 6;
}
function ordenarFila_(itens) {
  var prio = { VIP:1, Ouro:2, Prata:3, Bronze:4 };
  return itens.sort(function(a, b){
    var sa = a[FE.CLI_ID] ? calcularScore_(a[FE.CLI_ID]) : 5;
    var sb = b[FE.CLI_ID] ? calcularScore_(b[FE.CLI_ID]) : 5;
    if ((sa < 3) !== (sb < 3)) return (sa < 3) ? 1 : -1;
    var na = prio[getNivel_(a[FE.CLI_ID] ? totalVisitas_(a[FE.CLI_ID]) : 0)] || 5;
    var nb = prio[getNivel_(b[FE.CLI_ID] ? totalVisitas_(b[FE.CLI_ID]) : 0)] || 5;
    if (na !== nb) return na - nb;
    return new Date(a[FE.CRIADO]) - new Date(b[FE.CRIADO]);
  });
}
function verificarFilaEspera_(data, hora) {
  var candidato = ordenarFila_(filaInteressados_(data, hora)).find(function(item){
    return podeEnviarMensagem_(item[FE.TEL], 'atendimento', 'whatsapp');
  });
  if (candidato) notificarFilaEspera_(candidato, data, hora);
}
function notificarFilaEspera_(item, data, hora) {
  var r = findRow_(SHEETS.FILA_ESPERA, FE.ID, item[FE.ID]); if (!r) return;
  var expira = new Date(Date.now() + 30*60000).toISOString();
  setCell_(SHEETS.FILA_ESPERA, r.rowIndex, FE.STATUS, FILA_STATUS.NOTIFICADO);
  setCell_(SHEETS.FILA_ESPERA, r.rowIndex, FE.NOTIF, nowISO_());
  setCell_(SHEETS.FILA_ESPERA, r.rowIndex, FE.EXPIRA, expira);
  setEstado_(telLimpo_(item[FE.TEL]), { etapa:'AGUARDANDO_FILA', feId:item[FE.ID], data:(data||item[FE.DATA]), hora:(hora||item[FE.HORA]), servico:item[FE.SERV] });
  enviarWhatsApp_(item[FE.TEL],
    item[FE.NOME] + ', abriu um horário! 🎉\n\n📅 ' + dataBR_(data||item[FE.DATA]) + '\n⏰ ' + (hora||item[FE.HORA]) + '\n💈 ' + item[FE.SERV] +
    '\n\nQuer garantir? Responda S para confirmar. Você tem 30 minutos.', 'atendimento');
}
function verificarFilaExpirada() {
  var agora = new Date();
  getRowsData_(SHEETS.FILA_ESPERA).forEach(function(f, i){
    if (f[FE.STATUS] !== FILA_STATUS.NOTIFICADO) return;
    if (!f[FE.EXPIRA] || new Date(f[FE.EXPIRA]) > agora) return;
    setCell_(SHEETS.FILA_ESPERA, i+2, FE.STATUS, FILA_STATUS.EXPIRADO);
    limparEstado_(telLimpo_(f[FE.TEL]));
    verificarFilaEspera_(f[FE.DATA], f[FE.HORA]);
  });
}
function fluxoFilaEspera_(from, texto, estado) {
  if (texto === 'não' || texto === 'nao' || texto === 'n') {
    var rr = findRow_(SHEETS.FILA_ESPERA, FE.ID, estado.feId);
    if (rr) setCell_(SHEETS.FILA_ESPERA, rr.rowIndex, FE.STATUS, FILA_STATUS.RECUSOU);
    limparEstado_(from);
    enviarWhatsApp_(from, 'Sem problemas! Continuamos de olho em novas vagas. 💈');
    return verificarFilaEspera_(estado.data, estado.hora);
  }
  if (KEYWORDS.CONFIRMAR.indexOf(texto) > -1 || texto === 'sim') {
    var jaTem = getAgendamentos_().some(function(a){ return telLimpo_(a[AG.TEL])===from && a[AG.DATA]===estado.data && a[AG.HORA]===estado.hora && a[AG.STATUS]!==STATUS.CANCELADO; });
    if (jaTem) { limparEstado_(from); return enviarWhatsApp_(from, 'Você já tem um agendamento nesse horário 🙂'); }
    var ocupado = getAgendamentos_().some(function(a){ return a[AG.DATA]===estado.data && a[AG.HORA]===estado.hora && a[AG.STATUS]!==STATUS.CANCELADO; });
    if (ocupado) { limparEstado_(from); return enviarWhatsApp_(from, 'Poxa, essa vaga acabou de ser preenchida. Te aviso na próxima!'); }
    var cfg = getConfig_();
    var serv = cfg.servicos.filter(function(s){ return s.nome === estado.servico; })[0] || { nome:estado.servico, duracao:45, preco:0 };
    var clienteRow = findClienteByTel_(from);
    var r = actionAgendamento_({ nome:(clienteRow ? clienteRow.obj[CLI.NOME] : 'Cliente'), telefone:from, data:estado.data, horario:estado.hora, servico:serv });
    if (r.success) {
      var rr2 = findRow_(SHEETS.FILA_ESPERA, FE.ID, estado.feId);
      if (rr2) setCell_(SHEETS.FILA_ESPERA, rr2.rowIndex, FE.STATUS, FILA_STATUS.CONVERTIDO);
      limparEstado_(from);
      return;
    }
    limparEstado_(from);
    return enviarWhatsApp_(from, 'Não consegui concluir agora. Fale com o atendente, por favor.');
  }
  return enviarWhatsApp_(from, 'Responda S para garantir a vaga ou N para recusar.');
}
function gerarIdFila_() {
  var n = getRowsData_(SHEETS.FILA_ESPERA).reduce(function(m,f){ var x=parseInt(String(f[FE.ID]).replace('FE',''),10)||0; return Math.max(m,x); }, 0);
  return 'FE' + ('00' + (n+1)).slice(-3);
}

// ─── GOOGLE CALENDAR ────────────────────────────────────────────────────────
function getCalendar_() {
  var id = getSecret_(PROP.CALENDAR_ID);
  // SEM CALENDAR_ID dedicado NÃO usa o Google pessoal: senão reuniões/lembretes/feriados
  // do dono ocupavam a agenda e o portal mostrava "sem horários". Os atendimentos da
  // planilha já bloqueiam os horários. Para sincronizar com um calendário, crie um só
  // para a barbearia e ponha o ID em CALENDAR_ID (Script Property).
  if (!id) return null;
  try { return CalendarApp.getCalendarById(id); }
  catch (e) { logErro_('getCalendar', e); return null; }
}
// guarda o mapa agendamentoID → eventID em Script Properties (sem mexer no schema)
function salvarEventoId_(agId, eventId) { props_().setProperty('evt_' + agId, eventId); }
function lerEventoId_(agId) { return props_().getProperty('evt_' + agId); }

// ─── Integração com o Google Agenda (configurável pelo painel admin) ────────
// Lê o estado atual do calendário vinculado (id + se está acessível + nome).
function actionCalendarioGet_() {
  var id = getSecret_(PROP.CALENDAR_ID) || '';
  var status = 'desligado', nome = '';
  if (id) {
    try { var c = CalendarApp.getCalendarById(id); if (c) { status = 'ok'; nome = c.getName(); } else { status = 'invalido'; } }
    catch (e) { status = 'invalido'; }
  }
  return { success:true, calendarId:id, status:status, nome:nome };
}
// Salva/valida/remove o CALENDAR_ID. Sem id => desliga (volta a salvar só na planilha).
function actionCalendarioSalvar_(b) {
  var id = String(b.calendarId || '').trim();
  if (!id) { props_().deleteProperty(PROP.CALENDAR_ID); return { success:true, calendarId:'', status:'desligado', nome:'' }; }
  var c = null;
  try { c = CalendarApp.getCalendarById(id); } catch (e) { c = null; }
  if (!c) return { success:false, error:'agenda_nao_encontrada', msg:'Agenda não encontrada ou sem acesso. Confira o ID e se a conta do script tem acesso a ela.' };
  props_().setProperty(PROP.CALENDAR_ID, id);
  return { success:true, calendarId:id, status:'ok', nome:c.getName() };
}

function criarEventoCalendar_(agId, data, horario, duracao, nome, servico, tel, email) {
  var cal = getCalendar_(); if (!cal) return null;
  try {
    var ini = parseDataHora_(data, horario); if (!ini) return null;
    var fim = new Date(ini.getTime() + (duracao || 45) * 60000);
    var opts = {
      description: 'Cliente: ' + nome + '\nTelefone: ' + tel + '\nServiço: ' + servico + '\nAgendamento: ' + agId,
      location: getConfig_().barbearia.endereco || '',
    };
    // convida o cliente como convidado (recebe convite + lembrete do Google) — SEÇÃO 32
    if (email && validarEmail_(email) && podeEnviarMensagem_(tel, 'atendimento', 'email')) {
      opts.guests = email;
      opts.sendInvites = true;
    }
    var ev = cal.createEvent(servico + ' — ' + nome, ini, fim, opts);
    var eid = ev.getId();
    salvarEventoId_(agId, eid);
    return eid;
  } catch (e) { logErro_('criarEventoCalendar', e); return null; }
}

function removerEventoCalendar_(agId) {
  var cal = getCalendar_(); if (!cal) return false;
  try {
    var eid = lerEventoId_(agId);
    if (eid) {
      var ev = cal.getEventById(eid);
      if (ev) { ev.deleteEvent(); props_().deleteProperty('evt_' + agId); return true; }
    }
    // fallback: localizar pelo título/horário do agendamento
    var r = findRow_(SHEETS.AGENDAMENTOS, AG.ID, agId);
    if (r) {
      var ini = parseDataHora_(r.obj[AG.DATA], r.obj[AG.HORA]);
      if (ini) {
        var fim = new Date(ini.getTime() + (Number(r.obj[AG.DUR])||45) * 60000);
        cal.getEvents(ini, fim).forEach(function(ev){ if (idReservaDoEvento_(ev) === String(agId)) ev.deleteEvent(); });
      }
    }
    return true;
  } catch (e) { logErro_('removerEventoCalendar', e); return false; }
}

// intervalos ocupados no Calendar para um dia (em minutos desde 00:00) — bloqueia slots
function idReservaDoEvento_(ev) {
  var match = /(?:^|\n)Agendamento: ([A-Z0-9]+)\s*$/.exec(ev.getDescription() || '');
  return match ? match[1] : '';
}

function intervalosOcupadosCalendar_(data, agendamentos) {
  if (!getSecret_(PROP.CALENDAR_ID)) return [];
  var cal = getCalendar_(); if (!cal) return null;
  try {
    var ini = parseDataHora_(data, '00:00'); if (!ini) return [];
    var fim = new Date(ini.getTime() + 24*3600*1000);
    // IGNORA eventos "o dia todo" (feriados/aniversários/lembretes do Google pessoal
    // NÃO devem zerar a agenda — isso fazia o portal mostrar "sem horários" todo dia).
    // Folga/feriado de verdade agora é pela aba Bloqueios do painel. Só eventos COM
    // hora marcada (atendimentos reais) bloqueiam o intervalo deles.
    var ids = new Set(agendamentos.map(function(a){ return String(a[AG.ID]); }));
    return cal.getEvents(ini, fim)
      // As reservas espelhadas já são consideradas pela planilha, com o profissional correto.
      .filter(function(ev){ return !ev.isAllDayEvent() && !ids.has(idReservaDoEvento_(ev)); })
      .map(function(ev){
        return { ini:Math.max(0, (ev.getStartTime() - ini) / 60000), fim:Math.min(1440, (ev.getEndTime() - ini) / 60000) };
      });
  } catch (e) { logErro_('intervalosOcupadosCalendar', e); return null; }
}

// confirmação pós-agendamento (texto livre — cliente acabou de interagir, dentro da janela)
function enviarConfirmacaoWhatsApp_(tel, nome, servico, data, horario, duracao, preco) {
  var end = getConfig_().barbearia.endereco || '';
  var msg = 'Agendamento confirmado, ' + nome + '! ✅\n\n'
    + '💈 ' + servico + '\n📅 ' + dataBR_(data) + '\n⏰ ' + horario + ' (' + duracao + 'min)\n💰 R$ ' + preco
    + (end ? ('\n📍 ' + end) : '')
    + '\n\nResponda C para confirmar presença ou CANCELAR se precisar desmarcar.';
  return enviarWhatsApp_(tel, msg, 'atendimento');
}

// ── E-mail transacional (SEÇÃO 32) — confirmação via GmailApp/MailApp ────────
// Validação alinhada à SEÇÃO 32.3: vazio é válido (opcional), cap 254 chars.
function validarEmail_(e) {
  var s = String(e || '').trim();
  if (!s) return false;            // p/ guard de envio: sem e-mail = não enviar
  if (s.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}
function emailLimpo_(e) { return String(e || '').trim().toLowerCase(); }

// O convite do Google Calendar (sendInvites:true) JÁ envia um e-mail profissional
// ao cliente (SEÇÃO 32.5). Este envio MailApp é um e-mail extra OPCIONAL e
// desligado por padrão (EMAIL_ATIVO=0). SEÇÃO 39.2: checar cota antes de enviar.
function enviarEmailConfirmacao_(tel, email, nome, servico, data, horario, duracao, preco) {
  if (getSecret_(PROP.EMAIL_ATIVO) !== '1') return false; // desligado por padrão
  email = emailLimpo_(email);
  if (!validarEmail_(email)) return false;
  try { if (MailApp.getRemainingDailyQuota() < 10) { logErro_('enviarEmailConfirmacao', 'cota MailApp < 10 — fallback só WhatsApp'); return false; } } catch (e) {}
  var cfg = getConfig_(), b = cfg.barbearia || {};
  var assunto = 'Agendamento confirmado · ' + (b.nome || 'AQUINO');
  var corpo = ''
    + '<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;border:1px solid #eee;border-radius:14px;overflow:hidden">'
    + '<div style="background:#0f0f0f;color:#c9a84c;padding:20px 24px;font-size:18px;font-weight:bold">' + (b.nome || 'AQUINO Barbearia & Estética') + '</div>'
    + '<div style="padding:24px;color:#222;line-height:1.6">'
    + '<p>Olá, <b>' + nome + '</b>! Seu agendamento está <b style="color:#22C55E">confirmado</b>. ✅</p>'
    + '<table style="width:100%;border-collapse:collapse;margin:16px 0">'
    + linhaEmail_('💈 Serviço', servico) + linhaEmail_('📅 Data', dataBR_(data))
    + linhaEmail_('⏰ Horário', horario + ' (' + duracao + ' min)') + linhaEmail_('💰 Valor', 'R$ ' + preco)
    + (b.endereco ? linhaEmail_('📍 Endereço', b.endereco) : '')
    + '</table>'
    + '<p style="font-size:13px;color:#666">Adicionamos um convite ao seu Google Agenda. Para cancelar, responda nosso WhatsApp.</p>'
    + '</div></div>';
  if (!podeEnviarMensagem_(tel, 'atendimento', 'email')) return false;
  try { MailApp.sendEmail({ to: email, subject: assunto, htmlBody: corpo, name: b.nome || 'AQUINO' }); return true; }
  catch (e) { logErro_('enviarEmailConfirmacao', e); return false; }
}
function linhaEmail_(rotulo, valor) {
  return '<tr><td style="padding:6px 0;color:#888;width:120px">' + rotulo + '</td><td style="padding:6px 0;font-weight:bold">' + valor + '</td></tr>';
}

function parseDataHora_(data, horario) {
  var hh = (String(horario||'').length === 5) ? horario : '00:00';
  var d = new Date(String(data).substring(0,10) + 'T' + hh + ':00');
  return isNaN(d.getTime()) ? null : d;
}

// ─── CONFIG / SERVIÇOS ──────────────────────────────────────────────────────
function getConfig_() { var raw = getSecret_(PROP.CONFIG_JSON); var c; if (!raw) { c = defaultConfig_(); } else { try { c = JSON.parse(raw); } catch (e) { c = defaultConfig_(); } } if (!c.descontos) c.descontos = descontosDefault_(); if (!c.metas) c.metas = metasDefault_(); if (!c.fidelidade || c.fidelidade.janelaDias == null) c.fidelidade = fidelidadeDefault_(); if (!c.sorteio) c.sorteio = sorteioDefault_(); if (!c.projeto) c.projeto = { versao:'v15', modoDemo:true }; if (!c.produtos) c.produtos = []; return c; }
function saveConfig_(cfg) { props_().setProperty(PROP.CONFIG_JSON, JSON.stringify(cfg)); if (Array.isArray(cfg.servicos)) sincronizarServicos_(cfg.servicos); }
function derivarLegacy_(cfg) {
  var dias = cfg.horarios || [];
  var abertos = dias.filter(function(d){ return !d.fechado && d.abre !== '—'; });
  return { horaInicio: abertos.length?abertos[0].abre:'09:00', horaFim: abertos.length?abertos[0].fecha:'19:00',
    intervaloDias: (cfg.operacao&&cfg.operacao.intervaloRetornoDias)||15, diasBloqueados: dias.filter(function(d){return d.fechado;}).map(function(d){return d.dia;}) };
}
function sincronizarServicos_(servicos) {
  var sh = sheet_(SHEETS.SERVICOS); sh.clearContents(); sh.appendRow(HEADERS.SERVICOS);
  servicos.forEach(function(s){ sh.appendRow([s.id, sanitizar_(s.nome), s.preco, s.duracao, s.ativo===false?'NAO':'SIM']); });
}
function nextServicoId_(servicos) { return servicos.reduce(function(m,s){ return Math.max(m, s.id||0); }, Date.now()) + 1; }

// ─── CLIENTES ────────────────────────────────────────────────────────────────
function garantirSchemaClienteIndicacao_() {
  var sh = ss_().getSheetByName(SHEETS.CLIENTES);
  if (!sh) sh = sheet_(SHEETS.CLIENTES);
  var colunasNecessarias = CLI.INDICACAO_EM + 1;
  if (sh.getMaxColumns() < colunasNecessarias) {
    sh.insertColumnsAfter(sh.getMaxColumns(), colunasNecessarias - sh.getMaxColumns());
  }
  var cabecalhos = sh.getRange(1, 1, 1, colunasNecessarias).getValues()[0];
  var ultimaLinha = sh.getLastRow();
  for (var i = 0; i < colunasNecessarias; i++) {
    var esperado = HEADERS.CLIENTES[i];
    if (cabecalhos[i] && cabecalhos[i] !== esperado) return false;
    if (!cabecalhos[i] && ultimaLinha > 1 && !sh.getRange(2, i + 1, ultimaLinha - 1, 1).isBlank()) return false;
  }
  for (var j = 0; j < colunasNecessarias; j++) {
    if (!cabecalhos[j]) sh.getRange(1, j + 1).setValue(HEADERS.CLIENTES[j]);
  }
  return true;
}

function normalizarCodigoIndicacao_(valor) {
  var codigo = String(valor || '').toUpperCase().replace(/\s+/g, '');
  if (!/^AQ-[A-F0-9]{12}$/.test(codigo)) return '';
  return codigo;
}

function gerarCodigoIndicacaoUnico_() {
  var usados = new Set(linhasExistentes_(SHEETS.CLIENTES).slice(1).map(function(row){
    return normalizarCodigoIndicacao_(row[CLI.CODIGO_INDICACAO]);
  }).filter(Boolean));
  for (var tentativa = 0; tentativa < 20; tentativa++) {
    var codigo = 'AQ-' + Utilities.getUuid().replace(/-/g, '').substring(0, 12).toUpperCase();
    if (!usados.has(codigo)) return codigo;
  }
  throw new Error('Não foi possível gerar um código de indicação único.');
}

function resolverIndicadorPorCodigo_(valor) {
  var codigo = normalizarCodigoIndicacao_(valor);
  if (!codigo) return null;
  var rows = linhasExistentes_(SHEETS.CLIENTES).slice(1), porId = Object.create(null), donoCodigo = null;
  rows.forEach(function(row){
    if (row[CLI.ID]) porId[String(row[CLI.ID])] = row;
    if (!donoCodigo && normalizarCodigoIndicacao_(row[CLI.CODIGO_INDICACAO]) === codigo) donoCodigo = row;
  });
  if (!donoCodigo) return null;
  var atual = donoCodigo, vistos = Object.create(null);
  while (atual && atual[CLI.MESCLADO]) {
    var idAtual = String(atual[CLI.ID] || '');
    if (vistos[idAtual]) return null;
    vistos[idAtual] = true;
    atual = porId[String(atual[CLI.MESCLADO])];
  }
  if (!atual || !clienteAtivo_(atual) || ehBloqueado_(atual)) return null;
  return { clienteId:String(atual[CLI.ID]) };
}

function upsertCliente_(nome, tel, dataAg, nascimento, intervaloHint, email, dependentesJSON, foto, origem, indicadorId) {
  if (!garantirSchemaClienteIndicacao_()) return respostaErro_('estrutura_origem_clientes_incompativel');
  var r = findClienteByTel_(tel);
  var intervalo = validarIntervalo_(intervaloHint);
  if (r) {
    var novoTotal = (Number(r.obj[CLI.TOTAL])||0) + 1;
    setCell_(SHEETS.CLIENTES, r.rowIndex, CLI.TOTAL, novoTotal);
    setCell_(SHEETS.CLIENTES, r.rowIndex, CLI.ULTIMO_AG, dataAg); // col E real — nunca lembrete
    if (email && validarEmail_(email) && !r.obj[CLI.EMAIL]) setCell_(SHEETS.CLIENTES, r.rowIndex, CLI.EMAIL, email);
    if (foto) setCell_(SHEETS.CLIENTES, r.rowIndex, CLI.FOTO, foto); // atualiza foto se enviada
    return { id: r.obj[CLI.ID], novo:false, total:novoTotal };
  }
  var id = gerarClienteId_();
  var origemInicial = String(origem || '').toLowerCase();
  if (ORIGENS_CLIENTE.indexOf(origemInicial) < 0) origemInicial = 'portal';
  var indicador = origemInicial === 'indicacao' ? String(indicadorId || '') : '';
  if (origemInicial === 'indicacao' && !indicador) return respostaErro_('codigo_indicacao_invalido');
  var agora = origemInicial ? nowISO_() : '';
  sheet_(SHEETS.CLIENTES).appendRow([
    id, tel, sanitizar_(nome), sanitizar_(formatarNomeAbrev_(nome)), dataAg, 1, intervalo, sanitizar_(nascimento||''), '',
    (email && validarEmail_(email)) ? email : '', dependentesJSON || '', String(foto||''), '', 0, '',
    origemInicial, indicador, agora, gerarCodigoIndicacaoUnico_(), indicador ? agora : '',
  ]);
  return { id:id, novo:true, total:1 };
}

// Marcos por atendimento concluído, independentes do nível por frequência e dos pontos.
var MARCOS_FIDELIDADE = { 5:'FIEL5', 10:'OURO10', 20:'VIP20' };

function realizadoVerificado_(a) {
  if (a[AG.STATUS] !== STATUS.REALIZADO) return null;
  var eventos = parseJSON_(a[AG.PRESENCA_HIST], []);
  var ultimo = Array.isArray(eventos) && eventos[eventos.length - 1];
  return ultimo && ultimo.para === STATUS.REALIZADO ? ultimo : null;
}

function dadosMarcos_(agendamentos) {
  var visitas = Object.create(null), ids = Object.create(null);
  agendamentos.forEach(function(a) {
    var id = a[AG.ID];
    if (id) ids[id] = (ids[id] || 0) + 1;
  });
  agendamentos.forEach(function(a) {
    var clienteId = a[AG.CLI_ID];
    if (clienteId && ids[a[AG.ID]] === 1 && realizadoVerificado_(a))
      visitas[clienteId] = (visitas[clienteId] || 0) + 1;
  });
  var comandas = getRowsData_(SHEETS.COMANDAS);
  var usados = Object.create(null);
  comandas.forEach(function(c) {
    if (c[CM.STATUS] === 'fechada' && c[CM.CUPOM_MARCO])
      usados[c[CM.CLI_ID] + ':' + c[CM.CUPOM_MARCO]] = true;
  });
  return { visitas:visitas, usados:usados, cupons:cuponsComResgates_(comandas), hoje:hojeISO_(), props:marcadoresMarcos_() };
}

function marcadoresMarcos_() {
  // Propaga o estado de revisão só na leitura. As propriedades legadas permanecem intactas.
  var marcadores = props_().getProperties(), destinos = new Map();
  getRowsData_(SHEETS.CLIENTES).forEach(function(c) {
    if (c[CLI.ID] && c[CLI.MESCLADO]) destinos.set(c[CLI.ID], c[CLI.MESCLADO]);
  });
  destinos.forEach(function(_, origem) {
    var id = origem, vistos = new Set();
    while (destinos.has(id)) {
      if (vistos.has(id)) return;
      vistos.add(id);
      id = destinos.get(id);
    }
    Object.keys(MARCOS_FIDELIDADE).forEach(function(marco) {
      if (marcadores['done_marco_' + origem + '_' + marco] === '1') marcadores['done_marco_' + id + '_' + marco] = '1';
    });
  });
  return marcadores;
}

function cuponsComResgates_(comandas) {
  var cupons = Object.create(null), resgates = Object.create(null);
  comandas.forEach(function(c) {
    var codigo = c[CM.CUPOM_SORTEIO] || c[CM.CUPOM_MARCO];
    if (c[CM.STATUS] === 'fechada' && codigo) resgates[codigo] = (resgates[codigo] || 0) + 1;
  });
  getRowsData_(SHEETS.CUPONS).forEach(function(c) {
    c[CP.USO_COUNT] = (Number(c[CP.USO_COUNT]) || 0) + (resgates[c[CP.CODIGO]] || 0);
    cupons[c[CP.CODIGO]] = c;
  });
  return cupons;
}

function progressoMarcos_(clienteId, dados) {
  var visitas = dados.visitas[clienteId] || 0;
  var marcos = Object.keys(MARCOS_FIDELIDADE).map(Number);
  var recompensas = marcos.filter(function(marco) {
    return marco <= visitas || dados.usados[clienteId + ':' + MARCOS_FIDELIDADE[marco]];
  }).map(function(marco) {
    var codigo = MARCOS_FIDELIDADE[marco], c = dados.cupons[codigo];
    var status = 'disponivel';
    if (dados.usados[clienteId + ':' + codigo]) status = 'usada';
    else if (dados.props['done_marco_' + clienteId + '_' + marco] === '1') status = 'em_revisao';
    else if (!cupomDisponivel_(c, dados.hoje) || !(Number(c[CP.VALOR]) > 0)) status = 'indisponivel';
    return { marco:marco, codigo:codigo, status:status, tipo:c ? c[CP.TIPO] : '', valor:c ? Number(c[CP.VALOR]) : 0 };
  });
  return { visitasConcluidas:visitas, proximoMarco:marcos.find(function(marco){ return marco > visitas; }) || null, recompensas:recompensas };
}

function cupomDisponivel_(o, hoje) {
  if (!o || !ehVerdadeiro_(o[CP.ATIVO])) return false;
  var validade = o[CP.VALIDADE] ? diaFinanceiro_(o[CP.VALIDADE], tz_()) : '';
  var limite = Number(o[CP.USO_MAX]) || 0;
  return (!validade || validade >= hoje) && (limite <= 0 || Number(o[CP.USO_COUNT] || 0) < limite);
}

function ehCupomMarco_(codigo) {
  return Object.keys(MARCOS_FIDELIDADE).some(function(m){ return MARCOS_FIDELIDADE[m] === codigo; });
}

function findClienteByTel_(tel) {
  var rows = getRowsData_(SHEETS.CLIENTES);
  var q = telLimpo_(tel); // B5: normaliza a busca (aceita com/sem 55)
  for (var i=0;i<rows.length;i++){ if (clienteAtivo_(rows[i]) && telLimpo_(rows[i][CLI.TEL])===q) return { rowIndex:i+2, obj:rows[i] }; }
  return null;
}
// B5 (OPCIONAL — rodar 1× no editor após publicar): normaliza para o formato com 55 os
// telefones JÁ gravados em Clientes e Agendamentos. NÃO é obrigatório (telLimpo_ já
// normaliza na leitura/comparação), serve só p/ deixar a planilha consistente.
function migrarTelefones55_() {
  var out = { clientes:0, agendamentos:0 };
  var shC = sheet_(SHEETS.CLIENTES), nC = shC.getLastRow();
  for (var i=2;i<=nC;i++){ var cel=shC.getRange(i, CLI.TEL+1); var v=String(cel.getValue()||''); var n=telLimpo_(v); if(n && n!==String(v).replace(/\D/g,'')){ cel.setValue(n); out.clientes++; } }
  var shA = sheet_(SHEETS.AGENDAMENTOS), nA = shA.getLastRow();
  for (var j=2;j<=nA;j++){ var ag=shA.getRange(j, AG.TEL+1); var w=String(ag.getValue()||''); var m=telLimpo_(w); if(m && m!==String(w).replace(/\D/g,'')){ ag.setValue(m); out.agendamentos++; } }
  Logger.log('migrarTelefones55_: ' + JSON.stringify(out));
  return out;
}
function maiorClienteId_(rows) {
  return rows.reduce(function(max, c) {
    return Math.max(max, Number(String(c[CLI.ID]).replace(/^CLI-/,'') || 0) || 0,
      Number(String(c[CLI.MESCLADO]).replace(/^CLI-/,'') || 0) || 0);
  }, 0);
}
function gerarClienteId_() {
  return 'CLI-' + String(maiorClienteId_(getRowsData_(SHEETS.CLIENTES)) + 1).padStart(3, '0');
}
function validarIntervalo_(v) { var n = parseInt(v,10); if (isNaN(n)) return 15; return Math.min(365, Math.max(1, n)); } // 1–365
function formatarNomeAbrev_(nome) {
  var p = String(nome||'').trim().split(/\s+/);
  if (p.length < 2) return p[0] || '';
  return p[0] + ' ' + p[p.length-1].charAt(0).toUpperCase() + '.';
}

// ─── DEPENDENTES (filhos/responsável) ───────────────────────────────────────
// Guardados como JSON na coluna CLI.DEP: [{ "nome":"João", "nascimento":"15/03/2018" }].
// parse tolera vazio/corrompido (devolve []). serializa valida e limita a 12.
function parseDependentes_(raw) {
  if (!raw) return [];
  try {
    var arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(function(d){ return d && d.nome; })
      .map(function(d){ return { nome:String(d.nome).trim(), nascimento:String(d.nascimento||'').trim() }; });
  } catch (e) { return []; }
}
function serializarDependentes_(arr) {
  if (!Array.isArray(arr)) return '';
  var limpos = arr
    .filter(function(d){ return d && String(d.nome||'').trim(); })
    .slice(0, 12)
    .map(function(d){
      var nasc = String(d.nascimento||'').trim();
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(nasc)) nasc = ''; // só aceita DD/MM/AAAA
      return { nome: sanitizar_(String(d.nome).trim()).slice(0,60), nascimento: nasc };
    });
  return limpos.length ? JSON.stringify(limpos) : '';
}

// ─── FINANCEIRO (schema canônico 9 colunas) ─────────────────────────────────
function registrarFinanceiro_(data, valor, servico, abrev, agId) {
  if (!valor) return;
  sheet_(SHEETS.FINANCEIRO).appendRow([ data, 'entrada', 'servico', sanitizar_(servico + ' — ' + abrev), valor, 'Aquino', agId, 'pendente', 'pendente' ]);
}

// ─── PLANILHAS (genérico) ───────────────────────────────────────────────────
function ss_()    { return SpreadsheetApp.getActiveSpreadsheet(); }
function props_() { return PropertiesService.getScriptProperties(); }
function sheet_(name) { var sh = ss_().getSheetByName(name); if (!sh) { sh = ss_().insertSheet(name); sh.appendRow(HEADERS[keyOf_(name)]); } return sh; }
function keyOf_(name) { for (var k in SHEETS) if (SHEETS[k]===name) return k; return null; }
function getRowsRaw_(name) { return sheet_(name).getDataRange().getValues(); }
function getRowsData_(name) { var v = getRowsRaw_(name); return v.length<2 ? [] : v.slice(1); }
function getClientes_()     { return getRowsData_(SHEETS.CLIENTES).filter(clienteAtivo_); }
function getAgendamentos_() { return getRowsData_(SHEETS.AGENDAMENTOS); }
function findRow_(name, colIdx, value) {
  var rows = getRowsData_(name);
  for (var i=0;i<rows.length;i++){ if ((name !== SHEETS.CLIENTES || clienteAtivo_(rows[i])) && String(rows[i][colIdx])===String(value)) return { rowIndex:i+2, obj:rows[i] }; }
  return null;
}
function setCell_(name, rowIndex, colIdx, value) { sheet_(name).getRange(rowIndex, colIdx+1).setValue(value); }

// ─── UTILIDADES ──────────────────────────────────────────────────────────────
function json_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function parseBody_(e) { if (e && e.postData && e.postData.contents) { try { return JSON.parse(e.postData.contents); } catch (err) {} } return (e && e.parameter) ? e.parameter : {}; }
function gerarIdAgendamento_() { return Utilities.getUuid().replace(/-/g,'').substring(0,8).toUpperCase(); }
function now_()     { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm'); }
function nowISO_()  { return Utilities.formatDate(new Date(), 'UTC', "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'"); }
function hojeISO_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }
function tz_()      { return Session.getScriptTimeZone() || 'America/Sao_Paulo'; }
// B5: normaliza para o formato internacional do WhatsApp. O site salva o número BR
// SEM o 55 (10-11 dígitos); o webhook da Meta entrega COM 55 (12-13). Prefixar o 55
// nos números BR de 10-11 dígitos faz cadastro×bot casarem e garante a entrega na
// Graph API (que exige formato internacional). Não-BR (já com DDI, 12+ díg) passam intactos.
function telLimpo_(t){ var d=String(t||'').replace(/\D/g,''); if(!d) return ''; if(d.length>=12 && d.slice(0,2)==='55') return d; if(d.length===10||d.length===11) return '55'+d; return d; }
function toMin_(s) { var p = String(s).split(':'); return (parseInt(p[0],10)||0)*60 + (parseInt(p[1],10)||0); }
function fromMin_(m){ var h=Math.floor(m/60), mm=m%60; return (h<10?'0':'')+h+':'+(mm<10?'0':'')+mm; }
function diaSemana_(iso){ var d=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado']; var x=iso?new Date(iso+'T12:00:00'):new Date(); return d[x.getDay()]; }
// A10: NÃO usar Utilities.formatDate p/ nomes de dia/mês — o locale do GAS sai em
// INGLÊS ("Tuesday, 26 de May", confirmado em export real de produção). Monta em
// pt-BR a partir do diaSemana_ + tabela de meses.
function dataBR_(iso){ if(!iso) return ''; var s=String(iso).substring(0,10); var d=new Date(s+'T12:00:00'); if(isNaN(d.getTime())) return String(iso); var M=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez']; return diaSemana_(s)+', '+('0'+d.getDate()).slice(-2)+' de '+M[d.getMonth()]; }
function diasDesde_(quando){ if(!quando) return 999; var d=new Date(String(quando).replace(' ','T').substring(0,10)+'T12:00:00'); if(isNaN(d.getTime())) return 999; return Math.floor((Date.now()-d.getTime())/86400000); }
// LGPD (spec 29.9): telefones nos logs ficam mascarados — 553198*****39
function mascararTel_(s){ return String(s||'').replace(/\d{10,13}/g, function(m){ return m.slice(0,6) + '*****' + m.slice(-2); }); }
function logErro_(ctx, err){ try { var sh = sheet_(SHEETS.LOG); sh.appendRow([now_(),'ERRO',mascararTel_(ctx),mascararTel_(String(err&&err.message?err.message:err))]); if (sh.getLastRow() > 5000) sh.deleteRows(2, 2000); } catch(e){} } // auto-cap: Log nunca incha a planilha
// Observabilidade de negócio (SEÇÃO 41.4) — evento append-only na aba Metricas
function registrarMetrica_(tipo, valor, contexto){ try { sheet_(SHEETS.METRICAS).appendRow([nowISO_(), tipo, valor, JSON.stringify(contexto||{})]); } catch(e){} }

// ─── SETUP ────────────────────────────────────────────────────────────────────
function setupScriptProperties() {
  var p = props_();
  var defaults = {};
  defaults[PROP.SITE_TOKEN]  = p.getProperty(PROP.SITE_TOKEN)  || 'TROQUE-token-site-longo-aleatorio';
  defaults[PROP.ADMIN_KEY]   = p.getProperty(PROP.ADMIN_KEY)   || 'TROQUE-senha-admin';
  defaults[PROP.VERIFY_TOKEN]= p.getProperty(PROP.VERIFY_TOKEN)|| 'barber2025aquino';
  // Coexistência: '1' = mesmo número (app + Cloud API, humano atende no app);
  // '0' = dois números (bot na API + SAC_NUMERO separado). Padrão: '0'.
  if (!p.getProperty('MODO_COEXISTENCIA')) defaults['MODO_COEXISTENCIA'] = '0';
  // Cobrança (SEÇÃO 34): MVP = Modelo A (desativado). Trocar p/ universal|novatos|reincidentes|premium|longos|score
  if (!p.getProperty(PROP.COBRANCA_MODO))        defaults[PROP.COBRANCA_MODO] = 'desativado';
  if (!p.getProperty(PROP.COBRANCA_PERCENTUAL))  defaults[PROP.COBRANCA_PERCENTUAL] = '30';
  if (!p.getProperty(PROP.COBRANCA_DURACAO_MIN)) defaults[PROP.COBRANCA_DURACAO_MIN] = '60';
  if (!p.getProperty(PROP.COBRANCA_SCORE_LIMITE))defaults[PROP.COBRANCA_SCORE_LIMITE] = '5';
  if (!p.getProperty(PROP.COBRANCA_HORARIOS_PREMIUM)) defaults[PROP.COBRANCA_HORARIOS_PREMIUM] = 'sabado,domingo';
  // E-mail transacional (SEÇÃO 32): desligado por padrão. Ative com '1' + EMAIL_DONO p/ alertas.
  if (!p.getProperty(PROP.EMAIL_ATIVO)) defaults[PROP.EMAIL_ATIVO] = '0';
  // RBAC (SEÇÃO 23): BARBEIRO_KEY e RECEPCAO_KEY são opcionais (deixe vazio = só admin).
  // MP_ACCESS_TOKEN, GAS_WEBHOOK_URL, SITE_URL → preencher manualmente p/ ativar Pix
  if (!p.getProperty(PROP.CONFIG_JSON)) defaults[PROP.CONFIG_JSON] = JSON.stringify(defaultConfig_());
  // WHATSAPP_TOKEN, PHONE_NUMBER_ID, META_APP_SECRET, SAC_NUMERO, TEMPLATES_ATIVOS, GOOGLE_MAPS_LINK → preencher manualmente
  p.setProperties(defaults, false);
  Logger.log('Script Properties OK. ALTERE SITE_TOKEN e ADMIN_KEY e preencha as chaves da Meta.');
}
function setupSheets() {
  for (var k in SHEETS) { var name=SHEETS[k]; var sh=ss_().getSheetByName(name)||ss_().insertSheet(name); sh.clearContents(); sh.appendRow(HEADERS[k]); }
  sincronizarServicos_(defaultConfig_().servicos);
  Logger.log('Abas criadas: ' + Object.keys(SHEETS).map(function(k){return SHEETS[k];}).join(', '));
}
function verificarSinalExpirado() {
  return comLockOperacao_(verificarSinalExpiradoComLock_);
}
function verificarSinalExpiradoComLock_() {
  // SPEC 3.5 / §8 — sinal não pago em 30min: cancela, libera o slot, avisa o cliente e chama a fila.
  var agora = Date.now();
  var LIMITE_MS = 30 * 60000; // 30 minutos
  getRowsData_(SHEETS.AGENDAMENTOS).forEach(function(a, i){
    if (a[AG.STATUS] !== STATUS.AGUARDANDO) return;
    var criado = a[AG.CRIADO] ? new Date(a[AG.CRIADO]).getTime() : 0;
    if (!criado || (agora - criado) < LIMITE_MS) return;
    setCell_(SHEETS.AGENDAMENTOS, i + 2, AG.STATUS, STATUS.CANCELADO);
    removerEventoCalendar_(a[AG.ID]);              // libera o slot (se houver evento)
    verificarFilaEspera_(a[AG.DATA], a[AG.HORA]);  // notifica o 1º da fila
    var tel = telLimpo_(a[AG.TEL]);
    if (tel) enviarWhatsApp_(tel, 'Olá! Sua reserva de ' + a[AG.SERV] + ' em ' + dataBR_(a[AG.DATA]) + ' às ' + a[AG.HORA] + ' foi cancelada porque o sinal não foi pago em 30 minutos. O horário já foi liberado — se ainda quiser, é só agendar de novo. 💈', 'atendimento');
  });
}

function criarTriggers() {
  ScriptApp.getProjectTriggers().forEach(function(t){ ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('verificarLembretes').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('verificarFeedback').timeBased().everyHours(1).create(); // NPS após conclusão registrada
  ScriptApp.newTrigger('registrarFaltas').timeBased().atHour(12).everyDays(1).create();
  ScriptApp.newTrigger('verificarLembrete5Dias').timeBased().atHour(9).everyDays(1).create();
  ScriptApp.newTrigger('verificarReativacao').timeBased().atHour(10).everyDays(1).create();
  ScriptApp.newTrigger('verificarFilaExpirada').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('verificarSinalExpirado').timeBased().everyMinutes(5).create(); // P0-4: cancela aguardando_sinal nao pago em 30min
  ScriptApp.newTrigger('reenviarPendentes').timeBased().everyMinutes(30).create(); // robustez (SEÇÃO 39)
  ScriptApp.newTrigger('backupSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(3).create(); // backup Drive
  Logger.log('Triggers criados.');
}

function repararContagens() {
  var shC = sheet_(SHEETS.CLIENTES);
  var ags = getAgendamentos_(); // linhas de dados (sem cabeçalho)

  // Conta agendamentos NÃO cancelados, por ClienteID e por telefone
  var porCli = {}, porTel = {};
  ags.forEach(function (a) {
    if (a[AG.STATUS] === STATUS.CANCELADO) return;
    var cid = a[AG.CLI_ID];
    if (cid) porCli[cid] = (porCli[cid] || 0) + 1;
    var tel = telLimpo_(a[AG.TEL]);
    if (tel) porTel[tel] = (porTel[tel] || 0) + 1;
  });

  var dados = shC.getDataRange().getValues(); // inclui a linha de cabeçalho (índice 0)
  var corrigidos = 0;
  var detalhes = [];

  for (var i = 1; i < dados.length; i++) {
    var row = dados[i];
    if (!clienteAtivo_(row)) continue;

    var cid = row[CLI.ID];
    var tel = telLimpo_(row[CLI.TEL]);
    var correto = (porCli[cid] != null) ? porCli[cid] : (porTel[tel] || 0);

    var atual = row[CLI.TOTAL];
    var atualEhInteiroSao = (typeof atual === 'number' && isFinite(atual) &&
                             atual >= 0 && atual <= 5000 && Math.floor(atual) === atual);

    // Só reescreve se o valor atual estiver errado/corrompido
    if (!atualEhInteiroSao || atual !== correto) {
      shC.getRange(i + 1, CLI.TOTAL + 1).setValue(correto);
      corrigidos++;
      detalhes.push(cid + ' (' + tel + '): ' + JSON.stringify(atual) + '  ->  ' + correto);
    }
  }

  Logger.log('✅ Clientes corrigidos: ' + corrigidos);
  detalhes.forEach(function (l) { Logger.log(l); });
  return { corrigidos: corrigidos, detalhes: detalhes };
}

