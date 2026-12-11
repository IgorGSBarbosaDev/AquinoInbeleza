import { useState, useEffect, useCallback, useRef, useId, createContext, useContext } from "react";
import "./admin.css";
import "./clientes-page.css";
import "./loyalty-page.css";
import "./crm-page.css";
import "./system-page.css";
import {
  Card as ShadcnCard,
  CardAction as ShadcnCardAction,
  CardContent as ShadcnCardContent,
  CardDescription as ShadcnCardDescription,
  CardHeader as ShadcnCardHeader,
  CardTitle as ShadcnCardTitle,
} from "./components/ui/card.jsx";

// ═══════════════════════════════════════════════════════════════════════════
// AQUINO Barbearia & Estética — Painel de Gestão
// Sistema de agendamento, CRM, fidelidade e financeiro.
//
// Configuração: credenciais via variáveis de ambiente (.env.local).
//   VITE_GAS_URL    → endpoint do backend (Google Apps Script)
//   VITE_SITE_TOKEN → token de origem entre o site e o backend
// Sem backend configurado, o painel roda em modo de demonstração.
//
// © AQUINO. Todos os direitos reservados.
// ═══════════════════════════════════════════════════════════════════════════

// ─── SYSTEM RHYTHM ────────────────────────────────────────────────────────
const M = {
  micro:  "120ms cubic-bezier(0.22, 1, 0.36, 1)",
  base:   "220ms cubic-bezier(0.22, 1, 0.36, 1)",
  enter:  "380ms cubic-bezier(0.22, 1, 0.36, 1)",
  spring: "360ms cubic-bezier(0.34, 1.56, 0.64, 1)",
  curve:  "cubic-bezier(0.22, 1, 0.36, 1)",
};
const S = { xs:4, sm:8, md:12, lg:16, xl:20, xxl:24, xxxl:32 };
const R = { sm:5, md:8, lg:10, xl:12, xxl:16, pill:999 };

// ─── DESIGN SYSTEM ────────────────────────────────────────────────────────
const SHARED = {
  fontAdmin:  "'DM Sans', system-ui, sans-serif",
  fontClient: "'Manrope', system-ui, sans-serif",
  fontMono:   "'JetBrains Mono', 'Fira Code', monospace",
};

// ─── ENV · CREDENCIAIS ────────────────────────────────────────────────────
// Nenhum segredo fica fixo no código. Tudo vem de import.meta.env.
// Crie um arquivo .env.local (ver .env.example) e adicione ao .gitignore.
const readEnv = (k, fallback = "") => {
  try {
    if (typeof import.meta !== "undefined" && import.meta.env && import.meta.env[k] != null)
      return import.meta.env[k];
  } catch (e) {}
  try {
    if (typeof process !== "undefined" && process.env && process.env[k] != null)
      return process.env[k];
  } catch (e) {}
  return fallback;
};
// VITE_GAS_URL    → endpoint /exec do Google Apps Script
// VITE_SITE_TOKEN → token de origem site↔backend
// A senha de admin (ADMIN_KEY) vive SÓ no backend (Script Properties) e é
// validada no servidor — nunca trafega no front.
const ENV = {
  GAS_URL:    readEnv("VITE_GAS_URL", ""),
  SITE_TOKEN: readEnv("VITE_SITE_TOKEN", "aq2025site"),
  hasBackend: !!readEnv("VITE_GAS_URL", ""),
};

// ─── API CLIENT · GAS (contrato real do backend v6) ───────────────────────
// Ações documentadas no doPost/doGet do Codigo_v6.gs:
//   GET  ?action=slots|verificarCliente|meusAgendamentos|dashboard|morningBriefing
//   POST {action: agendamento|cancelar|salvarConfig|dashboard|morningBriefing|validarSenha}
// Sem VITE_GAS_URL → modo demonstração: resolve com dados mock (sem rede).
const api = {
  get base() { return ENV.GAS_URL; },
  get token() { return ENV.SITE_TOKEN; },
  async _get(params) {
    if (!ENV.hasBackend) return { _demo: true };
    const qs = new URLSearchParams({ ...params, token: api.token }).toString();
    const r = await fetch(`${api.base}?${qs}`);
    return r.json();
  },
  async _post(body) {
    if (!ENV.hasBackend) return { _demo: true };
    const r = await fetch(api.base, {
      method: "POST",
      body: JSON.stringify({ token: api.token, ...body }),
    });
    return r.json();
  },
  // login admin: o GAS valida a key e devolve o dashboard se correta
  login:        (key) => api._post({ action: "dashboard", key }),
  dashboard:    (key) => api._post({ action: "dashboard", key }),
  briefing:     (key) => api._post({ action: "morningBriefing", key }),
  metricas:     (key, dias = 30) => api._post({ action: "metricas", key, dias }),
  verificarCliente: (tel) => api._get({ action: "verificarCliente", tel }),
  meusAgendamentos: (tel) => api._get({ action: "meusAgendamentos", tel }),
  slots:    (data, duracao) => api._get({ action: "slots", data, duracao }),
  agendar:  (payload) => api._post({ action: "agendamento", requestId: `req_${Date.now()}_${Math.random().toString(36).slice(2,9)}`, ...payload }),
  // v5: criação manual de agendamento pelo painel (origem admin → backend pula antecedência e sinal)
  agendarManual: (key, payload) => api._post({ action: "agendamento", origem: "admin", key, requestId: `adm_${Date.now()}_${Math.random().toString(36).slice(2,8)}`, ...payload }),
  // B1: o cancelamento do painel vai como admin (origem+key) → o backend permite ao DONO
  // cancelar mesmo dentro da janela de 12h (a regra continua valendo para o cliente).
  cancelar: (agendamentoId, tel) => api._post({ action: "cancelar", agendamentoId, tel, origem: "admin", key: adminKeyStore.get() }),
  // A4: registro manual de presença/falta pelo painel (admin) — permite marcar no-show
  marcarPresenca: (key, agendamentoId) => api._post({ action: "marcarPresenca", key, agendamentoId }),
  marcarFalta:    (key, agendamentoId) => api._post({ action: "marcarFalta", key, agendamentoId }),
  // salvarConfig: payload EXATO aceito pelo GAS (Script Properties)
  salvarConfig: (key, config) => api._post({ action: "salvarConfig", key, config }),
  // P1-1: lê a config rica do backend (fonte da verdade do portal) p/ o painel abrir sincronizado
  getConfig: () => api._get({ action: "getConfig" }),
  // F.3 blacklist + F.2 leitura da fila (admin — exigem ADMIN_KEY)
  clienteBloquear: (key, tel, bloquear) => api._post({ action: "clienteBloquear", key, tel, bloquear }),
  // v10: exclui o cliente do cadastro (agendamentos/financeiro ficam como histórico)
  clienteExcluir: (key, tel) => api._post({ action: "clienteExcluir", key, tel }),
  listarFila: (key) => api._post({ action: "listarFila", key }),
  // v5: importação de clientes (CSV) — clientes = [{nome,telefone,nascimento,email}]
  importarClientes: (key, clientes) => api._post({ action: "importarClientes", key, clientes }),
  // v5: estorno do sinal (Mercado Pago) de um agendamento
  estornarSinal: (key, agendamentoId) => api._post({ action: "estornarSinal", key, agendamentoId }),
  // v6: ERP — caixa, comanda e cupons (admin)
  caixaStatus:  (key) => api._post({ action: "caixaStatus", key }),
  caixaAbrir:   (key, valorAbertura) => api._post({ action: "caixaAbrir", key, valorAbertura }),
  caixaFechar:  (key, valorFechamento) => api._post({ action: "caixaFechar", key, valorFechamento }),
  caixaSangria: (key, valor, motivo) => api._post({ action: "caixaSangria", key, valor, motivo }),
  comandaCriar: (key, telefone, nome) => api._post({ action: "comandaCriar", key, telefone, nome }),
  comandaAtualizar: (key, id, itens, desconto) => api._post({ action: "comandaAtualizar", key, id, itens, desconto }),
  comandaFechar: (key, id, formaPagamento, cupom, gorjeta, fiado) => api._post({ action: "comandaFechar", key, id, formaPagamento, cupom, gorjeta, fiado }),
  fiadoListar: (key) => api._post({ action: "fiadoListar", key }),
  fiadoQuitar: (key, comandaId, formaPagamento) => api._post({ action: "fiadoQuitar", key, comandaId, formaPagamento }),
  comandaListar: (key) => api._post({ action: "comandaListar", key }),
  cupomListar:  (key) => api._post({ action: "cupomListar", key }),
  cupomSalvar:  (key, cupom) => api._post({ action: "cupomSalvar", key, ...cupom }),
  cupomValidar: (key, codigo, total) => api._post({ action: "cupomValidar", key, codigo, total }),
  // v7: comissão (relatório) + resgate de pontos
  comissao: (key, mes) => api._post({ action: "comissao", key, mes }),
  metasPainel: (key, mes) => api._post({ action: "metasPainel", key, mes }),
  resumoMensal: (key, mes) => api._post({ action: "resumoMensal", key, mes }),
  pontosResgatar: (key, clienteId, pontos, motivo) => api._post({ action: "pontosResgatar", key, clienteId, pontos, motivo }),
  // v8: bloqueios de horário (folga/feriado)
  bloqueioListar: (key) => api._post({ action: "bloqueioListar", key }),
  bloqueioCriar: (key, bloqueio) => api._post({ action: "bloqueioCriar", key, ...bloqueio }),
  bloqueioRemover: (key, id) => api._post({ action: "bloqueioRemover", key, id }),
  // v10: integração com o Google Agenda (admin) — para onde os agendamentos vão
  calendarioGet:    (key) => api._post({ action: "calendarioGet", key }),
  calendarioSalvar: (key, calendarId) => api._post({ action: "calendarioSalvar", key, calendarId }),
  // extensões de contrato (degradam p/ modo demo sem backend):
  reagendar:     (agendamentoId, novoHorario, tel) => api._post({ action: "reagendar", agendamentoId, novoHorario, tel }),
  enviarLembrete:(tel, clienteId) => api._post({ action: "enviarLembrete", tel, clienteId }),
  enviarSinal:   (tel, clienteId, valor) => api._post({ action: "enviarSinal", tel, clienteId, valor }),
  // F.5: campanha em lote — o painel envia as mensagens já renderizadas [{tel, texto}]
  campanha:      (key, mensagens) => api._post({ action: "campanha", key, mensagens }),
  // ping: usado pelo botão "Testar conexão GAS" no Sistema
  ping: async () => {
    if (!ENV.hasBackend) return { ok: false, demo: true, ms: 0 };
    const t0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
    try {
      const r = await api._get({ action: "ping" });
      const ms = Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0);
      return { ok: !r?._demo, ms, raw: r };
    } catch (e) { return { ok: false, error: String(e?.message || e) }; }
  },
};

// ─── PERSISTÊNCIA (P0) · STORE localStorage ───────────────────────────────
const LS_PREFIX = "aquino_v9_";
const lsGet = (key, fallback) => {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch (e) { return fallback; }
};
const lsSet = (key, val) => {
  try { localStorage.setItem(LS_PREFIX + key, JSON.stringify(val)); } catch (e) {}
};
const lsClearAll = () => {
  try {
    Object.keys(localStorage)
      .filter(k => k.startsWith(LS_PREFIX))
      .forEach(k => localStorage.removeItem(k));
  } catch (e) {}
};

// Store reativo minimalista (subscribe/snapshot) — sem libs externas.
const makeStore = (key, initial) => {
  let state = lsGet(key, initial);
  const subs = new Set();
  return {
    get: () => state,
    set: (next) => {
      state = typeof next === "function" ? next(state) : next;
      lsSet(key, state);
      subs.forEach(fn => fn());
    },
    subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
  };
};

// ─── CONFIG · DADOS DE OPERAÇÃO DA BARBEARIA (P0 — ConfigPage) ─────────────
const DEFAULT_CONFIG = {
  barbearia: {
    nome: "Aquino Barbearia & Estética",
    cidade: "Ipatinga · MG",
    endereco: "Av. 28 de Abril, 1200 — Centro",
    telefone: "(31) 99999-0000",
    logoUrl: "",
    instagram: "https://www.instagram.com/aquino.inbeleza",
    google: "https://maps.app.goo.gl/ZPYyxRyc32MxKHCT7",
    facebook: "https://www.facebook.com/aquino.inbeleza/",
  },
  servicos: [
    { id: 1, nome: "Corte",          preco: 45, duracao: 45,  ativo: true },
    { id: 2, nome: "Corte + Barba",  preco: 65, duracao: 90,  ativo: true },
    { id: 3, nome: "Barba",          preco: 30, duracao: 30,  ativo: true },
    { id: 4, nome: "Combo VIP",      preco: 90, duracao: 120, ativo: true },
    { id: 5, nome: "Sobrancelha",    preco: 20, duracao: 15,  ativo: true },
  ],
  horarios: [
    { dia: "Segunda", abre: "09:00", fecha: "19:00", fechado: false },
    { dia: "Terça",   abre: "09:00", fecha: "19:00", fechado: false },
    { dia: "Quarta",  abre: "09:00", fecha: "19:00", fechado: false },
    { dia: "Quinta",  abre: "09:00", fecha: "20:00", fechado: false },
    { dia: "Sexta",   abre: "09:00", fecha: "20:00", fechado: false },
    { dia: "Sábado",  abre: "08:00", fecha: "18:00", fechado: false },
    { dia: "Domingo", abre: "—",     fecha: "—",     fechado: true  },
  ],
  operacao: {
    slotMin: 15,             // intervalo mínimo entre horários (min)
    antecedencia: 60,        // antecedência mínima p/ agendar (min)
    sinalPct: 30,            // % de sinal antecipado
    cancelamentoH: 12,       // janela de cancelamento s/ multa (h)
    intervaloRetornoDias: 15,// recorrência: intervalo ideal de retorno (dias) → GAS INTERVALO_RETORNO
    antecedenciaMaxDias: 365,// antecedência máxima p/ agendar (dias) — ano todo
    comissaoPct: 50,         // % de comissão do profissional (relatório de comissões)
  },
  // ── Descontos por múltiplos serviços ── escada % editável; o portal mostra a economia ao cliente.
  // % derivadas da média dos combos reais do AQUINO (2 svc ~10-13%, 3 svc ~15-17%).
  descontos: {
    ativo: true,
    mostrarCliente: true,
    excluirVariaveis: true,  // serviços "a partir de"/"sob consulta" não contam nem recebem desconto
    teto: 20,                // % máximo
    escada: [ { qtd: 2, pct: 10 }, { qtd: 3, pct: 15 }, { qtd: 4, pct: 18 } ],
  },
  // ── Metas de vendas da equipe ── meta da loja + por barbeiro, níveis e ranking no painel.
  metas: {
    ativo: true,
    metaLojaMes: 0,        // R$ — meta da loja no mês (0 = sem meta da loja)
    metaBarbeiroMes: 0,    // R$ — meta padrão por barbeiro (se o barbeiro não tiver a própria)
    niveis: [ { nome: "Bronze", pct: 60 }, { nome: "Prata", pct: 85 }, { nome: "Ouro", pct: 100 } ],
    premios: { Bronze: "", Prata: "", Ouro: "" },
  },
  // Barbeiros/profissionais — add/editar/excluir no painel. Cliente escolhe no agendamento.
  barbeiros: [
    { id: 1, nome: "Vinícius Aquino", ativo: true },
  ],
  // ── Fidelidade ── tudo editável pelo painel; "ativo:false" oculta do cliente.
  // ── Fidelidade do cliente POR FREQUÊNCIA (janela móvel) ──
  // O nível mede a rotina nos últimos `janelaDias` (não o total acumulado): sobe quem mantém a
  // frequência e CAI quem começa a faltar. `intervaloDias` = rotina alvo de cada nível.
  fidelidade: {
    ativo: true,                 // liga/desliga o programa inteiro (oculta do cliente)
    rebaixamentoAtivo: true,     // liga/desliga a queda de nível
    janelaDias: 90,              // janela móvel de medição
    quedaSumicoDias: 30,         // sumiu mais que isso sem vir → cai 1 nível
    niveis: [
      { id:3, label:"Ouro",   icon:"✦", cor:"#C18A3D", intervaloDias:7,  min:12, beneficios:["Fila VIP","Bônus 5%","Desconto na barba"] },
      { id:2, label:"Prata",  icon:"◆", cor:"#9aa0a6", intervaloDias:15, min:6,  beneficios:["Desconto 5%","Bônus mensal"] },
      { id:1, label:"Bronze", icon:"○", cor:"#B0814F", intervaloDias:30, min:0,  beneficios:["Programa básico"] },
    ],
    rebaixamento: { faltas: 1, dias: 15 }, // legado (fallback do cálculo antigo por visitas)
    recompensas: [
      { id:1, marco:"5ª visita",  descricao:"Sobrancelha grátis", icon:"🎁", ativo:true },
      { id:2, marco:"10ª visita", descricao:"20% off no Combo",    icon:"✦",  ativo:true },
      { id:3, marco:"20ª visita", descricao:"Corte cortesia",      icon:"👑", ativo:true },
    ],
  },
  // ── Sorteio de prêmios por avaliação (BarberMeta) ── começa DESLIGADO; some prêmios e pesos.
  sorteio: {
    ativo: false,
    premios: [
      { nome:"10% de desconto no próximo corte", peso:50 },
      { nome:"Sobrancelha grátis",               peso:30 },
      { nome:"Combo com 20% off",                peso:15 },
      { nome:"Corte cortesia",                   peso:5  },
    ],
  },
  // ── Central do Projeto (aba DEMO/template) ── checklist vivo: o que já está pronto, o que
  // falta pra lançar e o backlog. Editável e salvo — serve de MODELO para projetos futuros.
  projeto: {
    versao: "v15",
    modoDemo: true,            // marca este build como "versão de criação / template"
    prontos: [
      "Agendamento online multi-serviço", "Desconto por múltiplos serviços", "Portal logado 24h",
      "Documentos legais publicados (LGPD)", "Anti-fraude de preço (servidor)", "Bot WhatsApp (menu/NPS/lembretes)",
      "4+ estrelas → Google Reviews", "Caixa / Comanda / Cupons / Pontos", "Comissão por barbeiro",
      "Metas de venda + ranking + link do barbeiro", "Níveis do cliente por frequência", "Sorteio de prêmios",
      "Resumo mensal", "Fila de espera", "Bloqueios de horário", "PWA (instalável)", "Telefones mascarados (LGPD)",
      "Gorjeta na comanda", "Fiado / crédito do cliente", "Controle de estoque de produtos",
    ],
    lancamento: [
      { id:"backend",  label:"Publicar o backend (Apps Script → Nova versão)", feito:false },
      { id:"frontend", label:"Publicar o frontend (GitHub → Vercel)", feito:false },
      { id:"seed",     label:"Rodar seedDadosReais()", feito:false },
      { id:"triggers", label:"Rodar criarTriggers() (9 gatilhos)", feito:false },
      { id:"senha",    label:"Trocar senha do Google + ativar 2FA", feito:false },
      { id:"tokens",   label:"Trocar ADMIN_KEY + SITE_TOKEN + VERIFY_TOKEN", feito:false },
      { id:"apagar",   label:"Apagar IMPLANTAÇÃO TOTAL.txt + SITE.zip (tinham a senha)", feito:false },
      { id:"whatsapp", label:"WhatsApp Meta: 6 templates aprovados + aquecer o número", feito:false },
      { id:"calendar", label:"Vincular CALENDAR_ID dedicado (aba Google Agenda)", feito:false },
      { id:"mp",       label:"Mercado Pago: MP_ACCESS_TOKEN + GAS_WEBHOOK_URL (se cobrar sinal)", feito:false },
      { id:"props",    label:"Properties: SITE_URL, SAC_NUMERO, GOOGLE_MAPS_LINK", feito:false },
      { id:"smoke",    label:"Rodar os 8 smoke tests em aba anônima", feito:false },
      { id:"logo",     label:"Definir logo + link de avaliação no Google", feito:false },
    ],
    backlog: [
      { id:"mes",         label:"Agenda: visão Mês + arrastar-e-soltar", feito:false },
      { id:"recorrencia", label:"Recorrência automática de agendamento", feito:false },
      { id:"rbac",        label:"Esconder menus por perfil (RBAC na tela)", feito:false },
      { id:"financeiro",  label:"Gráfico do Financeiro com dados reais", feito:false },
      { id:"marcos",      label:"Marcos (5ª/10ª/20ª) por comparecimento, não por agendamento", feito:false },
      { id:"sorteiocup",  label:"Sorteio → gerar cupom automático", feito:false },
      { id:"pollsinal",   label:"Portal: confirmar pagamento do sinal ao vivo (polling)", feito:false },
      { id:"duplicatas",  label:"Mesclar clientes duplicados", feito:false },
      { id:"cpf",         label:"Ficha: CPF + 'Indicado por' (indicação)", feito:false },
      { id:"anamnese",    label:"Anamnese com assinatura", feito:false },
      { id:"sumido45",    label:"Fluxo 'cliente sumido 45+ dias'", feito:false },
      { id:"botbotoes",   label:"Bot com menu de botões (Meta interativo)", feito:false },
      { id:"otp",         label:"OTP na área do cliente (proteger dados)", feito:false },
      { id:"giftcard",    label:"Gift card / clube de assinatura / cashback", feito:false },
      { id:"happyhour",   label:"Happy hour / desconto em horário ocioso", feito:false },
      { id:"precoprof",   label:"Preço e duração do serviço por profissional", feito:false },
      { id:"gaptime",     label:"Folga automática entre atendimentos (gap time)", feito:false },
      { id:"totem",       label:"Totem de autoatendimento (check-in na chegada)", feito:false },
      { id:"noshow",      label:"Cobrança automática de no-show (falta)", feito:false },
      { id:"optout",      label:"Opt-out granular (bloquear só mensagens automáticas)", feito:false },
      { id:"flyer",       label:"Gerador de posts para redes (digital flyer)", feito:false },
      { id:"editorprog",  label:"Editor de agendamento progressivo no botão +", feito:false },
      { id:"automacoes",  label:"Automações configuráveis (ligar/desligar disparos + horários)", feito:false },
      { id:"recursos",    label:"Recursos/salas (cadeiras) para a estética", feito:false },
      { id:"antecip",     label:"Antecipação de recebíveis (V3)", feito:false },
      { id:"push",        label:"Web Push remoto (precisa VAPID + provedor)", feito:false },
      { id:"nfe",         label:"NF-e (sem automação grátis p/ MEI)", feito:false },
      { id:"multi",       label:"Multiunidade (outra arquitetura)", feito:false },
    ],
  },
  // Produtos à venda (estoque) — editáveis no painel; baixa automática ao fechar a comanda.
  produtos: [],
};
const configStore = makeStore("config", DEFAULT_CONFIG);

// Helpers de fidelidade — usados pelo painel E pela área do cliente (fonte única)
const getFidelidade = () => {
  const f = (configStore.get() || {}).fidelidade || DEFAULT_CONFIG.fidelidade;
  // retrocompat: se faltar algum campo (config salva antiga), completa com o default
  return { ...DEFAULT_CONFIG.fidelidade, ...f,
    niveis: (f.niveis && f.niveis.length) ? f.niveis : DEFAULT_CONFIG.fidelidade.niveis,
    recompensas: (f.recompensas && f.recompensas.length) ? f.recompensas : DEFAULT_CONFIG.fidelidade.recompensas,
    rebaixamento: { ...DEFAULT_CONFIG.fidelidade.rebaixamento, ...(f.rebaixamento||{}) },
  };
};
// nível do cliente CONFORME os mínimos editados no painel (não mais "chumbado")
const nivelPorVisitas = (visitas) => {
  const niveis = [...getFidelidade().niveis].sort((a,b)=>b.min-a.min); // maior min primeiro
  return niveis.find(n => (visitas||0) >= n.min) || niveis[niveis.length-1];
};
// rebaixamento real: conta quantos níveis cair pelas faltas recentes
const aplicarRebaixamento = (nivelLabel, faltasRecentes) => {
  const f = getFidelidade();
  if (!f.rebaixamentoAtivo) return nivelLabel;
  const regra = f.rebaixamento || { faltas:1, dias:15 };
  if (!regra.faltas || (faltasRecentes||0) < regra.faltas) return nivelLabel;
  const degraus = Math.floor((faltasRecentes||0) / regra.faltas);
  const ordenados = [...f.niveis].sort((a,b)=>a.min-b.min); // do menor pro maior
  const idx = ordenados.findIndex(n => n.label === nivelLabel);
  if (idx === -1) return nivelLabel;
  const novoIdx = Math.max(0, idx - degraus);
  return ordenados[novoIdx].label;
};

// hook simples para assinar o store em componentes
const useStore = (store) => {
  const [, force] = useState(0);
  useEffect(() => store.subscribe(() => force(n => n + 1)), [store]);
  return store.get();
};

// ─── EXPORT · CSV + PDF REAIS (P1) ────────────────────────────────────────
const toCSV = (headers, rows) => {
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = headers.map(esc).join(";");
  const body = rows.map(r => r.map(esc).join(";")).join("\n");
  return "\uFEFF" + head + "\n" + body; // BOM p/ Excel PT-BR
};
const downloadBlob = (filename, content, mime = "text/csv;charset=utf-8") => {
  try {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch (e) { return false; }
};
const exportCSV = (filename, headers, rows) => downloadBlob(filename, toCSV(headers, rows));
const exportPDF = (titulo, headers, rows) => {
  // PDF via janela de impressão nativa (sem dependências).
  try {
    const w = window.open("", "_blank", "width=820,height=900");
    if (!w) return false;
    const th = headers.map(h => `<th>${h}</th>`).join("");
    const tr = rows.map(r => `<tr>${r.map(c => `<td>${c ?? ""}</td>`).join("")}</tr>`).join("");
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${titulo}</title>
      <style>
        *{font-family:'DM Sans',system-ui,sans-serif;color:#1a1a1a}
        body{padding:32px}
        h1{font-size:18px;margin:0 0 4px}
        .sub{color:#888;font-size:11px;margin-bottom:18px}
        table{width:100%;border-collapse:collapse;font-size:12px}
        th{text-align:left;text-transform:uppercase;font-size:9px;letter-spacing:.06em;color:#888;border-bottom:2px solid #222;padding:8px 6px}
        td{padding:8px 6px;border-bottom:1px solid #eee}
        tr:nth-child(even) td{background:#fafafa}
      </style></head><body>
      <h1>${titulo}</h1>
      <div class="sub">AQUINO Barbearia & Estética · gerado em ${new Date().toLocaleString("pt-BR")}</div>
      <table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>
      <script>window.onload=()=>{window.print();}<\/script>
      </body></html>`);
    w.document.close();
    return true;
  } catch (e) { return false; }
};

// ─── PALETA · TEMA ESCURO / CLARO (v9.4) ──────────────────────────────────
// As cores são lidas via o Proxy `A`, que devolve a paleta do tema ATIVO em
// tempo de render. Ao trocar o tema, o app re-renderiza (AppInner/ThemeStyle
// assinam o themeStore) e as ~780 referências A.xxx mudam de uma vez — sem
// precisar editar componente nenhum. Os tons de destaque (azul/ciano/verde/…)
// são IDÊNTICOS nos dois temas de propósito: só fundos, bordas e textos mudam.
// v11: identidade AQUINO no painel — preto + dourado (mesma elegância do portal
// do cliente). "blue"/"cyan" viram tons de latão/champanhe; os semânticos
// (verde=ok, âmbar=aviso, vermelho=erro) continuam universais.
const PAL_DARK = {
  bg0:"#0B0A08", bg1:"#11100C", bg2:"#171511", bg3:"#1E1B15", bg4:"#28231A",
  border:"#262117", borderHi:"#3A3322",
  textPri:"#EDE8DF", textSec:"#A4977F", textMuted:"#5C5240",
  blue:"#C18A3D", blueHi:"#D8A55C",
  cyan:"#E0B775",
  green:"#4ADE80",
  amber:"#F59E0B", red:"#F87171", purple:"#A78BFA",
};
const PAL_LIGHT = {
  bg0:"#F4F1EA", bg1:"#FFFFFF", bg2:"#FAF7F1", bg3:"#F0EBE1", bg4:"#E4DCCB",
  border:"#E6DFD0", borderHi:"#CFC3AB",
  textPri:"#2A2418", textSec:"#6E6149", textMuted:"#A2937A",
  blue:"#A06E2A", blueHi:"#B8853F",
  cyan:"#8F6A28",
  green:"#16A34A",
  amber:"#D97706", red:"#DC2626", purple:"#7C3AED",
};
const PALETTES = { dark: PAL_DARK, light: PAL_LIGHT };
const themeStore = makeStore("admin_theme", "dark");
const isLight = () => themeStore.get() === "light";
const toggleTheme = () => themeStore.set(isLight() ? "dark" : "light");
const A = new Proxy({}, { get: (_t, k) => (PALETTES[themeStore.get()] || PAL_DARK)[k] });

const C = {
  bg0:"#0C0C0C", bg1:"#111111", bg2:"#171717", bg3:"#1F1F1F",
  gold:"#C9A84C", bronze:"#D4A35A",
  white:"#EEECE7", muted:"#6B6560", border:"#242424",
};

const NIVEL_COLOR = { VIP:A.cyan, Ouro:A.amber, Prata:A.textSec, Bronze:"#B0814F" };

// ─── BEHAVIORAL ENGINE v2 ─────────────────────────────────────────────────
const BE = {
  calcScore(c) {
    let s = 10;
    const cancel = c.cancelamentos ?? 0;
    const dias   = c.diasSemVisitar ?? 0;
    if (dias > 60) s -= 4; else if (dias > 30) s -= 2;
    if (cancel > 2) s -= 3; else if (cancel > 0) s -= 1;
    if (c.visitas > 20) s += 2; else if (c.visitas > 10) s += 1;
    return Math.max(0, Math.min(10, s));
  },
  calcNivel(v) {
    // usa os mínimos editáveis do painel (fonte única), não valores chumbados
    try { return nivelPorVisitas(v).label; } catch(e) {
      if (v >= 20) return "Diamond VIP"; if (v >= 12) return "Ouro";
      if (v >= 6)  return "Prata"; return "Bronze";
    }
  },
  prioridade(score) {
    if (score >= 8) return { label:"Confiável", color:A.green };
    if (score >= 6) return { label:"Normal",    color:A.cyan };
    if (score >= 4) return { label:"Atenção",   color:A.amber };
    if (score >= 2) return { label:"Risco",     color:A.red };
    return              { label:"Crítico",   color:A.red };
  },
  shouldSuggestRecurrence: (c) => BE.calcScore(c) >= 7 && (c.diasSemVisitar ?? 0) > 25 && c.visitas >= 5,
  shouldActivateSinal: (c)     => (c.cancelamentos ?? 0) >= 2 || BE.calcScore(c) < 4,
  shouldFlagRisk: (c)          => BE.calcScore(c) < 5,
};

// ─── INFORMATION PRIORITY ENGINE ──────────────────────────────────────────
const IPE = {
  WEIGHTS: {
    faltaHoje:    { score:95, financial:65 },
    vagoPremium:  { score:80, financial:90 },
    vipReativacao:{ score:70, financial:80 },
    waitlistAtiva:{ score:65, financial:55 },
  },
  rank(tipo) {
    const w = IPE.WEIGHTS[tipo]; if (!w) return 0;
    return (w.score * 0.4) + (w.financial * 0.6);
  },
  resolve(events, max = 3) {
    return [...events].sort((a, b) => IPE.rank(b.tipo) - IPE.rank(a.tipo)).slice(0, max);
  },
};

// ─── SUGGESTION GOVERNANCE ENGINE ─────────────────────────────────────────
const createGovernance = () => {
  const dismissed = new Set();
  const ignored   = new Map();
  return {
    shouldShow(id) {
      if (dismissed.has(id)) return false;
      return (ignored.get(id) ?? 0) < 2;
    },
    dismiss(id) { dismissed.add(id); },
    ignore(id)  { ignored.set(id, (ignored.get(id) ?? 0) + 1); },
  };
};

// ─── DB CENTRALIZADO ──────────────────────────────────────────────────────
const DB_RAW = {
  clientes: [
    { id:1,  nome:"Carlos Mendes",  diasSemVisitar:5,  visitas:22, cancelamentos:0, gasto:1480, proximo:"Hoje 09:30" },
    { id:2,  nome:"João Souza",     diasSemVisitar:12, visitas:13, cancelamentos:0, gasto:845,  proximo:"Hoje 14:00" },
    { id:3,  nome:"Rafael Torres",  diasSemVisitar:8,  visitas:7,  cancelamentos:1, gasto:455,  proximo:"Hoje 15:30" },
    { id:4,  nome:"Pedro Alves",    diasSemVisitar:28, visitas:6,  cancelamentos:1, gasto:295,  proximo:"Amanhã 11:00" },
    { id:5,  nome:"Marcos Duarte",  diasSemVisitar:45, visitas:4,  cancelamentos:3, gasto:145,  proximo:"Hoje 15:30" },
    { id:6,  nome:"Lucas Ferreira", diasSemVisitar:38, visitas:18, cancelamentos:0, gasto:1680, proximo:"—" },
    { id:7,  nome:"André Braga",    diasSemVisitar:22, visitas:9,  cancelamentos:2, gasto:580,  proximo:"—" },
    { id:8,  nome:"Bruno Campos",   diasSemVisitar:3,  visitas:10, cancelamentos:0, gasto:650,  proximo:"Amanhã 09:00" },
    { id:9,  nome:"Felipe Gomes",   diasSemVisitar:15, visitas:4,  cancelamentos:0, gasto:185,  proximo:"—" },
    { id:10, nome:"Roberto Melo",   diasSemVisitar:7,  visitas:8,  cancelamentos:1, gasto:510,  proximo:"Hoje 17:00" },
    { id:11, nome:"Thiago Lima",    diasSemVisitar:20, visitas:3,  cancelamentos:0, gasto:140,  proximo:"—" },
    { id:12, nome:"Diego Rocha",    diasSemVisitar:9,  visitas:15, cancelamentos:0, gasto:1120, proximo:"Amanhã 10:00" },
  ],
  agenda: [
    { id:1, hora:"08:00", nome:"Carlos Mendes",  servico:"Corte + Barba",      status:"realizado",  duracao:90,  valor:65,  clienteId:1 },
    { id:2, hora:"09:30", nome:"João Souza",      servico:"Corte",              status:"confirmado", duracao:45,  valor:45,  clienteId:2 },
    { id:3, hora:"11:00", nome:"Pedro Alves",     servico:"Barba",              status:"aguardando", duracao:30,  valor:30,  clienteId:4 },
    { id:4, hora:"13:00", nome:"—",               servico:"Intervalo",          status:"intervalo",  duracao:60,  valor:0,   clienteId:null },
    { id:5, hora:"14:00", nome:"Rafael Torres",   servico:"Corte + Sobrancelha",status:"confirmado", duracao:60,  valor:55,  clienteId:3 },
    { id:6, hora:"15:30", nome:"Marcos Duarte",   servico:"Corte",              status:"risco",      duracao:45,  valor:45,  clienteId:5 },
    { id:7, hora:"17:00", nome:"Roberto Melo",    servico:"Combo VIP",          status:"confirmado", duracao:120, valor:90,  clienteId:10 },
    { id:8, hora:"18:30", nome:"—",               servico:"Vago",               status:"vago",       duracao:45,  valor:45,  clienteId:null },
  ],
  waitlist: [
    { id:1, nome:"Felipe Gomes",  horario:"Hoje 15:30",   servico:"Corte",       clienteId:9,  ttl:18, posicao:1 },
    { id:2, nome:"Roberto Melo",  horario:"Hoje 15:30",   servico:"Corte",       clienteId:10, ttl:null, posicao:2 },
    { id:3, nome:"Thiago Lima",   horario:"Amanhã 14:00", servico:"Corte+Barba", clienteId:11, ttl:null, posicao:3 },
    { id:4, nome:"Diego Rocha",   horario:"Amanhã 09:00", servico:"Combo VIP",   clienteId:12, ttl:null, posicao:4 },
    { id:5, nome:"André Braga",   horario:"Amanhã 10:30", servico:"Corte",       clienteId:7,  ttl:null, posicao:5 },
  ],
  financeiro: {
    hoje:   { faturado:487, meta:600, servicos:7 },
    semana: { dias:["Seg","Ter","Qua","Qui","Sex","Sáb"], valores:[380,450,620,510,550,487] },
    mes:    { faturado:11420, meta:14000, ticket:64.8, recorrencia:72 },
    servicos:[
      { nome:"Corte",         qtd:89, valor:4005, pct:35 },
      { nome:"Corte + Barba", qtd:54, valor:3510, pct:30.7 },
      { nome:"Combo VIP",     qtd:28, valor:2520, pct:22 },
      { nome:"Barba",         qtd:47, valor:1410, pct:12.3 },
    ],
  },
};

const HIST_SAMPLE = [
  { d:"03 Mai", s:"Corte",        v:45 },
  { d:"18 Abr", s:"Corte + Barba", v:65 },
  { d:"02 Abr", s:"Barba",        v:30 },
  { d:"20 Mar", s:"Corte",        v:45 },
];
const lembreteLabel = (dias) => {
  if (dias <= 2)  return "Há 2 dias";
  if (dias <= 7)  return "Há 1 semana";
  if (dias <= 30) return "Há ~1 mês";
  return "Nunca enviado";
};
const MOCK_DB = {
  ...DB_RAW,
  clientes: DB_RAW.clientes.map(c => ({
    ...c,
    score: BE.calcScore(c),
    nivel: BE.calcNivel(c.visitas),
    ultimoLembrete: lembreteLabel(c.diasSemVisitar ?? 0),
    historico: HIST_SAMPLE.slice(0, Math.max(2, Math.min(4, Math.round((c.visitas ?? 4) / 5)))),
  })),
};

// ─── DADOS AO VIVO (v9.4) · backend real × demonstração ───────────────────
// `MOCK_DB` (acima) é o conjunto de DEMONSTRAÇÃO. Em produção, o login com a
// ADMIN_KEY traz os dados REAIS do backend (action=dashboard); eles são
// adaptados ao MESMO formato do MOCK_DB e guardados em `liveDataStore`. O
// Proxy `DB` devolve os dados reais quando existem, senão cai no MOCK_DB.
// Resultado: TODAS as telas passam a usar dados reais sem ser editadas uma a
// uma — basta o painel montar depois do login (o que já acontece).
const makeMemStore = (initial) => {
  let state = initial; const subs = new Set();
  return {
    get: () => state,
    set: (n) => { state = typeof n === "function" ? n(state) : n; subs.forEach(f => f()); },
    subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
  };
};
const liveDataStore = makeMemStore(null);  // null → modo demonstração (usa MOCK_DB). Não persiste (privacidade).
const adminKeyStore  = makeStore("adminKey", "");  // a chave fica só no dispositivo do dono
const DB = new Proxy({}, { get: (_t, k) => (liveDataStore.get() || MOCK_DB)[k] });

// Converte a resposta de action=dashboard para o formato interno (igual ao MOCK_DB).
const adaptDashboard = (r) => {
  const clientes = (r.clientes || []).map(c => ({
    id: c.clienteID,
    nome: c.nome,
    telefone: c.telefone,
    visitas: Number(c.totalVisitas) || 0,
    diasSemVisitar: Number(c.diasDesde) || 0,
    cancelamentos: Number(c.cancelamentos) || 0,
    gasto: Number(c.gasto) || 0,            // dashboard ainda não envia gasto total → 0
    proximo: c.proximo || "—",              // idem próximo agendamento por cliente
    score: (c.score != null ? Number(c.score) : 0),
    nivel: c.nivel || BE.calcNivel(Number(c.totalVisitas) || 0),
    nivelEmoji: c.nivelEmoji,
    statusCor: c.statusCor,
    risco: !!c.risco,
    ultimoLembrete: c.ultimoLembrete ? String(c.ultimoLembrete) : "Nunca enviado",
    historico: Array.isArray(c.historico) ? c.historico.map(h=>({ d: String(h.data||"").split("-").reverse().join("/"), s: h.servico, v: Number(h.preco)||0 })) : [],  // F.4: histórico real
    bloqueado: !!c.bloqueado,               // F.3: cliente bloqueado (blacklist)
    pontos: Number(c.pontos) || 0,          // v7: saldo de pontos de fidelidade
    fidelidade: c.fidelidade || null,       // nível por frequência (janela móvel) — p/ o badge na lista
  }));
  const agenda = (r.agenda || []).map(a => ({
    id: a.id,
    hora: a.horario,
    nome: a.nome,
    servico: a.servico,
    status: a.status,
    valor: Number(a.preco) || 0,
    duracao: a.duracao || 45,
    clienteId: a.clienteId ?? null,
    sinalStatus: a.sinalStatus || "",   // v5: ''|pendente|pago|estornado
    obs: a.obs || "",
  }));
  const k = r.kpis || {};
  return {
    clientes,
    agenda,
    waitlist: MOCK_DB.waitlist,             // sem endpoint de waitlist ainda → demonstração
    financeiro: {
      ...MOCK_DB.financeiro,
      hoje: { faturado: Number(k.faturadoHoje) || 0, meta: MOCK_DB.financeiro.hoje.meta, servicos: Number(k.agendamentosHoje) || 0 },
    },
    _kpis: {
      faturadoHoje:     Number(k.faturadoHoje) || 0,
      agendamentosHoje: Number(k.agendamentosHoje) || 0,
      confirmados:      Number(k.confirmados) || 0,
      totalClientes:    Number(k.totalClientes) || clientes.length,
    },
  };
};

// Contexto leve de SESSÃO: modo (demo/real), perfil, atualizar e sair.
const LiveCtx = createContext(null);
const useLive = () => useContext(LiveCtx) || { mode:"demo", perfil:null, permissoes:null, refresh:()=>{}, logout:()=>{} };

// ─── KEYFRAMES ────────────────────────────────────────────────────────────
const KEYFRAMES = `
  @keyframes shimmer {
    0%   { background-position: -500px 0; }
    100% { background-position:  500px 0; }
  }
  @keyframes fadeUp {
    from { opacity:0; transform:translateY(7px); }
    to   { opacity:1; transform:translateY(0); }
  }
  @keyframes fadeDown {
    from { opacity:0; transform:translateY(-7px); }
    to   { opacity:1; transform:translateY(0); }
  }
  @keyframes scaleIn {
    from { opacity:0; transform:scale(0.94); }
    to   { opacity:1; transform:scale(1); }
  }
  @keyframes slideIn {
    from { opacity:0; transform:translateX(14px); }
    to   { opacity:1; transform:translateX(0); }
  }
  @keyframes slideInLeft {
    from { opacity:0; transform:translateX(-14px); }
    to   { opacity:1; transform:translateX(0); }
  }
  @keyframes pageEnter {
    0%   { opacity:0; transform:translateY(5px) scale(0.995); filter:blur(1px); }
    100% { opacity:1; transform:translateY(0)   scale(1);     filter:blur(0);   }
  }
  @keyframes pulse {
    0%, 100% { opacity:1; }
    50% { opacity:0.4; }
  }
  @keyframes toastIn {
    from { opacity:0; transform:translateY(14px) scale(0.96); }
    to   { opacity:1; transform:translateY(0) scale(1); }
  }
  @keyframes toastOut {
    from { opacity:1; transform:translateY(0) scale(1); }
    to   { opacity:0; transform:translateY(-8px) scale(0.96); }
  }
  @keyframes overlayIn {
    from { opacity:0; }
    to   { opacity:1; }
  }
  * { box-sizing:border-box; }
  *::-webkit-scrollbar { width:5px; height:5px; }
  *::-webkit-scrollbar-track { background:transparent; }
`;

// ─── TOAST SYSTEM ─────────────────────────────────────────────────────────

const ToastCtx = createContext(null);
const useToast = () => useContext(ToastCtx);

const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);
  const addToast = useCallback((msg, color=A.green, icon="check") => {
    const id = Date.now();
    setToasts(t=>[...t, { id, msg, color, icon }]);
    setTimeout(()=>setToasts(t=>t.filter(x=>x.id!==id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={addToast}>
      {children}
      <div className="aq-toasts" role="status" style={{
        position:"fixed", bottom:S.xxl, right:S.xxl,
        zIndex:9999, display:"flex", flexDirection:"column", gap:S.sm,
        pointerEvents:"none",
      }}>
        {toasts.map(t=>(
          <div key={t.id} style={{
            display:"flex", alignItems:"center", gap:S.sm,
            background:A.bg3, border:`1px solid ${t.color}30`,
            borderRadius:R.lg, padding:"10px 16px",
            boxShadow:`0 8px 24px #00000066, 0 0 0 1px ${t.color}18`,
            animation:"toastIn 240ms cubic-bezier(0.22,1,0.36,1) both",
            minWidth:220, maxWidth:320,
          }}>
            <div style={{width:6,height:6,borderRadius:"50%",background:t.color,boxShadow:`0 0 6px ${t.color}88`,flexShrink:0}}/>
            <span style={{color:A.textPri,fontSize:11,fontWeight:600,flex:1}}>{t.msg}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
};

// ─── GLOBAL SEARCH ────────────────────────────────────────────────────────
const AdminDialog = ({ title, onClose, children, variant = "", busy = false }) => {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog.showModal();
    dialog.querySelector("[data-initial-focus]")?.focus();
    return () => {
      dialog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog ref={ref} className={`aq-dialog ${variant}`} aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={event => { if (!busy && event.target === event.currentTarget) onClose(); }}>
      <div className="aq-dialog-frame">
        <header className="aq-dialog-header">
          <h2 id={titleId}>{title}</h2>
          <button className="aq-icon-btn" aria-label="Fechar" type="button" disabled={busy} onClick={onClose}><Ico n="close" size={20}/></button>
        </header>
        {children}
      </div>
    </dialog>
  );
};

const SearchModal = ({ agenda, onClose, onNavigate }) => {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const normalized = query.trim().toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
  const records = [
    ...agenda.filter(slot => slot.nome && slot.nome !== "—").map(slot => ({
      id: slot.id, label: slot.nome, detail: `${slot.hora} · ${slot.servico}`, nav: "agenda", icon: "calendar",
    })),
    ...DB.clientes.map(client => ({ label: client.nome, detail: "Cadastro de cliente", nav: "clients", icon: "clients" })),
  ];
  const pages = ADMIN_NAV.flatMap(group => group.items).map(page => ({ ...page, nav: page.id, id: null, detail: "Página do painel" }));
  const results = normalized
    ? [...records, ...pages].filter(item => `${item.label} ${item.detail}`.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "").includes(normalized)).slice(0, 12)
    : pages.filter(page => ["dash", "agenda", "clients", "waitlist"].includes(page.nav));

  const openResult = item => onNavigate(item.nav, item.nav === "agenda" ? item.id : null);
  return (
    <AdminDialog title="Buscar no painel" variant="aq-search-dialog" onClose={onClose}>
      <div className="aq-dialog-body">
        <input className="aq-input" data-initial-focus aria-label="Buscar cliente, horário ou página" placeholder="Nome, horário ou página…" value={query}
          onChange={event => { setQuery(event.target.value); setSelected(0); }}
          onKeyDown={event => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const next = Math.max(0, Math.min(results.length - 1, selected + (event.key === "ArrowDown" ? 1 : -1)));
              setSelected(next);
              event.currentTarget.parentElement.querySelectorAll(".aq-result")[next]?.scrollIntoView({ block: "nearest" });
            }
            if (event.key === "Enter" && results[selected]) {
              event.preventDefault();
              openResult(results[selected]);
            }
          }}/>
        <div className="aq-result-list">
          {results.map((item, index) => (
            <button type="button" className="aq-result" data-selected={selected === index} key={`${item.nav}-${index}`} onClick={() => openResult(item)}>
              <Ico n={item.icon} size={19}/><span><strong>{item.label}</strong><small>{item.detail}</small></span>
            </button>
          ))}
          {!results.length && <p className="aq-empty" role="status">Nenhum resultado para “{query}”.</p>}
        </div>
      </div>
    </AdminDialog>
  );
};

// ─── NOTIFICATIONS PANEL ──────────────────────────────────────────────────
const NOTIFS_DATA = [
  { id:1, icon:"warning", tone:"red",    title:"Marcos Duarte — risco de falta",   sub:"15:30 · Score 4 · 2 cancelamentos",  time:"agora",    unread:true },
  { id:2, icon:"spark",   tone:"purple", title:"Horário 18:30 vago · Fila pronta", sub:"Diego Rocha e André Braga aguardam",   time:"14 min",   unread:true },
  { id:3, icon:"star",    tone:"cyan",   title:"Lucas Ferreira — VIP reativação",  sub:"38 dias sem visitar · R$ 1.680 gasto", time:"1h",       unread:true },
  { id:4, icon:"check",   tone:"green",  title:"Carlos Mendes — atendimento ok",   sub:"Corte + Barba · R$ 65 · 08:00",        time:"3h",       unread:false },
  { id:5, icon:"zap",     tone:"amber",  title:"Meta do dia: 81% atingida",        sub:"R$ 487 de R$ 600",                     time:"5h",       unread:false },
];

const NotificationsPanel = ({ notifications, setNotifications, onClose }) => {
  const unread = notifications.filter(item => item.unread).length;
  const markRead = id => setNotifications(items => items.map(item =>
    id == null || item.id === id ? { ...item, unread: false } : item));
  return (
    <AdminDialog title="Notificações" variant="aq-notification-dialog" onClose={onClose}>
      <div className="aq-dialog-body">
        <div className="aq-notification-tools">
          <span role="status">{unread ? `${unread} por ler` : "Nenhuma nova"}</span>
          {unread > 0 && <button className="aq-btn aq-quiet" type="button" onClick={() => markRead(null)}>Marcar todas como lidas</button>}
        </div>
        {notifications.map(item => (
          <button className="aq-result aq-notification" type="button" key={item.id} data-unread={item.unread} aria-disabled={!item.unread}
            onClick={() => item.unread && markRead(item.id)}>
            <Ico n={item.icon} size={19} color={A[item.tone]}/>
            <span><strong>{item.title}</strong><small>{item.sub}</small></span>
            <small>{item.unread && "Nova · "}{item.time}</small>
          </button>
        ))}
        {!notifications.length && <p className="aq-empty">As notificações em tempo real ainda não estão disponíveis.</p>}
      </div>
    </AdminDialog>
  );
};

const Skeleton = ({ w="100%", h=14, r=R.sm, style:sx={} }) => (
  <div style={{
    width:w, height:h, borderRadius:r, flexShrink:0,
    background:`linear-gradient(90deg, ${A.bg3} 25%, ${A.bg4} 50%, ${A.bg3} 75%)`,
    backgroundSize:"500px 100%",
    animation:"shimmer 1.5s ease-in-out infinite",
    ...sx,
  }} />
);

const useLoader = (delay=800) => {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLoaded(true), delay); return () => clearTimeout(t); }, [delay]);
  return loaded;
};

// ─── DYNAMIC DATE HELPER (v7 fix: não mais hardcoded) ─────────────────────
const useLiveTime = () => {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);
  return now;
};

const formatDateBR = (date) => {
  const dias = ["Domingo","Segunda","Terça","Quarta","Quinta","Sexta","Sábado"];
  const meses = ["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];
  return `${dias[date.getDay()]}, ${date.getDate()} ${meses[date.getMonth()]}`;
};

// ─── ÁTOMOS ───────────────────────────────────────────────────────────────
const Badge = ({ color=A.cyan, children, dot, size="sm" }) => (
  <span style={{
    display:"inline-flex", alignItems:"center", gap:4,
    background:`${color}14`, color,
    border:`1px solid ${color}28`,
    borderRadius:R.sm,
    padding:size==="sm"?"2px 7px":"3px 10px",
    fontSize:size==="sm"?10:11,
    fontWeight:600, letterSpacing:"0.025em", whiteSpace:"nowrap", lineHeight:1.5,
  }}>
    {dot && <span style={{ width:5, height:5, borderRadius:"50%", background:color, flexShrink:0 }} />}
    {children}
  </span>
);

const ScoreDot = ({ score, showLabel=false }) => {
  const pr = BE.prioridade(score);
  return (
    <span style={{ display:"inline-flex", alignItems:"center", gap:5 }}>
      <span style={{
        width:7, height:7, borderRadius:"50%", background:pr.color,
        boxShadow:`0 0 5px ${pr.color}88`, flexShrink:0,
      }} />
      <span style={{ color:pr.color, fontFamily:SHARED.fontMono, fontWeight:700, fontSize:12 }}>{score}</span>
      {showLabel && <span style={{ color:A.textMuted, fontSize:9 }}>{pr.label}</span>}
    </span>
  );
};

const MiniBar = ({ pct, color, height=4, delay="0s" }) => {
  const [w, setW] = useState(0);
  useEffect(() => { const t = setTimeout(() => setW(pct), 200); return () => clearTimeout(t); }, [pct]);
  return (
    <div style={{ background:`${color}15`, borderRadius:height, height, width:"100%", overflow:"hidden" }}>
      <div style={{
        background:color, width:`${Math.min(w,100)}%`, height:"100%", borderRadius:height,
        boxShadow:`0 0 5px ${color}44`,
        transition:`width 600ms ${M.curve} ${delay}`,
      }} />
    </div>
  );
};

const Sparkline = ({ data=[], color, height=30, width=120 }) => {
  if (data.length < 2) return null;
  const max=Math.max(...data), min=Math.min(...data), range=max-min||1;
  const pts = data.map((v,i) => {
    const x=(i/(data.length-1))*width;
    const y=height-((v-min)/range)*(height-6)-3;
    return `${x},${y}`;
  }).join(" ");
  const id=`sk_${color.replace(/\W/g,"")}${data[0]}`;
  return (
    <svg width={width} height={height} style={{ overflow:"visible", display:"block" }}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${height} ${pts} ${width},${height}`} fill={`url(#${id})`} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

const Donut = ({ pct, color, size=52, label, labelClassName }) => {
  const r=20, circ=2*Math.PI*r;
  const [cur, setCur] = useState(0);
  useEffect(() => { const t=setTimeout(()=>setCur(pct),300); return ()=>clearTimeout(t); },[pct]);
  const dash=(cur/100)*circ;
  return (
    <div role="img" aria-label={label ? `${label}: ${pct}%` : undefined} style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:5 }}>
      <svg width={size} height={size} viewBox="0 0 52 52">
        <circle cx={26} cy={26} r={r} fill="none" stroke={`${color}18`} strokeWidth={4.5}/>
        <circle cx={26} cy={26} r={r} fill="none" stroke={color} strokeWidth={4.5}
          strokeDasharray={`${dash} ${circ-dash}`} strokeDashoffset={circ*0.25} strokeLinecap="round"
          style={{ transition:`stroke-dasharray 600ms ${M.curve}`, filter:`drop-shadow(0 0 3px ${color}66)` }}/>
        <text x={26} y={30} textAnchor="middle" fill={color} fontSize={10} fontWeight={700}
          fontFamily={SHARED.fontMono}>{cur}%</text>
      </svg>
      {label && <span className={labelClassName} style={{ color:labelClassName?"var(--aq-muted)":A.textMuted, fontSize:labelClassName?11:9, textAlign:"center" }}>{label}</span>}
    </div>
  );
};

// SVG Icon system
const Ico = ({ n, size=14, color }) => {
  const c = color||"currentColor";
  const icons = {
    moon:     <path d="M20 15a8 8 0 0 1-11-11 8.5 8.5 0 1 0 11 11Z" stroke={c} strokeWidth="1.5" fill="none" strokeLinejoin="round"/>,
    more:     <><circle cx="5" cy="12" r="1.5" fill={c}/><circle cx="12" cy="12" r="1.5" fill={c}/><circle cx="19" cy="12" r="1.5" fill={c}/></>,
    sun:      <><circle cx={12} cy={12} r={4} stroke={c} strokeWidth="1.4" fill="none"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    calendar: <><rect x={3} y={4} width={15} height={14} rx={2} stroke={c} strokeWidth="1.4" fill="none"/><path d="M16 2v4M8 2v4M3 9h15" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    clients:  <><circle cx={9} cy={7} r={3} stroke={c} strokeWidth="1.4" fill="none"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" stroke={c} strokeWidth="1.4" fill="none" strokeLinecap="round"/><circle cx={17} cy={7} r={2.5} stroke={c} strokeWidth="1.4" fill="none"/><path d="M19.5 20c0-2.5-1.8-4.5-4-5" stroke={c} strokeWidth="1.4" fill="none" strokeLinecap="round"/></>,
    crm:      <><path d="M3 6h15M3 12h10M3 18h7" stroke={c} strokeWidth="1.4" strokeLinecap="round"/><circle cx={18} cy={16} r={3} stroke={c} strokeWidth="1.4" fill="none"/><path d="M20.5 18.5l2 2" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    finance:  <><circle cx={12} cy={12} r={9} stroke={c} strokeWidth="1.4" fill="none"/><path d="M12 7v1.5M12 15.5V17M9.5 10a2.5 2.5 0 0 1 5 0c0 2-5 3-5 5a2.5 2.5 0 0 0 5 0" stroke={c} strokeWidth="1.4" fill="none" strokeLinecap="round"/></>,
    loyalty:  <path d="M12 21.5L5.5 15C3.5 13 3.5 10 5.5 8a4.5 4.5 0 0 1 6.5 1.3A4.5 4.5 0 0 1 18.5 8c2 2 2 5 0 7L12 21.5z" stroke={c} strokeWidth="1.4" fill="none" strokeLinejoin="round"/>,
    waitlist: <><circle cx={12} cy={12} r={9} stroke={c} strokeWidth="1.4" fill="none"/><path d="M12 7v5l3 3" stroke={c} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></>,
    reports:  <><path d="M5 3h10l4 4v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" stroke={c} strokeWidth="1.4" fill="none"/><path d="M8 12h5M8 16h3" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    settings: <><circle cx={12} cy={12} r={3} stroke={c} strokeWidth="1.4" fill="none"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    bell:     <><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" stroke={c} strokeWidth="1.4" fill="none" strokeLinejoin="round"/><path d="M13.7 21a2 2 0 0 1-3.4 0" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    search:   <><circle cx={10} cy={10} r={6} stroke={c} strokeWidth="1.4" fill="none"/><path d="M20 20l-4.3-4.3" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    plus:     <path d="M12 5v14M5 12h14" stroke={c} strokeWidth="1.4" strokeLinecap="round"/>,
    check:    <path d="M4 12l5 5 9-9" stroke={c} strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round"/>,
    warning:  <><path d="M10.3 3.7L2 20h16L9.7 3.7a.3.3 0 0 0-.5-.4z" stroke={c} strokeWidth="1.4" fill="none" strokeLinejoin="round"/><path d="M12 10v4M12 16.5v.5" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    zap:      <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" stroke={c} strokeWidth="1.4" fill="none" strokeLinejoin="round"/>,
    spark:    <><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 17l-6.2 4.3 2.4-7.4L2 9.4h7.6L12 2z" stroke={c} strokeWidth="1.3" fill="none" strokeLinejoin="round"/></>,
    star:     <path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 17l-6.2 4.3 2.4-7.4L2 9.4h7.6L12 2z" stroke={c} strokeWidth="1.3" fill={`${c}18`} strokeLinejoin="round"/>,
    close:    <path d="M18 6L6 18M6 6l12 12" stroke={c} strokeWidth="1.6" strokeLinecap="round"/>,
    chevron:  <path d="M6 9l6 6 6-6" stroke={c} strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>,
    cut:      <><circle cx={6} cy={6} r={2.5} stroke={c} strokeWidth="1.4" fill="none"/><circle cx={6} cy={18} r={2.5} stroke={c} strokeWidth="1.4" fill="none"/><path d="M8.1 7.9l9.4 9.4M17.5 6.5L12 12" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    phone:    <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" stroke={c} strokeWidth="1.4" fill="none" strokeLinejoin="round"/>,
    activity: <path d="M22 12h-4l-3 9L9 3l-3 9H2" stroke={c} strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>,
    cpu:      <><rect x={4} y={4} width={16} height={16} rx={2} stroke={c} strokeWidth="1.4" fill="none"/><rect x={9} y={9} width={6} height={6} stroke={c} strokeWidth="1.4" fill="none"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    database: <><ellipse cx={12} cy={5} rx={9} ry={3} stroke={c} strokeWidth="1.4" fill="none"/><path d="M21 12c0 1.7-4 3-9 3s-9-1.3-9-3M21 19c0 1.7-4 3-9 3s-9-1.3-9-3" stroke={c} strokeWidth="1.4"/><path d="M3 5v14M21 5v14" stroke={c} strokeWidth="1.4"/></>,
    wifi:     <><path d="M1.4 8.6C5.2 4.8 10.4 3 12 3s6.8 1.8 10.6 5.6" stroke={c} strokeWidth="1.5" fill="none" strokeLinecap="round"/><path d="M5 12.5c1.9-1.9 4.4-3 7-3s5.1 1.1 7 3" stroke={c} strokeWidth="1.5" fill="none" strokeLinecap="round"/><path d="M8.5 16c.9-.9 2.2-1.5 3.5-1.5s2.6.6 3.5 1.5" stroke={c} strokeWidth="1.5" fill="none" strokeLinecap="round"/><circle cx={12} cy={20} r={1} fill={c}/></>,
    menu:     <path d="M3 6h18M3 12h18M3 18h18" stroke={c} strokeWidth="1.6" strokeLinecap="round"/>,
    logout:   <><path d="M9 21H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h4" stroke={c} strokeWidth="1.4" fill="none" strokeLinecap="round"/><path d="M16 17l5-5-5-5M21 12H9" stroke={c} strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round"/></>,
  };
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" style={{ flexShrink:0, display:"block" }}>
      {icons[n] || <circle cx={12} cy={12} r={5} stroke={c} strokeWidth="1.4" fill="none"/>}
    </svg>
  );
};

// ─── COMPONENTES BASE ─────────────────────────────────────────────────────
const Card = ({ children, style:sx={}, pad=true, onClick }) => (
  <div onClick={onClick} style={{
    background:A.bg2, border:`1px solid ${A.border}`,
    borderRadius:R.xl, padding:pad?`${S.lg}px ${S.xl}px`:0,
    ...(onClick?{cursor:"pointer"}:{}), ...sx,
  }}>{children}</div>
);

const SectionHead = ({ title, sub, action }) => (
  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:S.md }}>
    <div>
      <div style={{ color:A.textPri, fontWeight:700, fontSize:13 }}>{title}</div>
      {sub && <div style={{ color:A.textMuted, fontSize:9.5, marginTop:2 }}>{sub}</div>}
    </div>
    {action && <div>{action}</div>}
  </div>
);

const Stat = ({ label, value, color=A.textPri }) => (
  <div style={{ background:A.bg3, borderRadius:R.md, padding:`${S.sm}px ${S.md}px` }}>
    <div style={{ color:A.textMuted, fontSize:9, textTransform:"uppercase", letterSpacing:"0.06em", marginBottom:3 }}>{label}</div>
    <div style={{ color, fontSize:16, fontWeight:800, fontFamily:SHARED.fontMono }}>{value}</div>
  </div>
);

const Avatar = ({ nome, size=32, color=A.cyan }) => {
  const initials = nome.split(" ").slice(0,2).map(p=>p[0]).join("").toUpperCase();
  return (
    <div style={{
      width:size, height:size, borderRadius:R.md, flexShrink:0,
      background:`${color}18`, border:`1px solid ${color}28`,
      display:"flex", alignItems:"center", justifyContent:"center",
      color, fontSize:size*0.35, fontWeight:700,
    }}>{initials}</div>
  );
};

const Btn = ({ children, variant="primary", size="md", onClick, style:sx={}, disabled }) => {
  const base = {
    display:"inline-flex", alignItems:"center", gap:5,
    borderRadius:R.md, border:"1px solid transparent",
    fontFamily:SHARED.fontAdmin, fontWeight:600, cursor:disabled?"not-allowed":"pointer",
    transition:`all ${M.micro}`, opacity:disabled?0.4:1, whiteSpace:"nowrap",
    padding: size==="sm"?"4px 10px":size==="md"?"7px 14px":"9px 18px",
    fontSize: size==="sm"?10:size==="md"?11:12,
  };
  const variants = {
    primary:   { background:A.blue, color:"#fff", border:`1px solid ${A.blue}` },
    secondary: { background:A.bg3, color:A.textSec, border:`1px solid ${A.border}` },
    ghost:     { background:"transparent", color:A.textMuted, border:"1px solid transparent" },
    danger:    { background:`${A.red}15`, color:A.red, border:`1px solid ${A.red}28` },
    amber:     { background:`${A.amber}15`, color:A.amber, border:`1px solid ${A.amber}28` },
    purple:    { background:`${A.purple}18`, color:A.purple, border:`1px solid ${A.purple}30` },
  };
  return (
    <button onClick={disabled?undefined:onClick}
      style={{ ...base, ...(variants[variant]||variants.primary), ...sx }}>
      {children}
    </button>
  );
};

// ─── ZERO-THINK BANNER (v7: persiste dismiss na sessão) ───────────────────
const generateSuggestions = (agenda) => {
  const suggestions = [];
  const riscoHoje = agenda
    .filter(s => s.status === "risco" && s.clienteId)
    .map(s => DB.clientes.find(c => c.id === s.clienteId))
    .filter(Boolean);
  if (riscoHoje.length > 0) {
    const nomes = riscoHoje.map(c => `${c.nome.split(" ")[0]} (score ${c.score})`).join(", ");
    suggestions.push({
      id: "risco_falta", tipo: "faltaHoje", icon: "warning", color: A.amber,
      title: `${riscoHoje.length} cliente${riscoHoje.length > 1 ? "s" : ""} com risco de falta hoje`,
      detail: `${nomes}. Revise o horário e a necessidade de sinal.`,
    });
  }
  const vagos = agenda.filter(s => s.status === "vago");
  if (vagos.length > 0 && DB.waitlist.length > 0) {
    suggestions.push({
      id: "vago_premium", tipo: "vagoPremium", icon: "spark", color: A.cyan,
      title: `${vagos.length} horário${vagos.length > 1 ? "s" : ""} vago${vagos.length > 1 ? "s" : ""} · ${DB.waitlist.length} na fila`,
      detail: `${vagos.map(v => v.hora).join(", ")} disponível para encaixe.`,
    });
  }
  const vipReativ = DB.clientes
    .filter(c => BE.shouldSuggestRecurrence(c))
    .sort((a, b) => b.gasto - a.gasto)[0];
  if (vipReativ) {
    suggestions.push({
      id: `vip_reativ_${vipReativ.id}`, tipo: "vipReativacao", icon: "star", color: A.purple,
      title: `${vipReativ.nome} — ${vipReativ.nivel} pronto para reativar`,
      detail: `${vipReativ.visitas} visitas, score ${vipReativ.score}. Sem agendar há ${vipReativ.diasSemVisitar} dias. Gasto total ${moneyBRL.format(vipReativ.gasto)}.`,
    });
  }
  return suggestions;
};

const MorningBriefing = ({ agenda, navigate }) => {
  const [dismissed, setDismissed] = useState([]);
  const suggestions = IPE.resolve(generateSuggestions(agenda)).filter(item => !dismissed.includes(item.id));
  const risk = agenda.find(slot => slot.status === "risco");
  const destinations = {
    faltaHoje: ["Revisar atendimento", "agenda", risk?.id],
    vagoPremium: ["Ver vagas", "agenda", agenda.find(slot => slot.status === "vago")?.id],
    vipReativacao: ["Ver clientes para reativar", "clients"],
  };
  return (
    <section className="aq-panel aq-briefing" aria-labelledby="aq-decisions">
      <header className="aq-section-head"><h2 id="aq-decisions">Decisões do dia</h2></header>
      {suggestions.map(item => {
        const [label, page, id] = destinations[item.tipo];
        return (
          <div className="aq-decision" key={item.id}>
            <span className="aq-decision-icon" style={{ color: item.color }}><Ico n={item.icon} size={20}/></span>
            <div><strong>{item.title}</strong><p>{item.detail}</p></div>
            <div className="aq-decision-actions">
              <button type="button" className="aq-btn aq-quiet" onClick={() => setDismissed(items => [...items, item.id])}>Ignorar</button>
              <button type="button" className="aq-btn" onClick={() => navigate(page, id, item.tipo === "vipReativacao" ? "reativacao" : null)}>{label}</button>
            </div>
          </div>
        );
      })}
      {!suggestions.length && <p className="aq-empty">Nenhuma decisão pendente por aqui.</p>}
    </section>
  );
};

const DailyMetrics = ({ agenda }) => {
  const metrics = [
    ["Horários", agenda.length],
    ["Confirmados", agenda.filter(slot => ["confirmado", "realizado", "presenca_confirmada"].includes(slot.status)).length],
    ["Vagas", agenda.filter(slot => slot.status === "vago").length],
    ["Faturado", moneyBRL.format(DB._kpis?.faturadoHoje ?? DB.financeiro.hoje.faturado)],
  ];
  return <dl className="aq-metrics">{metrics.map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
  )}</dl>;
};

const ADMIN_NAV = [
  { label: "Operação", items: [
    { id: "dash", label: "Hoje", icon: "sun" },
    { id: "agenda", label: "Agenda", icon: "calendar" },
    { id: "clients", label: "Clientes", icon: "clients" },
    { id: "waitlist", label: "Fila de espera", icon: "waitlist" },
  ] },
  { label: "Gestão", items: [
    { id: "crm", label: "CRM", icon: "crm" },
    { id: "loyalty", label: "Fidelização", icon: "loyalty" },
    { id: "caixa", label: "Caixa", icon: "finance" },
    { id: "finance", label: "Financeiro", icon: "activity" },
    { id: "reports", label: "Relatórios", icon: "reports" },
  ] },
  { label: "Administração", items: [
    { id: "config", label: "Configurações", icon: "settings" },
    { id: "system", label: "Sistema", icon: "cpu" },
    { id: "central", label: "Central do Projeto", icon: "reports" },
  ] },
];

const Brand = () => (
  <div className="aq-brand"><span className="aq-brand-mark"><Ico n="cut" size={21}/></span>
    <span><strong>AQUINO</strong><small>Barbearia & Estética</small></span>
  </div>
);

const AdminNavigation = ({ active, navigate }) => (
  <nav aria-label="Seções do painel" className="aq-nav">
    {ADMIN_NAV.map(group => (
      <div className="aq-nav-group" key={group.label}>
        <p>{group.label}</p>
        {group.items.map(item => (
          <button className="aq-nav-link" type="button" key={item.id} aria-current={active === item.id ? "page" : undefined}
            onClick={() => navigate(item.id)}>
            <Ico n={item.icon} size={18}/>{item.label}
          </button>
        ))}
      </div>
    ))}
  </nav>
);

const AdminAccount = ({ mode, perfil, logout }) => (
  <div className="aq-account">
    <span className="aq-account-avatar" aria-hidden="true">A</span>
    <span><strong>{perfil || "Aquino Admin"}</strong><small>{mode === "real" ? "Conectado" : "Modo demonstração"}</small></span>
    {mode === "real" && <button className="aq-icon-btn" aria-label="Sair" type="button" onClick={logout}><Ico n="logout" size={18}/></button>}
  </div>
);

const Topbar = ({ title, onSearch, onNotifications, unread, onNew }) => (
  <header className="aq-topbar">
    <span className="aq-topbar-title">{title}</span>
    <div className="aq-topbar-actions">
      <button className="aq-btn aq-search-trigger" type="button" aria-label="Buscar no painel" onClick={onSearch}>
        <Ico n="search" size={19}/><span>Buscar</span><kbd>{navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl+"}K</kbd>
      </button>
      <button className="aq-icon-btn" type="button" aria-label={isLight() ? "Ativar tema escuro" : "Ativar tema claro"} onClick={toggleTheme}>
        <Ico n={isLight() ? "moon" : "sun"} size={20}/>
      </button>
      <button className="aq-icon-btn aq-bell" type="button" aria-label={unread ? `Notificações, ${unread} por ler` : "Notificações"} onClick={onNotifications}>
        <Ico n="bell" size={20}/>{unread > 0 && <span aria-hidden="true">{unread}</span>}
      </button>
      <button className="aq-btn aq-primary aq-topbar-new" type="button" onClick={onNew}><Ico n="plus" size={18}/>Agendar</button>
    </div>
  </header>
);

const MobileNav = ({ active, navigate, onNew, onMore }) => {
  const shortcuts = [
    { id: "dash", label: "Hoje", icon: "sun", action: () => navigate("dash") },
    { id: "agenda", label: "Agenda", icon: "calendar", action: () => navigate("agenda") },
    { id: "new", label: "Novo", icon: "plus", action: onNew },
    { id: "clients", label: "Clientes", icon: "clients", action: () => navigate("clients") },
    { id: "more", label: "Mais", icon: "more", action: onMore },
  ];
  const isMore = !["dash", "agenda", "clients"].includes(active);
  return (
    <nav className="aq-mobile-nav" aria-label="Navegação rápida">
      {shortcuts.map(({ id, label, icon, action }) => (
        <button type="button" key={id} className={id === "new" ? "aq-mobile-new" : undefined}
          aria-current={id === active || (id === "more" && isMore) ? "page" : undefined}
          aria-haspopup={id === "new" || id === "more" ? "dialog" : undefined}
          aria-label={id === "new" ? "Novo agendamento" : undefined} onClick={action}>
          <Ico n={icon} size={21}/><span>{label}</span>
        </button>
      ))}
    </nav>
  );
};

const moneyBRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const slotStatus = slot => ({
  realizado: ["Realizado", A.green],
  presenca_confirmada: ["Presença registrada", A.green],
  confirmado: ["Confirmado", A.cyan],
  aguardando_sinal: ["Aguardando sinal", A.amber],
  aguardando: ["Aguardando", A.amber],
  intervalo: ["Intervalo", A.textSec],
  risco: ["Risco de falta", A.red],
  faltou: ["Faltou", A.red],
  cancelado: ["Cancelado", A.textSec],
  vago: ["Disponível", A.cyan],
})[slot.status] ?? ["Status indisponível", A.textSec];

const SlotStatus = ({ slot, signal }) => {
  const [label, color] = signal ? ["Sinal ativo", A.purple] : slotStatus(slot);
  return <span className="aq-status" style={{ "--status": color }}>{label}</span>;
};

const SlotInfo = ({ slot }) => (
  <span className="aq-slot-info">
    <strong>{slot.nome === "—" ? slotStatus(slot)[0] : slot.nome}</strong>
    <small>{slot.servico}{slot.duracao ? ` · ${slot.duracao} min` : ""}</small>
    {slot.obs && <small>Obs. {slot.obs}</small>}
  </span>
);

const AgendaDia = ({ agenda, navigate }) => (
  <section className="aq-panel" aria-labelledby="aq-today-agenda">
    <header className="aq-section-head">
      <h2 id="aq-today-agenda">Agenda de hoje</h2>
    </header>
    {agenda.map(slot => (
      <button type="button" key={slot.id} className="aq-preview-row" onClick={() => navigate("agenda", slot.id)}>
        <span className="aq-slot-time">{slot.hora}</span>
        <SlotInfo slot={slot}/>
        <SlotStatus slot={slot}/>
      </button>
    ))}
    {!agenda.length && <p className="aq-empty">Nenhum horário registrado hoje.</p>}
  </section>
);

// ─── CLIENTES EM RISCO ────────────────────────────────────────────────────
const ClientesRisco = () => {
  const loaded = useLoader(900);
  const clientes = DB.clientes.filter(c=>BE.shouldFlagRisk(c)).slice(0,3);
  return (
    <Card>
      <SectionHead title="Clientes em Risco" action={loaded?<Badge color={A.amber} dot>3 alertas</Badge>:null}/>
      {!loaded?(
        <div style={{display:"flex",flexDirection:"column",gap:S.md}}>
          {[1,2,3].map(i=>(
            <div key={i} style={{display:"flex",gap:S.md,alignItems:"center"}}>
              <Skeleton w={32} h={32} r={R.md}/>
              <div style={{flex:1,display:"flex",flexDirection:"column",gap:4}}>
                <Skeleton h={11} w="50%"/><Skeleton h={9} w="70%"/>
              </div>
              <Skeleton h={18} w={32} r="50%"/>
            </div>
          ))}
        </div>
      ):(
        clientes.map((c,i)=>(
          <div key={i} style={{
            display:"flex",alignItems:"center",gap:10,
            padding:"11px 0",
            borderBottom:i<clientes.length-1?`1px solid ${A.border}`:"none",
            animation:`fadeUp ${M.base} ${i*60}ms both`,
          }}>
            <Avatar nome={c.nome} size={32} color={A.red}/>
            <div style={{flex:1,minWidth:0}}>
              <div style={{color:A.textPri,fontSize:12,fontWeight:600}}>{c.nome}</div>
              <div style={{color:A.textSec,fontSize:10}}>
                {c.diasSemVisitar}d sem visitar · {c.visitas} visitas · {c.cancelamentos} cancel.
              </div>
            </div>
            <div style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:4}}>
              <ScoreDot score={c.score}/>
              <Badge color={A.amber}>{BE.prioridade(c.score).label}</Badge>
            </div>
          </div>
        ))
      )}
    </Card>
  );
};

// ─── WAITLIST HOME ────────────────────────────────────────────────────────
const WaitlistHome = () => {
  const loaded = useLoader(1000);
  return (
    <Card>
      <SectionHead title="Fila de Espera" action={loaded?<Badge color={A.purple} dot>5 aguardando</Badge>:null}/>
      {!loaded?(
        <div style={{display:"flex",flexDirection:"column",gap:S.md}}>
          <Skeleton h={36} r={R.md}/>
          {[1,2,3].map(i=>(
            <div key={i} style={{display:"flex",gap:S.md,padding:"8px 0",alignItems:"center"}}>
              <Skeleton w={14} h={14} r="50%"/>
              <div style={{flex:1,display:"flex",flexDirection:"column",gap:4}}>
                <Skeleton h={11} w="55%"/><Skeleton h={9} w="40%"/>
              </div>
            </div>
          ))}
        </div>
      ):(
        <div style={{animation:`fadeUp ${M.base}`}}>
          <div style={{
            background:`${A.purple}0A`, border:`1px solid ${A.purple}20`,
            borderRadius:R.md, padding:"8px 11px", marginBottom:S.md,
            color:A.purple, fontSize:10, display:"flex", alignItems:"center", gap:7,
          }}>
            <Ico n="spark" size={11} color={A.purple}/>
            Cancelamento detectado → waitlist ativada automaticamente
          </div>
          {DB.waitlist.slice(0,3).map((f,i)=>{
            const nc=DB.clientes.find(c=>c.id===f.clienteId);
            return (
              <div key={i} style={{
                display:"flex",alignItems:"center",gap:10,
                padding:"10px 0",
                borderBottom:i<2?`1px solid ${A.border}`:"none",
                animation:`fadeUp ${M.base} ${i*60}ms both`,
              }}>
                <div style={{color:A.textMuted,fontSize:10,fontWeight:800,width:14}}>{i+1}</div>
                <Avatar nome={f.nome} size={28} color={NIVEL_COLOR[nc?.nivel]??A.textSec}/>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{color:A.textPri,fontSize:11,fontWeight:600}}>{f.nome}</div>
                  <div style={{color:A.textSec,fontSize:9}}>{f.horario} · {f.servico}</div>
                </div>
                {f.ttl&&<Badge color={A.amber}>{f.ttl}m</Badge>}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
};

// ─── RETENCAO CHART ───────────────────────────────────────────────────────
const RetencaoChart = () => {
  const loaded = useLoader(800);
  return (
    <Card>
      <SectionHead title="Retenção" sub="Últimos 7 dias"/>
      {!loaded?<Skeleton h={80}/>:(
        <div style={{animation:`fadeUp ${M.base}`}}>
          <div style={{display:"flex",gap:10,marginBottom:S.md}}>
            <Donut pct={72} color={A.cyan} label="Recorrência"/>
            <Donut pct={87} color={A.green} label="Presença"/>
            <Donut pct={81} color={A.purple} label="Meta"/>
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:S.xs}}>
            {[{l:"Recorrência",v:72,c:A.cyan},{l:"Presença",v:87,c:A.green},{l:"Meta mensal",v:81,c:A.purple}].map((r,i)=>(
              <div key={i} style={{display:"flex",alignItems:"center",gap:8}}>
                <span style={{color:A.textSec,fontSize:9,width:70,flexShrink:0}}>{r.l}</span>
                <div style={{flex:1}}><MiniBar pct={r.v} color={r.c} delay={`${i*100}ms`}/></div>
                <span style={{color:r.c,fontSize:9,fontFamily:SHARED.fontMono,width:26,textAlign:"right"}}>{r.v}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
};

// ─── SCORE DISTRIB ────────────────────────────────────────────────────────
const ScoreDistrib = () => {
  const loaded = useLoader(1100);
  const titleId = useId();
  const dist = Array.from({ length: 11 }, () => 0);
  DB.clientes.forEach(c => {
    const score = Number(c.score);
    if (Number.isFinite(score)) dist[Math.max(0, Math.min(10, Math.round(score)))] += 1;
  });
  const total = dist.reduce((sum, count) => sum + count, 0);
  const max = Math.max(...dist, 1);
  return (
    <ShadcnCard size="sm" className="aq-score-card" style={{ alignSelf: "start" }} aria-labelledby={titleId}>
      <ShadcnCardHeader className="aq-score-header">
        <div className="aq-shadcn-card-heading">
          <ShadcnCardTitle id={titleId}>Distribuição de Score</ShadcnCardTitle>
          <ShadcnCardDescription>Motor comportamental v2 · {total} {total === 1 ? "cliente" : "clientes"}</ShadcnCardDescription>
        </div>
      </ShadcnCardHeader>
      <ShadcnCardContent className="aq-score-content">
        {!loaded ? <Skeleton h={104}/> : (
          <div className="aq-score-chart" style={{ animation: `fadeUp ${M.base}` }}>
            <div className="aq-score-plot" role="list" aria-label="Distribuição de clientes por score">
              {dist.map((count, score) => {
                const priority = BE.prioridade(score);
                const barScale = count ? Math.max(4, (count / max) * 74) / 74 : 0;
                return (
                  <div key={score} className="aq-score-bin" role="listitem" aria-label={`Score ${score}: ${count} ${count === 1 ? "cliente" : "clientes"}`}>
                    {count > 0 && <span className="aq-score-value" style={{ fontFamily: SHARED.fontMono }} aria-hidden="true">{count}</span>}
                    <span className="aq-score-bar-area" aria-hidden="true">
                      {count > 0 && <span className="aq-score-bar" style={{ "--aq-score-scale": barScale, "--aq-score-color": priority.color }}/>}
                    </span>
                    <span className="aq-score-tick" style={{ fontFamily: SHARED.fontMono }} aria-hidden="true">{score}</span>
                  </div>
                );
              })}
            </div>
            {total === 0 && <p className="aq-score-empty">Nenhum cliente cadastrado.</p>}
          </div>
        )}
      </ShadcnCardContent>
    </ShadcnCard>
  );
};

// ─── MÉTRICAS REAIS · gráficos do dashboard (SEÇÃO 41) ─────────────────────
// Consome o endpoint `metricas` do GAS (faturamento/dia, receita por serviço,
// DRE e funil de comparecimento). Sem backend/chave → série demo coerente, no
// mesmo estilo SVG da casa (sem dependências externas tipo Recharts).
// (adminKeyStore agora é definido no topo, junto da infra de dados ao vivo.)

function serieDemoMetricas(dias = 30) {
  const hoje = new Date();
  const serie = [];
  for (let i = dias - 1; i >= 0; i--) {
    const d = new Date(hoje); d.setDate(d.getDate() - i);
    const dow = d.getDay();
    const base = dow === 0 ? 120 : dow === 6 ? 720 : 380 + (dow * 40);
    const ruido = Math.round((Math.sin(i * 1.7) + 1) * 90);
    const fat = Math.max(0, base + ruido);
    const ag = Math.round(fat / 64);
    serie.push({ dataBR: `${String(d.getDate()).padStart(2,"0")}/${String(d.getMonth()+1).padStart(2,"0")}`,
      faturamento: fat, agendamentos: ag, comparecimentos: Math.round(ag*0.86), faltas: Math.round(ag*0.1), cancelamentos: Math.round(ag*0.04) });
  }
  const receitaServico = [
    { servico:"Corte + Barba", receita: 4180, qtd: 64 },
    { servico:"Corte", receita: 2925, qtd: 65 },
    { servico:"Combo VIP", receita: 1980, qtd: 22 },
    { servico:"Barba", receita: 870, qtd: 29 },
    { servico:"Sobrancelha", receita: 360, qtd: 18 },
  ];
  const receita = serie.reduce((s,d)=>s+d.faturamento,0);
  const atend = serie.reduce((s,d)=>s+d.comparecimentos,0);
  const faltas = serie.reduce((s,d)=>s+d.faltas,0);
  const cancel = serie.reduce((s,d)=>s+d.cancelamentos,0);
  return { serie, receitaServico,
    dre: { receita, ticketMedio: atend?Math.round(receita/atend):0, atendimentos:atend, entradasFinanceiro:receita, saidasFinanceiro:Math.round(receita*0.38), resultado:Math.round(receita*0.62) },
    funil: { agendados:atend+faltas+cancel, comparecimentos:atend, faltas, cancelamentos:cancel,
      taxaComparecimento: (atend+faltas)?Math.round(atend/(atend+faltas)*100):0, taxaNoShow:(atend+faltas)?Math.round(faltas/(atend+faltas)*100):0 } };
}

// Gráfico de faturamento em SVG, com escala que acompanha a largura do card.
const LineChartSVG = ({ serie, color=A.cyan, height=180, fmt=(v)=>v }) => {
  const chartId = useId().replace(/:/g, "");
  const hostRef = useRef(null);
  const [hostWidth, setHostWidth] = useState(560);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const measure = () => setHostWidth(Math.max(260, Math.round(host.getBoundingClientRect().width)));
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(measure);
      observer.observe(host);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  const w = hostWidth, h = height, padL = 54, padR = 28, padT = 14, padB = 24;
  const vals = serie.map(d=>d.faturamento);
  const max = Math.max(...vals, 1), min = 0, range = max - min || 1;
  const innerW = w - padL - padR, innerH = h - padT - padB;
  const x = (i) => padL + (serie.length<=1?0:(i/(serie.length-1))*innerW);
  const y = (v) => padT + innerH - ((v-min)/range)*innerH;
  const pts = serie.map((d,i)=>`${x(i)},${y(d.faturamento)}`).join(" ");
  const gid = `aq_revenue_${chartId}`;
  const step = Math.max(1, Math.floor(serie.length/7));
  return (
    <div ref={hostRef} className="aq-metrics-svg-host">
    <svg role="img" aria-label="Faturamento diário no período selecionado" viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" style={{display:"block",overflow:"visible"}}>
      <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={color} stopOpacity="0.24"/><stop offset="100%" stopColor={color} stopOpacity="0"/>
      </linearGradient></defs>
      {[0,0.5,1].map((g,i)=>(<g key={i}>
        <line x1={padL} x2={w-padR} y1={padT+innerH*g} y2={padT+innerH*g} stroke={A.border} strokeWidth="1"/>
        <text x={padL-8} y={padT+innerH*g-3} fill={A.textSec} fontSize="10" fontFamily={SHARED.fontAdmin} fontVariant="tabular-nums" textAnchor="end">{fmt(Math.round(max*(1-g)))}</text>
      </g>))}
      <polygon points={`${x(0)},${padT+innerH} ${pts} ${x(serie.length-1)},${padT+innerH}`} fill={`url(#${gid})`}/>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
      {serie.map((d,i)=> i%step===0 ? (
        <text key={i} x={x(i)} y={h-6} fill={A.textSec} fontSize="10" fontFamily={SHARED.fontAdmin} fontVariant="tabular-nums" textAnchor="middle">{d.dataBR}</text>
      ) : null)}
    </svg>
    </div>
  );
};

const MetricasReais = () => {
  const [dias, setDias] = useState(30);
  const [dados, setDados] = useState(null);
  const [real, setReal] = useState(false);
  const [loading, setLoading] = useState(true);
  const adminKey = useStore(adminKeyStore);

  useEffect(() => {
    let vivo = true;
    setLoading(true);
    (async () => {
      if (ENV.hasBackend && adminKey) {
        try {
          const r = await api.metricas(adminKey, dias);
          if (vivo && r && r.success && Array.isArray(r.serie)) { setDados(r); setReal(true); setLoading(false); return; }
        } catch (e) { /* cai p/ demo */ }
      }
      if (vivo) { setDados(serieDemoMetricas(dias)); setReal(false); setLoading(false); }
    })();
    return () => { vivo = false; };
  }, [dias, adminKey]);

  if (loading || !dados) return (
    <ShadcnCard size="sm" className="aq-metrics-card aq-metrics-loading" role="status" aria-live="polite">
      <ShadcnCardHeader>
        <div className="aq-shadcn-card-heading"><ShadcnCardTitle>Métricas do negócio</ShadcnCardTitle><ShadcnCardDescription>Carregando indicadores…</ShadcnCardDescription></div>
      </ShadcnCardHeader>
      <ShadcnCardContent><Skeleton h={170}/></ShadcnCardContent>
    </ShadcnCard>
  );
  const { serie, receitaServico, dre, funil } = dados;
  const maxServ = Math.max(...receitaServico.map(s=>s.receita), 1);
  const brl = (v)=>"R$ "+Number(v||0).toLocaleString("pt-BR");

  return (
    <div className="aq-metrics-layout">
      <div className="aq-metrics-pair">
        <ShadcnCard size="sm" className="aq-metrics-card aq-metrics-revenue">
          <ShadcnCardHeader className="aq-metrics-card-header">
            <div className="aq-shadcn-card-heading">
              <ShadcnCardTitle>Faturamento por dia</ShadcnCardTitle>
              <ShadcnCardDescription>Últimos {dias} dias · {real?"dados reais":"demonstração"}</ShadcnCardDescription>
            </div>
            <ShadcnCardAction>
              <div className="aq-metrics-range" role="group" aria-label="Período de faturamento">
                {[7,30,90].map(d=>(
                  <button type="button" key={d} onClick={()=>setDias(d)} aria-pressed={dias===d}
                    aria-label={`Últimos ${d} dias`}>
                    {d}d
                  </button>
                ))}
              </div>
            </ShadcnCardAction>
          </ShadcnCardHeader>
          <ShadcnCardContent className="aq-metrics-chart">
            <LineChartSVG serie={serie} color={A.cyan} fmt={(v)=>v>=1000?(v/1000).toFixed(1)+"k":v}/>
          </ShadcnCardContent>
        </ShadcnCard>

        <ShadcnCard size="sm" className="aq-metrics-card aq-metrics-funnel">
          <ShadcnCardHeader>
            <div className="aq-shadcn-card-heading">
              <ShadcnCardTitle>Funil de comparecimento</ShadcnCardTitle>
              <ShadcnCardDescription>Últimos {dias} dias · presença e no-show</ShadcnCardDescription>
            </div>
          </ShadcnCardHeader>
          <ShadcnCardContent className="aq-metrics-funnel-content">
            <div className="aq-metrics-funnel-rates">
              <Donut pct={funil.taxaComparecimento} color={A.green} size={58} label="Comparecimento" labelClassName="aq-metrics-donut-label"/>
              <Donut pct={funil.taxaNoShow} color={A.red} size={58} label="No-show" labelClassName="aq-metrics-donut-label"/>
            </div>
            <div className="aq-metrics-funnel-bars" role="group" aria-label="Agendamentos por status">
              {[
                {l:"Agendados",v:funil.agendados,c:A.cyan},
                {l:"Compareceram",v:funil.comparecimentos,c:A.green},
                {l:"Faltaram",v:funil.faltas,c:A.amber},
                {l:"Cancelaram",v:funil.cancelamentos,c:A.red},
              ].map((r,i)=>{
                const pct = funil.agendados?Math.round(r.v/funil.agendados*100):0;
                return (
                  <div className="aq-metrics-funnel-row" key={i}>
                    <span className="aq-metrics-funnel-label">{r.l}</span>
                    <div className="aq-metrics-bar-track" aria-hidden="true"><div className="aq-metrics-bar-fill" style={{width:`${pct}%`,backgroundColor:r.c}}/></div>
                    <span className="aq-metrics-funnel-value" style={{color:r.c}}>{r.v}</span>
                  </div>
                );
              })}
            </div>
          </ShadcnCardContent>
        </ShadcnCard>
      </div>

      <div className="aq-metrics-supporting">
        <ShadcnCard size="sm" className="aq-metrics-card aq-metrics-services">
          <ShadcnCardHeader>
            <div className="aq-shadcn-card-heading">
              <ShadcnCardTitle>Receita por serviço</ShadcnCardTitle>
              <ShadcnCardDescription>Período selecionado</ShadcnCardDescription>
            </div>
          </ShadcnCardHeader>
          <ShadcnCardContent className="aq-metrics-service-list">
            {receitaServico.slice(0,6).map((s,i)=>{
              const cor = [A.cyan,A.green,A.purple,A.blue,A.amber,A.red][i%6];
              const pct = Math.round(s.receita/maxServ*100);
              return (
                <div className="aq-metrics-service-row" key={i}>
                  <span className="aq-metrics-service-name" title={s.servico}>{s.servico}</span>
                  <div className="aq-metrics-bar-track" aria-hidden="true"><div className="aq-metrics-bar-fill" style={{width:`${pct}%`,backgroundColor:cor}}/></div>
                  <span className="aq-metrics-service-value" style={{color:cor}}>{brl(s.receita)}</span>
                </div>
              );
            })}
          </ShadcnCardContent>
        </ShadcnCard>

        <ShadcnCard size="sm" className="aq-metrics-card aq-metrics-dre">
          <ShadcnCardHeader>
            <div className="aq-shadcn-card-heading">
              <ShadcnCardTitle>DRE do período</ShadcnCardTitle>
              <ShadcnCardDescription>Resultado simplificado</ShadcnCardDescription>
            </div>
          </ShadcnCardHeader>
          <ShadcnCardContent className="aq-metrics-dre-list">
            {[
              {l:"Receita de serviços",v:brl(dre.receita),c:A.green},
              {l:"Entradas (financeiro)",v:brl(dre.entradasFinanceiro),c:A.cyan},
              {l:"Saídas (financeiro)",v:brl(dre.saidasFinanceiro),c:A.red},
              {l:"Resultado",v:brl(dre.resultado),c:dre.resultado>=0?A.green:A.red},
              {l:"Ticket médio",v:brl(dre.ticketMedio),c:A.purple},
              {l:"Atendimentos",v:String(dre.atendimentos),c:A.textPri},
            ].map((r,i)=>(
              <div className="aq-metrics-dre-row" key={i}>
                <span>{r.l}</span>
                <span className="aq-metrics-dre-value" style={{color:r.c}}>{r.v}</span>
              </div>
            ))}
          </ShadcnCardContent>
        </ShadcnCard>
      </div>
    </div>
  );
};

// ─── FINANCEIRO PAGE (v7: gráfico de barras interativo com tooltip) ────────
const FinanceiroPage = () => {
  const { semana, mes, servicos } = DB.financeiro;
  const max = Math.max(...semana.valores);
  const [hoverBar, setHoverBar] = useState(null);
  // F.7: métricas reais (receita/ticket/atendimentos do período) p/ os cards e metas — fallback p/ demo.
  const adminKey = useStore(adminKeyStore);
  const [dreReal, setDreReal] = useState(null);
  useEffect(() => {
    if (!ENV.hasBackend || !adminKey) { setDreReal(null); return; }
    let vivo = true;
    api.metricas(adminKey, 30).then(r => { if (vivo && r && r.success && r.dre) setDreReal(r.dre); }).catch(()=>{});
    return () => { vivo = false; };
  }, [adminKey]);
  const brlK = (v)=>"R$ "+Number(v||0).toLocaleString("pt-BR");
  const hojeFat = (DB.financeiro.hoje && DB.financeiro.hoje.faturado) || 0;
  const hojeMeta = (DB.financeiro.hoje && DB.financeiro.hoje.meta) || 600;
  const fatMes   = dreReal ? dreReal.receita : mes.faturado;
  const ticketV  = dreReal ? dreReal.ticketMedio : mes.ticket;
  const atendMes = dreReal ? dreReal.atendimentos : 218;

  return (
    <div style={{display:"flex",flexDirection:"column",gap:S.lg}}>
      <div style={{display:"flex",gap:S.md}}>
        {[
          {l:"Faturado hoje",v:brlK(hojeFat),sub:`Meta ${brlK(hojeMeta)}`,c:A.blue,prog:Math.min(100,Math.round(hojeFat/hojeMeta*100))},
          {l:"Faturado no mês",v:brlK(fatMes),sub:`Meta ${brlK(mes.meta||14000)}`,c:A.green,prog:Math.min(100,Math.round(fatMes/((mes.meta)||14000)*100))},
          {l:"Ticket médio",v:`R$ ${ticketV}`,sub:dreReal?"Real · últimos 30 dias":"Por atendimento",c:A.cyan,prog:null},
          {l:"Recorrência",v:`${mes.recorrencia}%`,sub:"Clientes que voltaram",c:A.purple,prog:null},
        ].map((st,i)=>(
          <Card key={i} style={{flex:1}}>
            <div style={{color:A.textMuted,fontSize:9,textTransform:"uppercase",letterSpacing:"0.07em",marginBottom:4}}>{st.l}</div>
            <div style={{color:st.c,fontSize:20,fontWeight:800,fontFamily:SHARED.fontMono,marginBottom:4}}>{st.v}</div>
            <div style={{color:A.textSec,fontSize:9,marginBottom:st.prog?6:0}}>{st.sub}</div>
            {st.prog&&<MiniBar pct={st.prog} color={st.c}/>}
          </Card>
        ))}
      </div>

      {/* v7: gráfico de barras interativo com hover + tooltip */}
      <Card>
        <SectionHead title="Faturamento — Semana" sub="Seg–Sáb · Valores em R$"/>
        <div style={{display:"flex",alignItems:"flex-end",gap:8,height:120,position:"relative"}}>
          {semana.dias.map((d,i)=>{
            const v=semana.valores[i];
            const pct=(v/max)*100;
            const isToday=i===5;
            const isHover=hoverBar===i;
            return (
              <div key={d}
                onMouseEnter={()=>setHoverBar(i)}
                onMouseLeave={()=>setHoverBar(null)}
                style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",gap:5,cursor:"default",position:"relative"}}
              >
                {/* Tooltip */}
                {isHover&&(
                  <div style={{
                    position:"absolute",bottom:"100%",left:"50%",transform:"translateX(-50%)",
                    background:A.bg4, border:`1px solid ${A.borderHi}`,
                    borderRadius:R.md, padding:"5px 9px", marginBottom:6,
                    zIndex:10, whiteSpace:"nowrap",
                    boxShadow:"0 4px 12px #00000066",
                    animation:`fadeUp 120ms both`,
                  }}>
                    <div style={{color:A.textPri,fontSize:11,fontWeight:700,fontFamily:SHARED.fontMono}}>R$ {v}</div>
                    <div style={{color:A.textMuted,fontSize:9,textAlign:"center"}}>{d}</div>
                  </div>
                )}
                <div style={{
                  width:"100%",
                  height:`${pct}%`,
                  minHeight:4,
                  background:isToday
                    ? `linear-gradient(to top, ${A.blue}, ${A.cyan})`
                    : isHover
                      ? `${A.blue}88`
                      : `${A.blue}30`,
                  border:`1px solid ${isToday?A.blue:isHover?A.blue+"60":A.blue+"20"}`,
                  borderRadius:`${R.sm}px ${R.sm}px 0 0`,
                  transition:`all ${M.micro}`,
                  boxShadow:isToday?`0 0 10px ${A.blue}44`:"none",
                }}/>
                <span style={{
                  color:isToday?A.cyan:isHover?A.textSec:A.textMuted,
                  fontSize:9,fontFamily:SHARED.fontMono,fontWeight:isToday?700:400,
                }}>{d}</span>
              </div>
            );
          })}
        </div>
      </Card>

      <div style={{display:"flex",gap:S.md}}>
        <Card style={{flex:1}}>
          <SectionHead title="Mix de Serviços" sub="Maio 2026 · Receita por categoria"/>
          {servicos.map((sv,i)=>(
            <div key={i} style={{marginBottom:S.md}}>
              <div style={{display:"flex",justifyContent:"space-between",marginBottom:4}}>
                <span style={{color:A.textPri,fontSize:11,fontWeight:600}}>{sv.nome}</span>
                <div style={{display:"flex",gap:S.sm,alignItems:"center"}}>
                  <span style={{color:A.textSec,fontSize:10}}>{sv.qtd}x</span>
                  <span style={{color:A.green,fontSize:11,fontFamily:SHARED.fontMono}}>R$ {sv.valor}</span>
                </div>
              </div>
              <MiniBar pct={sv.pct} color={[A.blue,A.cyan,A.purple,A.amber][i]} delay={`${i*80}ms`}/>
            </div>
          ))}
        </Card>
        <Card style={{flex:1}}>
          <SectionHead title="Metas — Maio" sub="Progresso em tempo real"/>
          {[
            {l:"Faturamento",atual:fatMes,meta:(mes.meta||14000),c:A.blue},
            {l:"Atendimentos",atual:atendMes,meta:260,c:A.cyan},
            {l:"Novos clientes",atual:14,meta:20,c:A.green},
          ].map((g,i)=>{
            const pct=Math.round((g.atual/g.meta)*100);
            return (
              <div key={i} style={{marginBottom:S.md}}>
                <div style={{display:"flex",justifyContent:"space-between",marginBottom:4}}>
                  <span style={{color:A.textSec,fontSize:10}}>{g.l}</span>
                  <span style={{color:g.c,fontSize:10,fontFamily:SHARED.fontMono}}>{pct}%</span>
                </div>
                <MiniBar pct={pct} color={g.c} delay={`${i*100}ms`}/>
                <div style={{display:"flex",justifyContent:"space-between",marginTop:3}}>
                  <span style={{color:A.textMuted,fontSize:8.5}}>{g.atual.toLocaleString("pt-BR")}</span>
                  <span style={{color:A.textMuted,fontSize:8.5}}>meta {g.meta.toLocaleString("pt-BR")}</span>
                </div>
              </div>
            );
          })}
        </Card>
      </div>
    </div>
  );
};

// ─── AGENDA PAGE ──────────────────────────────────────────────────────────
const NewAppointment = ({ onClose, time }) => {
  const toast = useToast();
  const conf = useStore(configStore) || DEFAULT_CONFIG;
  const [error, setError] = useState("");
  const [novoEnviando, setNovoEnviando] = useState(false);
  const [novoForm, setNovoForm] = useState({ nome:"", telefone:"", servId:"", barbeiro:"", data:"", hora:time || "" });
  const setNF = (patch) => setNovoForm(f => ({ ...f, ...patch }));
  const handleNovoSubmit = async () => {
    if (novoEnviando) return;
    setError("");
    const sv = (conf.servicos||[]).find(s=>String(s.id)===String(novoForm.servId));
    if (!novoForm.nome.trim() || !novoForm.telefone.trim() || !sv || !novoForm.data || !novoForm.hora) {
      setError("Preencha nome, telefone, serviço, data e horário."); return;
    }
    if (!ENV.hasBackend) { setError("O agendamento só pode ser salvo com o painel conectado."); return; }
    setNovoEnviando(true);
    try {
      const r = await api.agendarManual(adminKeyStore.get(), {
        nome: novoForm.nome.trim(), telefone: novoForm.telefone.trim(),
        data: novoForm.data, horario: novoForm.hora,
        servico: { id: sv.id, nome: sv.nome, duracao: sv.duracao, preco: sv.preco },
        barbeiro: novoForm.barbeiro || "",
      });
      if (r && (r.success || r.id)) {
        toast(`Agendamento criado: ${novoForm.nome.trim()} · ${novoForm.data} ${novoForm.hora} ✓ (recarregue p/ ver na agenda)`, A.green, "check");
        onClose();
      } else setError(r?.error || "Não foi possível criar o agendamento.");
    } catch(e){ setError("Falha de rede. Confira a conexão e tente novamente."); }
    setNovoEnviando(false);
  };

  return (
    <AdminDialog title="Novo agendamento" variant="aq-form-dialog" onClose={onClose} busy={novoEnviando}>
      <form className="aq-booking-form" onSubmit={event => { event.preventDefault(); void handleNovoSubmit(); }}>
        <div className="aq-dialog-body">
          <p className="aq-form-note">{ENV.hasBackend ? "Agendamento manual, sem cobrança de sinal." : "Em modo demonstração, o formulário pode ser preenchido para teste."}</p>
          <div className="aq-form-grid">
            <label>Nome do cliente<input className="aq-input" name="nome" autoComplete="name" required value={novoForm.nome} onChange={event => setNF({ nome: event.target.value })}/></label>
            <label>Telefone / WhatsApp<input className="aq-input" type="tel" name="telefone" autoComplete="tel" required value={novoForm.telefone} onChange={event => setNF({ telefone: event.target.value })}/></label>
            <label>Serviço<select className="aq-input" required value={novoForm.servId} onChange={event => setNF({ servId: event.target.value })}>
              <option value="">Selecione um serviço</option>
              {(conf.servicos || []).filter(item => item.ativo !== false).map(item => <option key={item.id} value={item.id}>{item.nome} · {item.duracao} min · {moneyBRL.format(item.preco)}</option>)}
            </select></label>
            <label>Barbeiro (opcional)<select className="aq-input" value={novoForm.barbeiro} onChange={event => setNF({ barbeiro: event.target.value })}>
              <option value="">Qualquer profissional</option>
              {(conf.barbeiros || []).filter(item => item.ativo !== false).map(item => <option key={item.id} value={item.nome}>{item.nome}</option>)}
            </select></label>
            <label>Data<input className="aq-input" type="date" required value={novoForm.data} onChange={event => setNF({ data: event.target.value })}/></label>
            <label>Horário<input className="aq-input" type="time" required value={novoForm.hora} onChange={event => setNF({ hora: event.target.value })}/></label>
          </div>
        </div>
        <div className="aq-dialog-footer">
          {error && <p role="alert" className="aq-form-error">{error}</p>}
          <div>
            <button className="aq-btn" type="button" onClick={onClose} disabled={novoEnviando}>Cancelar</button>
            <button className="aq-btn aq-primary" type="submit" disabled={novoEnviando}>{novoEnviando ? "Agendando…" : "Criar agendamento"}</button>
          </div>
        </div>
      </form>
    </AdminDialog>
  );
};

const AgendaPage = ({ agendaState, setAgendaState, onNew, focusSlot, navigate }) => {
  const toast = useToast();
  const now = useLiveTime();
  const { mode } = useLive();
  const [view, setView] = useState("dia");
  const [day, setDay] = useState(() => (now.getDay() + 6) % 7);
  const [sinaisAtivos, setSinaisAtivos] = useState({});
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [pending, setPending] = useState(null);
  const rowRefs = useRef(new Map());
  const viewingSlot = agendaState.find(slot => slot.id === selectedSlot);
  const todayIndex = (now.getDay() + 6) % 7;

  useEffect(() => {
    if (!focusSlot) return;
    setView("dia");
    const frame = requestAnimationFrame(() => {
      const row = rowRefs.current.get(focusSlot.id);
      row?.scrollIntoView({ block: "center" });
      row?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusSlot]);

  // F.6: botões reais (guardados por hasBackend — em demo, comportamento antigo).
  const handleReagendar = async (s) => {
    if (!ENV.hasBackend) { toast(`${s.nome} movido para a fila de reagendamento`, A.cyan, "calendar"); return; }
    const data = window.prompt("Reagendar — nova DATA (AAAA-MM-DD):"); if (!data) return;
    const hora = window.prompt("Reagendar — novo HORÁRIO (HH:MM):"); if (!hora) return;
    try {
      const r = await api.reagendar(s.id, { data, hora });
      if (r && r.success) { setAgendaState(prev=>prev.map(x=>x.id===s.id?{...x,status:"cancelado"}:x)); toast(`${s.nome} reagendado p/ ${data} ${hora} ✓`, A.cyan, "calendar"); }
      else toast((r&&r.error)||"Não foi possível reagendar", A.amber, "warning");
    } catch(e){ toast("Falha de rede ao reagendar", A.red, "warning"); }
  };
  const handleCancelar = async (s) => {
    if (!ENV.hasBackend) { setAgendaState(prev=>prev.map(x=>x.id===s.id?{...x,status:"cancelado"}:x)); toast(`${s.nome} — horário ${s.hora} cancelado (demo).`, A.amber, "warning"); return; }
    if (typeof window!=="undefined" && !window.confirm(`Cancelar o horário ${s.hora} de ${s.nome}?`)) return;
    try {
      const r = await api.cancelar(s.id, DB.clientes.find(client => client.id === s.clienteId)?.telefone);
      if (r && r.success) { setAgendaState(prev=>prev.map(x=>x.id===s.id?{...x,status:"cancelado"}:x)); toast(`${s.nome} — ${s.hora} cancelado ✓ Fila notificada.`, A.amber, "warning"); }
      else toast((r&&r.error)||"Não foi possível cancelar", A.amber, "warning");
    } catch(e){ toast("Falha de rede ao cancelar", A.red, "warning"); }
  };
  const handleSinal = async (s, cliente) => {
    if (!ENV.hasBackend) { setSinaisAtivos(prev=>({...prev,[s.id]:true})); toast(`Sinal enviado para ${cliente?.nome ?? s.nome} (demo)`, A.purple, "phone"); return; }
    const tel = cliente?.telefone;
    if (!tel) { toast("Cliente sem telefone p/ enviar o sinal", A.amber, "warning"); return; }
    try {
      const r = await api.enviarSinal(tel, cliente?.id, s.valor);
      if (r && r.success !== false && !r.error) { setSinaisAtivos(prev=>({...prev,[s.id]:true})); toast(`Sinal enviado para ${cliente?.nome ?? s.nome} · WhatsApp ✓`, A.purple, "phone"); }
      else toast((r&&r.error)||"Não foi possível enviar o sinal", A.amber, "warning");
    } catch(e){ toast("Falha de rede ao enviar sinal", A.red, "warning"); }
  };
  // v5: estorno do sinal (Mercado Pago)
  const handleEstornar = async (s) => {
    if (!ENV.hasBackend) { toast("Estorno disponível só com o backend conectado", A.amber, "warning"); return; }
    if (typeof window!=="undefined" && !window.confirm(`Estornar o sinal de ${s.nome}? O valor volta ao cliente pelo Mercado Pago.`)) return;
    try {
      const r = await api.estornarSinal(adminKeyStore.get(), s.id);
      if (r && r.success) { setAgendaState(prev=>prev.map(x=>x.id===s.id?{...x,sinalStatus:"estornado"}:x)); toast(`Sinal de ${s.nome} estornado ✓`, A.green, "check"); }
      else toast((r&&r.error)||"Não foi possível estornar", A.amber, "warning");
    } catch(e){ toast("Falha de rede ao estornar", A.red, "warning"); }
  };
  // A4: registrar PRESENÇA / FALTA do cliente (resolve o gap operacional nº 1 — antes o
  // dono não tinha como marcar um no-show, e o verificarFeedback faturava todo confirmado).
  const handlePresenca = async (s) => {
    if (!ENV.hasBackend) { setAgendaState(prev=>prev.map(x=>x.id===s.id?{...x,status:"presenca_confirmada"}:x)); toast(`${s.nome} — presença confirmada (demo)`, A.green, "check"); return; }
    try {
      const r = await api.marcarPresenca(adminKeyStore.get(), s.id);
      if (r && r.success) { setAgendaState(prev=>prev.map(x=>x.id===s.id?{...x,status:"presenca_confirmada"}:x)); toast(`${s.nome} — presença confirmada ✓`, A.green, "check"); }
      else toast((r&&r.error)||"Não foi possível registrar presença", A.amber, "warning");
    } catch(e){ toast("Falha de rede ao registrar presença", A.red, "warning"); }
  };
  const handleFalta = async (s) => {
    if (!ENV.hasBackend) { setAgendaState(prev=>prev.map(x=>x.id===s.id?{...x,status:"faltou"}:x)); toast(`${s.nome} — marcado como falta (demo)`, A.amber, "warning"); return; }
    if (typeof window!=="undefined" && !window.confirm(`Marcar FALTA de ${s.nome} às ${s.hora}? Não conta como atendido.`)) return;
    try {
      const r = await api.marcarFalta(adminKeyStore.get(), s.id);
      if (r && r.success) { setAgendaState(prev=>prev.map(x=>x.id===s.id?{...x,status:"faltou"}:x)); toast(`${s.nome} — falta registrada`, A.amber, "warning"); }
      else toast((r&&r.error)||"Não foi possível registrar a falta", A.amber, "warning");
    } catch(e){ toast("Falha de rede ao registrar falta", A.red, "warning"); }
  };

  const perform = async (handler, slot) => {
    if (pending !== null) return;
    setSelectedSlot(null);
    setPending(slot.id);
    try {
      await handler(slot);
    } finally {
      setPending(null);
    }
  };

  const canMarkAttendance = slot => !["realizado", "presenca_confirmada", "faltou", "intervalo", "vago", "cancelado"].includes(slot.status);
  const showActions = slot => slot.nome !== "—" && slot.status !== "cancelado";
  const week = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const weekSlots = day === todayIndex ? agendaState : mode === "demo" ? agendaState.slice(0, day + 2) : [];
  const freeSlots = agendaState.filter(slot => ["vago", "cancelado"].includes(slot.status));

  return (
    <div className="aq-page">
      <div className="aq-page-head">
        <div><h1>Agenda</h1><p>{formatDateBR(now)} · {agendaState.length} horários</p></div>
        <button type="button" className="aq-btn aq-primary" onClick={onNew}><Ico n="plus" size={18}/>Novo</button>
      </div>
      <div className="aq-agenda-layout">
        <section className="aq-panel" aria-labelledby="aq-agenda-title">
          <header className="aq-section-head">
            <h2 id="aq-agenda-title">{view === "dia" ? "Horários do dia" : "Horários da semana"}</h2>
            <div className="aq-segments" aria-label="Período">
              <button className="aq-btn" type="button" aria-pressed={view === "dia"} onClick={() => setView("dia")}>Dia</button>
              <button className="aq-btn" type="button" aria-pressed={view === "semana"} onClick={() => setView("semana")}>Semana</button>
            </div>
          </header>
          {view === "dia" ? <>
            {agendaState.map(slot => {
              const client = DB.clientes.find(item => item.id === slot.clienteId);
              return (
                <article className="aq-agenda-row" tabIndex={-1} key={slot.id} data-highlight={focusSlot?.id === slot.id}
                  ref={node => { if (node) rowRefs.current.set(slot.id, node); else rowRefs.current.delete(slot.id); }}>
                  <span className="aq-slot-time">{slot.hora}</span>
                  <SlotInfo slot={slot}/>
                  <div className="aq-slot-meta"><SlotStatus slot={slot} signal={sinaisAtivos[slot.id]}/>
                    {(slot.valor > 0 || client) && <small>{[slot.valor > 0 && moneyBRL.format(slot.valor), client && `Score ${client.score}`].filter(Boolean).join(" · ")}</small>}
                  </div>
                  {showActions(slot) && <div className="aq-slot-actions">
                    {canMarkAttendance(slot) && <button className="aq-btn" type="button" disabled={pending !== null}
                      aria-label={`Registrar presença de ${slot.nome}`} onClick={() => perform(handlePresenca, slot)}><Ico n="check" size={17}/>Presença</button>}
                    <button className="aq-icon-btn" type="button" aria-label={`Ações de ${slot.nome}`} aria-haspopup="dialog" disabled={pending !== null}
                      onClick={() => setSelectedSlot(slot.id)}><Ico n="more" size={21}/></button>
                  </div>}
                </article>
              );
            })}
            {!agendaState.length && <p className="aq-empty">Nenhum horário registrado hoje.</p>}
          </> : <>
            <div className="aq-week" aria-label="Dia da semana">
              {week.map((label, index) => <button className="aq-btn" key={label} type="button" aria-pressed={index === day} onClick={() => setDay(index)}>{label}</button>)}
            </div>
            {mode === "demo" && day !== todayIndex && <p className="aq-empty">Horários de exemplo</p>}
            {weekSlots.map(slot => day === todayIndex
              ? <button key={slot.id} type="button" className="aq-preview-row" onClick={() => navigate("agenda", slot.id)}>
                <span className="aq-slot-time">{slot.hora}</span><SlotInfo slot={slot}/><SlotStatus slot={slot}/>
              </button>
              : <div key={slot.id} className="aq-preview-row"><span className="aq-slot-time">{slot.hora}</span><SlotInfo slot={slot}/><SlotStatus slot={slot}/></div>)}
            {!weekSlots.length && <p className="aq-empty">{day === todayIndex ? "Nenhum horário registrado hoje." : "O painel conectado carrega os horários do dia atual."}</p>}
          </>}
        </section>
        <aside className="aq-agenda-side">
          <section className="aq-panel">
            <header className="aq-section-head"><h2>Horários vagos</h2></header>
            {freeSlots.length ? freeSlots.map(slot => (
              <div className="aq-aside-row" key={slot.id}><strong>{slot.hora}</strong><button className="aq-btn" type="button" onClick={() => onNew(slot.hora)}>Preencher</button></div>
            )) : <p className="aq-empty">Nenhuma vaga na agenda de hoje.</p>}
          </section>
          <section className="aq-panel">
            <header className="aq-section-head"><h2>Fila de espera</h2></header>
            {mode === "demo" && DB.waitlist.slice(0, 3).map(item => (
              <div className="aq-aside-row" key={item.id}><span><strong>{item.nome}</strong><small>{item.servico}</small></span>{item.ttl && <small>{item.ttl} min</small>}</div>
            ))}
            <div className="aq-aside-footer"><button className="aq-btn" type="button" onClick={() => navigate("waitlist")}>Abrir fila de espera</button></div>
          </section>
        </aside>
      </div>
      {viewingSlot && <AdminDialog title={viewingSlot.nome} variant="aq-actions-dialog" onClose={() => setSelectedSlot(null)}>
        <div className="aq-dialog-body">
          <p className="aq-form-note">{viewingSlot.hora} · {viewingSlot.servico}</p>
          <div className="aq-action-list">
            <button className="aq-btn" type="button" onClick={() => perform(handleReagendar, viewingSlot)}>Reagendar</button>
            {viewingSlot.status === "risco" && <button className="aq-btn" type="button" disabled={sinaisAtivos[viewingSlot.id]}
              onClick={() => perform(slot => handleSinal(slot, DB.clientes.find(client => client.id === slot.clienteId)), viewingSlot)}>
              {sinaisAtivos[viewingSlot.id] ? "Sinal enviado" : "Solicitar sinal"}
            </button>}
            {viewingSlot.sinalStatus === "pago" && <button className="aq-btn" type="button" onClick={() => perform(handleEstornar, viewingSlot)}>Estornar sinal</button>}
            {canMarkAttendance(viewingSlot) && <button className="aq-btn" type="button" onClick={() => perform(handleFalta, viewingSlot)}>Registrar falta</button>}
            <button className="aq-btn aq-danger" type="button" onClick={() => perform(handleCancelar, viewingSlot)}>Cancelar atendimento</button>
          </div>
        </div>
      </AdminDialog>}
    </div>
  );
};

const ClientesPage = ({ initialFilter = "todos" }) => {
  const toast = useToast();
  const [filter, setFilter] = useState(initialFilter);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [cliTab, setCliTab] = useState("ficha");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importEnviando, setImportEnviando] = useState(false);
  const [importError, setImportError] = useState("");
  const [importStatus, setImportStatus] = useState("");
  const [clientAction, setClientAction] = useState(null);
  const [clientFeedback, setClientFeedback] = useState(null);
  const searchRef = useRef(null);
  const searchId = useId();

  const parseCSV = (txt) => {
    const linhas = String(txt || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!linhas.length) return [];
    let inicio = 0;
    if (/nome|telefone|tel|email|nasc/i.test(linhas[0])) inicio = 1;
    const out = [];
    for (let i = inicio; i < linhas.length; i++) {
      const cols = linhas[i].split(/[,;\t]/).map(s => s.trim().replace(/^"|"$/g, ""));
      const nome = cols[0] || "", telefone = cols[1] || "", nascimento = cols[2] || "", email = cols[3] || "";
      if (nome || telefone) out.push({ nome, telefone, nascimento, email });
    }
    return out;
  };
  const normalize = value => String(value ?? "").toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
  const clientPhone = client => client?.telefone ?? client?.tel ?? "";
  const nextAppointmentLabel = value => {
    if (typeof value === "string" || typeof value === "number") return String(value || "—");
    if (value && typeof value === "object") {
      const parts = [value.data, value.horario, value.servico]
        .filter(part => typeof part === "string" || typeof part === "number")
        .map(part => String(part).trim())
        .filter(Boolean);
      return parts.length ? parts.join(" · ") : "—";
    }
    return "—";
  };
  const money = value => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value) || 0);
  const giveFeedback = (tone, text) => setClientFeedback({ tone, text });
  const filters = [
    { id: "todos", label: "Todos", count: DB.clientes.length },
    { id: "vip", label: "VIP", count: DB.clientes.filter(c => c.nivel === "VIP").length },
    { id: "risco", label: "Risco", count: DB.clientes.filter(c => BE.shouldFlagRisk(c)).length },
    { id: "reativacao", label: "Reativar", count: DB.clientes.filter(c => BE.shouldSuggestRecurrence(c)).length },
  ];
  const matchesFilter = client => {
    if (filter === "vip") return client.nivel === "VIP";
    if (filter === "risco") return BE.shouldFlagRisk(client);
    if (filter === "reativacao") return BE.shouldSuggestRecurrence(client);
    return true;
  };
  const filtered = DB.clientes
    .filter(matchesFilter)
    .filter(client => !search || normalize(`${client.nome ?? ""} ${clientPhone(client)} ${client.nivel ?? ""}`).includes(normalize(search)));
  const sel = selected == null ? null : DB.clientes.find(client => String(client.id) === String(selected)) || null;
  const openClient = client => {
    setClientFeedback(null);
    setCliTab("ficha");
    setSelected(client.id);
  };
  const closeDetails = () => {
    setSelected(null);
    setClientFeedback(null);
  };
  const resetSearchAndFilter = () => {
    setSearch("");
    setFilter("todos");
    searchRef.current?.focus();
  };
  const refreshClientLocally = update => {
    liveDataStore.set(current => current ? { ...current, clientes: update(current.clientes || []) } : current);
  };

  const handleImportar = async () => {
    const clientes = parseCSV(importText);
    if (!clientes.length) {
      setImportStatus("");
      setImportError("Cole ao menos uma linha com nome ou telefone. Confira o formato e tente novamente.");
      return;
    }
    if (!ENV.hasBackend) {
      setImportStatus("");
      setImportError("O painel está em demonstração. Conecte o backend para importar clientes; seu texto foi mantido.");
      return;
    }
    setImportEnviando(true);
    setImportError("");
    setImportStatus("Importando clientes…");
    try {
      const r = await api.importarClientes(adminKeyStore.get(), clientes);
      if (r?._demo) {
        setImportStatus("");
        setImportError("O painel está em demonstração. Nenhum cliente foi importado; conecte o backend e tente novamente.");
      } else if (r?.success) {
        const summary = `Importação concluída: ${Number(r.novos) || 0} novos · ${Number(r.atualizados) || 0} atualizados${r.ignorados ? ` · ${Number(r.ignorados)} ignorados` : ""}.`;
        setImportStatus(summary);
        setImportText("");
        toast(summary, A.green, "check");
        setImportOpen(false);
      } else {
        setImportStatus("");
        setImportError(`Não foi possível importar os clientes. ${r?.error || "Confira os dados e a conexão do backend e tente novamente."}`);
      }
    } catch (error) {
      setImportStatus("");
      setImportError("Falha de conexão ao importar. Confira a internet e tente novamente; o conteúdo continua no campo.");
    } finally {
      setImportEnviando(false);
    }
  };

  const handleRecurrence = async () => {
    if (clientAction) return;
    if (!ENV.hasBackend) {
      giveFeedback("warning", "Demonstração: nenhum lembrete foi enviado. Conecte o backend para enviar pelo WhatsApp.");
      return;
    }
    setClientAction("recurrence");
    giveFeedback("pending", "Enviando lembrete…");
    try {
      const r = await api.enviarLembrete(clientPhone(sel) || null, sel.id);
      if (r?._demo) giveFeedback("warning", "Demonstração: nenhum lembrete foi enviado. Conecte o backend para enviar pelo WhatsApp.");
      else if (r?.success && r.enviado) giveFeedback("success", `Lembrete enviado para ${sel.nome}.`);
      else if (r?.success) giveFeedback("warning", "O lembrete foi registrado, mas o WhatsApp não confirmou o envio. Confira a integração antes de tentar novamente.");
      else giveFeedback("error", `Não foi possível enviar o lembrete. ${r?.error || "Confira a conexão e tente novamente."}`);
    } catch (error) {
      giveFeedback("error", "Falha de conexão ao enviar o lembrete. Confira a internet e tente novamente.");
    } finally {
      setClientAction(null);
    }
  };

  const handleSignal = async () => {
    if (clientAction) return;
    if (!ENV.hasBackend) {
      giveFeedback("warning", "Demonstração: nenhum sinal foi solicitado. Para cobrar, use um agendamento com valor definido.");
      return;
    }
    const valor = Math.round(configStore.get()?.operacao?.sinalPct ?? 30);
    setClientAction("signal");
    giveFeedback("pending", "Verificando os dados do sinal…");
    try {
      const r = await api.enviarSinal(clientPhone(sel) || null, sel.id, valor);
      if (r?._demo) giveFeedback("warning", "Demonstração: nenhum sinal foi solicitado. Para cobrar, use um agendamento com valor definido.");
      else if (r?.info) giveFeedback("warning", "Para gerar a cobrança, abra um agendamento deste cliente com valor definido e solicite o sinal por lá.");
      else if (r?.pix?.erro) giveFeedback("error", `Não foi possível gerar a cobrança. ${r.pix.erro}`);
      else if (r?.success && r.enviado) giveFeedback("success", `Cobrança de sinal enviada para ${sel.nome}.`);
      else if (r?.success && r.pix) giveFeedback("warning", "A cobrança foi criada, mas o WhatsApp não confirmou o envio. Confira a integração antes de tentar novamente.");
      else giveFeedback("error", `Não foi possível solicitar o sinal. ${r?.error || "Confira os dados do agendamento e tente novamente."}`);
    } catch (error) {
      giveFeedback("error", "Falha de conexão ao solicitar o sinal. Confira a internet e tente novamente.");
    } finally {
      setClientAction(null);
    }
  };

  const handleBlock = async () => {
    if (clientAction) return;
    if (!ENV.hasBackend) {
      giveFeedback("error", "Bloqueio disponível quando o backend estiver conectado. Nenhuma alteração foi feita.");
      return;
    }
    const action = sel.bloqueado ? "desbloquear" : "bloquear";
    if (!window.confirm(`Deseja ${action} ${sel.nome}? Cliente bloqueado não consegue agendar pelo site.`)) return;
    const key = adminKeyStore.get() || window.prompt("Informe a chave de admin para continuar:");
    if (!key) {
      giveFeedback("warning", "A ação foi cancelada porque a chave de admin não foi informada.");
      return;
    }
    setClientAction("block");
    giveFeedback("pending", `${sel.bloqueado ? "Desbloqueando" : "Bloqueando"} cliente…`);
    try {
      const blocked = !sel.bloqueado;
      const r = await api.clienteBloquear(key, clientPhone(sel), blocked);
      if (r?._demo) giveFeedback("error", "Demonstração: o bloqueio não foi alterado. Conecte o backend e tente novamente.");
      else if (r?.success) {
        const actualBlocked = typeof r.bloqueado === "boolean" ? r.bloqueado : blocked;
        refreshClientLocally(clients => clients.map(client => String(client.id) === String(sel.id) ? { ...client, bloqueado: actualBlocked } : client));
        giveFeedback("success", actualBlocked ? "Cliente bloqueado. Ele não consegue agendar pelo site." : "Cliente desbloqueado e liberado para agendar pelo site.");
      } else giveFeedback("error", `Não foi possível atualizar o bloqueio. ${r?.error || "Confira a chave e tente novamente."}`);
    } catch (error) {
      giveFeedback("error", "Falha de conexão ao atualizar o bloqueio. Confira a internet e tente novamente.");
    } finally {
      setClientAction(null);
    }
  };

  const handleDelete = async () => {
    if (clientAction) return;
    if (!ENV.hasBackend) {
      giveFeedback("error", "Exclusão disponível quando o backend estiver conectado. Nenhum dado foi removido.");
      return;
    }
    const confirmed = window.confirm(`Excluir ${sel.nome} do cadastro?\n\nIsso remove a ficha do cliente, incluindo nome, contato e pontos. O histórico de agendamentos e o financeiro são mantidos.\n\nEssa ação não pode ser desfeita.`);
    if (!confirmed) return;
    const key = adminKeyStore.get() || window.prompt("Informe a chave de admin para continuar:");
    if (!key) {
      giveFeedback("warning", "A exclusão foi cancelada porque a chave de admin não foi informada.");
      return;
    }
    const deletedName = sel.nome;
    setClientAction("delete");
    giveFeedback("pending", "Excluindo cadastro…");
    try {
      const r = await api.clienteExcluir(key, clientPhone(sel));
      if (r?._demo) giveFeedback("error", "Demonstração: o cliente não foi excluído. Conecte o backend e tente novamente.");
      else if (r?.success) {
        refreshClientLocally(clients => clients.filter(client => String(client.id) !== String(sel.id)));
        toast(`${deletedName} excluído do cadastro.`, A.green, "check");
        setSelected(null);
        setClientFeedback(null);
        requestAnimationFrame(() => searchRef.current?.focus());
      } else giveFeedback("error", `Não foi possível excluir o cadastro. ${r?.error || "Confira a chave e tente novamente."}`);
    } catch (error) {
      giveFeedback("error", "Falha de conexão ao excluir. Confira a internet e tente novamente.");
    } finally {
      setClientAction(null);
    }
  };

  const handleRedeemPoints = async () => {
    if (clientAction) return;
    const value = window.prompt(`Quantos pontos deseja resgatar de ${sel.nome}? Saldo: ${sel.pontos || 0}`);
    const points = Number.parseInt(value, 10);
    if (!points || points < 1) return;
    setClientAction("points");
    giveFeedback("pending", "Registrando resgate de pontos…");
    try {
      const r = await api.pontosResgatar(adminKeyStore.get(), sel.id, points, "Resgate no painel");
      if (r?._demo) giveFeedback("error", "Demonstração: os pontos não foram alterados. Conecte o backend e tente novamente.");
      else if (r?.success) {
        const saldo = Number(r.saldo);
        const saldoAtual = r.saldo != null && Number.isFinite(saldo) ? saldo : Math.max(0, (Number(sel.pontos) || 0) - points);
        refreshClientLocally(clients => clients.map(client => String(client.id) === String(sel.id) ? { ...client, pontos: saldoAtual } : client));
        giveFeedback("success", `Resgate registrado. Saldo atualizado: ${saldoAtual} pontos.`);
      } else giveFeedback("error", `Não foi possível resgatar os pontos. ${r?.error || "Confira o saldo e tente novamente."}`);
    } catch (error) {
      giveFeedback("error", "Falha de conexão ao resgatar pontos. Confira a internet e tente novamente.");
    } finally {
      setClientAction(null);
    }
  };

  const summary = [
    { label: "Ativos", value: DB.clientes.length },
    { label: "VIPs", value: filters[1].count },
    { label: "Em risco", value: filters[2].count },
    { label: "Ticket médio", value: DB.mes?.ticket ? money(DB.mes.ticket) : "—" },
  ];
  const emptyLabel = DB.clientes.length === 0
    ? "Ainda não há clientes cadastrados. Cole abaixo os dados CSV ou as linhas copiadas de uma planilha para começar."
    : `Nenhum cliente encontrado em “${filters.find(item => item.id === filter)?.label || "Todos"}”${search ? ` para “${search}”` : ""}.`;

  return (
    <div className="aq-page aq-clients">
      <header className="aq-page-head aq-clients-head">
        <div>
          <h1>Clientes</h1>
          <p>Encontre cadastros, acompanhe o relacionamento e confira o próximo horário.</p>
        </div>
        <button className="aq-btn aq-primary" type="button" onClick={() => { setImportError(""); setImportStatus(""); setImportOpen(true); }}>
          <Ico n="plus" size={17}/> Importar CSV colado
        </button>
      </header>

        <ShadcnCard size="sm" className="aq-clients-summary-card" role="region" aria-label="Resumo da base de clientes">
        <dl className="aq-clients-summary">
          {summary.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
        </dl>
      </ShadcnCard>

      <ShadcnCard size="sm" className="aq-clients-list-card" role="region" aria-labelledby="aq-clients-list-title">
        <ShadcnCardHeader className="aq-clients-list-header">
          <div className="aq-shadcn-card-heading">
            <ShadcnCardTitle id="aq-clients-list-title">Base de clientes</ShadcnCardTitle>
            <ShadcnCardDescription>{filtered.length} de {DB.clientes.length} {DB.clientes.length === 1 ? "cliente" : "clientes"}</ShadcnCardDescription>
          </div>
        </ShadcnCardHeader>
        <ShadcnCardContent className="aq-clients-content">
          <div className="aq-clients-controls">
            <label className="aq-clients-search" htmlFor={searchId}>
              <span>Buscar clientes</span>
              <span className="aq-clients-search-field">
                <Ico n="search" size={17}/>
                <input ref={searchRef} id={searchId} className="aq-input" type="search" value={search}
                  onChange={event => setSearch(event.target.value)} placeholder="Nome, telefone ou nível" autoComplete="off"/>
              </span>
            </label>
            <div className="aq-clients-filter-label">Filtrar por</div>
            <div className="aq-clients-filters" role="group" aria-label="Filtrar clientes">
              {filters.map(item => (
                <button key={item.id} type="button" className="aq-clients-filter aq-btn" aria-pressed={filter === item.id}
                  onClick={() => setFilter(item.id)}>
                  <span>{item.label}</span><span className="aq-clients-count">{item.count}</span>
                </button>
              ))}
            </div>
          </div>

          {filtered.length > 0 ? <>
            <div className="aq-clients-table-wrap" role="region" aria-label="Tabela de clientes. Use a rolagem interna para ver todas as colunas." tabIndex={0}>
              <table className="aq-clients-table">
                <caption className="aq-clients-sr-only">Clientes filtrados por nome, nível, score, última visita, total gasto e próximo horário</caption>
                <thead><tr>
                  <th scope="col">Cliente</th><th scope="col">Nível</th><th scope="col">Score</th>
                  <th scope="col">Última visita</th><th scope="col">Total</th><th scope="col">Próximo horário</th><th scope="col">Atenção</th>
                </tr></thead>
                <tbody>{filtered.map((client, index) => {
                  const score = Number(client.score) || 0;
                  const level = client.nivel || "Sem nível";
                  const next = nextAppointmentLabel(client.proximo);
                  return <tr key={client.id ?? `${client.nome}-${index}`}>
                    <td>
                      <button type="button" className="aq-clients-open" onClick={() => openClient(client)} aria-label={`Abrir ficha e histórico de ${client.nome || "cliente"}`}>
                        <Avatar nome={client.nome || "Cliente"} size={38} color={BE.prioridade(score).color}/>
                        <span className="aq-clients-name-group"><strong>{client.nome || "Cliente sem nome"}</strong><span>{Number(client.visitas) || 0} visitas · {Number(client.cancelamentos) || 0} cancelamentos</span></span>
                      </button>
                    </td>
                    <td><span className="aq-clients-level"><Badge color={NIVEL_COLOR[level] ?? A.textSec}>{level}</Badge>{client.fidelidade?.nivel && <span className="aq-clients-loyalty" title="Nível por frequência">{client.fidelidade.nivel}</span>}</span></td>
                    <td><ScoreDot score={score}/></td>
                    <td>{Number(client.diasSemVisitar) || 0} dias atrás</td>
                    <td className="aq-clients-money">{money(client.gasto)}</td>
                    <td><span className={next === "—" ? "aq-clients-next aq-clients-muted" : "aq-clients-next"}>{next === "—" ? "Sem próximo horário" : next}</span></td>
                    <td><span className="aq-clients-alerts">{BE.shouldSuggestRecurrence(client) && <Badge color={A.purple} dot>Reativar</Badge>}{BE.shouldActivateSinal(client) && <Badge color={A.red} dot>Sinal</Badge>}{!BE.shouldSuggestRecurrence(client) && !BE.shouldActivateSinal(client) && <span className="aq-clients-muted">—</span>}</span></td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
            <ul className="aq-clients-mobile-list" aria-label="Lista de clientes">
              {filtered.map((client, index) => {
                const score = Number(client.score) || 0;
                const next = nextAppointmentLabel(client.proximo);
                return <li key={client.id ?? `${client.nome}-${index}`}>
                  <button type="button" className="aq-clients-mobile-row" onClick={() => openClient(client)}
                    aria-label={`Abrir ficha de ${client.nome || "cliente"}, nível ${client.nivel || "sem nível"}. Próximo horário: ${next === "—" ? "nenhum" : next}`}>
                    <Avatar nome={client.nome || "Cliente"} size={40} color={BE.prioridade(score).color}/>
                    <span className="aq-clients-mobile-main">
                      <strong>{client.nome || "Cliente sem nome"}</strong>
                      <span className="aq-clients-mobile-meta"><Badge color={NIVEL_COLOR[client.nivel] ?? A.textSec}>{client.nivel || "Sem nível"}</Badge><span>Score <ScoreDot score={score}/></span></span>
                      <span className="aq-clients-mobile-next"><span>Próximo horário</span><strong>{next === "—" ? "Sem horário marcado" : next}</strong></span>
                    </span>
                    <span className="aq-clients-mobile-detail">Abrir ficha</span>
                  </button>
                </li>;
              })}
            </ul>
          </> : <div className="aq-clients-empty" role="status">
            <span className="aq-clients-empty-icon" aria-hidden="true"><Ico n="clients" size={22}/></span>
            <div><h3>{DB.clientes.length === 0 ? "Sua base começa aqui" : "Nenhum cliente nesta seleção"}</h3><p>{emptyLabel}</p></div>
            {DB.clientes.length > 0
              ? <button type="button" className="aq-btn" onClick={resetSearchAndFilter}>Limpar busca e filtros</button>
              : <button type="button" className="aq-btn aq-primary" onClick={() => { setImportError(""); setImportStatus(""); setImportOpen(true); }}>Colar dados CSV</button>}
          </div>}
        </ShadcnCardContent>
      </ShadcnCard>

      {sel && <AdminDialog title={`Ficha de ${sel.nome || "cliente"}`} variant="aq-clients-dialog" onClose={closeDetails} busy={!!clientAction}>
        <div className="aq-dialog-body aq-clients-dialog-body">
          <div className="aq-clients-detail-tabs" role="group" aria-label="Detalhes do cliente">
            <button type="button" className="aq-btn" aria-pressed={cliTab === "ficha"} data-initial-focus onClick={() => setCliTab("ficha")}>Ficha</button>
            <button type="button" className="aq-btn" aria-pressed={cliTab === "historico"} onClick={() => setCliTab("historico")}>Histórico ({Array.isArray(sel.historico) ? sel.historico.length : 0})</button>
          </div>
          {clientFeedback && <p className={`aq-clients-feedback aq-clients-feedback-${clientFeedback.tone}`} role={clientFeedback.tone === "error" ? "alert" : "status"} aria-live="polite">{clientFeedback.text}</p>}
          {cliTab === "ficha" ? <div className="aq-clients-detail-content">
            <section className="aq-clients-profile" aria-labelledby="aq-clients-profile-title">
              <Avatar nome={sel.nome || "Cliente"} size={48} color={BE.prioridade(Number(sel.score) || 0).color}/>
              <div><h3 id="aq-clients-profile-title">{sel.nome || "Cliente sem nome"}</h3><p>{clientPhone(sel) || "Telefone não informado"}</p></div>
              {sel.bloqueado && <Badge color={A.red}>Bloqueado</Badge>}
            </section>
            <dl className="aq-clients-detail-stats">
              <div><dt>Score</dt><dd><ScoreDot score={Number(sel.score) || 0} showLabel/></dd></div>
              <div><dt>Nível</dt><dd><Badge color={NIVEL_COLOR[sel.nivel] ?? A.textSec}>{sel.nivel || "Sem nível"}</Badge></dd></div>
              <div><dt>Visitas</dt><dd>{Number(sel.visitas) || 0}</dd></div>
              <div><dt>Cancelamentos</dt><dd>{Number(sel.cancelamentos) || 0}</dd></div>
              <div><dt>Gasto total</dt><dd className="aq-clients-money">{money(sel.gasto)}</dd></div>
              <div><dt>Última visita</dt><dd>{Number(sel.diasSemVisitar) || 0} dias atrás</dd></div>
              <div className="aq-clients-detail-wide"><dt>Próximo horário</dt><dd>{nextAppointmentLabel(sel.proximo) === "—" ? "Sem horário marcado" : nextAppointmentLabel(sel.proximo)}</dd></div>
              <div className="aq-clients-detail-wide"><dt>Último lembrete</dt><dd>{sel.ultimoLembrete || "Nunca enviado"}</dd></div>
              <div className="aq-clients-detail-wide"><dt>Pontos de fidelidade</dt><dd>{Number(sel.pontos) || 0} pontos</dd></div>
            </dl>

            {BE.shouldSuggestRecurrence(sel) && <section className="aq-clients-action-section" aria-labelledby="aq-clients-recurrence-title">
              <h3 id="aq-clients-recurrence-title">Sugestão de recorrência</h3>
              <p>{Number(sel.diasSemVisitar) || 0} dias sem visitar e histórico de frequência. Um lembrete pode ajudar a retomar o contato.</p>
              <div className="aq-clients-action-buttons">
                <button className="aq-btn" type="button" disabled={!!clientAction} onClick={() => { toast("Sugestão de recorrência ignorada.", A.textSec, "check"); giveFeedback("info", "Sugestão ignorada para esta visualização."); }}>Ignorar</button>
                <button className="aq-btn aq-primary" type="button" disabled={!!clientAction} onClick={handleRecurrence}>{clientAction === "recurrence" ? "Enviando…" : "Enviar lembrete"}</button>
              </div>
            </section>}

            {BE.shouldActivateSinal(sel) && <section className="aq-clients-action-section" aria-labelledby="aq-clients-signal-title">
              <h3 id="aq-clients-signal-title">Sinal para reduzir risco</h3>
              <p>A cobrança precisa estar vinculada a um agendamento com valor definido. Nenhuma cobrança é enviada sem esses dados.</p>
              <button className="aq-btn aq-danger" type="button" disabled={!!clientAction} onClick={handleSignal}>{clientAction === "signal" ? "Verificando…" : "Verificar solicitação de sinal"}</button>
            </section>}

            <section className="aq-clients-action-section" aria-label="Ações do cadastro">
              <div className="aq-clients-points-action"><span>Resgate de pontos</span><button className="aq-btn" type="button" disabled={!ENV.hasBackend || !(Number(sel.pontos) > 0) || !!clientAction} onClick={handleRedeemPoints}>{clientAction === "points" ? "Registrando…" : "Resgatar"}</button></div>
              <button className="aq-btn" type="button" disabled={!!clientAction} onClick={handleBlock}>{clientAction === "block" ? "Atualizando bloqueio…" : sel.bloqueado ? "Desbloquear cliente" : "Bloquear cliente"}</button>
              <button className="aq-btn aq-danger" type="button" disabled={!!clientAction} onClick={handleDelete}>{clientAction === "delete" ? "Excluindo…" : "Excluir cliente"}</button>
            </section>
          </div> : <section className="aq-clients-history" aria-labelledby="aq-clients-history-title">
            <header className="aq-clients-history-head"><div><h3 id="aq-clients-history-title">Histórico de visitas</h3><p>{Array.isArray(sel.historico) ? sel.historico.length : 0} registros recentes</p></div>
              <button className="aq-btn" type="button" disabled={!Array.isArray(sel.historico) || sel.historico.length === 0} onClick={() => {
                const history = Array.isArray(sel.historico) ? sel.historico : [];
                exportCSV(`historico_${String(sel.nome || "cliente").toLowerCase().replace(/\s+/g, "_")}.csv`, ["Data", "Serviço", "Valor (R$)"], history.map(item => [item.d, item.s, item.v]));
                toast(`Histórico de ${sel.nome} exportado.`, A.green, "check");
              }}>Exportar CSV</button>
            </header>
            {Array.isArray(sel.historico) && sel.historico.length > 0
              ? <ul className="aq-clients-history-list">{sel.historico.map((item, index) => <li key={`${item.d}-${item.s}-${index}`}><span><strong>{item.s || "Visita"}</strong><small>{item.d || "Data não informada"}</small></span><strong className="aq-clients-money">{money(item.v)}</strong></li>)}</ul>
              : <p className="aq-clients-history-empty">Ainda não há visitas registradas no histórico deste cliente.</p>}
          </section>}
        </div>
      </AdminDialog>}

      {importOpen && <AdminDialog title="Importar clientes (CSV)" variant="aq-clients-import-dialog" onClose={() => setImportOpen(false)} busy={importEnviando}>
        <form className="aq-dialog-body aq-clients-import-body" onSubmit={event => { event.preventDefault(); void handleImportar(); }}>
          <p>Cole aqui um CSV ou linhas copiadas de uma planilha. Use as colunas nesta ordem: nome, telefone, nascimento e email, separadas por vírgula, ponto e vírgula ou TAB. O cabeçalho é opcional. A importação não conta visitas nem envia mensagens.</p>
          <label htmlFor={`${searchId}-csv`}>Dados CSV</label>
          <textarea id={`${searchId}-csv`} className="aq-input aq-clients-textarea" data-initial-focus value={importText} onChange={event => { setImportText(event.target.value); setImportError(""); setImportStatus(""); }} rows={8} placeholder={"João Silva,31988887777,15/03/1990,joao@email.com\nMaria Souza;31977776666;;maria@email.com"} disabled={importEnviando}/>
          <p className="aq-clients-import-preview">{parseCSV(importText).length} {parseCSV(importText).length === 1 ? "cliente detectado" : "clientes detectados"} na prévia.</p>
          {importStatus && <p className="aq-clients-feedback aq-clients-feedback-pending" role="status" aria-live="polite">{importStatus}</p>}
          {importError && <p className="aq-clients-feedback aq-clients-feedback-error" role="alert">{importError}</p>}
          <div className="aq-dialog-footer aq-clients-import-footer"><div>
            <button className="aq-btn" type="button" onClick={() => setImportOpen(false)} disabled={importEnviando}>Cancelar</button>
            <button className="aq-btn aq-primary" type="submit" disabled={importEnviando}>{importEnviando ? "Importando…" : "Importar clientes"}</button>
          </div></div>
        </form>
      </AdminDialog>}
    </div>
  );
};

// ─── CRM PAGE ─────────────────────────────────────────────────────────────
const CRMPage = () => {
  const live = useLive();
  const clientes = Array.isArray(DB.clientes) ? DB.clientes : [];
  const isConnected = ENV.hasBackend && live.mode === "real";
  const [seg, setSeg] = useState("risco");
  const [wizOpen, setWizOpen] = useState(false);
  const [wizStep, setWizStep] = useState(1);
  const [wizMsg, setWizMsg] = useState("Olá {nome}! Sentimos sua falta na AQUINO. Que tal agendar seu próximo horário?");
  const [wizCupom, setWizCupom] = useState("");
  const [wizEnviando, setWizEnviando] = useState(false);
  const [campaignStatus, setCampaignStatus] = useState("ready");
  const [campaignOutcome, setCampaignOutcome] = useState(null);
  const [campaignFeedback, setCampaignFeedback] = useState("");
  const [reauthKey, setReauthKey] = useState("");
  const [campaignKey, setCampaignKey] = useState(() => live.perfil === "admin" ? adminKeyStore.get() : "");
  const [reviewedOutcome, setReviewedOutcome] = useState(false);
  const messageId = useId();
  const couponId = useId();
  const audienceId = useId();
  const reviewId = useId();

  const segmentos = [
    { id: "risco", label: "Em Risco", color: A.red, desc: "Clientes sinalizados pelo score ou por cancelamentos recorrentes.", match: cliente => BE.shouldFlagRisk(cliente) },
    { id: "reativacao", label: "Reativar", color: A.purple, desc: "Clientes elegíveis para uma sugestão de retorno.", match: cliente => BE.shouldSuggestRecurrence(cliente) },
    { id: "vip", label: "VIP", color: A.cyan, desc: "Clientes classificados como VIP no cadastro.", match: cliente => cliente.nivel === "VIP" },
    { id: "novos", label: "Novos", color: A.green, desc: "Clientes com até três visitas registradas.", match: cliente => (Number(cliente.visitas) || 0) < 4 },
  ];
  const getClientes = id => {
    const match = segmentos.find(item => item.id === id)?.match;
    return match ? clientes.filter(match) : [];
  };
  const isBlocked = cliente => cliente.bloqueado === true || cliente.bloqueado === 1 || cliente.bloqueado === "1" || cliente.bloqueado === "true";
  const segmentoAtual = segmentos.find(item => item.id === seg) || segmentos[0];
  const clientesSegmento = getClientes(segmentoAtual.id);
  const elegiveisSemLimite = clientesSegmento.filter(cliente => String(cliente.telefone || cliente.tel || "").trim() && !isBlocked(cliente));
  const limiteLote = 120;
  const elegiveis = elegiveisSemLimite.slice(0, limiteLote);
  const excedentes = Math.max(0, elegiveisSemLimite.length - elegiveis.length);
  const withoutPhone = clientesSegmento.filter(cliente => !String(cliente.telefone || cliente.tel || "").trim()).length;
  const blocked = clientesSegmento.filter(isBlocked).length;
  const clientNameList = elegiveis.slice(0, 6).map(cliente => cliente.nome || "Cliente sem nome");
  const automacoesDemo = [
    { title: "Lembrete antes do horário", trigger: "Exemplo de disparo · 24 h antes" },
    { title: "Pós-visita", trigger: "Exemplo de contato · após o atendimento" },
    { title: "Retorno de clientes", trigger: "Exemplo de público · clientes sem visita recente" },
  ];

  const primeiroNome = nome => String(nome || "").trim().split(/\s+/)[0] || "";
  const formatProximo = proximo => {
    if (typeof proximo === "string" || typeof proximo === "number") {
      const legacy = String(proximo || "").trim();
      return legacy && legacy !== "—" ? legacy : "";
    }
    if (!proximo || typeof proximo !== "object") return "";
    const rawDate = String(proximo.dataBR || proximo.data || "").trim();
    const isoDate = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const date = isoDate ? `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}` : rawDate;
    return [date, proximo.horario].filter(value => value != null && String(value).trim()).map(String).join(" · ");
  };
  const renderTpl = (tpl, cliente) => {
    const proximo = cliente?.proximo;
    const servico = proximo && typeof proximo === "object" ? proximo.servico : "";
    const historicoServico = cliente?.historico?.[0]?.s || "";
    return String(tpl || "")
      .replace(/\{nome\}/g, primeiroNome(cliente?.nome))
      .replace(/\{data\}/g, formatProximo(proximo))
      .replace(/\{servico\}/g, servico || historicoServico)
      .replace(/\{cupom\}/g, wizCupom || "")
      .slice(0, 900)
      .trim();
  };
  const messages = elegiveis.map(cliente => ({
    tel: String(cliente.telefone || cliente.tel || "").trim(),
    texto: renderTpl(wizMsg, cliente),
  }));
  const emptyMessageCount = messages.filter(item => !item.texto).length;
  const messagePreview = messages[0]?.texto || "";
  const reauthRequired = campaignStatus === "auth" || (isConnected && !campaignKey);
  const segmentLocked = campaignStatus !== "ready";
  const dialogSegmentLabel = campaignOutcome?.segment || segmentoAtual.label;

  const openCampaign = () => {
    setWizStep(campaignStatus === "ready" ? 1 : 3);
    setCampaignFeedback("");
    setWizOpen(true);
  };
  const startNewCampaign = () => {
    if (["partial", "uncertain"].includes(campaignStatus) && !reviewedOutcome) return;
    setCampaignStatus("ready");
    setCampaignOutcome(null);
    setCampaignFeedback("");
    setReauthKey("");
    setReviewedOutcome(false);
    setWizStep(1);
  };
  const insertTag = tag => {
    setWizMsg(current => `${current}${current && !/\s$/.test(current) ? " " : ""}${tag}`);
  };
  const dispararCampanha = async (overrideKey = "") => {
    if (wizEnviando || !["ready", "auth"].includes(campaignStatus)) return;
    if (!ENV.hasBackend) {
      setCampaignFeedback("Modo demonstração: nenhuma mensagem foi enviada. Conecte o backend para enviar a campanha.");
      return;
    }
    if (!elegiveis.length) {
      setCampaignFeedback("Este segmento não tem clientes elegíveis para envio.");
      return;
    }
    if (!wizMsg.trim() || emptyMessageCount) {
      setCampaignFeedback(emptyMessageCount
        ? `${emptyMessageCount} mensagem(ns) ficariam vazias após personalizar. Ajuste o texto antes de enviar.`
        : "Escreva a mensagem da campanha antes de continuar.");
      setWizStep(2);
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setCampaignFeedback("O aparelho está offline. Nenhuma solicitação foi enviada; reconecte e tente novamente.");
      return;
    }

    const key = String(overrideKey || campaignKey || "").trim();
    if (!key) {
      setCampaignStatus("auth");
      setCampaignOutcome({ segment: segmentoAtual.label });
      setCampaignFeedback("Informe uma chave de administrador para autorizar o envio. O rascunho foi mantido.");
      return;
    }

    const submittedSegment = segmentoAtual.label;
    setCampaignFeedback("");
    setCampaignStatus("pending");
    setWizEnviando(true);
    try {
      const response = await api.campanha(key, messages);
      if (response?.success === true) {
        if (overrideKey) setReauthKey("");
        const enviados = Number(response.enviados);
        const ignorados = Number(response.ignorados) || 0;
        if (!Number.isFinite(enviados) || enviados < 0 || enviados + ignorados > messages.length) {
          setCampaignStatus("uncertain");
          setCampaignOutcome({ segment: submittedSegment, error: "A resposta do servidor não trouxe uma contagem reconhecível." });
        } else {
          setCampaignOutcome({ segment: submittedSegment, enviados, ignorados, solicitados: messages.length, truncado: !!response.truncado });
          if (enviados === messages.length && ignorados === 0 && !response.truncado) setCampaignStatus("sent");
          else if (enviados === 0 && ignorados === messages.length && !response.truncado) setCampaignStatus("none");
          else setCampaignStatus("partial");
        }
      } else {
        const errorText = String(response?.error || "");
        const authFailure = /senha incorreta|não tem permissão|nao tem permissao|admin_invalido|sem_permissao/i.test(errorText);
        if (authFailure) {
          setCampaignStatus("auth");
          setCampaignOutcome({ segment: submittedSegment });
          setCampaignKey("");
          setReauthKey("");
          setCampaignFeedback("O servidor recusou a chave ou o perfil antes do envio. Informe uma chave de administrador válida para tentar novamente; a mensagem e o cupom foram mantidos.");
        } else {
          setCampaignStatus("uncertain");
          setCampaignOutcome({ segment: submittedSegment, error: errorText || "O servidor não confirmou o resultado." });
        }
      }
    } catch (error) {
      setCampaignStatus("uncertain");
      setCampaignOutcome({ segment: submittedSegment, error: "A conexão foi interrompida antes de confirmar o resultado." });
    } finally {
      setWizEnviando(false);
      setWizStep(3);
    }
  };

  const dialogTitle = campaignStatus === "ready"
    ? `Campanha · ${segmentoAtual.label}`
    : `Resultado da campanha · ${dialogSegmentLabel}`;
  return (
    <div className="aq-page aq-crm-page">
      <header className="aq-page-head aq-crm-page-head">
        <div>
          <h1>CRM</h1>
          <p>{isConnected ? `${clientes.length} clientes nos dados conectados.` : `${clientes.length} registros de demonstração; os indicadores e exemplos não representam dados ao vivo.`}</p>
        </div>
        <button className="aq-btn aq-primary" type="button" onClick={openCampaign} disabled={!clientesSegmento.length && campaignStatus === "ready"}>
          {campaignStatus === "ready" ? "Criar campanha" : "Ver resultado"}
        </button>
      </header>

      {!isConnected && <div className="aq-crm-source-note" role="note">
        <Ico n="activity" size={17}/>
        <p>{ENV.hasBackend ? "Entre no painel conectado para usar dados atuais. Esta visualização está em modo de demonstração." : "Modo demonstração: segmentos e clientes abaixo usam dados locais; campanhas não enviam mensagens sem backend conectado."}</p>
      </div>}

      <div className="aq-crm-layout">
        <ShadcnCard size="sm" className="aq-crm-segments-card" role="region" aria-labelledby="aq-crm-segments-title">
          <ShadcnCardHeader className="aq-crm-card-header">
            <div className="aq-shadcn-card-heading">
              <ShadcnCardTitle id="aq-crm-segments-title">Segmentos de clientes</ShadcnCardTitle>
              <ShadcnCardDescription>{isConnected ? "Classificação calculada a partir dos dados do painel." : "Contagens calculadas sobre a base demonstrativa."}</ShadcnCardDescription>
            </div>
            <ShadcnCardAction>
              <button className="aq-btn aq-primary" type="button" onClick={openCampaign} disabled={!clientesSegmento.length && campaignStatus === "ready"}>
                {campaignStatus === "ready" ? "Nova campanha" : "Ver resultado"}
              </button>
            </ShadcnCardAction>
          </ShadcnCardHeader>
          <ShadcnCardContent className="aq-crm-card-content">
            <div className="aq-crm-segments" role="group" aria-label="Selecionar segmento de clientes">
              {segmentos.map(segmento => {
                const count = clientes.filter(segmento.match).length;
                return <button key={segmento.id} className="aq-crm-segment" type="button" aria-pressed={seg === segmento.id}
                  onClick={() => setSeg(segmento.id)} disabled={segmentLocked} style={{ "--aq-crm-segment-color": segmento.color }}>
                  <span>{segmento.label}</span><strong>{count}</strong>
                </button>;
              })}
            </div>

            <div className="aq-crm-current-segment">
              <div className="aq-crm-current-copy">
                <h2>{segmentoAtual.label}</h2>
                <p>{segmentoAtual.desc}</p>
              </div>
              <div className="aq-crm-count-note" aria-live="polite">{clientesSegmento.length} {clientesSegmento.length === 1 ? "cliente" : "clientes"}</div>
            </div>

            {clientesSegmento.length ? <ul className="aq-crm-client-list" aria-label={`Clientes no segmento ${segmentoAtual.label}`}>
              {clientesSegmento.map((cliente, index) => {
                const priority = BE.prioridade(cliente.score);
                const telefoneAusente = !String(cliente.telefone || cliente.tel || "").trim();
                return <li className="aq-crm-client" key={cliente.id ?? cliente.telefone ?? `${cliente.nome}-${index}`}>
                  <Avatar nome={String(cliente.nome || "Cliente")} size={34} color={priority.color}/>
                  <div className="aq-crm-client-copy">
                    <strong>{cliente.nome || "Cliente sem nome"}</strong>
                    <span>{Number(cliente.visitas) || 0} {Number(cliente.visitas) === 1 ? "visita" : "visitas"} · {Number(cliente.diasSemVisitar) || 0} dias sem visitar</span>
                    <span className="aq-crm-client-flags">
                      {isBlocked(cliente) && <Badge color={A.red}>Bloqueado</Badge>}
                      {telefoneAusente && <Badge color={A.amber}>Sem telefone</Badge>}
                    </span>
                  </div>
                  <span className="aq-crm-score" aria-label={`Score ${Number(cliente.score) || 0}`}><ScoreDot score={Number(cliente.score) || 0}/></span>
                </li>;
              })}
            </ul> : <div className="aq-crm-empty" role="status">
              <h3>Este segmento está vazio</h3>
              <p>{isConnected ? "Não há clientes que correspondam a estes critérios nos dados conectados." : "Nenhum cliente de demonstração corresponde a estes critérios. Selecione outro segmento para continuar."}</p>
            </div>}
          </ShadcnCardContent>
        </ShadcnCard>

        <ShadcnCard size="sm" className="aq-crm-automation-card" role="region" aria-labelledby="aq-crm-automation-title">
          <ShadcnCardHeader className="aq-crm-card-header">
            <div className="aq-shadcn-card-heading">
              <ShadcnCardTitle id="aq-crm-automation-title">Automações</ShadcnCardTitle>
              <ShadcnCardDescription>{isConnected ? "Execução não consultada por esta conexão." : "Exemplos ilustrativos · modo demonstração"}</ShadcnCardDescription>
            </div>
          </ShadcnCardHeader>
          <ShadcnCardContent className="aq-crm-card-content">
            {isConnected ? <div className="aq-crm-empty" role="status">
              <h3>Dados de automação indisponíveis</h3>
              <p>Esta conexão ainda não fornece status, agenda ou resultados de automações. Nenhuma execução é exibida como ativa.</p>
            </div> : <>
              <p className="aq-crm-demo-label"><Badge color={A.amber} dot>Exemplos demonstrativos</Badge></p>
              <ul className="aq-crm-automation-list">
                {automacoesDemo.map(item => <li key={item.title}>
                  <strong>{item.title}</strong>
                  <span>{item.trigger}</span>
                  <small>Não configurado nem executado pelo painel.</small>
                </li>)}
              </ul>
            </>}
          </ShadcnCardContent>
        </ShadcnCard>
      </div>

      {wizOpen && <AdminDialog title={dialogTitle} variant="aq-crm-dialog" onClose={() => setWizOpen(false)} busy={wizEnviando}>
        <div className="aq-dialog-body aq-crm-dialog-body" aria-busy={wizEnviando}>
          <div className="aq-crm-steps" aria-label={`Etapa ${wizStep} de 3`}>
            {["Público", "Mensagem", "Confirmação"].map((label, index) => <span key={label} aria-current={wizStep === index + 1 ? "step" : undefined}>
              <strong>{index + 1}</strong>{label}
            </span>)}
          </div>

          {wizStep === 1 && <div className="aq-crm-step-content">
            <p className="aq-crm-step-intro">Revise o público antes de escrever a mensagem. Bloqueados e clientes sem telefone ficam fora do envio.</p>
            <label className="aq-crm-field" htmlFor={audienceId}>
              <span>Segmento da campanha</span>
              <select className="aq-input" id={audienceId} value={seg} onChange={event => { setSeg(event.target.value); setCampaignFeedback(""); }} disabled={segmentLocked}>
                {segmentos.map(segmento => <option key={segmento.id} value={segmento.id}>{segmento.label} · {clientes.filter(segmento.match).length}</option>)}
              </select>
            </label>
            <section className="aq-crm-audience-summary" aria-labelledby="aq-crm-audience-title">
              <div><h3 id="aq-crm-audience-title">Público que receberá a solicitação</h3><strong>{elegiveis.length}</strong></div>
              <p>{segmentoAtual.label} · {clientesSegmento.length} no segmento · até {limiteLote} por lote</p>
              {(blocked > 0 || withoutPhone > 0) && <p className="aq-crm-exclusion-note">{blocked} bloqueados e {withoutPhone} sem telefone não entram no público. As categorias podem se sobrepor.</p>}
              {excedentes > 0 && <p className="aq-crm-exclusion-note">{excedentes} elegíveis adicionais ficam para outro lote; esta solicitação inclui os primeiros {limiteLote}.</p>}
              {elegiveis.length > 0 && <ul className="aq-crm-recipient-preview" aria-label="Amostra de destinatários">
                {clientNameList.map((nome, index) => <li key={`${nome}-${index}`}>{nome}</li>)}
                {elegiveis.length > clientNameList.length && <li>e mais {elegiveis.length - clientNameList.length}</li>}
              </ul>}
            </section>
            {!ENV.hasBackend && <p className="aq-crm-inline-note" role="note">Modo demonstração: você pode revisar o público, mas nenhum envio está disponível.</p>}
            {campaignFeedback && <p className="aq-crm-feedback aq-crm-feedback-error" role="alert">{campaignFeedback}</p>}
            <div className="aq-crm-dialog-actions">
              <button className="aq-btn" type="button" onClick={() => setWizOpen(false)}>Cancelar</button>
              <button className="aq-btn aq-primary" type="button" onClick={() => { setCampaignFeedback(""); setWizStep(2); }} disabled={!elegiveis.length}>Próximo: mensagem</button>
            </div>
          </div>}

          {wizStep === 2 && <div className="aq-crm-step-content">
            <div className="aq-crm-field">
              <span id="aq-crm-tags-label">Inserir variável na mensagem</span>
              <div className="aq-crm-tags" role="group" aria-labelledby="aq-crm-tags-label">
                {["{nome}", "{data}", "{servico}", "{cupom}"].map(tag => <button className="aq-btn" key={tag} type="button" onClick={() => insertTag(tag)}>Inserir {tag}</button>)}
              </div>
            </div>
            <label className="aq-crm-field" htmlFor={messageId}>
              <span>Mensagem da campanha</span>
              <textarea className="aq-input aq-crm-message-input" id={messageId} value={wizMsg} onChange={event => setWizMsg(event.target.value)} rows={5} maxLength={900}/>
              <small>{wizMsg.length}/900 caracteres antes da personalização. O backend limita cada mensagem a 900 caracteres.</small>
            </label>
            <label className="aq-crm-field" htmlFor={couponId}>
              <span>Cupom opcional</span>
              <input className="aq-input" id={couponId} type="text" value={wizCupom} onChange={event => setWizCupom(event.target.value)} placeholder="Ex.: VOLTA10" autoComplete="off"/>
            </label>
            <section className="aq-crm-message-preview" aria-labelledby="aq-crm-message-preview-title">
              <h3 id="aq-crm-message-preview-title">Prévia personalizada · {elegiveis[0]?.nome || "sem destinatários"}</h3>
              <p>{messagePreview || (elegiveis.length ? "A prévia está vazia. Escreva a mensagem antes de continuar." : "Nenhum destinatário elegível neste segmento.")}</p>
            </section>
            {emptyMessageCount > 0 && <p className="aq-crm-feedback aq-crm-feedback-error" role="alert">{emptyMessageCount} mensagem(ns) ficariam vazias após personalizar. Ajuste o texto antes de continuar.</p>}
            {campaignFeedback && <p className="aq-crm-feedback aq-crm-feedback-error" role="alert">{campaignFeedback}</p>}
            <div className="aq-crm-dialog-actions aq-crm-dialog-actions-split">
              <button className="aq-btn" type="button" onClick={() => setWizStep(1)}>Voltar ao público</button>
              <button className="aq-btn aq-primary" type="button" onClick={() => { setCampaignFeedback(""); setWizStep(3); }} disabled={!wizMsg.trim() || !elegiveis.length || emptyMessageCount > 0}>Revisar envio</button>
            </div>
          </div>}

          {wizStep === 3 && <div className="aq-crm-step-content">
            {campaignStatus === "ready" ? <>
              <p className="aq-crm-step-intro">Confirme o público, a mensagem personalizada e a origem dos dados. O envio só acontece ao pressionar o botão abaixo.</p>
              <section className="aq-crm-audience-summary" aria-labelledby="aq-crm-confirm-title">
                <div><h3 id="aq-crm-confirm-title">Solicitação de envio</h3><strong>{elegiveis.length}</strong></div>
                <p>Somente {segmentoAtual.label}; {blocked} bloqueados e {withoutPhone} sem telefone ficam excluídos.</p>
                {excedentes > 0 && <p className="aq-crm-exclusion-note">Este lote não inclui {excedentes} elegíveis adicionais.</p>}
                {clientNameList.length > 0 && <p className="aq-crm-recipient-names">{clientNameList.join(" · ")}{elegiveis.length > clientNameList.length ? ` · +${elegiveis.length - clientNameList.length}` : ""}</p>}
              </section>
              <section className="aq-crm-message-preview" aria-labelledby="aq-crm-confirm-message-title">
                <h3 id="aq-crm-confirm-message-title">Mensagem para {elegiveis[0]?.nome || "o primeiro cliente"}</h3>
                <p>{messagePreview || "Nenhuma mensagem para pré-visualizar."}</p>
                {wizCupom.trim() && <small>Cupom inserido: {wizCupom.trim()}</small>}
              </section>
              {campaignFeedback && <p className="aq-crm-feedback aq-crm-feedback-error" role="alert">{campaignFeedback}</p>}
              {!ENV.hasBackend && <p className="aq-crm-inline-note" role="note">Sem backend configurado: o botão de envio fica indisponível e nenhuma mensagem sai do modo demonstração.</p>}
              {reauthRequired && <label className="aq-crm-field" htmlFor={`${audienceId}-admin-key`}>
                <span>Chave de administrador</span>
                <input className="aq-input" id={`${audienceId}-admin-key`} type="password" value={reauthKey} onChange={event => setReauthKey(event.target.value)} autoComplete="current-password"/>
                <small>Usada somente para esta autorização. A mensagem e o cupom permanecem neste rascunho.</small>
              </label>}
              <div className="aq-crm-dialog-actions aq-crm-dialog-actions-split">
                <button className="aq-btn" type="button" onClick={() => setWizStep(2)}>Voltar à mensagem</button>
                <button className="aq-btn aq-primary" type="button" onClick={() => void dispararCampanha(reauthRequired ? reauthKey : campaignKey)} disabled={!ENV.hasBackend || !elegiveis.length || !wizMsg.trim() || emptyMessageCount > 0 || (reauthRequired && !reauthKey.trim())}>
                  {reauthRequired ? "Autorizar e enviar" : `Enviar para ${elegiveis.length} ${elegiveis.length === 1 ? "cliente" : "clientes"}`}
                </button>
              </div>
            </> : <>
              <div className="aq-crm-result" role={campaignStatus === "sent" || campaignStatus === "none" || campaignStatus === "pending" ? "status" : "alert"} aria-live="polite">
                {campaignStatus === "pending" && <><h3>Solicitação pendente</h3><p>Enviando para o backend… Aguarde a confirmação antes de fechar esta janela.</p></>}
                {campaignStatus === "auth" && <><h3>Autorização necessária</h3><p>{campaignFeedback || "A chave está inválida ou o perfil atual não tem permissão. Nenhuma mensagem foi enviada."}</p></>}
                {campaignStatus === "sent" && <><h3>Resultado confirmado pelo servidor</h3><p>O backend reportou {campaignOutcome?.enviados || 0} {campaignOutcome?.enviados === 1 ? "mensagem enviada" : "mensagens enviadas"}. Isso não confirma a entrega em cada aparelho.</p></>}
                {campaignStatus === "none" && <><h3>Nenhuma mensagem reportada</h3><p>O backend informou que nenhum destinatário foi enviado e que {campaignOutcome?.ignorados || 0} foram ignorados.</p></>}
                {campaignStatus === "partial" && <><h3>Resultado parcial</h3><p>O backend reportou {campaignOutcome?.enviados || 0} enviadas e {campaignOutcome?.ignorados || 0} ignoradas de {campaignOutcome?.solicitados || 0} solicitadas{campaignOutcome?.truncado ? "; o lote foi limitado pelo servidor" : ""}. Um novo envio pode duplicar mensagens já processadas.</p></>}
                {campaignStatus === "uncertain" && <><h3>Resultado não confirmado</h3><p>{campaignOutcome?.error || "Não foi possível confirmar o resultado."} Confira a operação no servidor antes de preparar outro envio; uma nova solicitação pode duplicar mensagens.</p></>}
              </div>
              {campaignStatus === "auth" && <label className="aq-crm-field" htmlFor={`${audienceId}-admin-key`}>
                <span>Chave de administrador</span>
                <input className="aq-input" id={`${audienceId}-admin-key`} type="password" value={reauthKey} onChange={event => setReauthKey(event.target.value)} autoComplete="current-password"/>
                <small>O servidor recusou a tentativa antes do envio. O rascunho continua disponível para nova tentativa.</small>
              </label>}
              <div className="aq-crm-dialog-actions aq-crm-result-actions">
                <button className="aq-btn" type="button" onClick={() => setWizOpen(false)} disabled={wizEnviando}>Fechar</button>
                {campaignStatus === "auth" && <button className="aq-btn aq-primary" type="button" onClick={() => void dispararCampanha(reauthKey)} disabled={!reauthKey.trim() || wizEnviando}>Tentar novamente</button>}
                {["partial", "uncertain"].includes(campaignStatus) ? <div className="aq-crm-review-check">
                  <label htmlFor={reviewId}><input id={reviewId} type="checkbox" checked={reviewedOutcome} onChange={event => setReviewedOutcome(event.target.checked)}/><span>Revisei o resultado e entendo que um novo envio pode duplicar mensagens.</span></label>
                  <button className="aq-btn aq-primary" type="button" onClick={startNewCampaign} disabled={!reviewedOutcome}>Preparar outra campanha</button>
                </div> : ["sent", "none"].includes(campaignStatus) && <button className="aq-btn aq-primary" type="button" onClick={startNewCampaign}>Preparar outra campanha</button>}
              </div>
            </>}
          </div>}
        </div>
      </AdminDialog>}
    </div>
  );
};

// ─── CAIXA · COMANDA · CUPONS (v6 — ERP) ───────────────────────────────────
const Modal = ({ onClose, children, width=460 }) => (
  <div onClick={()=>onClose&&onClose()} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.55)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:1000,padding:S.lg}}>
    <div onClick={e=>e.stopPropagation()} style={{width:"100%",maxWidth:width,maxHeight:"90vh",overflowY:"auto"}}>
      <Card>{children}</Card>
    </div>
  </div>
);
const CaixaPage = () => {
  const toast = useToast();
  const conf = useStore(configStore) || DEFAULT_CONFIG;
  const key = () => adminKeyStore.get();
  const [caixa, setCaixa] = useState(null);
  const [comandas, setComandas] = useState([]);
  const [cupons, setCupons] = useState([]);
  const [busy, setBusy] = useState(false);
  const [abrirOpen, setAbrirOpen] = useState(false); const [vAbertura, setVAbertura] = useState("");
  const [sangriaOpen, setSangriaOpen] = useState(false); const [sangVal, setSangVal] = useState(""); const [sangMot, setSangMot] = useState("");
  const [fecharOpen, setFecharOpen] = useState(false); const [vFech, setVFech] = useState("");
  const [novoNome, setNovoNome] = useState(""); const [novoTel, setNovoTel] = useState("");
  const [comissao, setComissao] = useState(null);
  const [cmOpen, setCmOpen] = useState(false); const [cmAtual, setCmAtual] = useState(null);
  const [cmItens, setCmItens] = useState([]); const [cmDesc, setCmDesc] = useState(0);
  const [cmCupom, setCmCupom] = useState(""); const [cmPag, setCmPag] = useState({ dinheiro:"", pix:"", credito:"", debito:"" });
  const [cmGorjeta, setCmGorjeta] = useState(""); const [cmFiado, setCmFiado] = useState(false); const [addProdId, setAddProdId] = useState(""); const [fiados, setFiados] = useState(null);
  const [addServId, setAddServId] = useState(""); const [freeNome, setFreeNome] = useState(""); const [freePreco, setFreePreco] = useState("");
  const [cupOpen, setCupOpen] = useState(false);
  const [cupForm, setCupForm] = useState({ codigo:"", tipo:"percent", valor:"", validade:"", usoMax:"", ativo:true });

  const semBackend = !ENV.hasBackend;
  const totalComanda = (itens, desc) => Math.max(0, (itens||[]).reduce((s,it)=>s+(Number(it.preco)||0)*(Number(it.qtd)||1),0) - (Number(desc)||0));
  const recarregar = async () => {
    if (semBackend) return;
    try {
      const r = await api.caixaStatus(key());
      if (r && r.aberto) { setCaixa(r.caixa); setComandas(r.comandas||[]); } else { setCaixa(null); setComandas([]); }
      const rc = await api.cupomListar(key()); if (rc && rc.cupons) setCupons(rc.cupons);
      const rcom = await api.comissao(key(), ""); if (rcom && rcom.success) setComissao(rcom);
    } catch(e){}
  };
  useEffect(()=>{ recarregar(); }, []);

  const fazerAbrir = async () => {
    if (semBackend) { toast("Conecte o backend p/ usar o caixa", A.amber, "warning"); return; }
    setBusy(true); const r = await api.caixaAbrir(key(), Number(vAbertura)||0); setBusy(false);
    if (r && r.success) { toast("Caixa aberto ✓", A.green, "check"); setAbrirOpen(false); setVAbertura(""); recarregar(); }
    else toast((r&&r.error)||"Não foi possível abrir", A.amber, "warning");
  };
  const fazerSangria = async () => {
    setBusy(true); const r = await api.caixaSangria(key(), Number(sangVal)||0, sangMot); setBusy(false);
    if (r && r.success) { toast("Sangria registrada ✓", A.green, "check"); setSangriaOpen(false); setSangVal(""); setSangMot(""); recarregar(); }
    else toast((r&&r.error)||"Não foi possível registrar", A.amber, "warning");
  };
  const fazerFechar = async () => {
    setBusy(true); const r = await api.caixaFechar(key(), Number(vFech)||0); setBusy(false);
    if (r && r.success) { toast(`Caixa fechado · vendas R$ ${Number(r.vendas||0).toFixed(2)} · diferença R$ ${Number(r.diferenca||0).toFixed(2)}`, A.green, "check"); setFecharOpen(false); setVFech(""); recarregar(); }
    else toast((r&&r.error)||"Não foi possível fechar", A.amber, "warning");
  };
  const abrirComanda = (c) => { setCmAtual(c); setCmItens(c.itens||[]); setCmDesc(c.desconto||0); setCmCupom(""); setCmPag({ dinheiro:"", pix:"", credito:"", debito:"" }); setAddServId(""); setFreeNome(""); setFreePreco(""); setCmGorjeta(""); setCmFiado(false); setAddProdId(""); setCmOpen(true); };
  const addProduto = () => { const p=(conf.produtos||[]).find(x=>String(x.id)===String(addProdId)); if(!p) return; setCmItens(prev=>[...prev,{nome:p.nome,preco:Number(p.preco)||0,qtd:1,produtoId:p.id}]); setAddProdId(""); };
  const carregarFiados = async () => { if(!ENV.hasBackend){ toast("Conecte o backend p/ ver fiados", A.amber, "warning"); return; } const r = await api.fiadoListar(key()); if(r&&r.success) setFiados(r); };
  const quitarFiado = async (comandaId) => { const r = await api.fiadoQuitar(key(), comandaId, "dinheiro"); if(r&&r.success){ toast("Fiado quitado ✓", A.green, "check"); carregarFiados(); recarregar(); } else toast((r&&r.error)||"Não foi possível quitar", A.amber, "warning"); };
  const novaComanda = async () => {
    if (!novoNome.trim() && !novoTel.trim()) { toast("Informe o nome (ou telefone) do cliente", A.amber, "warning"); return; }
    setBusy(true); const r = await api.comandaCriar(key(), novoTel.trim(), novoNome.trim()); setBusy(false);
    if (r && r.success) { setNovoNome(""); setNovoTel(""); await recarregar(); abrirComanda({ id:r.id, nome:r.nome||novoNome.trim()||"Cliente", itens:[], desconto:0, total:0, status:"aberta" }); }
    else toast((r&&r.error)||"Não foi possível criar a comanda", A.amber, "warning");
  };
  const addServico = () => { const sv=(conf.servicos||[]).find(s=>String(s.id)===String(addServId)); if(!sv) return; setCmItens(p=>[...p,{nome:sv.nome,preco:Number(sv.preco)||0,qtd:1}]); setAddServId(""); };
  const addFree = () => { if(!freeNome.trim()||!(Number(freePreco)>0)){ toast("Nome e preço do item", A.amber, "warning"); return; } setCmItens(p=>[...p,{nome:freeNome.trim(),preco:Number(freePreco)||0,qtd:1}]); setFreeNome(""); setFreePreco(""); };
  const setQtd = (i,delta) => setCmItens(p=>p.map((it,idx)=>idx===i?{...it,qtd:Math.max(1,(Number(it.qtd)||1)+delta)}:it));
  const removeItem = (i) => setCmItens(p=>p.filter((_,idx)=>idx!==i));
  const aplicarCupom = async () => {
    if (!cmCupom.trim()) return;
    const r = await api.cupomValidar(key(), cmCupom.trim(), totalComanda(cmItens,0));
    if (r && r.success) { setCmDesc(r.desconto); toast(`Cupom ${r.codigo}: -R$ ${Number(r.desconto||0).toFixed(2)}`, A.green, "check"); }
    else toast((r&&r.error)||"Cupom inválido", A.amber, "warning");
  };
  const salvarComanda = async () => {
    if (!cmAtual) return; setBusy(true);
    const r = await api.comandaAtualizar(key(), cmAtual.id, cmItens, Number(cmDesc)||0); setBusy(false);
    if (r && r.success) { toast("Comanda salva ✓", A.green, "check"); recarregar(); }
    else toast((r&&r.error)||"Não foi possível salvar", A.amber, "warning");
  };
  const fecharComanda = async () => {
    if (!cmAtual) return;
    if (!cmItens.length) { toast("Adicione itens antes de fechar", A.amber, "warning"); return; }
    if (!cmFiado) {
      const soma = ["dinheiro","pix","credito","debito"].reduce((s,m)=>s+(Number(cmPag[m])||0),0);
      if (Math.abs(soma - cmTotal) > 0.01) { toast(`Pagamento (R$ ${soma.toFixed(2)}) não bate com o total (R$ ${cmTotal.toFixed(2)})`, A.amber, "warning"); return; }
    }
    let pag; if (cmFiado) { pag = "fiado"; } else { pag = {}; ["dinheiro","pix","credito","debito"].forEach(m=>{ const v=Number(cmPag[m])||0; if(v>0) pag[m]=v; }); }
    setBusy(true);
    await api.comandaAtualizar(key(), cmAtual.id, cmItens, Number(cmDesc)||0);
    const cupomUsado = (Number(cmDesc) > 0 && cmCupom) ? cmCupom.trim().toUpperCase() : "";
    const r = await api.comandaFechar(key(), cmAtual.id, pag, cupomUsado, Number(cmGorjeta)||0, cmFiado); setBusy(false);
    if (r && r.success) { toast(`Comanda ${cmFiado?"no fiado":"fechada"} · R$ ${Number(r.total||0).toFixed(2)}${r.gorjeta?` · gorjeta R$ ${Number(r.gorjeta).toFixed(2)}`:""}${r.pontosGanhos?` · +${r.pontosGanhos} pts`:""}`, A.green, "check"); setCmOpen(false); recarregar(); }
    else toast((r&&r.error)||"Não foi possível fechar", A.amber, "warning");
  };
  const salvarCupom = async () => {
    if (!cupForm.codigo.trim()) { toast("Informe o código", A.amber, "warning"); return; }
    setBusy(true);
    const r = await api.cupomSalvar(key(), { codigo:cupForm.codigo.trim(), tipo:cupForm.tipo, valor:Number(cupForm.valor)||0, validade:cupForm.validade, usoMax:Number(cupForm.usoMax)||0, ativo:cupForm.ativo });
    setBusy(false);
    if (r && r.success) { toast("Cupom salvo ✓", A.green, "check"); setCupOpen(false); setCupForm({ codigo:"", tipo:"percent", valor:"", validade:"", usoMax:"", ativo:true }); recarregar(); }
    else toast((r&&r.error)||"Não foi possível salvar o cupom", A.amber, "warning");
  };

  const selStyle = {background:A.bg1,border:`1px solid ${A.border}`,borderRadius:R.md,padding:"8px 11px",color:A.textPri,fontSize:12,fontFamily:SHARED.fontAdmin,outline:"none",width:"100%"};
  const cmTotal = totalComanda(cmItens, cmDesc);
  const metodos = [["dinheiro","Dinheiro"],["pix","Pix"],["credito","Crédito"],["debito","Débito"]];
  const pagSoma = metodos.reduce((s,m)=>s+(Number(cmPag[m[0]])||0),0);
  const fmtPag = (fp) => { if(!fp) return ""; try { const o=typeof fp==="string"?JSON.parse(fp):fp; if(o&&typeof o==="object"){ const L={dinheiro:"Dinheiro",pix:"Pix",credito:"Crédito",debito:"Débito"}; return Object.keys(o).map(k=>`${L[k]||k} R$ ${Number(o[k]).toFixed(2)}`).join(" · "); } } catch(e){} return String(fp); };

  return (
    <div style={{display:"flex",flexDirection:"column",gap:S.lg}}>
      {semBackend && <Card><div style={{color:A.amber,fontSize:12}}>Conecte o backend (VITE_GAS_URL) para usar o Caixa. Em modo demonstração ele não grava.</div></Card>}

      {!caixa ? (
        <Card>
          <SectionHead title="Caixa fechado" sub="Abra o caixa para registrar comandas e pagamentos do dia"/>
          <Btn onClick={()=>setAbrirOpen(true)} disabled={semBackend}><Ico n="plus" size={12} color="#fff"/>Abrir caixa</Btn>
        </Card>
      ) : (
        <>
          <div className="aq-row-stack" style={{display:"flex",gap:S.md}}>
            {[{l:"Abertura",v:caixa.valorAbertura,c:A.textSec},{l:"Vendas",v:caixa.vendas,c:A.green},{l:"Sangrias",v:caixa.totalSangria,c:A.amber},{l:"Saldo esperado",v:caixa.saldoEsperado,c:A.cyan}].map((k,i)=>(
              <Card key={i} style={{flex:1}}>
                <div style={{color:A.textMuted,fontSize:9,textTransform:"uppercase",letterSpacing:"0.07em",marginBottom:4}}>{k.l}</div>
                <div style={{color:k.c,fontSize:20,fontWeight:800,fontFamily:SHARED.fontMono}}>R$ {Number(k.v||0).toFixed(2)}</div>
              </Card>
            ))}
          </div>
          <div style={{display:"flex",gap:S.sm,alignItems:"center",flexWrap:"wrap"}}>
            <Btn variant="secondary" size="sm" onClick={()=>setSangriaOpen(true)}>Sangria</Btn>
            <Btn variant="amber" size="sm" onClick={()=>setFecharOpen(true)}>Fechar caixa</Btn>
            <div style={{flex:1,minWidth:120}}/>
            <input value={novoNome} onChange={e=>setNovoNome(e.target.value)} placeholder="Nome do cliente" style={{...selStyle,width:160}}/>
            <input value={novoTel} onChange={e=>setNovoTel(e.target.value)} placeholder="WhatsApp (p/ pontos)" style={{...selStyle,width:160}}/>
            <Btn size="sm" onClick={novaComanda} disabled={busy}><Ico n="plus" size={11} color="#fff"/>Nova comanda</Btn>
          </div>
          <Card pad={false}>
            <div style={{padding:`${S.md}px ${S.xl}px`,borderBottom:`1px solid ${A.border}`}}>
              <div style={{color:A.textPri,fontWeight:700,fontSize:13}}>Comandas do caixa</div>
              <div style={{color:A.textMuted,fontSize:10,marginTop:2}}>{comandas.filter(c=>c.status==="aberta").length} abertas · {comandas.filter(c=>c.status==="fechada").length} fechadas</div>
            </div>
            <div style={{padding:`${S.sm}px ${S.md}px`}}>
              {comandas.length===0 && <div style={{color:A.textMuted,fontSize:11,padding:"14px 0",textAlign:"center"}}>Nenhuma comanda ainda. Crie uma acima.</div>}
              {comandas.map((c,i)=>(
                <div key={c.id} onClick={()=>c.status==="aberta"&&abrirComanda(c)} style={{display:"flex",alignItems:"center",gap:10,padding:"10px 8px",borderBottom:i<comandas.length-1?`1px solid ${A.border}`:"none",cursor:c.status==="aberta"?"pointer":"default",opacity:c.status==="aberta"?1:0.6}}>
                  <Avatar nome={c.nome} size={30} color={c.status==="aberta"?A.cyan:A.textMuted}/>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{color:A.textPri,fontSize:12,fontWeight:600}}>{c.nome}</div>
                    <div style={{color:A.textSec,fontSize:10}}>{(c.itens||[]).length} item(s){c.status==="fechada"&&c.formaPagamento?` · ${fmtPag(c.formaPagamento)}`:""}</div>
                  </div>
                  <span style={{color:A.green,fontSize:12,fontFamily:SHARED.fontMono}}>R$ {Number(c.total||0).toFixed(2)}</span>
                  <Badge color={c.status==="aberta"?A.cyan:A.textMuted} dot>{c.status==="aberta"?"Aberta":"Fechada"}</Badge>
                </div>
              ))}
            </div>
          </Card>
          <Card pad={false}>
            <div style={{padding:`${S.md}px ${S.xl}px`,borderBottom:`1px solid ${A.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div style={{color:A.textPri,fontWeight:700,fontSize:13}}>Fiados em aberto{fiados?` · R$ ${Number(fiados.total||0).toFixed(2)}`:""}</div>
              <Btn variant="secondary" size="sm" onClick={carregarFiados} disabled={semBackend}>Atualizar</Btn>
            </div>
            <div style={{padding:`${S.sm}px ${S.md}px`}}>
              {!fiados && <div style={{color:A.textMuted,fontSize:11,padding:"10px 0",textAlign:"center"}}>Clique em Atualizar para ver os fiados em aberto.</div>}
              {fiados && (fiados.fiados||[]).length===0 && <div style={{color:A.textMuted,fontSize:11,padding:"10px 0",textAlign:"center"}}>Nenhum fiado em aberto.</div>}
              {fiados && (fiados.fiados||[]).map((f,i)=>(
                <div key={i} style={{display:"flex",alignItems:"center",gap:10,padding:"8px 8px",borderBottom:i<(fiados.fiados.length-1)?`1px solid ${A.border}`:"none"}}>
                  <div style={{flex:1,minWidth:0}}><div style={{color:A.textPri,fontSize:12}}>{f.descricao}</div><div style={{color:A.textMuted,fontSize:10}}>{f.data}</div></div>
                  <span style={{color:A.amber,fontSize:12,fontFamily:SHARED.fontMono}}>R$ {Number(f.valor||0).toFixed(2)}</span>
                  <Btn variant="secondary" size="sm" onClick={()=>quitarFiado(f.comandaId)}>Quitar</Btn>
                </div>
              ))}
            </div>
          </Card>
          <Card pad={false}>
            <div style={{padding:`${S.md}px ${S.xl}px`,borderBottom:`1px solid ${A.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <div style={{color:A.textPri,fontWeight:700,fontSize:13}}>Cupons</div>
                <div style={{color:A.textMuted,fontSize:10,marginTop:2}}>{cupons.length} cadastrados</div>
              </div>
              <Btn variant="secondary" size="sm" onClick={()=>{ setCupForm({ codigo:"", tipo:"percent", valor:"", validade:"", usoMax:"", ativo:true }); setCupOpen(true); }}><Ico n="plus" size={11} color={A.textSec}/>Novo cupom</Btn>
            </div>
            <div style={{padding:`${S.sm}px ${S.md}px`}}>
              {cupons.length===0 && <div style={{color:A.textMuted,fontSize:11,padding:"12px 0",textAlign:"center"}}>Nenhum cupom. Crie um para usar nas comandas.</div>}
              {cupons.map((cp,i)=>(
                <div key={cp.codigo} onClick={()=>{ setCupForm({ codigo:cp.codigo, tipo:cp.tipo, valor:String(cp.valor), validade:cp.validade||"", usoMax:String(cp.usoMax||""), ativo:cp.ativo }); setCupOpen(true); }} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 8px",borderBottom:i<cupons.length-1?`1px solid ${A.border}`:"none",cursor:"pointer"}}>
                  <span style={{fontFamily:SHARED.fontMono,fontWeight:700,fontSize:12,color:A.cyan}}>{cp.codigo}</span>
                  <div style={{flex:1,color:A.textSec,fontSize:10}}>{cp.tipo==="percent"?`${cp.valor}%`:`R$ ${cp.valor}`}{cp.validade?` · vence ${cp.validade.split("-").reverse().join("/")}`:""}{cp.usoMax>0?` · ${cp.usoCount}/${cp.usoMax} usos`:""}</div>
                  <Badge color={cp.ativo?A.green:A.textMuted} dot>{cp.ativo?"Ativo":"Inativo"}</Badge>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}

      {comissao && comissao.barbeiros && (
        <Card pad={false}>
          <div style={{padding:`${S.md}px ${S.xl}px`,borderBottom:`1px solid ${A.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <div>
              <div style={{color:A.textPri,fontWeight:700,fontSize:13}}>Comissões · {comissao.mes}</div>
              <div style={{color:A.textMuted,fontSize:10,marginTop:2}}>{comissao.pct}% sobre atendimentos realizados no mês</div>
            </div>
            <div style={{textAlign:"right"}}>
              <div style={{color:A.green,fontSize:16,fontWeight:800,fontFamily:SHARED.fontMono}}>R$ {Number(comissao.totalComissao||0).toFixed(2)}</div>
              <div style={{color:A.textMuted,fontSize:9}}>de R$ {Number(comissao.totalFaturado||0).toFixed(2)} faturado</div>
            </div>
          </div>
          <div style={{padding:`${S.sm}px ${S.md}px`}}>
            {comissao.barbeiros.length===0 && <div style={{color:A.textMuted,fontSize:11,padding:"12px 0",textAlign:"center"}}>Nenhum atendimento realizado neste mês.</div>}
            {comissao.barbeiros.map((b,i)=>(
              <div key={i} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 8px",borderBottom:i<comissao.barbeiros.length-1?`1px solid ${A.border}`:"none"}}>
                <div style={{flex:1,color:A.textPri,fontSize:12,fontWeight:600}}>{b.barbeiro}</div>
                <div style={{color:A.textSec,fontSize:10}}>{b.atendimentos} atend. · R$ {Number(b.faturado||0).toFixed(2)}{b.pct!=null?` · ${b.pct}%`:""}</div>
                <span style={{color:A.green,fontSize:12,fontFamily:SHARED.fontMono,minWidth:80,textAlign:"right"}}>R$ {Number(b.comissao||0).toFixed(2)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {abrirOpen && (<Modal onClose={()=>!busy&&setAbrirOpen(false)} width={380}>
        <SectionHead title="Abrir caixa" sub="Informe o valor inicial em dinheiro (troco)"/>
        <Field label="Valor de abertura (R$)"><TextInput type="number" value={vAbertura} onChange={setVAbertura} placeholder="0,00"/></Field>
        <div style={{marginTop:S.md,display:"flex",justifyContent:"flex-end",gap:S.sm}}>
          <Btn variant="ghost" size="sm" onClick={()=>setAbrirOpen(false)} disabled={busy}>Cancelar</Btn>
          <Btn size="sm" onClick={fazerAbrir} disabled={busy}>{busy?"Abrindo…":"Abrir"}</Btn>
        </div>
      </Modal>)}

      {sangriaOpen && (<Modal onClose={()=>!busy&&setSangriaOpen(false)} width={380}>
        <SectionHead title="Sangria" sub="Retirada de dinheiro do caixa"/>
        <Field label="Valor (R$)"><TextInput type="number" value={sangVal} onChange={setSangVal} placeholder="0,00"/></Field>
        <div style={{marginTop:S.sm}}><Field label="Motivo"><TextInput value={sangMot} onChange={setSangMot} placeholder="Ex.: troco / pagamento fornecedor"/></Field></div>
        <div style={{marginTop:S.md,display:"flex",justifyContent:"flex-end",gap:S.sm}}>
          <Btn variant="ghost" size="sm" onClick={()=>setSangriaOpen(false)} disabled={busy}>Cancelar</Btn>
          <Btn size="sm" onClick={fazerSangria} disabled={busy}>{busy?"…":"Registrar"}</Btn>
        </div>
      </Modal>)}

      {fecharOpen && caixa && (<Modal onClose={()=>!busy&&setFecharOpen(false)} width={400}>
        <SectionHead title="Fechar caixa" sub="Confira o dinheiro contado na gaveta"/>
        <div style={{color:A.textSec,fontSize:12,marginBottom:8}}>Saldo esperado: <b style={{color:A.cyan}}>R$ {Number(caixa.saldoEsperado||0).toFixed(2)}</b></div>
        <Field label="Valor contado (R$)"><TextInput type="number" value={vFech} onChange={setVFech} placeholder="0,00"/></Field>
        {vFech!=="" && <div style={{marginTop:6,fontSize:11,color:(Number(vFech)-Number(caixa.saldoEsperado||0))===0?A.green:A.amber}}>Diferença: R$ {(Number(vFech)-Number(caixa.saldoEsperado||0)).toFixed(2)}</div>}
        <div style={{marginTop:S.md,display:"flex",justifyContent:"flex-end",gap:S.sm}}>
          <Btn variant="ghost" size="sm" onClick={()=>setFecharOpen(false)} disabled={busy}>Cancelar</Btn>
          <Btn variant="amber" size="sm" onClick={fazerFechar} disabled={busy}>{busy?"Fechando…":"Fechar caixa"}</Btn>
        </div>
      </Modal>)}

      {cmOpen && cmAtual && (<Modal onClose={()=>!busy&&setCmOpen(false)} width={520}>
        <SectionHead title={`Comanda · ${cmAtual.nome}`} sub="Adicione itens, desconto e forma de pagamento"/>
        <div style={{display:"flex",gap:6,alignItems:"flex-end",marginBottom:8}}>
          <div style={{flex:2}}><Field label="Serviço">
            <select value={addServId} onChange={e=>setAddServId(e.target.value)} style={selStyle}>
              <option value="">Escolha…</option>
              {(conf.servicos||[]).filter(s=>s.ativo!==false).map(s=>(<option key={s.id} value={s.id}>{s.nome} · R$ {s.preco}</option>))}
            </select>
          </Field></div>
          <Btn variant="secondary" size="sm" onClick={addServico}>Adicionar</Btn>
        </div>
        {(conf.produtos||[]).filter(p=>p.ativo!==false).length>0 && (
        <div style={{display:"flex",gap:6,alignItems:"flex-end",marginBottom:8}}>
          <div style={{flex:2}}><Field label="Produto (dá baixa no estoque)">
            <select value={addProdId} onChange={e=>setAddProdId(e.target.value)} style={selStyle}>
              <option value="">Escolha…</option>
              {(conf.produtos||[]).filter(p=>p.ativo!==false).map(p=>(<option key={p.id} value={p.id}>{p.nome} · R$ {p.preco} · {Number(p.estoque)||0} un</option>))}
            </select>
          </Field></div>
          <Btn variant="secondary" size="sm" onClick={addProduto}>Adicionar</Btn>
        </div>)}
        <div style={{display:"flex",gap:6,alignItems:"flex-end",marginBottom:10}}>
          <div style={{flex:2}}><Field label="Item avulso (produto)"><TextInput value={freeNome} onChange={setFreeNome} placeholder="Ex.: Pomada"/></Field></div>
          <div style={{flex:1}}><Field label="Preço"><TextInput type="number" value={freePreco} onChange={setFreePreco} placeholder="0,00"/></Field></div>
          <Btn variant="secondary" size="sm" onClick={addFree}>+ Item</Btn>
        </div>
        <div style={{background:A.bg3,border:`1px solid ${A.border}`,borderRadius:R.md,padding:"8px 10px",marginBottom:10}}>
          {cmItens.length===0 && <div style={{color:A.textMuted,fontSize:11,padding:"8px 0",textAlign:"center"}}>Sem itens ainda.</div>}
          {cmItens.map((it,i)=>(
            <div key={i} style={{display:"flex",alignItems:"center",gap:8,padding:"6px 0",borderBottom:i<cmItens.length-1?`1px solid ${A.border}`:"none"}}>
              <div style={{flex:1,color:A.textPri,fontSize:12}}>{it.nome}</div>
              <Btn variant="ghost" size="sm" onClick={()=>setQtd(i,-1)}>−</Btn>
              <span style={{fontFamily:SHARED.fontMono,fontSize:12,color:A.textSec,minWidth:18,textAlign:"center"}}>{it.qtd}</span>
              <Btn variant="ghost" size="sm" onClick={()=>setQtd(i,1)}>+</Btn>
              <span style={{fontFamily:SHARED.fontMono,fontSize:12,color:A.green,minWidth:64,textAlign:"right"}}>R$ {((Number(it.preco)||0)*(Number(it.qtd)||1)).toFixed(2)}</span>
              <Btn variant="ghost" size="sm" onClick={()=>removeItem(i)}>×</Btn>
            </div>
          ))}
        </div>
        <div style={{display:"flex",gap:6,alignItems:"flex-end",marginBottom:10}}>
          <div style={{flex:1}}><Field label="Cupom"><TextInput value={cmCupom} onChange={setCmCupom} placeholder="Código"/></Field></div>
          <Btn variant="secondary" size="sm" onClick={aplicarCupom}>Aplicar</Btn>
          <div style={{flex:1}}><Field label="Desconto (R$)"><TextInput type="number" value={cmDesc} onChange={v=>setCmDesc(Number(v)||0)}/></Field></div>
        </div>
        <div style={{marginBottom:10}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
            <div style={{color:A.textMuted,fontSize:9,textTransform:"uppercase",letterSpacing:"0.06em"}}>Pagamento (pode dividir)</div>
            <button onClick={()=>setCmPag({dinheiro:cmTotal.toFixed(2),pix:"",credito:"",debito:""})} style={{background:"none",border:"none",color:A.blue,fontSize:10,cursor:"pointer",fontFamily:SHARED.fontAdmin}}>Tudo em dinheiro</button>
          </div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6}}>
            {metodos.map(([id,lbl])=>(
              <div key={id} style={{display:"flex",alignItems:"center",gap:6,background:A.bg3,border:`1px solid ${A.border}`,borderRadius:R.md,padding:"6px 8px"}}>
                <span style={{fontSize:11,color:A.textSec,width:56}}>{lbl}</span>
                <input type="number" value={cmPag[id]} onChange={e=>setCmPag(p=>({...p,[id]:e.target.value}))} placeholder="0,00" style={{flex:1,minWidth:0,background:A.bg1,border:`1px solid ${A.border}`,borderRadius:6,padding:"5px 7px",color:A.textPri,fontSize:12,fontFamily:SHARED.fontMono,outline:"none"}}/>
              </div>
            ))}
          </div>
          <div style={{marginTop:6,fontSize:10,color:cmFiado?A.amber:(Math.abs(pagSoma-cmTotal)<0.01?A.green:A.amber)}}>{cmFiado?"No fiado — o pagamento fica em aberto até quitar.":`Pago: R$ ${pagSoma.toFixed(2)} · Falta: R$ ${Math.max(0,cmTotal-pagSoma).toFixed(2)}`}</div>
        </div>
        <div style={{display:"flex",gap:10,alignItems:"flex-end",marginBottom:10}}>
          <div style={{flex:1}}><Field label="Gorjeta (R$)"><TextInput type="number" value={cmGorjeta} onChange={setCmGorjeta} placeholder="0,00"/></Field></div>
          <label style={{flex:1,display:"flex",alignItems:"center",gap:8,cursor:"pointer",paddingBottom:6}}>
            <input type="checkbox" checked={cmFiado} onChange={e=>setCmFiado(e.target.checked)} style={{width:17,height:17,accentColor:A.amber}}/>
            <span style={{fontSize:12,color:A.textPri}}>Fechar no <b>fiado</b> (pagar depois)</span>
          </label>
        </div>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",paddingTop:10,borderTop:`1px solid ${A.border}`}}>
          <span style={{fontWeight:700,fontSize:14,color:A.textPri}}>Total</span>
          <span style={{fontFamily:SHARED.fontMono,fontWeight:800,fontSize:20,color:A.green}}>R$ {cmTotal.toFixed(2)}</span>
        </div>
        <div style={{marginTop:S.md,display:"flex",justifyContent:"flex-end",gap:S.sm}}>
          <Btn variant="ghost" size="sm" onClick={()=>setCmOpen(false)} disabled={busy}>Fechar janela</Btn>
          <Btn variant="secondary" size="sm" onClick={salvarComanda} disabled={busy}>Salvar</Btn>
          <Btn size="sm" onClick={fecharComanda} disabled={busy}>{busy?"…":`Fechar comanda · R$ ${cmTotal.toFixed(2)}`}</Btn>
        </div>
      </Modal>)}

      {cupOpen && (<Modal onClose={()=>!busy&&setCupOpen(false)} width={420}>
        <SectionHead title="Cupom" sub="Código de desconto com validade e limite de uso"/>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:S.md}}>
          <Field label="Código"><TextInput value={cupForm.codigo} onChange={v=>setCupForm(f=>({...f,codigo:v.toUpperCase()}))} placeholder="VOLTA10"/></Field>
          <Field label="Tipo">
            <select value={cupForm.tipo} onChange={e=>setCupForm(f=>({...f,tipo:e.target.value}))} style={selStyle}>
              <option value="percent">Percentual (%)</option>
              <option value="fixo">Valor fixo (R$)</option>
            </select>
          </Field>
          <Field label={cupForm.tipo==="percent"?"Valor (%)":"Valor (R$)"}><TextInput type="number" value={cupForm.valor} onChange={v=>setCupForm(f=>({...f,valor:v}))}/></Field>
          <Field label="Validade (opcional)"><TextInput type="date" value={cupForm.validade} onChange={v=>setCupForm(f=>({...f,validade:v}))}/></Field>
          <Field label="Limite de usos (0 = ilimitado)"><TextInput type="number" value={cupForm.usoMax} onChange={v=>setCupForm(f=>({...f,usoMax:v}))}/></Field>
          <Field label="Ativo">
            <select value={cupForm.ativo?"1":"0"} onChange={e=>setCupForm(f=>({...f,ativo:e.target.value==="1"}))} style={selStyle}>
              <option value="1">Sim</option>
              <option value="0">Não</option>
            </select>
          </Field>
        </div>
        <div style={{marginTop:S.md,display:"flex",justifyContent:"flex-end",gap:S.sm}}>
          <Btn variant="ghost" size="sm" onClick={()=>setCupOpen(false)} disabled={busy}>Cancelar</Btn>
          <Btn size="sm" onClick={salvarCupom} disabled={busy}>{busy?"Salvando…":"Salvar cupom"}</Btn>
        </div>
      </Modal>)}
    </div>
  );
};

// ─── LOYALTY PAGE ─────────────────────────────────────────────────────────
const LoyaltyPage = () => {
  const config = useStore(configStore) || DEFAULT_CONFIG;
  const [aba, setAba] = useState("niveis");
  const [editNivel, setEditNivel] = useState(null);
  const [editRecomp, setEditRecomp] = useState(null);
  const [saveFeedback, setSaveFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const lastSavedSnapshotRef = useRef(null);
  const tabRefs = useRef({});
  const idPrefix = useId();
  const fid = getFidelidade();
  const sorteio = config.sorteio || DEFAULT_CONFIG.sorteio;
  const niveisConfig = fid.niveis;
  const recompensas = fid.recompensas;
  const tabs = [
    { id:"niveis", label:"Níveis" },
    { id:"recompensas", label:"Recompensas" },
    { id:"sorteio", label:"Sorteio" },
    { id:"top", label:"Top clientes" },
  ];
  const clientes = Array.isArray(DB.clientes) ? DB.clientes : [];
  const temClientesAoVivo = ENV.hasBackend && Boolean(liveDataStore.get());
  const dadosDemo = !temClientesAoVivo;
  const ranking = clientes
    .filter(cliente => Number(cliente.gasto) > 0)
    .sort((a, b) => Number(b.gasto) - Number(a.gasto))
    .slice(0, 5);
  const rankingSemGasto = temClientesAoVivo && clientes.length > 0 && ranking.length === 0;
  const nivelDoCliente = cliente => temClientesAoVivo
    ? (cliente.fidelidade?.nivel || cliente.nivel)
    : (cliente.visitas == null ? cliente.nivel : BE.calcNivel(cliente.visitas));

  const marcarRascunhoAlterado = () => {
    setSaveFeedback(previous => {
      if (previous?.kind === "saving" || previous?.kind === "authorizing") return previous;
      return lastSavedSnapshotRef.current ? { kind:"newer" } : null;
    });
  };
  const setFid = (patch) => {
    configStore.set(current => {
      const currentFid = getFidelidade();
      return { ...current, fidelidade: { ...currentFid, ...patch } };
    });
    marcarRascunhoAlterado();
  };
  const setSorteio = (patch) => {
    configStore.set(current => ({
      ...current,
      sorteio: { ...(current.sorteio || DEFAULT_CONFIG.sorteio), ...patch },
    }));
    marcarRascunhoAlterado();
  };
  const salvarFidBackend = async (pedirNovaChave = false) => {
    if (savingRef.current) return;
    if (!ENV.hasBackend) {
      setSaveFeedback({ kind:"demo" });
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setSaveFeedback({ kind:"authorizing" });
    try {
      let key = pedirNovaChave ? "" : adminKeyStore.get();
      if (!key && typeof window !== "undefined") {
        key = window.prompt("Chave de admin (ADMIN_KEY) para salvar no servidor:") || "";
      }
      if (!key) {
        setSaveFeedback({ kind:"cancelled" });
        return;
      }

      // Captura a configuração completa somente depois da credencial. Alterações
      // posteriores ficam no rascunho e não são marcadas como enviadas por engano.
      const snapshot = JSON.parse(JSON.stringify(configStore.get() || DEFAULT_CONFIG));
      const snapshotText = JSON.stringify(snapshot);
      const payload = {
        barbearia:snapshot.barbearia,
        servicos:snapshot.servicos,
        barbeiros:snapshot.barbeiros || [],
        horarios:snapshot.horarios,
        operacao:snapshot.operacao,
        fidelidade:snapshot.fidelidade,
        descontos:snapshot.descontos,
        metas:snapshot.metas,
        sorteio:snapshot.sorteio,
        projeto:snapshot.projeto,
        produtos:snapshot.produtos,
      };
      setSaveFeedback({ kind:"saving", snapshotText });
      const response = await api.salvarConfig(key, payload);
      if (response?._demo) {
        setSaveFeedback({ kind:"error", message:"O servidor não confirmou o envio. O rascunho local foi mantido.", forcePrompt:false });
      } else if (response?.success === true) {
        lastSavedSnapshotRef.current = snapshotText;
        const currentText = JSON.stringify(configStore.get() || DEFAULT_CONFIG);
        setSaveFeedback(currentText === snapshotText ? { kind:"success" } : { kind:"newer" });
      } else {
        const code = response?.error || response?.erro || "";
        const isAuthError = code === "admin_invalido" || code === "sem_permissao";
        const message = code === "admin_invalido"
          ? "A chave foi recusada. Informe outra chave e tente novamente."
          : code === "sem_permissao"
            ? "Esta credencial não tem permissão para salvar configurações. Use uma chave de administrador."
            : code === "config_invalida"
              ? "O servidor recusou a configuração. Confira os campos e tente novamente."
              : "Não foi possível salvar a configuração. Confira a conexão e tente novamente.";
        setSaveFeedback({ kind:"error", message, forcePrompt:isAuthError });
      }
    } catch (error) {
      setSaveFeedback({ kind:"error", message:"Falha de conexão ao salvar. Confira a internet e tente novamente; o rascunho local foi mantido.", forcePrompt:false });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const togglePrograma = () => setFid({ ativo: !fid.ativo });
  const toggleRebaixamento = () => setFid({ rebaixamentoAtivo: !fid.rebaixamentoAtivo });
  const salvarNivel = (idx, campo, valor) => {
    const currentNiveis = getFidelidade().niveis;
    const niveis = currentNiveis.map((nivel, i) =>
      i === idx ? { ...nivel, [campo]: (campo === "min" || campo === "intervaloDias") ? Number(valor) : valor } : nivel
    );
    setFid({ niveis });
  };
  const salvarBeneficios = (idx, textoLinhas) => {
    const currentNiveis = getFidelidade().niveis;
    const beneficios = String(textoLinhas).split("\n").map(texto => texto.trim()).filter(Boolean);
    setFid({ niveis: currentNiveis.map((nivel, i) => i === idx ? { ...nivel, beneficios } : nivel) });
  };
  const salvarRebaixRegra = (campo, valor) => {
    const currentFid = getFidelidade();
    setFid({ rebaixamento: { ...currentFid.rebaixamento, [campo]: Number(valor) } });
  };
  const salvarRecompensa = (id, campo, valor) => {
    const currentRewards = getFidelidade().recompensas;
    setFid({ recompensas: currentRewards.map(recompensa => recompensa.id === id ? { ...recompensa, [campo]:valor } : recompensa) });
  };
  const toggleRecompensa = (id) => {
    const currentRewards = getFidelidade().recompensas;
    setFid({ recompensas: currentRewards.map(recompensa =>
      recompensa.id === id ? { ...recompensa, ativo:!recompensa.ativo } : recompensa
    ) });
  };
  const updatePrize = (index, patch) => {
    const current = configStore.get() || DEFAULT_CONFIG;
    const prizes = (current.sorteio?.premios || []).map((prize, i) => i === index ? { ...prize, ...patch } : prize);
    setSorteio({ premios:prizes });
  };
  const removePrize = (index) => {
    const current = configStore.get() || DEFAULT_CONFIG;
    setSorteio({ premios:(current.sorteio?.premios || []).filter((_, i) => i !== index) });
  };
  const addPrize = () => {
    const current = configStore.get() || DEFAULT_CONFIG;
    setSorteio({ premios:[...(current.sorteio?.premios || []), { nome:"Novo prêmio", peso:10 }] });
  };
  const focusTab = (event, currentId) => {
    let nextId = null;
    const currentIndex = tabs.findIndex(tab => tab.id === currentId);
    if (event.key === "ArrowRight") nextId = tabs[(currentIndex + 1) % tabs.length].id;
    if (event.key === "ArrowLeft") nextId = tabs[(currentIndex - 1 + tabs.length) % tabs.length].id;
    if (event.key === "Home") nextId = tabs[0].id;
    if (event.key === "End") nextId = tabs[tabs.length - 1].id;
    if (!nextId) return;
    event.preventDefault();
    setAba(nextId);
    tabRefs.current[nextId]?.focus();
  };

  const saveMessage = (() => {
    if (saveFeedback?.kind === "authorizing") return "Aguardando a credencial de administrador.";
    if (saveFeedback?.kind === "saving") {
      const changedDuringSend = JSON.stringify(config) !== saveFeedback.snapshotText;
      return changedDuringSend
        ? "Enviando a versão capturada. Alterações feitas agora continuam no rascunho."
        : "Enviando a configuração ao servidor…";
    }
    if (saveFeedback?.kind === "success") return "Servidor confirmou o recebimento da versão enviada.";
    if (saveFeedback?.kind === "newer") return "Uma versão anterior foi enviada. Há alterações locais posteriores; envie novamente para atualizar o servidor.";
    if (saveFeedback?.kind === "cancelled") return "Envio cancelado. O rascunho local foi mantido.";
    if (saveFeedback?.kind === "demo") return "Modo demonstração: nada foi enviado. O rascunho permanece neste navegador.";
    if (saveFeedback?.kind === "error") return saveFeedback.message;
    if (!ENV.hasBackend) return "Modo demonstração: as edições ficam neste navegador. Configure o backend para habilitar o envio.";
    return "As edições atualizam o rascunho local. Enviar ao servidor é uma ação separada.";
  })();
  const saveState = saveFeedback?.kind === "error" ? "error"
    : saveFeedback?.kind === "success" ? "success"
      : saveFeedback?.kind === "saving" || saveFeedback?.kind === "authorizing" ? "pending"
        : saveFeedback?.kind === "newer" ? "changed" : "idle";
  const totalPrizeWeight = (sorteio.premios || [])
    .filter(prize => String(prize.nome || "").trim())
    .reduce((sum, prize) => sum + (Number(prize.peso) || 1), 0);
  const money = value => new Intl.NumberFormat("pt-BR", { style:"currency", currency:"BRL" }).format(Number(value) || 0);

  return (
    <div className="aq-page aq-loyalty">
      <header className="aq-page-head aq-loyalty-header">
        <div>
          <h1>Fidelização</h1>
          <p>Gerencie os níveis, os benefícios e as regras do programa.</p>
        </div>
        <span className="aq-loyalty-local-note">Rascunho local</span>
      </header>

      <section className="aq-loyalty-metrics" aria-label="Clientes por nível">
        {niveisConfig.map((nivel, index) => {
          const count = clientes.filter(cliente => nivelDoCliente(cliente) === nivel.label).length;
          return (
            <ShadcnCard className="aq-loyalty-stat" size="sm" key={nivel.id ?? nivel.label ?? index}>
              <ShadcnCardHeader className="aq-loyalty-stat-header">
                <ShadcnCardTitle>{nivel.label}</ShadcnCardTitle>
              </ShadcnCardHeader>
              <ShadcnCardContent className="aq-loyalty-stat-content">
                <strong>{count}</strong>
                <span>{count === 1 ? "cliente" : "clientes"}</span>
              </ShadcnCardContent>
            </ShadcnCard>
          );
        })}
      </section>

      {!temClientesAoVivo && (
        <p className="aq-loyalty-demo-note" role="note">
          Distribuição demonstrativa. A distribuição real depende dos dados carregados do backend.
        </p>
      )}

      <ShadcnCard className="aq-loyalty-program">
        <ShadcnCardHeader>
          <div className="aq-loyalty-switch-copy">
            <ShadcnCardTitle>Programa de fidelidade</ShadcnCardTitle>
            <ShadcnCardDescription>
              A ativação controla o cálculo do nível no backend. O portal exibe o nível recebido da API; esta tela não confirma a exibição de benefícios.
            </ShadcnCardDescription>
          </div>
          <ShadcnCardAction>
            <button
              className="aq-loyalty-switch"
              type="button"
              role="switch"
              aria-checked={Boolean(fid.ativo)}
              aria-label="Ativar programa de fidelidade"
              onClick={togglePrograma}
            ><span aria-hidden="true"/></button>
          </ShadcnCardAction>
        </ShadcnCardHeader>

        <ShadcnCardContent className="aq-loyalty-program-content">
          <p className="aq-loyalty-program-state" data-active={Boolean(fid.ativo)}>
            {fid.ativo ? "Programa ativo no cálculo de nível." : "Programa desativado; o backend não retorna nível de fidelidade."}
          </p>
          {fid.ativo && (
            <div className="aq-loyalty-policy">
              <div className="aq-loyalty-policy-row">
                <div className="aq-loyalty-switch-copy">
                  <strong>Rebaixar por tempo sem visita</strong>
                  <span>Quando ativa, a regra usa o limite em dias configurado na aba Níveis.</span>
                </div>
                <button
                  className="aq-loyalty-switch"
                  type="button"
                  role="switch"
                  aria-checked={Boolean(fid.rebaixamentoAtivo)}
                  aria-label="Ativar rebaixamento por tempo sem visita"
                  onClick={toggleRebaixamento}
                ><span aria-hidden="true"/></button>
              </div>
              {fid.rebaixamentoAtivo && (
                <fieldset className="aq-loyalty-legacy-rule">
                  <legend>Parâmetros legados por faltas</legend>
                  <p>Estes campos são preservados no cadastro. O cálculo atual do backend usa dias sem visita, configurados em Níveis.</p>
                  <div className="aq-loyalty-legacy-grid">
                    <label htmlFor={idPrefix + "-faltas"}>
                      <span>Quantidade de faltas</span>
                      <span className="aq-loyalty-input-unit">
                        <input id={idPrefix + "-faltas"} className="aq-loyalty-input" type="number" min="1" value={fid.rebaixamento.faltas} onChange={event => salvarRebaixRegra("faltas", event.target.value)}/>
                        <span>faltas</span>
                      </span>
                    </label>
                    <label htmlFor={idPrefix + "-faltas-dias"}>
                      <span>Janela legada</span>
                      <span className="aq-loyalty-input-unit">
                        <input id={idPrefix + "-faltas-dias"} className="aq-loyalty-input" type="number" min="1" value={fid.rebaixamento.dias} onChange={event => salvarRebaixRegra("dias", event.target.value)}/>
                        <span>dias</span>
                      </span>
                    </label>
                  </div>
                </fieldset>
              )}
            </div>
          )}
        </ShadcnCardContent>
      </ShadcnCard>

      <section className="aq-loyalty-editor" aria-label="Configuração do programa">
        <div className="aq-loyalty-toolbar">
          <div className="aq-loyalty-tabs" role="tablist" aria-label="Seções de fidelização">
            {tabs.map(tab => (
              <button
                key={tab.id}
                ref={element => { tabRefs.current[tab.id] = element; }}
                id={idPrefix + "-tab-" + tab.id}
                className="aq-loyalty-tab"
                type="button"
                role="tab"
                aria-selected={aba === tab.id}
                aria-controls={idPrefix + "-panel-" + tab.id}
                tabIndex={aba === tab.id ? 0 : -1}
                onClick={() => setAba(tab.id)}
                onKeyDown={event => focusTab(event, tab.id)}
              >{tab.label}</button>
            ))}
          </div>
          <div className="aq-loyalty-savebar">
            <p className="aq-loyalty-sync" data-state={saveState} role={saveState === "error" ? "alert" : "status"} aria-live={saveState === "error" ? "assertive" : "polite"}>
              {saveMessage}
            </p>
            <button
              className="aq-btn aq-primary aq-loyalty-save"
              type="button"
              disabled={!ENV.hasBackend || saving}
              onClick={() => void salvarFidBackend(Boolean(saveFeedback?.forcePrompt))}
            >
              {saving ? "Enviando…" : saveFeedback?.kind === "error" ? (saveFeedback.forcePrompt ? "Informar outra chave" : "Tentar novamente") : "Enviar ao servidor"}
            </button>
          </div>
        </div>

        <section className="aq-loyalty-panel" id={idPrefix + "-panel-niveis"} role="tabpanel" aria-labelledby={idPrefix + "-tab-niveis"} tabIndex={0} hidden={aba !== "niveis"}>
            <ShadcnCard className="aq-loyalty-content-card">
              <ShadcnCardHeader>
                <ShadcnCardTitle>Níveis e frequência</ShadcnCardTitle>
                <ShadcnCardDescription>Configure a janela móvel e a rotina de visitas de cada nível.</ShadcnCardDescription>
              </ShadcnCardHeader>
              <ShadcnCardContent className="aq-loyalty-section-content">
                <fieldset className="aq-loyalty-rules">
                  <legend>Regras usadas no cálculo</legend>
                  <div className="aq-loyalty-rules-grid">
                    <label htmlFor={idPrefix + "-janela"}>
                      <span>Janela móvel de medição</span>
                      <span className="aq-loyalty-input-unit">
                        <input id={idPrefix + "-janela"} className="aq-loyalty-input" type="number" min="1" value={fid.janelaDias || 90} onChange={event => setFid({ janelaDias:Number(event.target.value) || 90 })}/>
                        <span>dias</span>
                      </span>
                    </label>
                    <label htmlFor={idPrefix + "-queda"}>
                      <span>Rebaixar após ausência</span>
                      <span className="aq-loyalty-input-unit">
                        <input id={idPrefix + "-queda"} className="aq-loyalty-input" type="number" min="1" value={fid.quedaSumicoDias || 30} onChange={event => setFid({ quedaSumicoDias:Number(event.target.value) || 30 })}/>
                        <span>dias sem visita</span>
                      </span>
                    </label>
                    <p>O backend conta atendimentos realizados na janela. A ausência acima do limite pode reduzir um nível quando o rebaixamento estiver ativo.</p>
                  </div>
                </fieldset>

                <div className="aq-loyalty-level-list">
                  {niveisConfig.length === 0 ? (
                    <p className="aq-loyalty-empty">Nenhum nível cadastrado. Restaure a configuração ou adicione níveis antes de salvar.</p>
                  ) : niveisConfig.map((nivel, index) => {
                    const count = clientes.filter(cliente => nivelDoCliente(cliente) === nivel.label).length;
                    const isEditing = editNivel === index;
                    const levelId = idPrefix + "-level-" + index;
                    const benefits = Array.isArray(nivel.beneficios) ? nivel.beneficios : [];
                    return (
                      <article className="aq-loyalty-level" key={nivel.id ?? nivel.label ?? index} style={{"--aq-loyalty-level-color":nivel.cor || "var(--aq-accent)"}}>
                        <div className="aq-loyalty-level-heading">
                          <div className="aq-loyalty-level-name">
                            <span aria-hidden="true" className="aq-loyalty-level-mark"/>
                            <div>
                              <h3>{nivel.label || "Nível sem nome"}</h3>
                              <p>Rotina: uma visita a cada {nivel.intervaloDias || 30} dias</p>
                            </div>
                          </div>
                          <div className="aq-loyalty-level-actions">
                            <span className="aq-loyalty-level-count"><strong>{count}</strong><span>{count === 1 ? "cliente" : "clientes"}</span></span>
                            <button className="aq-btn aq-loyalty-row-button" type="button" aria-expanded={isEditing} aria-controls={isEditing ? levelId + "-edit" : undefined} onClick={() => setEditNivel(isEditing ? null : index)}>
                              {isEditing ? "Concluir edição" : "Editar nível"}
                            </button>
                          </div>
                        </div>
                        {isEditing && (
                          <div className="aq-loyalty-edit-form" id={levelId + "-edit"}>
                            <label htmlFor={levelId + "-name"}>
                              <span>Nome do nível</span>
                              <input id={levelId + "-name"} className="aq-loyalty-input" type="text" value={nivel.label || ""} onChange={event => salvarNivel(index, "label", event.target.value)}/>
                            </label>
                            <label htmlFor={levelId + "-interval"}>
                              <span>Rotina de visitas</span>
                              <span className="aq-loyalty-input-unit">
                                <input id={levelId + "-interval"} className="aq-loyalty-input" type="number" min="1" value={nivel.intervaloDias || 30} onChange={event => salvarNivel(index, "intervaloDias", event.target.value)}/>
                                <span>dias</span>
                              </span>
                            </label>
                            <label className="aq-loyalty-wide-field" htmlFor={levelId + "-benefits"}>
                              <span>Benefícios cadastrados <small>um por linha</small></span>
                              <textarea id={levelId + "-benefits"} className="aq-loyalty-textarea" rows="3" value={benefits.join("\n")} onChange={event => salvarBeneficios(index, event.target.value)} placeholder="Ex.: Fila VIP"/>
                            </label>
                          </div>
                        )}
                        <ul className="aq-loyalty-benefits" aria-label={"Benefícios cadastrados para " + (nivel.label || "este nível")}>
                          {benefits.length ? benefits.map((beneficio, benefitIndex) => <li key={benefitIndex}>{beneficio}</li>) : <li className="aq-loyalty-no-benefits">Nenhum benefício cadastrado.</li>}
                        </ul>
                      </article>
                    );
                  })}
                </div>
              </ShadcnCardContent>
            </ShadcnCard>
        </section>

        <section className="aq-loyalty-panel" id={idPrefix + "-panel-recompensas"} role="tabpanel" aria-labelledby={idPrefix + "-tab-recompensas"} tabIndex={0} hidden={aba !== "recompensas"}>
            <ShadcnCard className="aq-loyalty-content-card">
              <ShadcnCardHeader>
                <ShadcnCardTitle>Recompensas por marco</ShadcnCardTitle>
                <ShadcnCardDescription>Edite o marco, a descrição e o símbolo associado a cada recompensa.</ShadcnCardDescription>
              </ShadcnCardHeader>
              <ShadcnCardContent className="aq-loyalty-section-content">
                {recompensas.length === 0 ? (
                  <p className="aq-loyalty-empty">Nenhuma recompensa cadastrada. Adicione uma recompensa para configurar este programa.</p>
                ) : (
                  <div className="aq-loyalty-reward-list">
                    {recompensas.map((recompensa, index) => {
                      const isEditing = editRecomp === recompensa.id;
                      const rewardId = idPrefix + "-reward-" + index;
                      return (
                        <article className="aq-loyalty-reward" data-active={Boolean(recompensa.ativo)} key={recompensa.id ?? index}>
                          <div className="aq-loyalty-reward-main">
                            <span className="aq-loyalty-reward-symbol" aria-hidden="true">{recompensa.icon || "—"}</span>
                            <div className="aq-loyalty-reward-copy">
                              <h3>{recompensa.descricao || "Recompensa sem descrição"}</h3>
                              <p>{recompensa.marco || "Marco não informado"}</p>
                              <span className="aq-loyalty-reward-status">{recompensa.ativo ? "Ativa" : "Bloqueada"}</span>
                            </div>
                            <div className="aq-loyalty-reward-actions">
                              <button className="aq-btn aq-loyalty-row-button" type="button" aria-expanded={isEditing} aria-controls={isEditing ? rewardId + "-edit" : undefined} onClick={() => setEditRecomp(isEditing ? null : recompensa.id)}>
                                {isEditing ? "Concluir edição" : "Editar"}
                              </button>
                              <button className="aq-btn aq-loyalty-row-button" type="button" aria-pressed={Boolean(recompensa.ativo)} onClick={() => toggleRecompensa(recompensa.id)}>
                                {recompensa.ativo ? "Bloquear" : "Ativar"}
                              </button>
                            </div>
                          </div>
                          {isEditing && (
                            <div className="aq-loyalty-edit-form" id={rewardId + "-edit"}>
                              <label htmlFor={rewardId + "-milestone"}>
                                <span>Marco</span>
                                <input id={rewardId + "-milestone"} className="aq-loyalty-input" type="text" value={recompensa.marco || ""} onChange={event => salvarRecompensa(recompensa.id, "marco", event.target.value)} placeholder="Ex.: 5ª visita"/>
                              </label>
                              <label htmlFor={rewardId + "-description"}>
                                <span>Descrição da recompensa</span>
                                <input id={rewardId + "-description"} className="aq-loyalty-input" type="text" value={recompensa.descricao || ""} onChange={event => salvarRecompensa(recompensa.id, "descricao", event.target.value)} placeholder="Ex.: Sobrancelha grátis"/>
                              </label>
                              <label htmlFor={rewardId + "-symbol"}>
                                <span>Símbolo</span>
                                <input id={rewardId + "-symbol"} className="aq-loyalty-input" type="text" value={recompensa.icon || ""} onChange={event => salvarRecompensa(recompensa.id, "icon", event.target.value)} maxLength="8"/>
                              </label>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
                <p className="aq-loyalty-form-note">Os marcos e descrições são cadastrados aqui. A exibição e o resgate dependem do fluxo conectado no portal e no backend.</p>
              </ShadcnCardContent>
            </ShadcnCard>
        </section>

        <section className="aq-loyalty-panel" id={idPrefix + "-panel-sorteio"} role="tabpanel" aria-labelledby={idPrefix + "-tab-sorteio"} tabIndex={0} hidden={aba !== "sorteio"}>
            <ShadcnCard className="aq-loyalty-content-card">
              <ShadcnCardHeader>
                <div className="aq-loyalty-switch-copy">
                  <ShadcnCardTitle>Sorteio por avaliação</ShadcnCardTitle>
                  <ShadcnCardDescription>Quando ativo, a avaliação de 4 ou 5 estrelas pode sortear um prêmio pelo peso configurado.</ShadcnCardDescription>
                </div>
                <ShadcnCardAction>
                  <button
                    className="aq-loyalty-switch"
                    type="button"
                    role="switch"
                    aria-checked={Boolean(sorteio.ativo)}
                    aria-label="Ativar sorteio por avaliação"
                    onClick={() => setSorteio({ ativo:!sorteio.ativo })}
                  ><span aria-hidden="true"/></button>
                </ShadcnCardAction>
              </ShadcnCardHeader>
              <ShadcnCardContent className="aq-loyalty-section-content">
                {!sorteio.ativo && <p className="aq-loyalty-inactive-note">O sorteio está desligado. Os prêmios permanecem no rascunho.</p>}
                <p className="aq-loyalty-form-note">O backend considera os prêmios com nome e trata peso vazio ou zero como 1. A chance é proporcional ao peso efetivo.</p>
                {(sorteio.premios || []).length === 0 ? (
                  <div className="aq-loyalty-empty">
                    <p>Nenhum prêmio cadastrado.</p>
                    <button className="aq-btn aq-loyalty-row-button" type="button" onClick={addPrize}>Adicionar prêmio</button>
                  </div>
                ) : (
                  <div className="aq-loyalty-prize-list">
                    {(sorteio.premios || []).map((premio, index) => {
                      const effectiveWeight = Number(premio.peso) || 1;
                      const chance = String(premio.nome || "").trim() && totalPrizeWeight > 0
                        ? Math.round((effectiveWeight / totalPrizeWeight) * 100)
                        : null;
                      return (
                        <div className="aq-loyalty-prize-row" key={index}>
                          <label htmlFor={idPrefix + "-prize-name-" + index}>
                            <span>Prêmio</span>
                            <input id={idPrefix + "-prize-name-" + index} className="aq-loyalty-input" type="text" value={premio.nome || ""} onChange={event => updatePrize(index, { nome:event.target.value })} placeholder="Nome do prêmio"/>
                          </label>
                          <label htmlFor={idPrefix + "-prize-weight-" + index}>
                            <span>Peso relativo</span>
                            <span className="aq-loyalty-input-unit">
                              <input id={idPrefix + "-prize-weight-" + index} className="aq-loyalty-input" type="number" min="0" value={premio.peso ?? 0} onChange={event => updatePrize(index, { peso:Number(event.target.value) || 0 })}/>
                              <span>peso</span>
                            </span>
                          </label>
                          <div className="aq-loyalty-prize-chance"><span>Chance estimada</span><strong>{chance == null ? "—" : chance + "%"}</strong></div>
                          <button className="aq-btn aq-loyalty-row-button aq-loyalty-remove" type="button" aria-label={"Remover " + (premio.nome || "prêmio")} onClick={() => removePrize(index)}>Remover</button>
                        </div>
                      );
                    })}
                  </div>
                )}
                <button className="aq-btn aq-loyalty-add" type="button" onClick={addPrize}>Adicionar prêmio</button>
                <p className="aq-loyalty-form-note">O sorteio ocorre no fluxo de avaliação conectado ao WhatsApp. O resgate é feito manualmente no atendimento.</p>
              </ShadcnCardContent>
            </ShadcnCard>
        </section>

        <section className="aq-loyalty-panel" id={idPrefix + "-panel-top"} role="tabpanel" aria-labelledby={idPrefix + "-tab-top"} tabIndex={0} hidden={aba !== "top"}>
            <ShadcnCard className="aq-loyalty-content-card">
              <ShadcnCardHeader>
                <ShadcnCardTitle>Top clientes</ShadcnCardTitle>
                <ShadcnCardDescription>Ranking por gasto acumulado, com visitas e nível para contexto.</ShadcnCardDescription>
              </ShadcnCardHeader>
              <ShadcnCardContent className="aq-loyalty-section-content">
                {dadosDemo && <p className="aq-loyalty-demo-note" role="note">Dados demonstrativos. Este ranking não representa clientes reais.</p>}
                {rankingSemGasto ? (
                  <p className="aq-loyalty-empty">O dashboard conectado não fornece gasto acumulado por cliente. Não há dados suficientes para montar um ranking real.</p>
                ) : ranking.length === 0 ? (
                  <p className="aq-loyalty-empty">Ainda não há clientes com gasto registrado para montar o ranking.</p>
                ) : (
                  <ol className="aq-loyalty-ranking">
                    {ranking.map((cliente, index) => (
                      <li className="aq-loyalty-ranking-row" key={cliente.id ?? cliente.nome ?? index}>
                        <span className="aq-loyalty-rank">{String(index + 1).padStart(2, "0")}</span>
                        <div className="aq-loyalty-ranking-name">
                          <strong>{cliente.nome || "Cliente sem nome"}</strong>
                          <span>{Number(cliente.visitas) || 0} {Number(cliente.visitas) === 1 ? "visita" : "visitas"} · {cliente.diasSemVisitar == null ? "última visita indisponível" : "última visita há " + cliente.diasSemVisitar + " dias"}</span>
                        </div>
                        <div className="aq-loyalty-ranking-value">
                          <strong>{money(cliente.gasto)}</strong>
                          <span>{cliente.nivel || "Nível não informado"}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </ShadcnCardContent>
            </ShadcnCard>
        </section>
      </section>
    </div>
  );
};

// ─── WAITLIST PAGE ────────────────────────────────────────────────────────
const WaitlistPage = () => {
  const toast = useToast();
  const adminKey = useStore(adminKeyStore);
  const [fila, setFila] = useState(() => {
    if (ENV.hasBackend) return [];
    const agora = Date.now();
    return DB.waitlist.map(f => ({
      id: f.id, clienteId: f.clienteId, nome: f.nome || "Cliente sem nome", servico: f.servico,
      data: "", horario: f.horario || "qualquer", status: f.ttl != null ? "notificado" : "aguardando",
      expiraEm: f.ttl != null ? new Date(agora + f.ttl * 60000).toISOString() : "",
      flexibilidade: "", demonstracao: true,
    }));
  });
  const [loading, setLoading] = useState(ENV.hasBackend);
  const [hasLoaded, setHasLoaded] = useState(!ENV.hasBackend);
  const [loadError, setLoadError] = useState(null);
  const [requestId, setRequestId] = useState(0);
  const [agora, setAgora] = useState(Date.now());

  useEffect(() => {
    if (!ENV.hasBackend) return;
    let vivo = true;
    if (!adminKey) {
      setLoading(false);
      setLoadError({ kind: "session" });
      return () => { vivo = false; };
    }
    setLoading(true);
    setLoadError(null);
    api.listarFila(adminKey).then(r => {
      if (!vivo) return;
      if (!r || r.success !== true || !Array.isArray(r.fila)) {
        setLoadError({ kind: "request" });
        return;
      }
      setFila(r.fila.map(f => ({
        id: f.id, clienteId: f.clienteID, nome: f.nome || "Cliente sem nome", servico: f.servico || "Serviço não informado",
        data: f.data || "", horario: f.horario || "qualquer", flexibilidade: f.flexibilidade || "",
        status: String(f.status || "aguardando").toLowerCase(), expiraEm: f.expiraEm || "",
        criadoEm: f.criadoEm || "", demonstracao: false,
      })));
      setHasLoaded(true);
    }).catch(() => {
      if (vivo) setLoadError({ kind: "request" });
    }).finally(() => {
      if (vivo) setLoading(false);
    });
    return () => { vivo = false; };
  }, [adminKey, requestId]);

  useEffect(() => {
    const timer = setInterval(() => setAgora(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const isDemo = !ENV.hasBackend;
  const atualiza = () => setRequestId(id => id + 1);
  const formatDate = value => {
    if (!value) return "";
    const raw = String(value).trim();
    const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? raw : new Intl.DateTimeFormat("pt-BR", { day:"2-digit", month:"2-digit", year:"numeric" }).format(date);
  };
  const formatPreference = item => {
    const data = formatDate(item.data);
    const horario = String(item.horario || "").trim();
    const hora = !horario || horario.toLowerCase() === "qualquer" ? "Qualquer horário" : horario;
    return data ? `${data} · ${hora}` : hora;
  };
  const expiresAt = item => {
    if (!item.expiraEm) return null;
    const time = new Date(item.expiraEm).getTime();
    return Number.isNaN(time) ? null : time;
  };
  const minutesLeft = item => {
    const deadline = expiresAt(item);
    return deadline == null ? null : Math.max(0, Math.ceil((deadline - agora) / 60000));
  };
  const timeLabel = item => {
    const deadline = expiresAt(item);
    if (deadline == null) return "";
    const clock = new Intl.DateTimeFormat("pt-BR", { hour:"2-digit", minute:"2-digit" }).format(new Date(deadline));
    const left = minutesLeft(item);
    return left > 0 ? `Responder até ${clock} · ${left} min restantes` : "Prazo encerrado · atualize para consultar o estado";
  };
  const simularAviso = id => {
    const deadline = new Date(Date.now() + 30 * 60000).toISOString();
    setFila(items => items.map(item => item.id === id ? { ...item, status:"notificado", expiraEm:deadline } : item));
    toast("Simulação local: nenhum aviso foi enviado.", A.amber, "spark");
  };
  const simularConfirmacao = item => {
    setFila(items => items.filter(row => row.id !== item.id));
    toast("Simulação local: nenhuma confirmação ou reserva foi criada.", A.amber, "check");
  };

  const avisados = fila.filter(item => item.status === "notificado");
  const aguardando = fila.filter(item => item.status !== "notificado");
  const renderEntrada = item => {
    const aguardandoResposta = item.status === "notificado";
    const prazo = aguardandoResposta ? timeLabel(item) : "";
    return (
      <article className="aq-waitlist-entry" key={item.id} data-state={aguardandoResposta ? "notificado" : "aguardando"}>
        <div className="aq-waitlist-entry-main">
          <div className="aq-waitlist-entry-heading">
            <h3>{item.nome}</h3>
            <span className="aq-waitlist-state" data-state={aguardandoResposta ? "notificado" : "aguardando"}>
              <span aria-hidden="true" className="aq-waitlist-state-dot"/>
              {aguardandoResposta ? "Aguardando resposta" : "Aguardando vaga"}
            </span>
          </div>
          <p className="aq-waitlist-service">{item.servico || "Serviço não informado"}</p>
          <dl className="aq-waitlist-facts">
            <div><dt>Preferência</dt><dd>{formatPreference(item)}</dd></div>
            {prazo && <div className="aq-waitlist-deadline"><dt>Tempo para responder</dt><dd>{prazo}</dd></div>}
          </dl>
        </div>
        {isDemo && (
          <div className="aq-waitlist-entry-actions" aria-label={`Ações demonstrativas para ${item.nome}`}>
            {!aguardandoResposta && <button className="aq-btn" type="button" onClick={() => simularAviso(item.id)}>Simular aviso</button>}
            {aguardandoResposta && <button className="aq-btn" type="button" onClick={() => simularConfirmacao(item)}>Simular confirmação</button>}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="aq-page aq-waitlist">
      <header className="aq-page-head aq-waitlist-header">
        <div><h1>Fila de espera</h1><p>Acompanhe avisos de vaga e preferências de horário.</p></div>
        {ENV.hasBackend && adminKey && <button className="aq-btn" type="button" onClick={atualiza} disabled={loading}>
          <Ico n="database" size={16}/>{loading ? "Atualizando…" : "Atualizar lista"}
        </button>}
      </header>

      <div className={`aq-waitlist-notice${isDemo ? " aq-waitlist-notice-demo" : ""}`} role="note">
        <Ico n={isDemo ? "activity" : "phone"} size={18}/>
        <p>{isDemo
          ? "Modo demonstração: os dados são de exemplo e as ações simulam efeitos apenas nesta tela. Nenhuma mensagem será enviada e nenhuma reserva será criada."
          : "Avisos e confirmações são conduzidos pelo WhatsApp. Esta tela consulta a fila e não envia mensagens nem confirma reservas manualmente."}</p>
      </div>

      <div className="aq-waitlist-summary" aria-label="Resumo da fila">
        <div><span>Entradas ativas</span><strong>{fila.length}</strong></div>
        <div><span>Aguardando resposta</span><strong>{avisados.length}</strong></div>
        <div><span>Aguardando vaga</span><strong>{aguardando.length}</strong></div>
      </div>

      <div className="aq-waitlist-layout">
        <section className="aq-waitlist-panel" aria-labelledby="aq-waitlist-list-title">
          <header className="aq-waitlist-panel-head">
            <div><h2 id="aq-waitlist-list-title">Entradas ativas</h2><p>Quem recebeu um aviso fica no início, com o prazo para responder.</p></div>
          </header>
          {loadError && hasLoaded && <div className="aq-waitlist-stale-error" role="alert">
            <Ico n="warning" size={16}/><span>Não foi possível atualizar a lista. Os dados exibidos podem estar desatualizados.</span>
            <button type="button" className="aq-btn" onClick={atualiza} disabled={loading}>Tentar novamente</button>
          </div>}
          {loading && !hasLoaded ? (
            <div className="aq-waitlist-skeleton" role="status" aria-label="Carregando fila de espera">
              {[0,1,2].map(i => <div className="aq-waitlist-skeleton-row" key={i}><span/><div><i/><i/></div><b/></div>)}
            </div>
          ) : loadError && !hasLoaded ? (
            <div className="aq-waitlist-feedback" role="alert">
              <Ico n="warning" size={22}/>
              <h3>{loadError.kind === "session" ? "Sessão administrativa indisponível" : "Não foi possível carregar a fila"}</h3>
              <p>{loadError.kind === "session"
                ? "A chave administrativa não está disponível. Reabra o painel após autenticar para consultar as entradas."
                : "Verifique a conexão e tente carregar a fila novamente."}</p>
              {loadError.kind !== "session" && <button className="aq-btn aq-primary" type="button" onClick={atualiza} disabled={loading}>Tentar novamente</button>}
            </div>
          ) : fila.length === 0 ? (
            <div className="aq-waitlist-feedback aq-waitlist-empty" role="status">
              <Ico n="waitlist" size={24}/>
              <h3>Nenhuma entrada ativa</h3>
              <p>Novas preferências aparecem aqui quando alguém entra na fila. Um aviso é enviado automaticamente quando o backend identifica uma vaga compatível.</p>
            </div>
          ) : (
            <div className="aq-waitlist-groups">
              {avisados.length > 0 && <section className="aq-waitlist-group" aria-labelledby="aq-waitlist-pending-title">
                <h3 id="aq-waitlist-pending-title">Aguardando resposta <span>{avisados.length}</span></h3>
                {avisados.map(renderEntrada)}
              </section>}
              {aguardando.length > 0 && <section className="aq-waitlist-group" aria-labelledby="aq-waitlist-open-title">
                <h3 id="aq-waitlist-open-title">Aguardando vaga <span>{aguardando.length}</span></h3>
                {aguardando.map(renderEntrada)}
              </section>}
            </div>
          )}
        </section>

        <aside className="aq-waitlist-aside">
          <details className="aq-waitlist-rules">
            <summary>Regras e limites</summary>
            <ul>
              <li>Até 3 entradas ativas por telefone.</li>
              <li>Não é possível repetir a mesma data e horário enquanto a entrada estiver ativa.</li>
              <li>Após o aviso real, o prazo para responder é de 30 minutos.</li>
              <li>Se a pessoa recusar ou o prazo expirar, o backend procura o próximo candidato automaticamente.</li>
            </ul>
            <p>A seleção é feita pelo backend ao abrir uma vaga. A lista não recebe a posição de prioridade calculada.</p>
            {ENV.hasBackend && <p>A API informa a preferência cadastrada; se houver flexibilidade, o horário exato oferecido pode não aparecer nesta consulta.</p>}
          </details>
          {loading && hasLoaded && <p className="aq-waitlist-refreshing" role="status">Atualizando a consulta…</p>}
        </aside>
      </div>
    </div>
  );
};

// ─── RELATÓRIOS PAGE ──────────────────────────────────────────────────────
const RelatoriosPage = () => {
  const toast = useToast();
  const cfg = useStore(configStore);
  const adminKey = useStore(adminKeyStore);
  const [dreReal, setDreReal] = useState(null);   // F.7: números reais no PDF
  useEffect(() => {
    if (!ENV.hasBackend || !adminKey) { setDreReal(null); return; }
    let vivo = true;
    api.metricas(adminKey, 30).then(r => { if (vivo && r && r.success && r.dre) setDreReal(r.dre); }).catch(()=>{});
    return () => { vivo = false; };
  }, [adminKey]);
  // v13: resumo mensal (BarberMeta) — números do mês + texto pronto p/ o dono
  const [resumo, setResumo] = useState(null);
  useEffect(() => {
    if (!ENV.hasBackend || !adminKey) { setResumo(null); return; }
    let vivo = true;
    api.resumoMensal(adminKey).then(r => { if (vivo && r && r.success) setResumo(r); }).catch(()=>{});
    return () => { vivo = false; };
  }, [adminKey]);

  // Datasets reais derivados do DB / config — exportados de verdade.
  const datasets = {
    "Relatório Mensal — Maio 2026": {
      tipo:"Financeiro",
      headers:["Serviço","Quantidade","Faturamento (R$)","% do total"],
      rows: DB.financeiro.servicos.map(s=>[s.nome, s.qtd, s.valor, `${s.pct}%`]),
    },
    "Análise de Retenção — Q2": {
      tipo:"CRM",
      headers:["Cliente","Nível","Visitas","Dias s/ visitar","Score"],
      rows: DB.clientes.map(c=>[c.nome, c.nivel, c.visitas, c.diasSemVisitar, c.score]),
    },
    "Performance por Serviço": {
      tipo:"Analytics",
      headers:["Serviço","Preço (R$)","Duração (min)","Ativo"],
      rows: cfg.servicos.map(s=>[s.nome, s.preco, s.duracao, s.ativo?"Sim":"Não"]),
    },
    "Score de Clientes — Histórico": {
      tipo:"CRM",
      headers:["Cliente","Score","Cancelamentos","Gasto total (R$)","Último lembrete"],
      rows: DB.clientes.map(c=>[c.nome, c.score, c.cancelamentos, c.gasto, c.ultimoLembrete]),
    },
    "Projeção Junho 2026": {
      tipo:"Financeiro",
      headers:["Métrica","Valor"],
      rows: dreReal
        ? [["Receita (últimos 30 dias)","R$ "+Number(dreReal.receita||0).toLocaleString("pt-BR")],["Ticket médio","R$ "+Number(dreReal.ticketMedio||0).toLocaleString("pt-BR")],["Atendimentos (30 dias)",String(dreReal.atendimentos||0)]]
        : [["Faturamento projetado","R$ 12.800"],["Ticket médio","R$ 66,40"],["Recorrência","74%"]],
    },
  };

  const relatorios=[
    {titulo:"Relatório Mensal — Maio 2026", atualizado:"Hoje",  status:"pronto"},
    {titulo:"Análise de Retenção — Q2",     atualizado:"Ontem", status:"pronto"},
    {titulo:"Performance por Serviço",      atualizado:"Hoje",  status:"pronto"},
    {titulo:"Score de Clientes — Histórico",atualizado:"Seg",   status:"pronto"},
    {titulo:"Projeção Junho 2026",          atualizado:"—",     status:"gerando"},
  ];

  const slug = (t)=>t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"");
  const doCSV = (titulo)=>{
    const d=datasets[titulo]; if(!d) return;
    const ok=exportCSV(`${slug(titulo)}.csv`, d.headers, d.rows);
    toast(ok?`CSV exportado: ${titulo}`:"Falha ao exportar CSV", ok?A.green:A.red, ok?"check":"warning");
  };
  const doPDF = (titulo)=>{
    const d=datasets[titulo]; if(!d) return;
    const ok=exportPDF(titulo, d.headers, d.rows);
    toast(ok?`PDF aberto p/ impressão: ${titulo}`:"Pop-up bloqueado — libere para gerar PDF", ok?A.cyan:A.amber, ok?"reports":"warning");
  };

  return (
    <div style={{display:"flex",flexDirection:"column",gap:S.lg}}>
      {resumo && (
        <Card>
          <SectionHead title={`Resumo do mês · ${resumo.mes}`} sub={resumo.resumo}/>
          <div style={{display:"flex",gap:S.md,flexWrap:"wrap"}}>
            {[{l:"Faturamento",v:`R$ ${Number(resumo.faturamento).toLocaleString("pt-BR")}`,c:A.green},
              {l:"Atendimentos",v:resumo.atendimentos,c:A.cyan},
              {l:"Ticket médio",v:`R$ ${Number(resumo.ticket).toLocaleString("pt-BR")}`,c:A.blue},
              {l:"Faltas",v:resumo.faltas,c:A.amber},
              {l:"Cancelados",v:resumo.cancelados,c:A.textSec}].map((st,i)=>(
              <div key={i} style={{flex:1,minWidth:110}}>
                <div style={{color:A.textMuted,fontSize:9,textTransform:"uppercase",letterSpacing:"0.07em",marginBottom:4}}>{st.l}</div>
                <div style={{color:st.c,fontSize:20,fontWeight:800,fontFamily:SHARED.fontMono}}>{st.v}</div>
              </div>
            ))}
          </div>
          <div style={{display:"flex",gap:S.lg,flexWrap:"wrap",marginTop:S.md}}>
            <div style={{flex:1,minWidth:180}}>
              <div style={{color:A.textMuted,fontSize:10,textTransform:"uppercase",letterSpacing:"0.06em",marginBottom:6}}>Top serviços</div>
              {(resumo.topServicos||[]).map((s,i)=>(<div key={i} style={{display:"flex",justifyContent:"space-between",fontSize:12,padding:"2px 0",color:A.textSec}}><span>{s.servico}</span><span>{s.qtd}</span></div>))}
              {(!resumo.topServicos||!resumo.topServicos.length)&&<div style={{fontSize:11,color:A.textMuted}}>Sem dados no mês.</div>}
            </div>
            <div style={{flex:1,minWidth:180}}>
              <div style={{color:A.textMuted,fontSize:10,textTransform:"uppercase",letterSpacing:"0.06em",marginBottom:6}}>Top clientes</div>
              {(resumo.topClientes||[]).map((s,i)=>(<div key={i} style={{display:"flex",justifyContent:"space-between",fontSize:12,padding:"2px 0",color:A.textSec}}><span>{s.cliente}</span><span>R$ {Number(s.gasto).toLocaleString("pt-BR")}</span></div>))}
              {(!resumo.topClientes||!resumo.topClientes.length)&&<div style={{fontSize:11,color:A.textMuted}}>Sem dados no mês.</div>}
            </div>
          </div>
        </Card>
      )}
      <div style={{display:"flex",gap:S.md}}>
        {[{l:"Gerados",v:"24",c:A.blue},{l:"Este mês",v:"8",c:A.cyan},{l:"Exportações",v:"12",c:A.green}].map((st,i)=>(
          <Card key={i} style={{flex:1}}>
            <div style={{color:A.textMuted,fontSize:9,textTransform:"uppercase",letterSpacing:"0.07em",marginBottom:4}}>{st.l}</div>
            <div style={{color:st.c,fontSize:22,fontWeight:800,fontFamily:SHARED.fontMono}}>{st.v}</div>
          </Card>
        ))}
        <Card style={{flex:2}}>
          <div style={{color:A.textMuted,fontSize:9,textTransform:"uppercase",letterSpacing:"0.07em",marginBottom:8}}>Exportar tudo</div>
          <div style={{display:"flex",gap:6}}>
            <Btn variant="secondary" size="sm" onClick={()=>{
              const headers=["Relatório","Tipo","Linhas"];
              const rows=Object.entries(datasets).map(([t,d])=>[t,d.tipo,d.rows.length]);
              exportCSV("aquino_relatorios_indice.csv", headers, rows);
              toast("Índice de relatórios exportado (CSV)", A.green, "check");
            }}><Ico n="reports" size={11} color={A.textSec}/>Índice CSV</Btn>
            <Btn variant="secondary" size="sm" onClick={()=>doCSV("Relatório Mensal — Maio 2026")}>Financeiro CSV</Btn>
            <Btn variant="secondary" size="sm" onClick={()=>doCSV("Análise de Retenção — Q2")}>CRM CSV</Btn>
          </div>
        </Card>
      </div>
      <Card pad={false}>
        <div style={{padding:`${S.sm}px ${S.xl}px`,borderBottom:`1px solid ${A.border}`,display:"flex",gap:12}}>
          {["Relatório","Tipo","Atualizado","Status",""].map((h,i)=>(
            <div key={i} style={{color:A.textMuted,fontSize:9.5,fontWeight:600,letterSpacing:"0.06em",textTransform:"uppercase",flex:i===0?2:1}}>{h}</div>
          ))}
        </div>
        {relatorios.map((r,i)=>{
          const d=datasets[r.titulo];
          return (
          <div key={i} style={{display:"flex",alignItems:"center",gap:12,padding:"13px 20px",borderBottom:i<relatorios.length-1?`1px solid ${A.border}`:"none"}}>
            <div style={{flex:2}}>
              <div style={{color:A.textPri,fontSize:12,fontWeight:600}}>{r.titulo}</div>
              <div style={{color:A.textMuted,fontSize:9}}>{d?`${d.rows.length} linhas`:"—"}</div>
            </div>
            <div style={{flex:1}}><Badge color={A.blue}>{d?.tipo??"—"}</Badge></div>
            <div style={{flex:1,color:A.textSec,fontSize:11}}>{r.atualizado}</div>
            <div style={{flex:1}}>{r.status==="pronto"?<Badge color={A.green} dot>Pronto</Badge>:<Badge color={A.amber} dot>Gerando…</Badge>}</div>
            <div style={{flex:1,display:"flex",gap:6}}>
              <Btn variant="secondary" size="sm" disabled={r.status!=="pronto"} onClick={()=>doCSV(r.titulo)}>CSV</Btn>
              <Btn variant="secondary" size="sm" disabled={r.status!=="pronto"} onClick={()=>doPDF(r.titulo)}>PDF</Btn>
            </div>
          </div>
        );})}
      </Card>
    </div>
  );
};

// ─── SAÚDE REAL (v11): só sinais verdadeiros — nada simulado ───────────────
const SaudeReal = ({ backendCheck, onRetryBackend }) => {
  const adminKey = useStore(adminKeyStore);
  const initialCalendarState = !ENV.hasBackend ? "unconfigured" : adminKey ? "idle" : "authRequired";
  const [calendar, setCalendar] = useState({ status: initialCalendarState });
  const [online, setOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : null);
  const [serviceWorker, setServiceWorker] = useState({ status: "checking" });
  const calendarRequest = useRef(0);

  const verifyCalendar = useCallback(async () => {
    const requestId = ++calendarRequest.current;
    if (!ENV.hasBackend) {
      setCalendar({ status: "unconfigured" });
      return;
    }
    if (!adminKey) {
      setCalendar({ status: "authRequired" });
      return;
    }

    setCalendar({ status: "checking" });
    try {
      const result = await api.calendarioGet(adminKey);
      if (requestId !== calendarRequest.current) return;
      if (result?._demo) {
        setCalendar({ status: "unavailable" });
      } else if (result?.success === true && result.status === "ok") {
        setCalendar({ status: "verified", name: typeof result.nome === "string" ? result.nome : "" });
      } else if (result?.success === true && result.status === "desligado") {
        setCalendar({ status: "disabled" });
      } else if (result?.success === true && result.status === "invalido") {
        setCalendar({ status: "invalid" });
      } else {
        setCalendar({ status: "unavailable" });
      }
    } catch (error) {
      if (requestId === calendarRequest.current) setCalendar({ status: "unavailable" });
    }
  }, [adminKey]);

  const clearCalendarResult = () => {
    calendarRequest.current += 1;
    setCalendar({ status: !ENV.hasBackend ? "unconfigured" : adminKey ? "idle" : "authRequired" });
  };

  useEffect(() => {
    calendarRequest.current += 1;
    setCalendar({ status: !ENV.hasBackend ? "unconfigured" : adminKey ? "idle" : "authRequired" });
  }, [adminKey]);

  useEffect(() => () => { calendarRequest.current += 1; }, []);

  useEffect(() => {
    const updateOnline = () => setOnline(typeof navigator !== "undefined" ? navigator.onLine : null);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);

    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      setServiceWorker({ status: "unsupported" });
    } else {
      let current = true;
      navigator.serviceWorker.getRegistration()
        .then(registration => { if (current) setServiceWorker({ status: registration ? "registered" : "unregistered" }); })
        .catch(() => { if (current) setServiceWorker({ status: "unavailable" }); });
      return () => {
        current = false;
        window.removeEventListener("online", updateOnline);
        window.removeEventListener("offline", updateOnline);
      };
    }

    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  const backendStatus = backendCheck.status === "unconfigured"
    ? { label: "Não configurado", tone: "neutral", detail: "Defina VITE_GAS_URL na configuração pública do site." }
    : backendCheck.status === "checking"
      ? { label: "Verificando", tone: "pending", detail: "Teste manual do endpoint ping do Google Apps Script." }
      : backendCheck.status === "verified"
        ? { label: "Respondendo" + (Number.isFinite(backendCheck.ms) ? " · " + backendCheck.ms + " ms" : ""), tone: "success", detail: "A resposta do endpoint confirmou ok:true." }
        : backendCheck.status === "unconfirmed"
          ? { label: "Resposta sem confirmação", tone: "warning", detail: "O endpoint respondeu, mas não confirmou ok:true." }
          : backendCheck.status === "error"
            ? { label: "Sem resposta", tone: "danger", detail: "Não foi possível consultar o endpoint. Tente novamente." }
            : { label: "Configurado · não testado", tone: "neutral", detail: "A URL está definida. Use o teste manual para confirmar a resposta do endpoint." };

  const calendarStatus = calendar.status === "checking"
    ? { label: "Verificando", tone: "pending", detail: "Consulta independente ao Google Agenda usando a chave administrativa." }
    : calendar.status === "verified"
      ? { label: "Vinculada" + (calendar.name ? " · " + calendar.name : ""), tone: "success", detail: "O Apps Script confirmou acesso à agenda vinculada." }
      : calendar.status === "disabled"
        ? { label: "Desativada", tone: "neutral", detail: "O backend não tem uma agenda vinculada; os agendamentos continuam apenas na planilha." }
        : calendar.status === "invalid"
          ? { label: "Sem acesso", tone: "danger", detail: "A agenda não foi encontrada ou o Apps Script não tem acesso." }
          : calendar.status === "authRequired"
            ? { label: "Acesso admin necessário", tone: "warning", detail: "Entre no painel com a chave administrativa para consultar a agenda." }
            : calendar.status === "unconfigured"
              ? { label: "Backend não configurado", tone: "neutral", detail: "Defina VITE_GAS_URL antes de consultar a agenda." }
              : calendar.status === "idle"
                ? { label: "Não verificada", tone: "neutral", detail: "A configuração da agenda ainda não foi consultada neste aparelho." }
                : { label: "Falha na consulta", tone: "danger", detail: "A consulta falhou. Tente novamente." };

  const serviceWorkerStatus = serviceWorker.status === "checking"
    ? { label: "Consultando", tone: "pending" }
    : serviceWorker.status === "registered"
      ? { label: "Registrado", tone: "success" }
      : serviceWorker.status === "unregistered"
        ? { label: "Sem registro", tone: "neutral" }
        : serviceWorker.status === "unsupported"
          ? { label: "Não suportado", tone: "neutral" }
          : { label: "Falha na consulta", tone: "warning" };

  const items = [
    {
      key: "backend", icon: "cpu", name: "Backend · Google Apps Script",
      description: "Servidor usado pelo painel e pelo portal.",
      detail: backendStatus.detail, status: backendStatus,
      action: (
        <button className="aq-btn aq-system-button" type="button" onClick={onRetryBackend}
          disabled={!ENV.hasBackend || backendCheck.status === "checking"}>
          <Ico n="wifi" size={16}/>{backendCheck.status === "checking" ? "Verificando…" : "Testar conexão"}
        </button>
      ),
    },
    {
      key: "sheet", icon: "database", name: "Planilha · persistência do backend",
      description: "O armazenamento é acessado pelo Apps Script.",
      detail: "O ping confirma apenas a resposta do servidor; não lê nem verifica a planilha.",
      status: { label: backendCheck.status === "verified" ? "Sem teste independente" : "Não verificada", tone: "neutral" },
    },
    {
      key: "calendar", icon: "calendar", name: "Google Agenda",
      description: "Integração separada para eventos de agendamento.",
      detail: calendarStatus.detail, status: calendarStatus,
      action: (
        <div className="aq-system-actions">
          <button className="aq-btn aq-system-button" type="button" onClick={verifyCalendar}
            disabled={!ENV.hasBackend || !adminKey || calendar.status === "checking"}>
            <Ico n="calendar" size={16}/>{calendar.status === "checking" ? "Verificando…" : "Verificar Agenda"}
          </button>
          {!["idle", "checking", "unconfigured", "authRequired"].includes(calendar.status) && (
            <button className="aq-system-button aq-system-button-quiet" type="button" onClick={clearCalendarResult}>
              Limpar resultado
            </button>
          )}
        </div>
      ),
    },
    {
      key: "whatsapp", icon: "phone", name: "WhatsApp · Meta",
      description: "Confirmações e lembretes podem usar o gateway do Apps Script.",
      detail: "A configuração fica nas Script Properties. Este painel não verifica o token nem confirma envio de mensagens.",
      status: { label: "Não verificada", tone: "warning" },
    },
    {
      key: "network", icon: "wifi", name: "Estado de rede do navegador",
      description: "Indicador informado por este navegador.",
      detail: "navigator.onLine não confirma que o backend ou a internet estejam acessíveis.",
      status: online === null
        ? { label: "Indisponível", tone: "neutral" }
        : online ? { label: "Online", tone: "success" } : { label: "Offline", tone: "danger" },
    },
    {
      key: "service-worker", icon: "activity", name: "Service worker",
      description: "Registro usado pelo site para recursos do PWA.",
      detail: "Um registro não confirma que o PWA foi instalado nem que todo o site funcione offline.",
      status: serviceWorkerStatus,
    },
  ];

  return (
    <ShadcnCard className="aq-system-card" data-size="sm">
      <ShadcnCardHeader className="aq-system-card-header">
        <div className="aq-shadcn-card-heading">
          <ShadcnCardTitle>Conexões</ShadcnCardTitle>
          <ShadcnCardDescription>Estados verificados neste aparelho. Configuração e resposta confirmada aparecem separadas.</ShadcnCardDescription>
        </div>
      </ShadcnCardHeader>
      <ShadcnCardContent className="aq-system-card-content">
        <div className="aq-system-list">
          {items.map(item => (
            <article className="aq-system-row" key={item.key}>
              <span className="aq-system-icon" aria-hidden="true"><Ico n={item.icon} size={18}/></span>
              <div className="aq-system-row-main">
                <div className="aq-system-row-heading">
                  <h3>{item.name}</h3>
                  <span className="aq-system-status" data-tone={item.status.tone} role="status" aria-live="polite">
                    <span aria-hidden="true"/>{item.status.label}
                  </span>
                </div>
                <p>{item.description}</p>
                <details className="aq-system-diagnostic">
                  <summary>Ver diagnóstico</summary>
                  <p>{item.detail}</p>
                </details>
              </div>
              {item.action && <div className="aq-system-row-action">{item.action}</div>}
            </article>
          ))}
        </div>
      </ShadcnCardContent>
    </ShadcnCard>
  );
};

// ─── SISTEMA PAGE ──────────────────────────────────────────────────────────
// CENTRAL DO PROJETO — aba DEMO/template: checklist vivo (pronto · lançar · backlog), editável e
// salvo na config. Serve de modelo para projetos futuros. Só admin; nunca aparece pro cliente.
const CentralPage = () => {
  const toast = useToast();
  useStore(configStore);
  const live = useLive();
  const proj = (configStore.get() || {}).projeto || DEFAULT_CONFIG.projeto;
  const setProj = (patch) => configStore.set(c => ({ ...c, projeto: { ...(c.projeto || DEFAULT_CONFIG.projeto), ...patch } }));
  const toggle = (lista, id) => setProj({ [lista]: (proj[lista] || []).map(it => it.id === id ? { ...it, feito: !it.feito } : it) });
  const pct = (arr) => (arr && arr.length) ? Math.round(arr.filter(x => x.feito).length / arr.length * 100) : 0;
  const salvar = async () => {
    const c = configStore.get();
    const payload = { barbearia:c.barbearia, servicos:c.servicos, barbeiros:c.barbeiros||[], horarios:c.horarios, operacao:c.operacao, fidelidade:c.fidelidade, descontos:c.descontos, metas:c.metas, sorteio:c.sorteio, projeto:c.projeto, produtos:c.produtos };
    if(!ENV.hasBackend){ toast("Salvo localmente (demonstração)", A.green, "check"); return; }
    const key = window.prompt("Chave de admin (ADMIN_KEY) para salvar no servidor:");
    if(!key){ toast("Salvamento cancelado", A.textSec, "warning"); return; }
    try { const r = await api.salvarConfig(key, payload); toast(r&&r.success?"Central salva no servidor ✓":(r&&(r.error||r.erro))||"Chave recusada", r&&r.success?A.green:A.amber, r&&r.success?"check":"warning"); }
    catch(e){ toast("Falha de rede ao salvar", A.red, "warning"); }
  };
  const Checklist = ({ lista, titulo, sub, cor }) => (
    <Card>
      <SectionHead title={titulo} sub={sub}/>
      <div style={{height:6,background:A.border,borderRadius:99,marginBottom:S.md}}><div style={{height:6,width:`${pct(proj[lista])}%`,background:cor,borderRadius:99,transition:"width .3s"}}/></div>
      {(proj[lista]||[]).map(it=>(
        <label key={it.id} onClick={()=>toggle(lista,it.id)} style={{display:"flex",alignItems:"flex-start",gap:10,cursor:"pointer",padding:"6px 0"}}>
          <input type="checkbox" readOnly checked={!!it.feito} style={{width:17,height:17,marginTop:1,accentColor:cor}}/>
          <span style={{fontSize:12.5,color:it.feito?A.textMuted:A.textPri,textDecoration:it.feito?"line-through":"none"}}>{it.label}</span>
        </label>
      ))}
    </Card>
  );
  return (
    <div style={{display:"flex",flexDirection:"column",gap:S.lg}}>
      {proj.modoDemo && (
        <Card style={{border:`1px solid ${A.amber}55`,background:`${A.amber}12`}}>
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            <span style={{fontSize:24}} aria-hidden="true">⚙️</span>
            <div>
              <div style={{fontWeight:800,color:A.amber,fontSize:14}}>VERSÃO DE CRIAÇÃO (DEMO)</div>
              <div style={{fontSize:11,color:A.textSec}}>Este painel é o modelo/template do projeto — edite os itens, marque o que concluir e clique em Salvar. Fica como base pronta para os próximos projetos.</div>
            </div>
          </div>
        </Card>
      )}
      <Card>
        <SectionHead title="Central do Projeto" sub={`Versão ${proj.versao||"—"} · ${(ENV.hasBackend&&live.mode==="real")?"backend conectado":"modo demonstração"}`}/>
        <label style={{display:"flex",alignItems:"center",gap:10,marginTop:4}}>
          <div onClick={()=>setProj({modoDemo:!proj.modoDemo})} style={{cursor:"pointer",width:46,height:26,borderRadius:R.pill,position:"relative",background:proj.modoDemo?A.amber:A.border,flexShrink:0}}>
            <div style={{position:"absolute",top:3,left:proj.modoDemo?23:3,width:20,height:20,borderRadius:"50%",background:"#fff"}}/>
          </div>
          <b style={{fontSize:13}}>Marcar como versão DEMO / template</b>
        </label>
      </Card>
      <Card>
        <SectionHead title="✅ Já pronto no sistema" sub={`${(proj.prontos||[]).length} recursos entregues`}/>
        <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
          {(proj.prontos||[]).map((p,i)=><Badge key={i} color={A.green}>{p}</Badge>)}
        </div>
      </Card>
      <Checklist lista="lancamento" titulo="🚀 Para lançar" sub={`${pct(proj.lancamento)}% concluído · passos manuais seus`} cor={A.cyan}/>
      <Checklist lista="backlog" titulo="🔮 Próximas ideias (V2 / V3)" sub={`${pct(proj.backlog)}% concluído · evoluções futuras`} cor={A.purple}/>
      <div style={{display:"flex",justifyContent:"flex-end"}}>
        <Btn size="sm" onClick={salvar}><Ico n="check" size={11} color="#fff"/>Salvar no servidor</Btn>
      </div>
    </div>
  );
};

const SystemPage = () => {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState("health");
  const [backendCheck, setBackendCheck] = useState({ status: ENV.hasBackend ? "configured" : "unconfigured" });
  const [restoreOpen, setRestoreOpen] = useState(false);
  const backendRequest = useRef(0);
  const tabRefs = useRef({});

  const retryBackend = useCallback(async () => {
    if (!ENV.hasBackend) {
      setBackendCheck({ status: "unconfigured" });
      return;
    }
    const requestId = ++backendRequest.current;
    setBackendCheck({ status: "checking" });
    try {
      const result = await api.ping();
      if (requestId !== backendRequest.current) return;
      if (result?.raw?.ok === true) {
        setBackendCheck({ status: "verified", ms: result.ms });
      } else if (result?.error) {
        setBackendCheck({ status: "error" });
      } else {
        setBackendCheck({ status: "unconfirmed" });
      }
    } catch (error) {
      if (requestId === backendRequest.current) setBackendCheck({ status: "error" });
    }
  }, []);

  useEffect(() => () => { backendRequest.current += 1; }, []);

  const tabs = [
    { id: "health", label: "Conexões" },
    { id: "integr", label: "Integrações & Dados" },
  ];
  const changeTabByKey = (event, index) => {
    const key = event.key;
    const nextIndex = key === "ArrowRight" ? (index + 1) % tabs.length
      : key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
        : key === "Home" ? 0
          : key === "End" ? tabs.length - 1 : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  const siteToken = String(ENV.SITE_TOKEN || "").trim();
  const siteTokenConfigured = siteToken !== "" && siteToken !== "aq2025site";
  const siteTokenStatus = !siteToken ? "Não configurado" : siteTokenConfigured ? "Configurado" : "Padrão do app";
  const credentials = [
    { key: "VITE_GAS_URL", label: "Backend Google Apps Script", state: ENV.hasBackend ? "Configurado" : "Não configurado", tone: ENV.hasBackend ? "neutral" : "warning", note: "URL pública do endpoint, sem exibir o valor." },
    { key: "VITE_SITE_TOKEN", label: "Token de origem site ↔ GAS", state: siteTokenStatus, tone: siteTokenConfigured ? "neutral" : "warning", note: "Valor mascarado; VITE_* fica público no navegador." },
    { key: "ADMIN_KEY", label: "Chave administrativa", state: "Não exibida", tone: "neutral", note: "A chave do painel é validada pelo backend; o valor de referência fica nas Script Properties." },
    { key: "WHATSAPP_TOKEN", label: "Token WhatsApp · Meta", state: "Não consultado", tone: "warning", note: "Script Properties do Apps Script; este painel não confirma a credencial nem o envio." },
  ];
  const backendSummary = backendCheck.status === "unconfigured"
    ? { label: "Não configurado", tone: "warning" }
    : backendCheck.status === "checking"
      ? { label: "Verificando agora", tone: "neutral" }
      : backendCheck.status === "verified"
        ? { label: "Confirmado · ok:true" + (Number.isFinite(backendCheck.ms) ? ` · ${backendCheck.ms} ms` : ""), tone: "success" }
        : backendCheck.status === "unconfirmed"
          ? { label: "Resposta sem confirmação", tone: "warning" }
          : backendCheck.status === "error"
            ? { label: "Sem resposta", tone: "warning" }
            : { label: "Configurado · teste pendente", tone: "neutral" };

  const restoreLocalData = () => {
    lsClearAll();
    configStore.set(DEFAULT_CONFIG);
    setRestoreOpen(false);
    toast("Dados locais removidos; padrões restaurados neste navegador", A.green, "check");
  };

  return (
    <div className="aq-system-page">
      <header className="aq-system-page-head">
        <div>
          <h1>Sistema</h1>
          <p>Conexões, integrações e persistência com o estado confirmado em cada área.</p>
        </div>
      </header>

      <div className="aq-system-tabs" role="tablist" aria-label="Seções do sistema">
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={node => { tabRefs.current[tab.id] = node; }}
            className="aq-system-tab"
            type="button"
            role="tab"
            id={"aq-system-tab-" + tab.id}
            aria-selected={activeTab === tab.id}
            aria-controls={"aq-system-panel-" + tab.id}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={event => changeTabByKey(event, index)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="aq-system-tab-panel" role="tabpanel" id="aq-system-panel-health" aria-labelledby="aq-system-tab-health" tabIndex={0} hidden={activeTab !== "health"}>
          <SaudeReal backendCheck={backendCheck} onRetryBackend={retryBackend}/>
      </div>
      <div className="aq-system-tab-panel aq-system-integrations" role="tabpanel" id="aq-system-panel-integr" aria-labelledby="aq-system-tab-integr" tabIndex={0} hidden={activeTab !== "integr"}>
          <ShadcnCard className="aq-system-card" data-size="sm">
            <ShadcnCardHeader className="aq-system-card-header">
              <div className="aq-shadcn-card-heading">
                <ShadcnCardTitle>Credenciais e configuração</ShadcnCardTitle>
                <ShadcnCardDescription>Valores sensíveis permanecem mascarados. Um item definido não significa que a integração respondeu.</ShadcnCardDescription>
              </div>
            </ShadcnCardHeader>
            <ShadcnCardContent className="aq-system-card-content">
              <dl className="aq-system-credentials">
                {credentials.map(item => (
                  <div className="aq-system-credential" key={item.key}>
                    <div className="aq-system-credential-copy">
                      <dt>{item.label}</dt>
                      <dd><code>{item.key}</code><span>{item.note}</span></dd>
                    </div>
                    <span className="aq-system-status" data-tone={item.tone}>{item.state}</span>
                  </div>
                ))}
              </dl>
              <details className="aq-system-disclosure">
                <summary>Onde configurar</summary>
                <div className="aq-system-disclosure-copy">
                  <p><code>VITE_GAS_URL</code> e <code>VITE_SITE_TOKEN</code> são valores públicos de build definidos em <code>.env.local</code>. Não coloque <code>ADMIN_KEY</code> ou tokens da Meta em variáveis <code>VITE_*</code>.</p>
                  <p>A chave de admin, o token WhatsApp e as demais credenciais do Google Apps Script ficam nas Script Properties, conforme o guia de backend.</p>
                </div>
              </details>
            </ShadcnCardContent>
          </ShadcnCard>

          <ShadcnCard className="aq-system-card" data-size="sm">
            <ShadcnCardHeader className="aq-system-card-header aq-system-card-header-wrap">
              <div className="aq-shadcn-card-heading">
                <ShadcnCardTitle>Persistência de dados</ShadcnCardTitle>
                <ShadcnCardDescription>O painel mantém configurações neste navegador; dados de operação são atendidos pelo backend quando configurado.</ShadcnCardDescription>
              </div>
              <button className="aq-btn aq-system-danger" type="button" onClick={() => setRestoreOpen(true)}>
                <Ico n="warning" size={16}/>Restaurar dados locais
              </button>
            </ShadcnCardHeader>
            <ShadcnCardContent className="aq-system-card-content">
              <div className="aq-system-data-summary">
                <div>
                  <span>Configurações locais</span>
                  <strong>Persistidas neste navegador</strong>
                </div>
                <div>
                  <span>Backend GAS</span>
                  <strong data-tone={backendSummary.tone}>{backendSummary.label}</strong>
                </div>
                <div>
                  <span>Planilha</span>
                  <strong data-tone="warning">Sem teste independente</strong>
                </div>
                <div>
                  <span>WhatsApp e Agenda</span>
                  <strong data-tone="warning">Verificação própria necessária</strong>
                </div>
              </div>
              <details className="aq-system-disclosure">
                <summary>Como os dados são verificados</summary>
                <div className="aq-system-disclosure-copy">
                  <p>O botão de backend em Conexões consulta somente o endpoint <code>ping</code>. Uma resposta válida precisa retornar <code>ok: true</code>; isso não confirma leitura da planilha.</p>
                  <p>Google Agenda tem consulta separada e exige sessão administrativa. WhatsApp fica configurado no Apps Script; nenhuma mensagem é enviada por esta tela.</p>
                  <p>Restaurar remove as chaves locais do sistema Aquino neste navegador e grava a configuração padrão. Não altera planilha, agenda ou serviços externos.</p>
                </div>
              </details>
            </ShadcnCardContent>
          </ShadcnCard>

          <ShadcnCard className="aq-system-card" data-size="sm">
            <ShadcnCardHeader className="aq-system-card-header">
              <div className="aq-shadcn-card-heading">
                <ShadcnCardTitle>WhatsApp Gateway</ShadcnCardTitle>
                <ShadcnCardDescription>Configuração do gateway em Configurações → Barbearia e nas Script Properties.</ShadcnCardDescription>
              </div>
              <span className="aq-system-status" data-tone="warning">Não verificado</span>
            </ShadcnCardHeader>
            <ShadcnCardContent className="aq-system-card-content">
              <p className="aq-system-summary">O painel não consulta o token da Meta nem confirma entrega de mensagens. Em modo de demonstração, ações de envio são simuladas localmente.</p>
              <details className="aq-system-disclosure">
                <summary>Detalhes da integração</summary>
                <div className="aq-system-disclosure-copy">
                  <p><code>WHATSAPP_TOKEN</code>, <code>PHONE_NUMBER_ID</code> e segredos associados ficam nas Script Properties do Apps Script. Eles nunca devem ser colocados no frontend.</p>
                  <p>Use o guia Meta WhatsApp para configuração manual. A tela não envia dados reais nem executa teste de entrega.</p>
                </div>
              </details>
            </ShadcnCardContent>
          </ShadcnCard>

          <ShadcnCard className="aq-system-card" data-size="sm">
            <ShadcnCardContent className="aq-system-card-content aq-system-diagnostics-content">
              <details className="aq-system-project-diagnostics">
                <summary>Diagnósticos do sistema e indicadores</summary>
                <div className="aq-system-diagnostic-grid">
                  <section>
                    <h3>Paleta do painel</h3>
                    <div className="aq-system-swatches">
                      {[{ c:A.blue,n:"Blue" },{ c:A.cyan,n:"Cyan" },{ c:A.green,n:"Green" },{ c:A.amber,n:"Amber" },{ c:A.red,n:"Red" },{ c:A.purple,n:"Purple" },{ c:A.textPri,n:"Texto" },{ c:A.textSec,n:"Apoio" },{ c:A.bg3,n:"Superfície" }].map(({c,n})=>(<span key={n}><i style={{background:c}}/>{n}</span>))}
                    </div>
                  </section>
                  <section>
                    <h3>Paleta do cliente</h3>
                    <div className="aq-system-swatches">
                      {[{ c:C.bg0,n:"bg-0" },{ c:C.bg2,n:"bg-2" },{ c:C.gold,n:"gold" },{ c:C.bronze,n:"bronze" },{ c:C.white,n:"white" },{ c:C.muted,n:"muted" }].map(({c,n})=>(<span key={n}><i style={{background:c}}/>{n}</span>))}
                    </div>
                  </section>
                  <section>
                    <h3>System Rhythm</h3>
                    <dl className="aq-system-rhythm">
                      {[ ["micro","120 ms · foco e hover"], ["base","220 ms · mudança de estado"], ["enter","380 ms · entrada"], ["spring","360 ms · confirmação"] ].map(([name,value])=>(<div key={name}><dt>{name}</dt><dd>{value}</dd></div>))}
                    </dl>
                  </section>
                  <section>
                    <h3>Motor comportamental v2</h3>
                    <dl className="aq-system-rhythm">
                      {[ ["Score inicial","10 pts"], ["Mais de 60 dias sem visita","−4 pts"], ["Mais de 30 dias sem visita","−2 pts"], ["Mais de 2 cancelamentos","−3 pts"], ["Com cancelamentos","−1 pt"], ["Mais de 20 visitas","+2 pts"], ["Mais de 10 visitas","+1 pt"] ].map(([name,value])=>(<div key={name}><dt>{name}</dt><dd>{value}</dd></div>))}
                    </dl>
                  </section>
                  <section>
                    <h3>IPE · pesos de priorização</h3>
                    <div className="aq-system-ipe-list">
                      {[{tipo:"Falta hoje",score:95,fin:65},{tipo:"Vaga premium",score:80,fin:90},{tipo:"VIP para reativação",score:70,fin:80},{tipo:"Fila ativa",score:65,fin:55}].map(item=>{
                        const final=((item.score*.4)+(item.fin*.6)).toFixed(0);
                        return <div key={item.tipo}><strong>{item.tipo}</strong><span>Score {item.score}% · Financeiro {item.fin}% · Final {final}</span><div><i style={{width:`${final}%`}}/></div></div>;
                      })}
                    </div>
                  </section>
                  <section>
                    <h3>Scores atuais</h3>
                    <ul className="aq-system-current-scores">
                      {[...DB.clientes].sort((a,b)=>b.score-a.score).map(client=>(<li key={client.id || client.nome}><span>{client.nome}</span><ScoreDot score={client.score}/></li>))}
                    </ul>
                    <p className="aq-system-diagnostic-note">Lista baseada nos dados locais carregados pelo painel.</p>
                  </section>
                </div>
              </details>
            </ShadcnCardContent>
          </ShadcnCard>
        </div>

      {restoreOpen && (
        <AdminDialog title="Restaurar dados locais?" variant="aq-system-restore-dialog" onClose={() => setRestoreOpen(false)}>
          <div className="aq-dialog-body aq-system-restore-body">
            <p>Esta ação remove os dados AQUINO salvos neste navegador e grava a configuração padrão local. Ela não altera dados da planilha ou de serviços externos.</p>
            <div className="aq-system-restore-actions">
              <button className="aq-btn" type="button" data-initial-focus onClick={() => setRestoreOpen(false)}>Cancelar</button>
              <button className="aq-btn aq-system-danger" type="button" onClick={restoreLocalData}>Restaurar dados locais</button>
            </div>
          </div>
        </AdminDialog>
      )}
    </div>
  );
};

// ─── CONFIG PAGE (v9 · P0 — pré-requisito de produção) ────────────────────
const Field = ({ label, children }) => (
  <div style={{display:"flex",flexDirection:"column",gap:5}}>
    <span style={{color:A.textMuted,fontSize:9,textTransform:"uppercase",letterSpacing:"0.06em"}}>{label}</span>
    {children}
  </div>
);
const TextInput = ({ value, onChange, placeholder, type="text", style:sx={} }) => (
  <input value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder} type={type}
    style={{background:A.bg1,border:`1px solid ${A.border}`,borderRadius:R.md,padding:"8px 11px",
      color:A.textPri,fontSize:12,fontFamily:SHARED.fontAdmin,outline:"none",width:"100%",...sx}}
    onFocus={e=>e.target.style.borderColor=A.blue+"66"}
    onBlur={e=>e.target.style.borderColor=A.border}/>
);

const ConfigPage = () => {
  const toast = useToast();
  const cfg = useStore(configStore);
  const [tab, setTab] = useState("servicos");
  const groups = [
    { label:"Catálogo", items:[{id:"servicos",label:"Serviços & Preços"},{id:"barbeiros",label:"Barbeiros"},{id:"produtos",label:"Produtos"}] },
    { label:"Agenda", items:[{id:"horarios",label:"Horários"},{id:"bloqueios",label:"Bloqueios"},{id:"operacao",label:"Operação"},{id:"agenda",label:"Google Agenda"}] },
    { label:"Comercial", items:[{id:"descontos",label:"Descontos"},{id:"metas",label:"Metas"}] },
    { label:"Negócio", items:[{id:"barbearia",label:"Barbearia"}] },
  ];
  const tabs = groups.flatMap(group => group.items);
  const activeTab = tabs.find(item => item.id === tab) || tabs[0];
  const CONFIG_SERVER_SIGNATURE_KEY = "config_server_signature_v1";
  const serverPayload = config => ({
    barbearia:config.barbearia,
    servicos:config.servicos,
    barbeiros:config.barbeiros || [],
    horarios:config.horarios,
    operacao:config.operacao,
    fidelidade:config.fidelidade,
    descontos:config.descontos,
    metas:config.metas,
    sorteio:config.sorteio,
    projeto:config.projeto,
    produtos:config.produtos,
  });
  const signatureFor = config => JSON.stringify(serverPayload(config || {}));
  const [serverSavedSignature, setServerSavedSignature] = useState(() => lsGet(CONFIG_SERVER_SIGNATURE_KEY, null));
  const [configLoadStatus, setConfigLoadStatus] = useState({ state:"idle", message:"" });
  const [configSaveStatus, setConfigSaveStatus] = useState({ state:"idle", message:"" });
  const configLoadRequest = useRef(0);
  const currentConfigSignature = signatureFor(cfg);
  const configDirty = ENV.hasBackend && serverSavedSignature !== null && currentConfigSignature !== serverSavedSignature;
  const loadConfig = useCallback(async () => {
    if (!ENV.hasBackend) {
      setConfigLoadStatus({ state:"demo", message:"As alterações são salvas neste navegador. Conecte o backend para enviá-las ao portal." });
      return;
    }
    const request = ++configLoadRequest.current;
    const original = configStore.get();
    const originalSignature = signatureFor(original);
    const knownServerSignature = lsGet(CONFIG_SERVER_SIGNATURE_KEY, null);
    setConfigLoadStatus({ state:"loading", message:"Carregando a configuração do servidor. Suas alterações locais continuam salvas." });
    try {
      const response = await api.getConfig();
      const remote = response && response.config;
      if (request !== configLoadRequest.current) return;
      if (!remote || typeof remote !== "object") throw new Error("Resposta de configuração indisponível");
      const current = configStore.get();
      const merged = {
        ...current,
        ...remote,
        fidelidade:{ ...(current.fidelidade || {}), ...(remote.fidelidade || {}) },
        descontos:{ ...(current.descontos || {}), ...(remote.descontos || {}) },
        metas:{ ...(current.metas || {}), ...(remote.metas || {}) },
        sorteio:{ ...(current.sorteio || {}), ...(remote.sorteio || {}) },
        projeto:{ ...(current.projeto || {}), ...(remote.projeto || {}) },
      };
      const currentSignature = signatureFor(current);
      const knownDraft = !!knownServerSignature && originalSignature !== knownServerSignature;
      const safeToHydrate = current === original && !knownDraft;
      const remoteSignature = signatureFor(remote);
      if (safeToHydrate) configStore.set(merged);
      const baselineSignature = safeToHydrate ? signatureFor(merged) : knownServerSignature || remoteSignature;
      setServerSavedSignature(baselineSignature);
      if (!knownServerSignature) lsSet(CONFIG_SERVER_SIGNATURE_KEY, baselineSignature);
      setConfigLoadStatus({
        state:"success",
        message:safeToHydrate
          ? "Configuração carregada do servidor."
          : currentSignature !== (knownServerSignature || remoteSignature)
            ? "Seu rascunho local foi preservado. Salve para enviá-lo ao servidor."
            : "A consulta terminou após uma edição; a configuração local foi preservada.",
      });
    } catch (error) {
      if (request === configLoadRequest.current) {
        setConfigLoadStatus({ state:"error", message:"Não foi possível carregar a configuração do servidor. A versão local foi preservada; tente novamente." });
      }
    }
  }, []);
  useEffect(() => {
    loadConfig();
    return () => { configLoadRequest.current += 1; };
  }, [loadConfig]);
  // P1-1: ao abrir o painel, puxa a config rica do backend (serviços/barbeiros/barbearia/horários)
  // para o dono editar a FONTE REAL que o portal lê — não mais só o estado do navegador.
  // v8: bloqueios de horário (folga/feriado)
  const [bloqueios, setBloqueios] = useState([]);
  const [bloqueiosStatus, setBloqueiosStatus] = useState({ state:"idle", message:"" });
  const [bloqueioAcaoStatus, setBloqueioAcaoStatus] = useState({ state:"idle", message:"", type:"" });
  const [bloqueioBusy, setBloqueioBusy] = useState(false);
  const bloqueiosRequest = useRef(0);
  const [blForm, setBlForm] = useState({ dataIni:"", dataFim:"", horaIni:"", horaFim:"", tipo:"folga", motivo:"" });
  const carregarBloqueios = useCallback(async () => {
    if (!ENV.hasBackend) {
      setBloqueiosStatus({ state:"demo", message:"A lista de bloqueios exige o backend conectado." });
      return;
    }
    const request = ++bloqueiosRequest.current;
    setBloqueiosStatus({ state:"loading", message:"Carregando bloqueios…" });
    try {
      const response = await api.bloqueioListar(adminKeyStore.get());
      if (request !== bloqueiosRequest.current) return;
      if (response && Array.isArray(response.bloqueios)) {
        setBloqueios(response.bloqueios);
        setBloqueiosStatus({ state:"success", message:"Bloqueios carregados do servidor." });
      } else {
        setBloqueiosStatus({ state:"error", message:"Não foi possível carregar os bloqueios. Confira o acesso e tente novamente." });
      }
    } catch (error) {
      if (request === bloqueiosRequest.current) setBloqueiosStatus({ state:"error", message:"Falha de rede ao carregar os bloqueios. Tente novamente." });
    }
  }, []);
  useEffect(()=>{ if(tab==="bloqueios") carregarBloqueios(); }, [tab, carregarBloqueios]);
  const criarBloqueio = async () => {
    if(!ENV.hasBackend){ setBloqueioAcaoStatus({ state:"error", type:"create", message:"Conecte o backend para salvar bloqueios." }); return; }
    if(!blForm.dataIni){ setBloqueioAcaoStatus({ state:"error", type:"create", message:"Informe a data inicial." }); return; }
    setBloqueioBusy(true);
    setBloqueioAcaoStatus({ state:"pending", type:"create", message:"Salvando bloqueio no servidor…" });
    try {
      const r = await api.bloqueioCriar(adminKeyStore.get(), blForm);
      if(r&&r.success){
        setBloqueioAcaoStatus({ state:"success", type:"create", message:"Bloqueio salvo no servidor." });
        setBlForm({ dataIni:"", dataFim:"", horaIni:"", horaFim:"", tipo:"folga", motivo:"" });
        await carregarBloqueios();
      } else {
        setBloqueioAcaoStatus({ state:"error", type:"create", message:"O servidor recusou o bloqueio. " + ((r&&(r.error||r.erro))||"Confira os dados e tente novamente.") });
      }
    } catch (error) {
      setBloqueioAcaoStatus({ state:"error", type:"create", message:"Falha de rede ao salvar. O formulário foi mantido; tente novamente." });
    } finally { setBloqueioBusy(false); }
  };
  const removerBloqueio = async (id, confirmado = false) => {
    if(!confirmado && typeof window!=="undefined" && !window.confirm("Remover este bloqueio do servidor?")) return;
    setBloqueioBusy(true);
    setBloqueioAcaoStatus({ state:"pending", type:"remove", id, message:"Removendo bloqueio do servidor…" });
    try {
      const r = await api.bloqueioRemover(adminKeyStore.get(), id);
      if(r&&r.success){
        setBloqueioAcaoStatus({ state:"success", type:"remove", message:"Bloqueio removido do servidor." });
        await carregarBloqueios();
      } else {
        setBloqueioAcaoStatus({ state:"error", type:"remove", id, message:"O servidor não removeu o bloqueio. " + ((r&&(r.error||r.erro))||"Tente novamente.") });
      }
    } catch (error) {
      setBloqueioAcaoStatus({ state:"error", type:"remove", id, message:"Falha de rede ao remover o bloqueio. Tente novamente." });
    } finally { setBloqueioBusy(false); }
  };

  // v10: integração com o Google Agenda (onde os agendamentos são salvos)
  const [cal, setCal] = useState({ calendarId:"", status:"", nome:"" });
  const [calBusy, setCalBusy] = useState(false);
  const [calLoadStatus, setCalLoadStatus] = useState({ state:"idle", message:"" });
  const [calSaveStatus, setCalSaveStatus] = useState({ state:"idle", message:"" });
  const [calSavedId, setCalSavedId] = useState(null);
  const calRequest = useRef(0);
  const calEditVersion = useRef(0);
  const carregarCalendario = useCallback(async () => {
    if (!ENV.hasBackend) {
      setCalLoadStatus({ state:"demo", message:"A integração Google Agenda exige o backend conectado." });
      return;
    }
    const request = ++calRequest.current;
    const editVersion = calEditVersion.current;
    setCalLoadStatus({ state:"loading", message:"Consultando Google Agenda…" });
    try {
      const response = await api.calendarioGet(adminKeyStore.get());
      if (request !== calRequest.current) return;
      if (response && response.success) {
        const saved = { calendarId:response.calendarId || "", status:response.status || "", nome:response.nome || "" };
        if (calEditVersion.current === editVersion) {
          setCal(saved);
          setCalSavedId(saved.calendarId);
        }
        setCalLoadStatus({ state:"success", message:calEditVersion.current === editVersion
          ? "Configuração da agenda carregada."
          : "A consulta terminou após uma edição; o campo local foi preservado." });
      } else {
        setCalLoadStatus({ state:"error", message:"Não foi possível consultar a agenda. Confira o acesso e tente novamente." });
      }
    } catch (error) {
      if (request === calRequest.current) setCalLoadStatus({ state:"error", message:"Falha de rede ao consultar a agenda. Tente novamente." });
    }
  }, []);
  useEffect(()=>{ if(tab==="agenda") carregarCalendario(); }, [tab, carregarCalendario]);
  const salvarCalendario = async () => {
    if(!ENV.hasBackend){ toast("Conecte o backend p/ vincular a agenda", A.amber, "warning"); return; }
    setCalBusy(true);
    setCalSaveStatus({ state:"pending", message:"Salvando vínculo no servidor…" });
    const submittedId = (cal.calendarId||"").trim();
    const editVersion = calEditVersion.current;
    try {
      const r = await api.calendarioSalvar(adminKeyStore.get(), submittedId);
      if(r&&r.success){
        const saved = { calendarId:r.calendarId||"", status:r.status||"", nome:r.nome||"" };
        setCalSavedId(saved.calendarId);
        if(calEditVersion.current === editVersion) setCal(saved);
        setCalSaveStatus({ state:"success", message:saved.calendarId ? "Google Agenda vinculada no servidor." : "Vínculo removido; novos agendamentos serão salvos somente na planilha." });
        toast(r.calendarId ? "Agenda vinculada" + (r.nome ? " (" + r.nome + ")" : "") : "Agenda desvinculada — salvando só na planilha", A.green, "check");
      } else {
        setCalSaveStatus({ state:"error", message:"O servidor recusou o vínculo. " + ((r&&(r.msg||r.error))||"Confira o ID e tente novamente.") });
        toast((r&&(r.msg||r.error))||"Não foi possível salvar", A.amber, "warning");
      }
    } catch(e){
      setCalSaveStatus({ state:"error", message:"Falha de rede ao salvar. O ID digitado foi mantido; tente novamente." });
      toast("Falha de rede ao salvar", A.red, "warning");
    }
    setCalBusy(false);
  };

  // O formato de configuração e o desafio de acesso do GAS permanecem os existentes.
  const salvarConfigGAS = async () => {
    const gasConfig = serverPayload(cfg);
    if(!ENV.hasBackend){
      setConfigSaveStatus({ state:"demo", message:"As alterações já estão salvas neste navegador. O backend não está conectado." });
      return { success:false, demo:true };
    }
    const key = typeof window !== "undefined" && typeof window.prompt === "function"
      ? window.prompt("Chave de admin (ADMIN_KEY do GAS) para salvar no backend:")
      : "";
    if(!key) {
      setConfigSaveStatus({ state:"cancelled", message:"Envio cancelado. Suas alterações continuam salvas neste navegador." });
      toast("Salvamento no backend cancelado", A.textSec, "warning");
      return { success:false, cancelled:true };
    }
    setConfigSaveStatus({ state:"pending", message:"Enviando a configuração ao servidor…" });
    try {
      const r = await api.salvarConfig(key, gasConfig);
      if(r&&r.success){
        const savedSignature = JSON.stringify(gasConfig);
        setServerSavedSignature(savedSignature);
        lsSet(CONFIG_SERVER_SIGNATURE_KEY, savedSignature);
        setConfigSaveStatus({ state:"success", message:"Configuração enviada ao GAS e disponível ao portal do cliente." });
        toast("Configuração salva no GAS ✓ (já vale no portal do cliente)", A.green, "check");
        if(tab==="metas") carregarMetas();
        return r;
      }
      const reason = r&&(r.error||r.erro);
      setConfigSaveStatus({ state:"error", message:"O servidor recusou o salvamento." + (reason ? " (" + reason + "). Confira a chave de admin e tente novamente." : " Confira a chave de admin e tente novamente.") });
      toast(reason||"GAS recusou a chave admin", A.amber, "warning");
      return r || { success:false };
    } catch(e){
      setConfigSaveStatus({ state:"error", message:"Falha de rede ao salvar. Suas alterações locais foram mantidas; tente novamente." });
      toast("Falha de rede ao salvar no GAS", A.red, "warning");
      return { success:false, networkError:true };
    }
  };

  // v13: metas de vendas da equipe — carrega o ranking real (faturamento × meta) do backend.
  const [metasData, setMetasData] = useState(null);
  const [metasStatus, setMetasStatus] = useState({ state:"idle", message:"" });
  const metasRequest = useRef(0);
  const carregarMetas = useCallback(async () => {
    if(!ENV.hasBackend){
      setMetasStatus({ state:"demo", message:"O ranking é carregado do servidor quando o backend está conectado." });
      return;
    }
    const request = ++metasRequest.current;
    setMetasStatus({ state:"loading", message:"Atualizando o ranking do servidor…" });
    try {
      const response = await api.metasPainel(adminKeyStore.get());
      if(request !== metasRequest.current) return;
      if(response&&response.success){
        setMetasData(response);
        setMetasStatus({ state:"success", message:"Ranking atualizado." });
      } else setMetasStatus({ state:"error", message:"Não foi possível carregar o ranking. Confira o acesso e tente novamente." });
    } catch(e){
      if(request === metasRequest.current) setMetasStatus({ state:"error", message:"Falha de rede ao atualizar o ranking. Tente novamente." });
    }
  }, []);
  useEffect(()=>{ if(tab==="metas") carregarMetas(); }, [tab, carregarMetas]);

  // ── Serviços ──
  const services = Array.isArray(cfg.servicos) ? cfg.servicos : [];
  const [serviceDialogOpen, setServiceDialogOpen] = useState(false);
  const [serviceForm, setServiceForm] = useState({ id:null, nome:"", preco:"", duracao:"", ativo:true });
  const [serviceFormError, setServiceFormError] = useState("");
  const [serviceToDelete, setServiceToDelete] = useState(null);
  const openServiceDialog = service => {
    setServiceForm(service
      ? { id:service.id, nome:service.nome || "", preco:String(service.preco ?? ""), duracao:String(service.duracao ?? ""), ativo:service.ativo !== false }
      : { id:null, nome:"", preco:"", duracao:"", ativo:true });
    setServiceFormError("");
    setServiceDialogOpen(true);
  };
  const saveService = event => {
    event.preventDefault();
    if(!serviceForm.nome.trim()){ setServiceFormError("Informe o nome do serviço."); return; }
    configStore.set(current => {
      const list = Array.isArray(current.servicos) ? current.servicos : [];
      if(serviceForm.id !== null) {
        return { ...current, servicos:list.map(service => service.id === serviceForm.id
          ? { ...service, nome:serviceForm.nome.trim(), preco:Number(serviceForm.preco)||0, duracao:Number(serviceForm.duracao)||0, ativo:serviceForm.ativo }
          : service) };
      }
      const id = Math.max(0, ...list.map(service => Number(service.id)||0)) + 1;
      return { ...current, servicos:[...list, {
        id, nome:serviceForm.nome.trim(), preco:Number(serviceForm.preco)||0, duracao:Number(serviceForm.duracao)||30, ativo:serviceForm.ativo,
      }] };
    });
    setServiceDialogOpen(false);
    toast(serviceForm.id === null ? "Serviço adicionado localmente" : "Serviço atualizado localmente", A.green, "check");
  };
  const excluirServico = () => {
    if(!serviceToDelete) return;
    configStore.set(current => ({ ...current, servicos:(current.servicos||[]).filter(service => service.id !== serviceToDelete.id) }));
    setServiceToDelete(null);
    toast("Serviço removido localmente", A.textSec, "check");
  };

  // ── Barbeiros ──
  const [novoBarbeiro, setNovoBarbeiro] = useState("");
  const [editId, setEditId] = useState(null);
  const [editNome, setEditNome] = useState("");
  const barbeiros = cfg.barbeiros || [];
  const addBarbeiro = () => {
    if(!novoBarbeiro.trim()){ toast("Informe o nome do barbeiro", A.amber, "warning"); return; }
    const id = Math.max(0,...barbeiros.map(b=>b.id))+1;
    configStore.set(c=>({...c, barbeiros:[...(c.barbeiros||[]),{ id, nome:novoBarbeiro.trim(), ativo:true }]}));
    setNovoBarbeiro("");
    toast(`Barbeiro "${novoBarbeiro.trim()}" adicionado`, A.green, "check");
  };
  const updBarbeiro = (id,patch)=>configStore.set(c=>({...c,barbeiros:(c.barbeiros||[]).map(b=>b.id===id?{...b,...patch}:b)}));
  const salvarEdicao = (id)=>{
    if(!editNome.trim()){ toast("O nome não pode ficar vazio", A.amber, "warning"); return; }
    updBarbeiro(id,{nome:editNome.trim()}); setEditId(null); setEditNome("");
    toast("Nome atualizado", A.green, "check");
  };
  const delBarbeiro = (id)=>{
    const b = barbeiros.find(x=>x.id===id);
    configStore.set(c=>({...c,barbeiros:(c.barbeiros||[]).filter(x=>x.id!==id)}));
    toast(`Barbeiro "${b?.nome||""}" removido`, A.textSec, "check");
  };

  return (
    <div className="aq-config-page">
      <header className="aq-config-header">
        <div>
          <h1>Configurações</h1>
          <p>{services.filter(service => service.ativo !== false).length} serviços ativos</p>
        </div>
        {ENV.hasBackend && <Btn onClick={salvarConfigGAS} disabled={configSaveStatus.state === "pending"}>
          <Ico n="check" size={12} color="#fff"/>{configSaveStatus.state === "pending" ? "Enviando…" : "Salvar no servidor"}
        </Btn>}
      </header>

      <div className="aq-config-persistence" data-state={
        !ENV.hasBackend ? "local"
          : configSaveStatus.state === "pending" || configLoadStatus.state === "loading" ? "pending"
            : configSaveStatus.state === "error" || configLoadStatus.state === "error" ? "error"
              : configDirty ? "dirty" : serverSavedSignature !== null || configSaveStatus.state === "success" ? "success" : "local"
      } role={configSaveStatus.state === "error" || configLoadStatus.state === "error" ? "alert" : "status"}>
        <span className="aq-config-persistence-copy">
          {!ENV.hasBackend
            ? "Modo local: alterações salvas neste navegador."
            : configSaveStatus.state === "pending" ? configSaveStatus.message
              : configSaveStatus.state === "error" ? configSaveStatus.message + " A versão local foi mantida."
                : configDirty ? "Há alterações locais ainda não enviadas ao servidor."
                  : configSaveStatus.state === "success" ? configSaveStatus.message
                    : configLoadStatus.state === "loading" || configLoadStatus.state === "error" ? configLoadStatus.message
                      : serverSavedSignature !== null ? (configLoadStatus.message || "Configuração carregada do servidor.")
                        : "O servidor ainda não confirmou esta configuração. Os dados locais foram preservados."}
        </span>
        <div className="aq-config-inline-actions">
          {ENV.hasBackend && configLoadStatus.state === "error" && <Btn variant="secondary" size="sm" onClick={loadConfig}>Tentar carregar novamente</Btn>}
          {ENV.hasBackend && configSaveStatus.state === "error" && <Btn variant="secondary" size="sm" onClick={salvarConfigGAS}>Tentar salvar novamente</Btn>}
        </div>
      </div>

      <div className="aq-config-layout">
        <label className="aq-config-mobile-picker">
          <span>Seção de configurações</span>
          <select className="aq-config-select" aria-label="Seção de configurações" value={tab} onChange={event => setTab(event.target.value)}>
            {groups.map(group => <optgroup label={group.label} key={group.label}>
              {group.items.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
            </optgroup>)}
          </select>
        </label>
        <nav className="aq-config-nav" aria-label="Seções de configurações">
          {groups.map(group => <section className="aq-config-nav-group" key={group.label}>
            <h2>{group.label}</h2>
            <ul>{group.items.map(item => <li key={item.id}>
              <button type="button" className="aq-config-nav-item" aria-current={tab === item.id ? "page" : undefined}
                onClick={() => setTab(item.id)}>{item.label}</button>
            </li>)}</ul>
          </section>)}
        </nav>
        <section className="aq-config-content-pane" aria-labelledby="aq-config-active-title">
          <h2 id="aq-config-active-title" className="aq-config-visually-hidden" aria-live="polite">{activeTab.label}</h2>

      {/* SERVIÇOS */}
      {tab==="servicos"&&(
        <div className="aq-config-panel">
          <ShadcnCard className="aq-config-card">
            <ShadcnCardHeader>
              <div className="aq-config-card-heading">
                <ShadcnCardTitle>Catálogo de serviços</ShadcnCardTitle>
                <ShadcnCardDescription>Edite nome, preço, duração e status no mesmo formulário.</ShadcnCardDescription>
              </div>
              <ShadcnCardAction>
                <Btn onClick={() => openServiceDialog(null)}><Ico n="plus" size={12} color="#fff"/>Novo serviço</Btn>
              </ShadcnCardAction>
            </ShadcnCardHeader>
          </ShadcnCard>
          <ShadcnCard className="aq-config-card">
            <ShadcnCardHeader>
              <div className="aq-config-card-heading">
                <ShadcnCardTitle>Serviços cadastrados</ShadcnCardTitle>
                <ShadcnCardDescription>{services.length} serviço(s) · {services.filter(service => service.ativo !== false).length} ativo(s)</ShadcnCardDescription>
              </div>
              <ShadcnCardAction>
                <Btn variant="secondary" size="sm" onClick={() => {
                  exportCSV("aquino_servicos.csv", ["Nome","Preço (R$)","Duração (min)","Ativo"],
                    services.map(service => [service.nome, service.preco, service.duracao, service.ativo !== false ? "Sim" : "Não"]));
                  toast("Serviços exportados (CSV)", A.green, "check");
                }}>Exportar CSV</Btn>
              </ShadcnCardAction>
            </ShadcnCardHeader>
            <ShadcnCardContent className="aq-config-card-content aq-config-service-list">
              {services.length === 0 && <p className="aq-config-empty">Nenhum serviço cadastrado. Crie um serviço para exibi-lo no portal.</p>}
              {services.map(service => (
                <article className="aq-config-service-row" key={service.id}>
                  <div className="aq-config-service-name"><span>Serviço</span><strong>{service.nome || "Sem nome"}</strong></div>
                  <div className="aq-config-service-value"><span>Preço</span><strong>{Number(service.preco || 0).toLocaleString("pt-BR", { style:"currency", currency:"BRL" })}</strong></div>
                  <div className="aq-config-service-value"><span>Duração</span><strong>{Number(service.duracao) || 0} min</strong></div>
                  <div className="aq-config-service-value"><span>Status</span><strong className="aq-config-status" data-active={service.ativo !== false ? "true" : "false"}>{service.ativo !== false ? "Ativo" : "Inativo"}</strong></div>
                  <div className="aq-config-row-actions">
                    <Btn variant="secondary" size="sm" onClick={() => openServiceDialog(service)}>Editar</Btn>
                    <Btn variant="danger" size="sm" onClick={() => setServiceToDelete({ id:service.id, nome:service.nome || "este serviço" })}>Excluir</Btn>
                  </div>
                </article>
              ))}
            </ShadcnCardContent>
          </ShadcnCard>
        </div>
      )}

      {/* BARBEIROS */}
      {tab==="barbeiros"&&(
        <div className="aq-config-panel" style={{animation:`fadeUp ${M.base}`}}>
          <Card>
            <SectionHead title="Adicionar barbeiro" sub="Cadastre os profissionais que atendem. O cliente escolhe o barbeiro ao agendar online."/>
            <div className="aq-config-form-row">
              <div style={{flex:1}}><Field label="Nome do barbeiro"><TextInput value={novoBarbeiro} onChange={setNovoBarbeiro} placeholder="Ex.: João Silva"/></Field></div>
              <Btn onClick={addBarbeiro}><Ico n="plus" size={12} color="#fff"/>Adicionar</Btn>
            </div>
          </Card>
          <Card pad={false}>
            <div style={{padding:`${S.sm}px ${S.xl}px`,borderBottom:`1px solid ${A.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div style={{color:A.textPri,fontWeight:700,fontSize:13}}>Barbeiros cadastrados <span style={{color:A.textMuted,fontWeight:400}}>· {barbeiros.length}</span></div>
            </div>
            <div style={{padding:`${S.xs}px ${S.md}px`}}>
              {barbeiros.length===0&&(
                <div style={{padding:`${S.xl}px`,textAlign:"center",color:A.textMuted,fontSize:12}}>
                  Nenhum barbeiro cadastrado ainda. Adicione o primeiro acima.
                </div>
              )}
              {barbeiros.map((b)=>(
                <div className="aq-config-barber-row" key={b.id}>
                  <Avatar nome={b.nome} size={36}/>
                  <div style={{flex:1,minWidth:0}}>
                    {editId===b.id?(
                      <div className="aq-config-edit-row">
                        <div style={{flex:1,maxWidth:280}}>
                          <TextInput value={editNome} onChange={setEditNome} placeholder="Nome do barbeiro"/>
                        </div>
                        <Btn size="sm" onClick={()=>salvarEdicao(b.id)}>Salvar</Btn>
                        <Btn size="sm" variant="secondary" onClick={()=>{setEditId(null);setEditNome("");}}>Cancelar</Btn>
                      </div>
                    ):(
                      <>
                        <div style={{color:A.textPri,fontWeight:600,fontSize:13}}>{b.nome}</div>
                        <div style={{color:A.textMuted,fontSize:11,marginTop:2}}>{b.ativo!==false?"Disponível para agendamento":"Inativo (não aparece no portal)"}</div>
                      </>
                    )}
                  </div>
                  {editId!==b.id&&(
                    <div className="aq-config-barber-tools">
                      <label className="aq-config-commission">
                        <span>Comissão (%)</span>
                        <input type="number" aria-label={"Comissão de " + b.nome + " (%)"} value={b.comissao ?? ""}
                          onChange={e=>updBarbeiro(b.id,{comissao:e.target.value===""?undefined:(Number(e.target.value)||0)})} placeholder="%"/>
                      </label>
                      <label className="aq-config-barber-active">
                        <input type="checkbox" checked={b.ativo!==false} aria-label={"Disponível para agendamento: " + b.nome}
                          onChange={e=>updBarbeiro(b.id,{ativo:e.target.checked})}/>
                        <span>{b.ativo!==false?"Ativo":"Inativo"}</span>
                      </label>
                      <div className="aq-config-row-actions">
                        <Btn size="sm" variant="secondary" onClick={()=>{setEditId(b.id);setEditNome(b.nome);}}>Editar</Btn>
                        <Btn size="sm" variant="danger" onClick={()=>delBarbeiro(b.id)}>Excluir</Btn>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* BLOQUEIOS (v8) */}
      {tab==="bloqueios"&&(
        <Card style={{animation:`fadeUp ${M.base}`}}>
          <SectionHead title="Bloqueios de horário" sub="Folgas, feriados e reuniões — o cliente não consegue agendar nesses períodos"/>
          {!ENV.hasBackend && <div className="aq-config-feedback" data-state="info">A lista e as alterações de bloqueios exigem o backend conectado.</div>}
          <div className="aq-config-block-form">
            <Field label="De (data)"><TextInput type="date" value={blForm.dataIni} onChange={v=>setBlForm(f=>({...f,dataIni:v}))}/></Field>
            <Field label="Até (data)"><TextInput type="date" value={blForm.dataFim} onChange={v=>setBlForm(f=>({...f,dataFim:v}))}/></Field>
            <Field label="Hora início (opcional)"><TextInput type="time" value={blForm.horaIni} onChange={v=>setBlForm(f=>({...f,horaIni:v}))}/></Field>
            <Field label="Hora fim (opcional)"><TextInput type="time" value={blForm.horaFim} onChange={v=>setBlForm(f=>({...f,horaFim:v}))}/></Field>
            <Field label="Tipo">
              <select className="aq-config-input" value={blForm.tipo} onChange={e=>setBlForm(f=>({...f,tipo:e.target.value}))}>
                <option value="folga">Folga</option><option value="feriado">Feriado</option><option value="reuniao">Reunião</option><option value="reservado">Reservado</option>
              </select>
            </Field>
            <div className="aq-config-block-reason"><Field label="Motivo (opcional)"><TextInput value={blForm.motivo} onChange={v=>setBlForm(f=>({...f,motivo:v}))} placeholder="Ex.: Feriado municipal"/></Field></div>
            <div className="aq-config-form-action"><Btn onClick={criarBloqueio} disabled={!ENV.hasBackend || bloqueioBusy}>{bloqueioBusy && bloqueioAcaoStatus.type==="create" ? "Salvando…" : "Bloquear"}</Btn></div>
          </div>
          {bloqueioAcaoStatus.message && <div className="aq-config-feedback" data-state={bloqueioAcaoStatus.state} role={bloqueioAcaoStatus.state==="error"?"alert":"status"}>
            <span>{bloqueioAcaoStatus.message}</span>
            {bloqueioAcaoStatus.state==="error" && <Btn variant="secondary" size="sm" onClick={()=>bloqueioAcaoStatus.type==="remove"?removerBloqueio(bloqueioAcaoStatus.id,true):criarBloqueio()}>Tentar novamente</Btn>}
          </div>}
          <div className="aq-config-block-list">
            <div className="aq-config-list-heading">
              <h3>Bloqueios cadastrados</h3>
              {ENV.hasBackend && <Btn variant="secondary" size="sm" onClick={carregarBloqueios} disabled={bloqueiosStatus.state==="loading"}>Atualizar lista</Btn>}
            </div>
            {bloqueiosStatus.state==="loading" && <div className="aq-config-feedback" role="status">{bloqueiosStatus.message}</div>}
            {bloqueiosStatus.state==="error" && <div className="aq-config-feedback" data-state="error" role="alert">
              <span>{bloqueiosStatus.message}</span><Btn variant="secondary" size="sm" onClick={carregarBloqueios}>Tentar carregar novamente</Btn>
            </div>}
            {bloqueiosStatus.state==="demo" && <div className="aq-config-empty">{bloqueiosStatus.message}</div>}
            {bloqueiosStatus.state==="success" && bloqueios.length===0 && <div className="aq-config-empty">Nenhum bloqueio cadastrado. Sem hora, o bloqueio vale para o dia inteiro.</div>}
            {bloqueiosStatus.state==="success" && bloqueios.map((bk,i)=>(
              <div className="aq-config-block-row" key={bk.id}>
                <Badge color={A.amber} dot>{bk.tipo}</Badge>
                <div className="aq-config-block-copy">
                  <div style={{color:A.textPri,fontSize:12,fontWeight:600}}>{String(bk.dataIni).split("-").reverse().join("/")}{bk.dataFim&&bk.dataFim!==bk.dataIni?` → ${String(bk.dataFim).split("-").reverse().join("/")}`:""}{bk.horaIni&&bk.horaFim?` · ${bk.horaIni}–${bk.horaFim}`:" · dia inteiro"}</div>
                  {bk.motivo&&<div style={{color:A.textMuted,fontSize:10}}>{bk.motivo}</div>}
                </div>
                <Btn variant="danger" size="sm" onClick={()=>removerBloqueio(bk.id)} disabled={bloqueioBusy}>{bloqueioBusy&&bloqueioAcaoStatus.id===bk.id?"Removendo…":"Remover"}</Btn>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* HORÁRIOS */}
      {tab==="horarios"&&(
        <Card style={{animation:`fadeUp ${M.base}`}}>
          <SectionHead title="Horários de funcionamento" sub="Defina quando a barbearia atende em cada dia"/>
          <div className="aq-config-hours-list">
            {cfg.horarios.map((h,i)=>(
              <div className="aq-config-hours-row" key={h.dia} data-closed={h.fechado?"true":"false"}>
                <div className="aq-config-day">{h.dia}</div>
                <Btn variant={h.fechado?"danger":"secondary"} size="sm"
                  onClick={()=>configStore.set(c=>({...c,horarios:c.horarios.map(x=>x.dia===h.dia?{...x,fechado:!x.fechado}:x)}))}>
                  {h.fechado?"Fechado":"Aberto"}
                </Btn>
                {!h.fechado&&(
                  <div className="aq-config-time-range">
                    <label className="aq-config-time-field"><span>Abre</span>
                    <input type="time" value={h.abre==="—"?"09:00":h.abre}
                      onChange={e=>configStore.set(c=>({...c,horarios:c.horarios.map(x=>x.dia===h.dia?{...x,abre:e.target.value}:x)}))}
                      className="aq-config-time-input" aria-label={h.dia + " abre"}/>
                    </label>
                    <span className="aq-config-time-separator">até</span>
                    <label className="aq-config-time-field"><span>Fecha</span>
                    <input type="time" value={h.fecha==="—"?"19:00":h.fecha}
                      onChange={e=>configStore.set(c=>({...c,horarios:c.horarios.map(x=>x.dia===h.dia?{...x,fecha:e.target.value}:x)}))}
                      className="aq-config-time-input" aria-label={h.dia + " fecha"}/>
                    </label>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* OPERAÇÃO */}
      {tab==="operacao"&&(
        <Card style={{animation:`fadeUp ${M.base}`}}>
          <SectionHead title="Regras de operação" sub="Como a agenda e os sinais se comportam"/>
          <div className="aq-config-operation-grid">
            <Field label="Intervalo mínimo entre horários (min)">
              <TextInput type="number" value={cfg.operacao.slotMin} onChange={v=>configStore.set(c=>({...c,operacao:{...c.operacao,slotMin:Number(v)||0}}))}/>
            </Field>
            <Field label="Antecedência mínima p/ agendar (min)">
              <TextInput type="number" value={cfg.operacao.antecedencia} onChange={v=>configStore.set(c=>({...c,operacao:{...c.operacao,antecedencia:Number(v)||0}}))}/>
            </Field>
            <Field label="Sinal antecipado (%)">
              <TextInput type="number" value={cfg.operacao.sinalPct} onChange={v=>configStore.set(c=>({...c,operacao:{...c.operacao,sinalPct:Number(v)||0}}))}/>
            </Field>
            <Field label="Janela de cancelamento sem multa (h)">
              <TextInput type="number" value={cfg.operacao.cancelamentoH} onChange={v=>configStore.set(c=>({...c,operacao:{...c.operacao,cancelamentoH:Number(v)||0}}))}/>
            </Field>
            <Field label="Intervalo ideal de retorno (dias) · recorrência">
              <TextInput type="number" value={cfg.operacao.intervaloRetornoDias ?? 15} onChange={v=>configStore.set(c=>({...c,operacao:{...c.operacao,intervaloRetornoDias:Number(v)||0}}))}/>
            </Field>
            <Field label="Antecedência máxima p/ agendar (dias)">
              <TextInput type="number" value={cfg.operacao.antecedenciaMaxDias ?? 365} onChange={v=>configStore.set(c=>({...c,operacao:{...c.operacao,antecedenciaMaxDias:Number(v)||0}}))}/>
            </Field>
            <Field label="Comissão do profissional (%)">
              <TextInput type="number" value={cfg.operacao.comissaoPct ?? 50} onChange={v=>configStore.set(c=>({...c,operacao:{...c.operacao,comissaoPct:Number(v)||0}}))}/>
            </Field>
          </div>
          <div style={{marginTop:S.md,background:`${A.cyan}0A`,border:`1px solid ${A.cyan}20`,borderRadius:R.md,padding:"10px 12px",color:A.textSec,fontSize:10.5}}>
            Com sinal de <b style={{color:A.cyan}}>{cfg.operacao.sinalPct}%</b>, um Combo VIP de R$ 90 exige
            <b style={{color:A.cyan}}> R$ {(90*cfg.operacao.sinalPct/100).toFixed(2)}</b> antecipado para confirmar.
          </div>
        </Card>
      )}

      {/* METAS — metas de vendas da equipe + ranking + link público por barbeiro */}
      {tab==="metas"&&(()=>{
        const m = cfg.metas || {};
        const niveis = Array.isArray(m.niveis)?m.niveis:[];
        const setM = (patch)=>configStore.set(c=>({...c,metas:{...(c.metas||{}),...patch}}));
        const setNivel = (i,patch)=>setM({ niveis: niveis.map((n,j)=>j===i?{...n,...patch}:n) });
        const setPremio = (nome,val)=>setM({ premios:{...(m.premios||{}),[nome]:val} });
        const ativos = (cfg.barbeiros||[]).filter(b=>b&&b.ativo!==false);
        const setBarbMeta = (id,val)=>configStore.set(c=>({...c,barbeiros:(c.barbeiros||[]).map(b=>b.id===id?{...b,metaMes:Number(val)||0}:b)}));
        const rankDe = (id)=>((metasData&&metasData.barbeiros)||[]).find(x=>x.id===id)||null;
        const origin = (typeof window!=="undefined")?window.location.origin:"";
        const corNivel = (nv)=> nv==="Ouro"?A.amber : nv==="Prata"?A.cyan : nv==="Bronze"?A.blue : A.textMuted;
        return (
        <Card style={{animation:`fadeUp ${M.base}`}}>
          <SectionHead title="Metas de vendas da equipe" sub="Estimula venda: meta mensal, níveis e ranking. Cada barbeiro ganha um link próprio."/>
          <label className="aq-config-checkbox">
            <input type="checkbox" checked={m.ativo!==false} onChange={e=>setM({ativo:e.target.checked})} style={{width:18,height:18,accentColor:A.cyan}}/>
            <span><strong>Programa de metas ativo</strong></span>
          </label>
          <div className="aq-config-goal-grid">
            <Field label="Meta da loja no mês (R$)"><TextInput type="number" value={m.metaLojaMes??0} onChange={v=>setM({metaLojaMes:Number(v)||0})}/></Field>
            <Field label="Meta padrão por barbeiro (R$)"><TextInput type="number" value={m.metaBarbeiroMes??0} onChange={v=>setM({metaBarbeiroMes:Number(v)||0})}/></Field>
          </div>
          <div style={{marginTop:S.lg}}>
            <div style={{fontSize:11,letterSpacing:"0.06em",textTransform:"uppercase",color:A.textMuted,marginBottom:8}}>Níveis (% da meta) e prêmios</div>
            {niveis.map((n,i)=>(
              <div key={i} className="aq-config-goal-level">
                <div style={{width:90}}><Field label="Nível"><TextInput value={n.nome} onChange={v=>setNivel(i,{nome:v})}/></Field></div>
                <div style={{width:100}}><Field label="% da meta"><TextInput type="number" value={n.pct} onChange={v=>setNivel(i,{pct:Number(v)||0})}/></Field></div>
                <div style={{flex:1}}><Field label="Prêmio (opcional)"><TextInput value={(m.premios||{})[n.nome]||""} onChange={v=>setPremio(n.nome,v)} placeholder="ex.: folga, bônus…"/></Field></div>
              </div>
            ))}
          </div>
          <div style={{marginTop:S.lg}}>
            <div style={{fontSize:11,letterSpacing:"0.06em",textTransform:"uppercase",color:A.textMuted,marginBottom:8}}>Meta e link público por barbeiro</div>
            {ativos.length===0 && <div style={{fontSize:12,color:A.textSec}}>Cadastre barbeiros na aba “Barbeiros”.</div>}
            {ativos.map(b=>{ const r=rankDe(b.id); const link=r&&r.token?`${origin}/barbeiro?b=${r.token}`:null; return (
              <div key={b.id} className="aq-config-goal-barber">
                <div className="aq-config-goal-main">
                  <div style={{flex:1,fontWeight:700,fontSize:13}}>{b.nome}</div>
                  <div style={{width:150}}><Field label="Meta do mês (R$)"><TextInput type="number" value={b.metaMes??""} onChange={v=>setBarbMeta(b.id,v)} placeholder={String(m.metaBarbeiroMes||0)}/></Field></div>
                </div>
                {r && <div style={{fontSize:11,color:A.textSec,marginTop:6}}>Este mês: R$ {r.faturado} de R$ {r.meta||"—"} · {r.pct}% {r.nivel&&<b style={{color:corNivel(r.nivel)}}>· {r.nivel}</b>} · {r.atendimentos} atend.</div>}
                {link ? <div className="aq-config-copy-link">
                  <input className="aq-config-input" aria-label={"Link público de " + b.nome} readOnly value={link} onFocus={e=>e.target.select()}/>
                  <Btn variant="secondary" size="sm" onClick={()=>{ try{navigator.clipboard.writeText(link); toast("Link copiado ✓",A.green,"check");}catch(e){toast("Selecione e copie o link",A.textSec,"copy");} }}>Copiar</Btn>
                </div> : <div style={{fontSize:10.5,color:A.textMuted,marginTop:6}}>Salve e clique em Atualizar para gerar o link público.</div>}
              </div>
            ); })}
          </div>
          {!ENV.hasBackend && <div className="aq-config-feedback" data-state="info">{metasStatus.message || "O ranking exige o backend conectado."}</div>}
          {ENV.hasBackend && metasStatus.state==="loading" && <div className="aq-config-feedback" role="status">{metasStatus.message}</div>}
          {ENV.hasBackend && metasStatus.state==="error" && <div className="aq-config-feedback" data-state="error" role="alert">
            <span>{metasStatus.message}</span><Btn variant="secondary" size="sm" onClick={carregarMetas}>Tentar carregar novamente</Btn>
          </div>}
          {metasStatus.state==="success" && metasData && (!metasData.barbeiros || metasData.barbeiros.length===0) && <div className="aq-config-empty">Ainda não há vendas neste mês para montar o ranking.</div>}
          {metasStatus.state==="success" && metasData && metasData.barbeiros && metasData.barbeiros.length>0 && (
            <div className="aq-config-ranking">
              <div style={{fontSize:11,letterSpacing:"0.06em",textTransform:"uppercase",color:A.textMuted,marginBottom:8}}>Ranking do mês ({metasData.mes})</div>
              {metasData.loja && metasData.loja.meta>0 && <div style={{fontSize:12,color:A.textSec,marginBottom:8}}>Loja: R$ {metasData.loja.faturado} de R$ {metasData.loja.meta} ({metasData.loja.pct}%)</div>}
              {metasData.barbeiros.map(x=>(
                <div key={x.id} className="aq-config-ranking-row">
                  <div style={{display:"flex",justifyContent:"space-between",fontSize:12,marginBottom:3}}>
                    <span><b>#{x.posicao}</b> {x.barbeiro} {x.nivel&&<b style={{color:corNivel(x.nivel)}}>· {x.nivel}</b>}</span>
                    <span style={{color:A.textSec}}>R$ {x.faturado}{x.meta?` / ${x.meta}`:""} · {x.pct}%</span>
                  </div>
                  <div className="aq-config-progress" aria-label={x.pct + "% da meta"}><div style={{height:6,width:`${Math.min(100,x.pct)}%`,background:A.cyan,borderRadius:99}}/></div>
                </div>
              ))}
            </div>
          )}
          <div style={{marginTop:S.md,display:"flex",gap:8,justifyContent:"flex-end"}}>
            <Btn variant="secondary" size="sm" onClick={carregarMetas} disabled={!ENV.hasBackend || metasStatus.state==="loading"}>{metasStatus.state==="loading"?"Atualizando…":"Atualizar"}</Btn>
            {ENV.hasBackend && <Btn size="sm" onClick={salvarConfigGAS} disabled={configSaveStatus.state==="pending"}><Ico n="check" size={11} color="#fff"/>Salvar no servidor</Btn>}
          </div>
        </Card>
        );
      })()}

      {/* DESCONTOS — desconto automático por múltiplos serviços (escada % editável) */}
      {tab==="descontos"&&(()=>{
        const d = cfg.descontos || {};
        const escada = Array.isArray(d.escada) ? d.escada : [];
        const setD = (patch)=>configStore.set(c=>({...c,descontos:{...(c.descontos||{}),...patch}}));
        const setRow = (i,patch)=>setD({ escada: escada.map((r,j)=>j===i?{...r,...patch}:r) });
        const addRow = ()=>setD({ escada:[...escada, { qtd: escada.reduce((m,r)=>Math.max(m,Number(r.qtd)||0),1)+1, pct:0 }] });
        const delRow = (i)=>setD({ escada: escada.filter((_,j)=>j!==i) });
        const pctFor = (qtd)=>{ const e=[...escada].sort((a,b)=>(Number(a.qtd)||0)-(Number(b.qtd)||0)); let p=0; e.forEach(r=>{ if(qtd>=(Number(r.qtd)||0)) p=Number(r.pct)||0; }); const teto=Number(d.teto); if(!isNaN(teto)&&teto>0) p=Math.min(p,teto); return Math.max(0,p); };
        const chk = (val,on,label,hint)=>(
          <label className="aq-config-checkbox">
            <input type="checkbox" checked={!!val} onChange={e=>on(e.target.checked)}/>
            <span><strong>{label}</strong><small>{hint}</small></span>
          </label>
        );
        return (
        <Card style={{animation:`fadeUp ${M.base}`}}>
          <SectionHead title="Desconto por múltiplos serviços" sub="Recompensa quem soma mais serviços no mesmo agendamento"/>
          {chk(d.ativo!==false, v=>setD({ativo:v}), "Ativar desconto por múltiplos serviços", "Aplica automaticamente quando o cliente escolhe 2 ou mais serviços.")}
          {chk(d.mostrarCliente!==false, v=>setD({mostrarCliente:v}), "Mostrar a economia para o cliente", "Exibe “você economizou R$ X (Y%)” no portal de agendamento.")}
          {chk(d.excluirVariaveis!==false, v=>setD({excluirVariaveis:v}), "Não descontar serviços “a partir de”", "Relaxamento/Hidratação e “sob consulta” são cobrados pelo valor cheio.")}
          <div className="aq-config-form-grid aq-config-form-grid-narrow">
            <Field label="Desconto máximo (%)"><TextInput type="number" value={d.teto??20} onChange={v=>setD({teto:Number(v)||0})}/></Field>
          </div>
          <div style={{marginTop:S.lg}}>
            <div style={{fontSize:11,letterSpacing:"0.06em",textTransform:"uppercase",color:A.textMuted,marginBottom:8}}>Escada de desconto (por nº de serviços)</div>
            {escada.map((r,i)=>(
              <div key={i} className="aq-config-discount-row">
                <div style={{flex:1}}><Field label="A partir de (serviços)"><TextInput type="number" value={r.qtd} onChange={v=>setRow(i,{qtd:Number(v)||0})}/></Field></div>
                <div style={{flex:1}}><Field label="Desconto (%)"><TextInput type="number" value={r.pct} onChange={v=>setRow(i,{pct:Number(v)||0})}/></Field></div>
                <Btn variant="secondary" size="sm" onClick={()=>delRow(i)}><Ico n="trash" size={12} color={A.textSec}/></Btn>
              </div>
            ))}
            <div className="aq-config-action-row"><Btn variant="secondary" size="sm" onClick={addRow}><Ico n="plus" size={11} color={A.textSec}/>Adicionar faixa</Btn></div>
          </div>
          <div className="aq-config-note">
            Prévia: Corte (R$ 40) + Barba (R$ 35) = R$ 75 → com <b style={{color:A.cyan}}>{pctFor(2)}%</b> o cliente paga <b style={{color:A.cyan}}>R$ {(75*(100-pctFor(2))/100).toFixed(2)}</b>.
          </div>
          <div className="aq-config-action-row">
            {ENV.hasBackend && <Btn size="sm" onClick={salvarConfigGAS} disabled={configSaveStatus.state==="pending"}><Ico n="check" size={11} color="#fff"/>Salvar no servidor</Btn>}
          </div>
        </Card>
        );
      })()}

      {/* PRODUTOS — estoque de produtos à venda (baixa ao fechar a comanda) */}
      {tab==="produtos"&&(()=>{
        const prods = Array.isArray(cfg.produtos)?cfg.produtos:[];
        const setP = (arr)=>configStore.set(c=>({...c,produtos:arr}));
        const upd = (id,patch)=>setP(prods.map(p=>p.id===id?{...p,...patch}:p));
        const add = ()=>setP([...prods,{id:(prods.reduce((m,p)=>Math.max(m,Number(p.id)||0),0)+1),nome:"",preco:0,estoque:0,ativo:true}]);
        const del = (id)=>setP(prods.filter(p=>p.id!==id));
        return (
        <Card style={{animation:`fadeUp ${M.base}`}}>
          <SectionHead title="Produtos & Estoque" sub="Itens à venda (pomada, shampoo…). A quantidade baixa sozinha ao fechar a comanda."/>
          {prods.length===0 && <div style={{fontSize:12,color:A.textSec,marginBottom:8}}>Nenhum produto ainda — adicione abaixo.</div>}
          {prods.map(p=>(
            <div className="aq-config-product-row" key={p.id} data-active={p.ativo!==false?"true":"false"}>
              <div style={{flex:2}}><Field label="Produto"><TextInput value={p.nome} onChange={v=>upd(p.id,{nome:v})}/></Field></div>
              <div style={{width:90}}><Field label="Preço (R$)"><TextInput type="number" value={p.preco} onChange={v=>upd(p.id,{preco:Number(v)||0})}/></Field></div>
              <div style={{width:90}}><Field label="Estoque"><TextInput type="number" value={p.estoque} onChange={v=>upd(p.id,{estoque:Number(v)||0})}/></Field></div>
              <Btn variant="secondary" size="sm" onClick={()=>upd(p.id,{ativo:p.ativo===false})}>{p.ativo!==false?"Ativo":"Inativo"}</Btn>
              <Btn variant="secondary" size="sm" onClick={()=>del(p.id)}><Ico n="trash" size={12} color={A.textSec}/></Btn>
            </div>
          ))}
          <div className="aq-config-action-row"><Btn variant="secondary" size="sm" onClick={add}><Ico n="plus" size={11} color={A.textSec}/>Adicionar produto</Btn></div>
          <div className="aq-config-note">
            A baixa de estoque acontece quando você fecha a comanda que contém o produto (escolha o produto na comanda, no Caixa).
          </div>
          {ENV.hasBackend && <div className="aq-config-action-row"><Btn size="sm" onClick={salvarConfigGAS} disabled={configSaveStatus.state==="pending"}><Ico n="check" size={11} color="#fff"/>Salvar no servidor</Btn></div>}
        </Card>
        );
      })()}

      {/* BARBEARIA */}
      {tab==="barbearia"&&(
        <Card style={{animation:`fadeUp ${M.base}`}}>
          <SectionHead title="Dados da barbearia" sub="Aparecem no app do cliente e nos relatórios"/>
          <div className="aq-config-shop-layout">
            <div className="aq-config-logo-preview" style={{background:cfg.barbearia.logoUrl?`url(${cfg.barbearia.logoUrl}) center/cover`:`linear-gradient(135deg,${A.blue}CC,${A.cyan}88)`}}>
                {!cfg.barbearia.logoUrl&&<Ico n="cut" size={28} color="#fff"/>}
            </div>
            <div className="aq-config-shop-grid">
              <Field label="Nome"><TextInput value={cfg.barbearia.nome} onChange={v=>configStore.set(c=>({...c,barbearia:{...c.barbearia,nome:v}}))}/></Field>
              <Field label="Cidade / UF"><TextInput value={cfg.barbearia.cidade} onChange={v=>configStore.set(c=>({...c,barbearia:{...c.barbearia,cidade:v}}))}/></Field>
              <Field label="Endereço"><TextInput value={cfg.barbearia.endereco} onChange={v=>configStore.set(c=>({...c,barbearia:{...c.barbearia,endereco:v}}))}/></Field>
              <Field label="Telefone / WhatsApp"><TextInput value={cfg.barbearia.telefone} onChange={v=>configStore.set(c=>({...c,barbearia:{...c.barbearia,telefone:v}}))}/></Field>
              <div className="aq-config-span-all"><Field label="URL do logo (https://…)"><TextInput value={cfg.barbearia.logoUrl} onChange={v=>configStore.set(c=>({...c,barbearia:{...c.barbearia,logoUrl:v}}))} placeholder="https://…/logo.png"/></Field></div>
              <Field label="Instagram (URL)"><TextInput value={cfg.barbearia.instagram||""} onChange={v=>configStore.set(c=>({...c,barbearia:{...c.barbearia,instagram:v}}))} placeholder="https://instagram.com/…"/></Field>
              <Field label="Facebook (URL)"><TextInput value={cfg.barbearia.facebook||""} onChange={v=>configStore.set(c=>({...c,barbearia:{...c.barbearia,facebook:v}}))} placeholder="https://facebook.com/…"/></Field>
              <div className="aq-config-span-all"><Field label="Avaliação no Google (URL de avaliar)"><TextInput value={cfg.barbearia.google||""} onChange={v=>configStore.set(c=>({...c,barbearia:{...c.barbearia,google:v}}))} placeholder="https://maps.app.goo.gl/…"/></Field></div>
            </div>
          </div>
          <div className="aq-config-action-row">
            <Btn variant="secondary" size="sm" onClick={()=>{ configStore.set(DEFAULT_CONFIG); toast("Configurações restauradas ao padrão", A.amber, "warning"); }}>Restaurar padrão</Btn>
            {ENV.hasBackend && <Btn size="sm" onClick={salvarConfigGAS} disabled={configSaveStatus.state==="pending"}><Ico n="check" size={11} color="#fff"/>Salvar no servidor</Btn>}
          </div>
        </Card>
      )}
      {tab==="agenda"&&(
        <Card className="aq-config-remote-card" style={{animation:`fadeUp ${M.base}`}}>
          <SectionHead title="Google Agenda da barbearia" sub="Para onde os agendamentos vão, além da planilha"/>
          {!ENV.hasBackend ? (
            <div className="aq-config-feedback" data-state="info">Backend não conectado. A vinculação e a leitura do status exigem o servidor.</div>
          ) : (
          <div className="aq-config-calendar-content">
            <div className="aq-config-status-line" role="status">
              <span>Status da agenda</span>
              <strong className="aq-config-status" data-active={cal.status==="ok"?"true":"false"}>
                {calLoadStatus.state==="loading"?"Consultando…":cal.status==="ok"?"Conectada"+(cal.nome?" — "+cal.nome:""):cal.status==="invalido"?"ID inválido ou sem acesso":calLoadStatus.state==="success"?"Desligada; usando somente a planilha":"Aguardando consulta"}
              </strong>
            </div>
            {calLoadStatus.state==="loading" && <div className="aq-config-feedback" role="status">{calLoadStatus.message}</div>}
            {calLoadStatus.state==="error" && <div className="aq-config-feedback" data-state="error" role="alert">
              <span>{calLoadStatus.message}</span><Btn variant="secondary" size="sm" onClick={carregarCalendario}>Tentar consultar novamente</Btn>
            </div>}
            <Field label="ID da agenda (Google Agenda → Configurações da agenda → Integrar agenda → ID da agenda)">
              <TextInput value={cal.calendarId} onChange={value=>{
                calEditVersion.current += 1;
                setCal(current=>({...current,calendarId:value}));
                setCalSaveStatus({state:"idle",message:""});
              }} placeholder="xxxxxxxx@group.calendar.google.com"/>
            </Field>
            <div className="aq-config-instructions">
              <b>Como configurar</b>
              <ol>
                <li>Crie uma agenda exclusiva para a barbearia no Google Agenda.</li>
                <li>Copie o ID nas opções de integração da agenda.</li>
                <li>Cole o ID e salve. Só novos agendamentos serão enviados; os antigos não são importados.</li>
              </ol>
            </div>
            <div className="aq-config-action-row">
              {(cal.status==="ok"||cal.calendarId) && <Btn variant="secondary" size="sm" disabled={calBusy} onClick={()=>{
                calEditVersion.current += 1;
                setCal(current=>({...current,calendarId:""}));
                setCalSaveStatus({state:"idle",message:""});
              }}>Limpar campo</Btn>}
              <Btn disabled={calBusy} onClick={salvarCalendario}><Ico n="check" size={11} color="#fff"/>{calBusy?"Salvando…":"Salvar vínculo"}</Btn>
            </div>
            {calSavedId !== null && (cal.calendarId||"").trim() !== calSavedId && <p className="aq-config-muted">Este ID ainda não foi enviado ao servidor.</p>}
            {calSaveStatus.message && <div className="aq-config-feedback" data-state={calSaveStatus.state} role={calSaveStatus.state==="error"?"alert":"status"}>
              <span>{calSaveStatus.message}</span>{calSaveStatus.state==="error" && <Btn variant="secondary" size="sm" onClick={salvarCalendario}>Tentar salvar novamente</Btn>}
            </div>}
            <div className="aq-config-note">Deixe o campo vazio e salve para desvincular; novos agendamentos continuarão indo para a planilha.</div>
          </div>
          )}
        </Card>
      )}
        </section>
      </div>
      {serviceDialogOpen && <AdminDialog title={serviceForm.id===null?"Novo serviço":"Editar serviço"} variant="aq-config-dialog" onClose={()=>setServiceDialogOpen(false)}>
        <form className="aq-dialog-body aq-config-service-form" onSubmit={saveService}>
          <div className="aq-config-service-form-fields">
            <label className="aq-config-field">
              <span>Nome do serviço</span>
              <input className="aq-config-input" data-initial-focus="true" value={serviceForm.nome} placeholder="Ex.: Pézinho"
                onChange={event=>setServiceForm(current=>({...current,nome:event.target.value}))}/>
            </label>
            <label className="aq-config-field">
              <span>Preço (R$)</span>
              <input className="aq-config-input" type="number" min="0" step="0.01" value={serviceForm.preco} placeholder="0,00"
                onChange={event=>setServiceForm(current=>({...current,preco:event.target.value}))}/>
            </label>
            <label className="aq-config-field">
              <span>Duração (min)</span>
              <input className="aq-config-input" type="number" min="1" step="1" value={serviceForm.duracao} placeholder="30"
                onChange={event=>setServiceForm(current=>({...current,duracao:event.target.value}))}/>
            </label>
          </div>
          <label className="aq-config-checkbox">
            <input type="checkbox" checked={serviceForm.ativo} onChange={event=>setServiceForm(current=>({...current,ativo:event.target.checked}))}/>
            <span><strong>Serviço ativo</strong><small>Serviços inativos não aparecem no portal do cliente.</small></span>
          </label>
          {serviceFormError && <p className="aq-config-form-error" role="alert">{serviceFormError}</p>}
          <footer className="aq-dialog-footer">
            <div>
              <button className="aq-btn aq-quiet" type="button" onClick={()=>setServiceDialogOpen(false)}>Cancelar</button>
              <button className="aq-btn aq-primary" type="submit">{serviceForm.id===null?"Criar serviço":"Salvar alterações"}</button>
            </div>
          </footer>
        </form>
      </AdminDialog>}
      {serviceToDelete && <AdminDialog title="Excluir serviço?" variant="aq-config-dialog" onClose={()=>setServiceToDelete(null)}>
        <div className="aq-dialog-body aq-config-confirm">
          <p>“{serviceToDelete.nome}” será removido das configurações locais. A mudança só chega ao portal quando você salvar no servidor.</p>
          <div className="aq-dialog-footer"><div>
            <button className="aq-btn aq-quiet" data-initial-focus="true" type="button" onClick={()=>setServiceToDelete(null)}>Cancelar</button>
            <button className="aq-btn aq-danger" type="button" onClick={excluirServico}>Excluir serviço</button>
          </div></div>
        </div>
      </AdminDialog>}
    </div>
  );
};

// ─── HOME PAGE ────────────────────────────────────────────────────────────
const HomePage = ({ agenda, navigate }) => {
  const now = useLiveTime();
  return (
    <div className="aq-page">
      <div className="aq-page-head">
        <div><h1>Hoje</h1><p>{formatDateBR(now)}</p></div>
        <button className="aq-btn" type="button" onClick={() => navigate("agenda")}><Ico n="calendar" size={18}/>Ver agenda</button>
      </div>
      <DailyMetrics agenda={agenda}/>
      <div className="aq-today-layout">
        <MorningBriefing agenda={agenda} navigate={navigate}/>
        <AgendaDia agenda={agenda} navigate={navigate}/>
      </div>
      <div className="aq-analysis">
        <h2>Indicadores do negócio</h2>
        <div className="aq-analysis-grid"><RetencaoChart/><ScoreDistrib/><ClientesRisco/><WaitlistHome/></div>
        <MetricasReais/>
      </div>
    </div>
  );
};

// ─── ONBOARDING · PRIMEIRO ACESSO (v9.1 · wizard 3 passos) ────────────────
// Aparece só na 1ª execução (flag em localStorage). Captura o essencial e
// grava no configStore real — depois some. "Pular" usa os defaults.
const ONBOARD_KEY = "onboarded_v9";
const isOnboarded = () => !!lsGet(ONBOARD_KEY, false);

const Onboarding = ({ onDone }) => {
  const toast = useToast();
  const base = configStore.get();
  const [step, setStep] = useState(0);
  const [biz, setBiz] = useState({ ...base.barbearia });
  const [hora, setHora] = useState({ abre: "09:00", fecha: "19:00" });
  const [serv, setServ] = useState({ nome: base.servicos?.[0]?.nome ?? "Corte", preco: String(base.servicos?.[0]?.preco ?? 45), duracao: String(base.servicos?.[0]?.duracao ?? 45) });

  const finish = (skip = false) => {
    if (!skip) {
      configStore.set(prev => ({
        ...prev,
        barbearia: { ...prev.barbearia, ...biz },
        horarios: prev.horarios.map(h => h.fechado ? h : { ...h, abre: hora.abre, fecha: hora.fecha }),
        servicos: [
          { id: 1, nome: serv.nome || "Corte", preco: Number(serv.preco) || 45, duracao: Number(serv.duracao) || 45, ativo: true },
          ...prev.servicos.slice(1),
        ],
      }));
    }
    lsSet(ONBOARD_KEY, true);
    toast(skip ? "Configuração padrão aplicada" : `Bem-vindo, ${biz.nome || "barbearia"} — tudo pronto`, A.green, "check");
    onDone();
  };

  const steps = [
    { t: "Dados da barbearia", s: "Como seus clientes te encontram" },
    { t: "Horário de funcionamento", s: "Aplicado aos dias úteis (ajusta depois em Config)" },
    { t: "Serviço principal", s: "Seu carro-chefe — adicione os demais depois" },
  ];
  const last = step === steps.length - 1;

  return (
    <div style={{
      position:"fixed", inset:0, zIndex:9999, background:`${A.bg0}F2`, backdropFilter:"blur(6px)",
      display:"flex", alignItems:"center", justifyContent:"center", padding:S.xl,
      fontFamily:SHARED.fontAdmin, animation:`overlayIn ${M.base}`,
    }}>
      <div style={{ width:440, maxWidth:"100%", animation:`fadeUp ${M.enter} both` }}>
        <Card>
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:S.lg}}>
            {steps.map((_,i)=>(
              <div key={i} style={{
                flex:1, height:3, borderRadius:R.pill,
                background: i<=step ? A.cyan : A.border,
                transition:`background ${M.base}`,
              }}/>
            ))}
          </div>
          <div style={{color:A.textMuted,fontSize:9,textTransform:"uppercase",letterSpacing:"0.08em",marginBottom:4}}>
            Passo {step+1} de {steps.length}
          </div>
          <div style={{color:A.textPri,fontSize:18,fontWeight:800,marginBottom:3}}>{steps[step].t}</div>
          <div style={{color:A.textSec,fontSize:11,marginBottom:S.lg}}>{steps[step].s}</div>

          {step===0 && (
            <div style={{display:"flex",flexDirection:"column",gap:S.sm}}>
              <Field label="Nome"><TextInput value={biz.nome} onChange={v=>setBiz({...biz,nome:v})} placeholder="Aquino Barbearia"/></Field>
              <Field label="Telefone / WhatsApp"><TextInput value={biz.telefone} onChange={v=>setBiz({...biz,telefone:v})} placeholder="(31) 99999-0000"/></Field>
              <Field label="Cidade"><TextInput value={biz.cidade} onChange={v=>setBiz({...biz,cidade:v})} placeholder="Ipatinga · MG"/></Field>
            </div>
          )}
          {step===1 && (
            <div style={{display:"flex",gap:S.sm}}>
              <Field label="Abre"><TextInput value={hora.abre} onChange={v=>setHora({...hora,abre:v})} placeholder="09:00"/></Field>
              <Field label="Fecha"><TextInput value={hora.fecha} onChange={v=>setHora({...hora,fecha:v})} placeholder="19:00"/></Field>
            </div>
          )}
          {step===2 && (
            <div style={{display:"flex",flexDirection:"column",gap:S.sm}}>
              <Field label="Serviço"><TextInput value={serv.nome} onChange={v=>setServ({...serv,nome:v})} placeholder="Corte"/></Field>
              <div style={{display:"flex",gap:S.sm}}>
                <Field label="Preço (R$)"><TextInput value={serv.preco} onChange={v=>setServ({...serv,preco:v})} type="number" placeholder="45"/></Field>
                <Field label="Duração (min)"><TextInput value={serv.duracao} onChange={v=>setServ({...serv,duracao:v})} type="number" placeholder="45"/></Field>
              </div>
            </div>
          )}

          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:S.xl}}>
            <Btn variant="ghost" size="sm" onClick={()=> step===0 ? finish(true) : setStep(step-1)}>
              {step===0 ? "Pular" : "Voltar"}
            </Btn>
            <Btn size="md" onClick={()=> last ? finish(false) : setStep(step+1)}>
              {last ? "Concluir" : "Continuar"}
            </Btn>
          </div>
        </Card>
        <div style={{textAlign:"center",color:A.textMuted,fontSize:8.5,marginTop:S.sm}}>
          Pode reconfigurar tudo depois em Configurações · dados salvos localmente
        </div>
      </div>
    </div>
  );
};

// ─── APP ROOT ─────────────────────────────────────────────────────────────
// ─── RESPONSIVO · detector de celular ─────────────────────────────────────
// ─── ESTILO DE TEMA · cores dinâmicas + regras responsivas ────────────────
// Injeta as cores que dependem do tema (fundo, placeholder, scrollbar) e as
// regras @media que tornam o painel usável no celular. Assina o themeStore
// para reescrever tudo ao trocar de tema.
const ThemeStyle = () => {
  useStore(themeStore);
  const light = isLight();
  return (
    <style>{`
      html, body { background:${A.bg0}; margin:0; }
      :root {
        --aq-bg:${A.bg0}; --aq-rail:${A.bg1}; --aq-surface:${A.bg2}; --aq-hover:${A.bg3};
        --aq-border:${A.borderHi}; --aq-line:${A.border}; --aq-ink:${A.textPri}; --aq-muted:${A.textSec};
        --aq-accent:${light ? "#825820" : "#E0B775"}; --aq-primary:${light ? "#825820" : "#D8A55C"};
        --aq-on-primary:${light ? "#FFFFFF" : "#1D150B"}; --aq-danger:${light ? "#B42222" : "#FF9690"};
        --aq-faint:${light ? "#EEE6D7" : "#2A2318"}; --aq-font:${SHARED.fontAdmin};
        --aq-scheme:${light ? "light" : "dark"};
      }
      input::placeholder, textarea::placeholder { color:${A.textMuted}; }
      *::-webkit-scrollbar-thumb { background:${A.bg4}; border-radius:3px; }
      input, textarea, select { color-scheme:${light ? "light" : "dark"}; }
      @media (max-width: 820px) {
        .aq-row-stack { flex-direction:column !important; }
      }
    `}</style>
  );
};

// ─── CARREGANDO (splash) ──────────────────────────────────────────────────
const SplashLoading = () => (
  <div style={{
    minHeight:"100vh", background:A.bg0, color:A.textPri, fontFamily:SHARED.fontAdmin,
    display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:16,
  }}>
    <div style={{
      width:46, height:46, borderRadius:R.lg,
      background:`linear-gradient(135deg, ${A.blue}CC, ${A.cyan}88)`,
      display:"flex", alignItems:"center", justifyContent:"center",
      boxShadow:`0 0 22px ${A.blue}40`, animation:"pulse 1.6s ease-in-out infinite",
    }}><Ico n="cut" size={22} color="#fff"/></div>
    <div style={{color:A.textSec,fontSize:12}}>Carregando o painel…</div>
  </div>
);

// ─── LOGIN ────────────────────────────────────────────────────────────────
// Pede a chave de acesso (ADMIN_KEY). Ao entrar, valida no backend; se a chave
// for boa, o painel abre com os DADOS REAIS. A chave fica salva só no aparelho.
const LoginScreen = ({ onLogin, error }) => {
  useStore(themeStore);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!key.trim() || busy) return;
    setBusy(true);
    await onLogin(key.trim());
    setBusy(false);
  };
  return (
    <div style={{
      minHeight:"100vh", background:A.bg0, color:A.textPri, fontFamily:SHARED.fontAdmin,
      display:"flex", alignItems:"center", justifyContent:"center", padding:S.xl,
    }}>
      <div style={{ width:360, maxWidth:"100%", animation:`fadeUp ${M.enter} both` }}>
        <div style={{display:"flex",flexDirection:"column",alignItems:"center",marginBottom:S.xl}}>
          <div style={{
            width:52, height:52, borderRadius:R.lg,
            background:`linear-gradient(135deg, ${A.blue}CC, ${A.cyan}88)`,
            display:"flex", alignItems:"center", justifyContent:"center",
            boxShadow:`0 0 22px ${A.blue}40`, marginBottom:12,
          }}><Ico n="cut" size={24} color="#fff"/></div>
          <div style={{color:A.textPri,fontWeight:800,fontSize:18,letterSpacing:"0.02em"}}>AQUINO</div>
          <div style={{color:A.textMuted,fontSize:10,letterSpacing:"0.08em",textTransform:"uppercase"}}>Painel de gestão</div>
        </div>
        <Card>
          <div style={{color:A.textPri,fontSize:15,fontWeight:700,marginBottom:4}}>Entrar</div>
          <div style={{color:A.textSec,fontSize:11,marginBottom:S.lg}}>Digite a chave de acesso do painel.</div>
          <Field label="Chave de acesso">
            <input
              type="password" value={key} autoFocus
              onChange={e=>setKey(e.target.value)}
              onKeyDown={e=>{ if(e.key==="Enter") submit(); }}
              placeholder="••••••••"
              style={{
                width:"100%", background:A.bg1, color:A.textPri,
                border:`1px solid ${error?A.red:A.border}`, borderRadius:R.md,
                padding:"10px 12px", fontSize:13, outline:"none", fontFamily:SHARED.fontAdmin,
              }}
            />
          </Field>
          {error && (
            <div style={{display:"flex",alignItems:"center",gap:6,color:A.red,fontSize:10.5,marginTop:8}}>
              <Ico n="warning" size={12} color={A.red}/> {error}
            </div>
          )}
          <div style={{marginTop:S.lg}}>
            <Btn variant="primary" size="lg" disabled={busy} onClick={submit} style={{width:"100%",justifyContent:"center"}}>
              {busy ? "Verificando…" : "Entrar"}
            </Btn>
          </div>
        </Card>
        <div style={{textAlign:"center",color:A.textMuted,fontSize:8.5,marginTop:S.md}}>
          Acesso restrito · a chave fica salva só neste aparelho
        </div>
      </div>
    </div>
  );
};

function AppInner() {
  useStore(themeStore);
  const live = useLive();
  const [activeNav, setActiveNav] = useState("dash");
  const [agenda, setAgenda] = useState(() => DB.agenda);
  const [focusSlot, setFocusSlot] = useState(null);
  const [clientFilter, setClientFilter] = useState("todos");
  const [overlay, setOverlay] = useState(null);
  const [bookingTime, setBookingTime] = useState("");
  const [showOnboard, setShowOnboard] = useState(() => !isOnboarded());
  const [notifications, setNotifications] = useState(() => live.mode === "demo" ? NOTIFS_DATA : []);
  const mainRef = useRef(null);
  const closeOverlay = () => setOverlay(null);

  const navigate = (page, slotId, filter) => {
    setFocusSlot(slotId != null ? { id: slotId } : null);
    setClientFilter(filter || "todos");
    setActiveNav(page);
    setOverlay(null);
    mainRef.current?.scrollTo(0, 0);
  };
  const openBooking = time => {
    setBookingTime(typeof time === "string" ? time : "");
    setOverlay("booking");
  };

  useEffect(() => {
    const shortcut = event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !showOnboard && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        setOverlay("search");
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [showOnboard]);

  const page = ADMIN_NAV.flatMap(group => group.items).find(item => item.id === activeNav);
  const isCriticalPage = activeNav === "dash" || activeNav === "agenda";
  const renderPage = () => {
    switch (activeNav) {
      case "dash":     return <HomePage agenda={agenda} navigate={navigate}/>;
      case "agenda":   return <AgendaPage agendaState={agenda} setAgendaState={setAgenda} onNew={openBooking} focusSlot={focusSlot} navigate={navigate}/>;
      case "clients":  return <ClientesPage key={clientFilter} initialFilter={clientFilter}/>;
      case "crm":      return <CRMPage/>;
      case "finance":  return <FinanceiroPage/>;
      case "caixa":    return <CaixaPage/>;
      case "loyalty":   return <LoyaltyPage/>;
      case "waitlist": return <WaitlistPage/>;
      case "reports":  return <RelatoriosPage/>;
      case "config":   return <ConfigPage/>;
      case "system":   return <SystemPage/>;
      case "central":  return <CentralPage/>;
      default:        return null;
    }
  };

  return (
    <div className="aq-admin">
      <style>{KEYFRAMES}</style>
      {showOnboard && <Onboarding onDone={() => setShowOnboard(false)}/>}
      <aside className="aq-sidebar">
        <Brand/>
        <AdminNavigation active={activeNav} navigate={navigate}/>
        <AdminAccount {...live}/>
      </aside>
      <div className="aq-workspace">
        <Topbar title={isCriticalPage ? "Painel de gestão" : page.label}
          onSearch={() => setOverlay("search")} onNotifications={() => setOverlay("notifications")}
          unread={notifications.filter(item => item.unread).length} onNew={openBooking}/>
        <main className="aq-main" ref={mainRef} aria-label={page.label}>
          <div className={isCriticalPage ? "aq-content" : "aq-content aq-legacy"} key={activeNav}>
            {renderPage()}
          </div>
        </main>
      </div>
      <MobileNav active={activeNav} navigate={navigate} onNew={openBooking} onMore={() => setOverlay("navigation")}/>
      {overlay === "navigation" && <AdminDialog title="Mais opções" variant="aq-navigation-dialog" onClose={closeOverlay}>
        <div className="aq-dialog-body"><AdminNavigation active={activeNav} navigate={navigate}/><AdminAccount {...live}/></div>
      </AdminDialog>}
      {overlay === "search" && <SearchModal agenda={agenda} onClose={closeOverlay} onNavigate={navigate}/>}
      {overlay === "notifications" && <NotificationsPanel notifications={notifications} setNotifications={setNotifications} onClose={closeOverlay}/>}
      {overlay === "booking" && <NewAppointment onClose={closeOverlay} time={bookingTime}/>}
    </div>
  );
}// ─── CÉREBRO · decide entre LOGIN e PAINEL, busca os dados reais ──────────
function AppShell() {
  useStore(themeStore);
  useStore(adminKeyStore);
  const [status, setStatus] = useState("checking");   // checking | login | ready
  const [error, setError]   = useState("");
  const [meta, setMeta]     = useState({ mode:"demo", perfil:null, permissoes:null });

  // tenta abrir o painel com a chave atual (no 1º carregamento e no refresh)
  const load = useCallback(async () => {
    const k = adminKeyStore.get();
    if (!ENV.hasBackend) {                 // sem backend configurado → demonstração
      liveDataStore.set(null);
      setMeta({ mode:"demo", perfil:null, permissoes:null });
      setStatus("ready");
      return;
    }
    if (!k) { setStatus("login"); return; }
    setStatus("checking");
    try {
      const r = await api.dashboard(k);
      if (r && r.success && r.autenticado) {
        liveDataStore.set(adaptDashboard(r));
        setMeta({ mode:"real", perfil:r.perfil||null, permissoes:r.permissoes||null });
        setError(""); setStatus("ready"); return;
      }
      adminKeyStore.set("");
      setError("Chave incorreta. Tente novamente.");
      setStatus("login");
    } catch (e) {
      setError("Não consegui falar com o servidor. Verifique a conexão.");
      setStatus("login");
    }
  }, []);

  useEffect(() => { load(); /* 1ª vez */ }, [load]);

  // chamado pela tela de login
  const doLogin = useCallback(async (k) => {
    setError("");
    try {
      const r = await api.dashboard(k);
      if (r && r.success && r.autenticado) {
        adminKeyStore.set(k);                 // persiste só neste aparelho
        liveDataStore.set(adaptDashboard(r));
        setMeta({ mode:"real", perfil:r.perfil||null, permissoes:r.permissoes||null });
        setStatus("ready");
        return true;
      }
      setError("Chave incorreta. Tente novamente.");
      return false;
    } catch (e) {
      setError("Não consegui falar com o servidor. Verifique a conexão e tente de novo.");
      return false;
    }
  }, []);

  const logout = useCallback(() => {
    adminKeyStore.set("");
    liveDataStore.set(null);
    setMeta({ mode:"demo", perfil:null, permissoes:null });
    setStatus("login");
  }, []);

  const refresh = useCallback(() => { load(); }, [load]);

  if (status === "checking") return <SplashLoading/>;
  if (status === "login" && ENV.hasBackend) return <LoginScreen onLogin={doLogin} error={error}/>;

  return (
    <LiveCtx.Provider value={{ ...meta, refresh, logout }}>
      <AppInner/>
    </LiveCtx.Provider>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <ThemeStyle/>
      <AppShell/>
    </ToastProvider>
  );
}

