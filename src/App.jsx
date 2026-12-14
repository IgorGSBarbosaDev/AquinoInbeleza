import { useState, useEffect, useCallback, useMemo, useRef, useId, createContext, useContext } from "react";
import "./admin.css";
import "./clientes-page.css";
import "./loyalty-page.css";
import "./crm-page.css";
import "./system-page.css";
import "./business-pages.css";
import FlyerPage from "./FlyerPage.jsx";
import ClientMergeReview from "./ClientMergeReview.jsx";
import ResourceSettings from "./ResourceSettings.jsx";
import { horariosDemo, valoresServico } from "./utils/bookingTerms.js";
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
  async _post(body, signal) {
    if (!ENV.hasBackend) return { _demo: true };
    const r = await fetch(api.base, {
      method: "POST",
      signal,
      body: JSON.stringify({ token: api.token, ...body }),
    });
    if (signal && !r.ok) throw new Error("Falha na consulta");
    return r.json();
  },
  // login admin: o GAS valida a key e devolve o dashboard se correta
  login:        (key) => api._post({ action: "dashboard", key }),
  dashboard:    (key) => api._post({ action: "dashboard", key }),
  briefing:     (key) => api._post({ action: "morningBriefing", key }),
  metricas:     (key, dias = 30) => api._post({ action: "metricas", key, dias }),
  metricasFinanceiras: (key, dias, signal) => api._post({ action: "metricas", key, dias, visao: "financeiro" }, signal),
  verificarCliente: (tel) => api._get({ action: "verificarCliente", tel }),
  meusAgendamentos: (tel) => api._get({ action: "meusAgendamentos", tel }),
  slotsManual: (key, params) => api._post({ action: "slotsAdmin", key, ...params }),
  agendar:  (payload) => api._post({ action: "agendamento", requestId: `req_${Date.now()}_${Math.random().toString(36).slice(2,9)}`, ...payload }),
  // v5: criação manual de agendamento pelo painel (origem admin → backend pula antecedência e sinal)
  agendarManual: (key, payload) => api._post({ action: "agendamento", origem: "admin", key, requestId: `adm_${Date.now()}_${Math.random().toString(36).slice(2,8)}`, ...payload }),
  // B1: o cancelamento do painel vai como admin (origem+key) → o backend permite ao DONO
  // cancelar mesmo dentro da janela de 12h (a regra continua valendo para o cliente).
  cancelar: (agendamentoId, tel) => api._post({ action: "cancelar", agendamentoId, tel, origem: "admin", key: adminKeyStore.get() }),
  // A4: registro manual de presença/falta pelo painel (admin) — permite marcar no-show
  concluirAtendimento: (key, agendamentoId, motivo) => api._post({ action: "concluirAtendimento", key, agendamentoId, motivo }),
  marcarFalta: (key, agendamentoId, motivo) => api._post({ action: "marcarFalta", key, agendamentoId, motivo }),
  // salvarConfig: payload EXATO aceito pelo GAS (Script Properties)
  salvarConfig: (key, config) => api._post({ action: "salvarConfig", key, config }),
  // P1-1: lê a config rica do backend (fonte da verdade do portal) p/ o painel abrir sincronizado
  getConfig: () => api._get({ action: "getConfig" }),
  recursosListar: signal => api._post({ action:"recursosListar", key:adminKeyStore.get() }, signal),
  recursoSalvar: recurso => api._post({ action:"recursoSalvar", key:adminKeyStore.get(), recurso }),
  // F.3 blacklist + F.2 leitura da fila (admin — exigem ADMIN_KEY)
  clienteBloquear: (key, tel, bloquear) => api._post({ action: "clienteBloquear", key, tel, bloquear }),
  // v10: exclui o cliente do cadastro (agendamentos/financeiro ficam como histórico)
  clienteExcluir: (key, tel) => api._post({ action: "clienteExcluir", key, tel }),
  clienteIndicacaoResumo: (key, dias = 30) => api._post({ action: "clienteIndicacaoResumo", key, dias }),
  clienteOrigemAtualizar: (key, clienteId, origem, codigoIndicacao) => api._post({ action: "clienteOrigemAtualizar", key, clienteId, origem, codigoIndicacao }),
  clienteCodigoIndicacao: (key, clienteId) => api._post({ action: "clienteCodigoIndicacao", key, clienteId }),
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
  comandaFechar: (key, id, formaPagamento, cupom, gorjeta, fiado, validacao) => api._post({ action: "comandaFechar", key, id, formaPagamento, cupom, gorjeta, fiado, ...validacao }),
  fiadoListar: (key) => api._post({ action: "fiadoListar", key }),
  fiadoQuitar: (key, comandaId, formaPagamento) => api._post({ action: "fiadoQuitar", key, comandaId, formaPagamento }),
  comandaListar: (key) => api._post({ action: "comandaListar", key }),
  cupomListar:  (key) => api._post({ action: "cupomListar", key }),
  cupomSalvar:  (key, cupom) => api._post({ action: "cupomSalvar", key, ...cupom }),
  cupomValidar: (key, codigo, total, comandaId) => api._post({ action: "cupomValidar", key, codigo, total, comandaId }),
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
  reagendar:     (agendamentoId, novoHorario) => api._post({ action: "reagendar", agendamentoId, novoHorario, origem: "admin", key: adminKeyStore.get() }),
  enviarLembrete:(tel, clienteId) => api._post({ action: "enviarLembrete", tel, clienteId, key: adminKeyStore.get() }),
  enviarSinal:   (tel, clienteId, valor) => api._post({ action: "enviarSinal", tel, clienteId, valor, key: adminKeyStore.get() }),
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

function salvarRecursoDemo(recurso) {
  const salvo = { ...recurso, versao:recurso.versao + 1 };
  configStore.set(current => ({
    ...current,
    recursosDemo:[...(current.recursosDemo || []).filter(item => item.id !== salvo.id), salvo],
  }));
  return { success:true, recurso:salvo };
}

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
    const text = value => String(value ?? "").replace(/[&<>"']/g, char =>
      ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
    const th = headers.map(h => `<th>${text(h)}</th>`).join("");
    const tr = rows.map(r => `<tr>${r.map(c => `<td>${text(c)}</td>`).join("")}</tr>`).join("");
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${text(titulo)}</title>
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
      <h1>${text(titulo)}</h1>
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
const requestClientReview = (action, body, signal) => api._post({ ...body, action, key: adminKeyStore.get() }, signal);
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
    origem: c.origem || "",
    origemEm: c.origemEm || "",
    temIndicacao: !!c.temIndicacao,
    codigoIndicacao: c.codigoIndicacao || "",
    marcosFidelidade: c.marcosFidelidade || null,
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
    intervalo: Number(a.intervalo) || 0,
    recursos: a.recursos || [],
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

const adaptDashboardForProfile = r => {
  if (r.perfil !== "barbeiro") return adaptDashboard(r);
  // O contrato atual não associa a chave de barbeiro a um profissional. Não
  // mantenha no estado do navegador o painel global devolvido pelo endpoint.
  return {
    clientes: [], agenda: [], waitlist: [],
    financeiro: { hoje: { faturado: 0, meta: 0, servicos: 0 } },
    _kpis: { faturadoHoje: 0, agendamentosHoje: 0, confirmados: 0, totalClientes: 0 },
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

const SearchModal = ({ agenda, onClose, onNavigate, navigation, canAccess }) => {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const normalized = query.trim().toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
  const records = [
    ...(canAccess("agenda") ? agenda.filter(slot => slot.nome && slot.nome !== "—").map(slot => ({
      id: slot.id, label: slot.nome, detail: `${slot.hora} · ${slot.servico}`, nav: "agenda", icon: "calendar",
    })) : []),
    ...(canAccess("clients") ? DB.clientes.map(client => ({ label: client.nome, detail: "Cadastro de cliente", nav: "clients", icon: "clients" })) : []),
  ];
  const pages = navigation.flatMap(group => group.items).map(page => ({ ...page, nav: page.id, id: null, detail: "Página do painel" }));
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
  { id:2, icon:"queue",   tone:"purple", title:"Horário 18:30 vago · Fila pronta", sub:"Diego Rocha e André Braga aguardam",   time:"14 min",   unread:true },
  { id:3, icon:"loyalty", tone:"cyan",   title:"Lucas Ferreira — VIP reativação",  sub:"38 dias sem visitar · R$ 1.680 gasto", time:"1h",       unread:true },
  { id:4, icon:"check",   tone:"green",  title:"Carlos Mendes — atendimento ok",   sub:"Corte + Barba · R$ 65 · 08:00",        time:"3h",       unread:false },
  { id:5, icon:"target",  tone:"amber",  title:"Meta do dia: 81% atingida",        sub:"R$ 487 de R$ 600",                     time:"5h",       unread:false },
];

const NotificationsPanel = ({ notifications, setNotifications, onClose }) => {
  const unread = notifications.filter(item => item.unread).length;
  const statusRef = useRef(null);
  const markRead = id => {
    setNotifications(items => items.map(item =>
      id == null || item.id === id ? { ...item, unread: false } : item));
    requestAnimationFrame(() => statusRef.current?.focus({ preventScroll: true }));
  };
  return (
    <AdminDialog title="Notificações" variant="aq-notification-dialog" onClose={onClose}>
      <div className="aq-dialog-body">
        <div className="aq-notification-tools">
          <span className="aq-notification-count" role="status" tabIndex={-1} ref={statusRef}>{unread ? `${unread} por ler` : "Nenhuma nova"}</span>
          {unread > 0 && <button className="aq-btn aq-quiet" type="button" onClick={() => markRead(null)}><Ico n="check" size={16}/>Marcar todas como lidas</button>}
        </div>
        {!!notifications.length && <ul className="aq-notification-list" aria-label="Lista de notificações">
          {notifications.map(item => {
            const content = (
              <>
                <span className="aq-notification-icon">
                  <Ico n={item.icon} size={20} color={A[item.tone]}/>
                </span>
                <span className="aq-notification-copy"><strong>{item.title}</strong><small>{item.sub}</small></span>
                <span className="aq-notification-meta">
                  {item.unread && <span className="aq-notification-dot" aria-hidden="true"/>}
                  <span>{item.unread && "Nova · "}{item.time}</span>
                </span>
              </>
            );
            return item.unread
              ? <li key={item.id} style={{ "--aq-notification-tone": A[item.tone] }}><button className="aq-notification" type="button" data-unread="true"
                  onClick={() => markRead(item.id)} aria-label={`${item.title}. ${item.sub}. Nova, ${item.time}. Marcar como lida.`}>{content}</button></li>
              : <li key={item.id} style={{ "--aq-notification-tone": A[item.tone] }}><article className="aq-notification" data-unread="false">{content}</article></li>;
          })}
        </ul>}
        {!notifications.length && <div className="aq-notification-empty" role="status"><span><Ico n="bell" size={20}/></span><p>As notificações em tempo real ainda não estão disponíveis.</p></div>}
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
    image:    <><rect x={3} y={4} width={18} height={16} rx={2} stroke={c} strokeWidth="1.4" fill="none"/><circle cx={8.5} cy={9} r={1.5} fill={c}/><path d="m4 17 5-5 3 3 3-4 5 6" stroke={c} strokeWidth="1.4" fill="none" strokeLinejoin="round"/></>,
    finance:  <><circle cx={12} cy={12} r={9} stroke={c} strokeWidth="1.4" fill="none"/><path d="M12 7v1.5M12 15.5V17M9.5 10a2.5 2.5 0 0 1 5 0c0 2-5 3-5 5a2.5 2.5 0 0 0 5 0" stroke={c} strokeWidth="1.4" fill="none" strokeLinecap="round"/></>,
    loyalty:  <path d="M12 21.5L5.5 15C3.5 13 3.5 10 5.5 8a4.5 4.5 0 0 1 6.5 1.3A4.5 4.5 0 0 1 18.5 8c2 2 2 5 0 7L12 21.5z" stroke={c} strokeWidth="1.4" fill="none" strokeLinejoin="round"/>,
    waitlist: <><circle cx={12} cy={12} r={9} stroke={c} strokeWidth="1.4" fill="none"/><path d="M12 7v5l3 3" stroke={c} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></>,
    reports:  <><path d="M5 3h10l4 4v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" stroke={c} strokeWidth="1.4" fill="none"/><path d="M8 12h5M8 16h3" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    settings: <><circle cx={12} cy={12} r={3} stroke={c} strokeWidth="1.4" fill="none"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    bell:     <><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" stroke={c} strokeWidth="1.4" fill="none" strokeLinejoin="round"/><path d="M13.7 21a2 2 0 0 1-3.4 0" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    search:   <><circle cx={10} cy={10} r={6} stroke={c} strokeWidth="1.4" fill="none"/><path d="M20 20l-4.3-4.3" stroke={c} strokeWidth="1.4" strokeLinecap="round"/></>,
    plus:     <path d="M12 5v14M5 12h14" stroke={c} strokeWidth="1.4" strokeLinecap="round"/>,
    check:    <path d="M4 12l5 5 9-9" stroke={c} strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round"/>,
    warning:  <><path d="M12 3.5 2.8 20h18.4L12 3.5Z" stroke={c} strokeWidth="1.6" fill="none" strokeLinejoin="round"/><path d="M12 9v5" stroke={c} strokeWidth="1.6" strokeLinecap="round"/><circle cx={12} cy={17.2} r={.9} fill={c}/></>,
    queue:    <><circle cx={8.5} cy={8} r={3} stroke={c} strokeWidth="1.6" fill="none"/><path d="M3 19c0-3 2.2-5 5.5-5s5.5 2 5.5 5M17 6.5a2.5 2.5 0 0 1 0 5M17 14c2.5.2 4 2 4 4" stroke={c} strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round"/></>,
    target:   <><circle cx={12} cy={12} r={9} stroke={c} strokeWidth="1.6" fill="none"/><circle cx={12} cy={12} r={4.5} stroke={c} strokeWidth="1.6" fill="none"/><circle cx={12} cy={12} r={1.4} fill={c}/></>,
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

const MorningBriefing = ({ agenda, navigate, canAccess }) => {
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
              {canAccess(page) && <button type="button" className="aq-btn" onClick={() => navigate(page, id, item.tipo === "vipReativacao" ? "reativacao" : null)}>{label}</button>}
            </div>
          </div>
        );
      })}
      {!suggestions.length && <p className="aq-empty">Nenhuma decisão pendente por aqui.</p>}
    </section>
  );
};

const DailyMetrics = ({ agenda, showRevenue }) => {
  const metrics = [
    ["Horários", agenda.length],
    ["Confirmados", agenda.filter(slot => ["confirmado", "realizado", "presenca_confirmada"].includes(slot.status)).length],
    ["Vagas", agenda.filter(slot => slot.status === "vago").length],
    ...(showRevenue ? [["Faturado", moneyBRL.format(DB._kpis?.faturadoHoje ?? DB.financeiro.hoje.faturado)]] : []),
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
    { id: "flyer", label: "Artes de divulgação", icon: "image" },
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

// Menus refletem os direitos que actionDashboard_ e RBAC devolvem do servidor.
// Telas sem permissão de leitura explícita continuam exclusivas da administração,
// pois requireRole_ as restringe por padrão.
const NAV_PROFILE_ACCESS = {
  dash: ["admin", "recepcao", "barbeiro"],
  finance: ["admin", "recepcao"],
  config: ["admin"],
};
const NAV_REQUIRED_PERMISSION = {
  finance: "verMetricas",
  config: "editarConfig",
};
const PROFILE_LABEL = {
  admin: "Administração",
  recepcao: "Recepção",
  barbeiro: "Barbeiro",
};
const canAccessNavigation = (pageId, session) => {
  if (!ADMIN_NAV.some(group => group.items.some(item => item.id === pageId))) return false;
  if (session?.mode === "demo") return true;
  const profile = session?.perfil;
  if (!Object.prototype.hasOwnProperty.call(PROFILE_LABEL, profile)) return false;
  const allowedProfiles = NAV_PROFILE_ACCESS[pageId] || ["admin"];
  if (!allowedProfiles.includes(profile)) return false;
  if (pageId === "config" && session.permissoes?.editarServicos !== true) return false;
  const permission = NAV_REQUIRED_PERMISSION[pageId];
  return !permission || session?.permissoes?.[permission] === true;
};
const navigationForSession = session => ADMIN_NAV
  .map(group => ({ ...group, items: group.items.filter(item => canAccessNavigation(item.id, session)) }))
  .filter(group => group.items.length > 0);
const pageFromUrl = () => new URLSearchParams(window.location.search).get("page");
const writePageUrl = (pageId, replace = false) => {
  const url = new URL(window.location.href);
  if (pageId) url.searchParams.set("page", pageId);
  else url.searchParams.delete("page");
  if (url.href !== window.location.href) window.history[replace ? "replaceState" : "pushState"](null, "", url);
};
const resolveInitialNavigation = session => {
  const available = navigationForSession(session).flatMap(group => group.items);
  const fallback = available.find(item => item.id === "dash")?.id || available[0]?.id || null;
  const requested = pageFromUrl();
  if (!requested) return { active: fallback, denied: fallback ? null : "dash" };
  return canAccessNavigation(requested, session)
    ? { active: requested, denied: null }
    : { active: null, denied: requested };
};

const Brand = () => (
  <div className="aq-brand"><span className="aq-brand-mark"><Ico n="cut" size={21}/></span>
    <span><strong>AQUINO</strong><small>Barbearia & Estética</small></span>
  </div>
);

const AdminNavigation = ({ active, navigate, groups = ADMIN_NAV }) => (
  <nav aria-label="Seções do painel" className="aq-nav">
    {groups.map(group => (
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

const AccessDeniedPage = ({ target, profile, canReturn, onReturn }) => (
  <div className="aq-page">
    <div className="aq-page-head"><div><h1>Sem acesso a esta área</h1></div></div>
    <Card>
      <div role="alert" style={{ display:"flex", alignItems:"flex-start", gap:S.md }}>
        <Ico n="warning" size={20} color={A.amber}/>
        <div>
          <strong style={{ color:A.textPri, fontSize:13 }}>Acesso não autorizado</strong>
          <p style={{ color:A.textSec, fontSize:12, lineHeight:1.6, margin:"6px 0 0" }}>
            O perfil {PROFILE_LABEL[profile] || "atual"} não tem permissão para abrir “{target}”.
          </p>
        </div>
      </div>
      <div style={{ marginTop:S.lg }}>
        <Btn variant="secondary" onClick={onReturn}>{canReturn ? "Voltar para Hoje" : "Sair e voltar ao acesso"}</Btn>
      </div>
    </Card>
  </div>
);

const AdminAccount = ({ mode, perfil, logout }) => (
  <div className="aq-account">
    <span className="aq-account-avatar" aria-hidden="true">A</span>
    <span><strong>{PROFILE_LABEL[perfil] || (mode === "demo" ? "Aquino Admin" : "Perfil sem acesso")}</strong><small>{mode === "real" ? "Conectado" : "Modo demonstração"}</small></span>
    {mode === "real" && <button className="aq-icon-btn" aria-label="Sair" type="button" onClick={logout}><Ico n="logout" size={18}/></button>}
  </div>
);

const Topbar = ({ title, onSearch, onNotifications, unread, onNew, canCreate = true }) => (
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
      {canCreate && <button className="aq-btn aq-primary aq-topbar-new" type="button" onClick={onNew}><Ico n="plus" size={18}/>Agendar</button>}
    </div>
  </header>
);

const MobileNav = ({ active, navigation, navigate, onNew, onMore, canCreate, canSignOut }) => {
  const availableIds = new Set(navigation.flatMap(group => group.items.map(item => item.id)));
  const shortcuts = [
    ...(availableIds.has("dash") ? [{ id: "dash", label: "Hoje", icon: "sun", action: () => navigate("dash") }] : []),
    ...(availableIds.has("agenda") ? [{ id: "agenda", label: "Agenda", icon: "calendar", action: () => navigate("agenda") }] : []),
    ...(canCreate ? [{ id: "new", label: "Novo", icon: "plus", action: onNew }] : []),
    ...(availableIds.has("clients") ? [{ id: "clients", label: "Clientes", icon: "clients", action: () => navigate("clients") }] : []),
  ];
  const quickIds = new Set(shortcuts.map(item => item.id));
  const hasMore = canSignOut || navigation.some(group => group.items.some(item => !quickIds.has(item.id)));
  if (hasMore) shortcuts.push({ id: "more", label: "Mais", icon: "more", action: onMore });
  if (!shortcuts.length) return null;
  const isMore = hasMore && !!active && !quickIds.has(active);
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
    {slot.recursos?.length > 0 && <small>Recursos {slot.recursos.join(", ")}</small>}
    {slot.intervalo > 0 && !["cancelado", "faltou"].includes(slot.status) && <small>Intervalo após atendimento: {slot.intervalo} min</small>}
    {slot.obs && <small>Obs. {slot.obs}</small>}
  </span>
);

const AgendaDia = ({ agenda, navigate, canOpen }) => (
  <section className="aq-panel" aria-labelledby="aq-today-agenda">
    <header className="aq-section-head">
      <h2 id="aq-today-agenda">Agenda de hoje</h2>
    </header>
    {agenda.map(slot => canOpen ? (
      <button type="button" key={slot.id} className="aq-preview-row" onClick={() => navigate("agenda", slot.id)}>
        <span className="aq-slot-time">{slot.hora}</span><SlotInfo slot={slot}/><SlotStatus slot={slot}/>
      </button>
    ) : (
      <div key={slot.id} className="aq-preview-row">
        <span className="aq-slot-time">{slot.hora}</span><SlotInfo slot={slot}/><SlotStatus slot={slot}/>
      </div>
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
    const data = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    serie.push({ data, dataBR: `${String(d.getDate()).padStart(2,"0")}/${String(d.getMonth()+1).padStart(2,"0")}`,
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

// ─── FINANCEIRO E RELATÓRIOS ──────────────────────────────────────────────
const formatMonth = (month) => {
  const [year, number] = String(month || "").split("-").map(Number);
  return year && number >= 1 && number <= 12
    ? new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(year, number - 1, 1))
    : "Mês atual";
};

const useFinancialData = (days) => {
  const key = useStore(adminKeyStore);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ metrics: null, month: null, pending: ENV.hasBackend, errors: [] });
  useEffect(() => {
    if (!ENV.hasBackend) return;
    let active = true;
    setResult(current => ({ ...current, pending: true, errors: [] }));
    const requests = [
      ["metrics", "indicadores", api.metricas(key, days)],
      ["month", "resumo mensal", api.resumoMensal(key)],
    ];
    Promise.allSettled(requests.map(request => request[2])).then(responses => {
      if (!active) return;
      const updates = { pending: false, errors: [] };
      responses.forEach((response, index) => {
        const [field, label] = requests[index];
        if (response.status === "fulfilled" && response.value?.success === true) updates[field] = response.value;
        else updates.errors.push(label);
      });
      setResult(current => ({ ...current, ...updates }));
    });
    return () => { active = false; };
  }, [key, days, attempt]);
  return { ...result, retry: () => setAttempt(value => value + 1) };
};

const BusinessPanel = ({ title, description, action, className = "", children }) => (
  <ShadcnCard className={`aq-business-panel ${className}`}>
    <ShadcnCardHeader className="aq-business-card-head">
      <div className="aq-shadcn-card-heading">
        <h2>{title}</h2>
        {description && <ShadcnCardDescription>{description}</ShadcnCardDescription>}
      </div>
      {action}
    </ShadcnCardHeader>
    <ShadcnCardContent>{children}</ShadcnCardContent>
  </ShadcnCard>
);

const BusinessMetrics = ({ items, label }) => (
  <dl className="aq-business-metrics" aria-label={label}>
    {items.map(({ label: name, value, detail }, index) => (
      <div key={name} data-lead={index === 0}>
        <dt>{name}</dt><dd>{value ?? "—"}</dd>
        {detail && <dd className="aq-business-metric-detail">{detail}</dd>}
      </div>
    ))}
  </dl>
);

const BusinessLoadState = ({ pending, errors, retry }) => (
  pending ? <p className="aq-business-note" role="status">Consultando o servidor…</p>
    : errors.length > 0 && <div className="aq-business-note aq-business-notice" role="alert">
      <span>Não foi possível atualizar {errors.join(" e ")}.</span>
      <button type="button" className="aq-btn" onClick={retry}>Tentar novamente</button>
    </div>
);

const financeDay = (date) => date.split("-").reverse().join("/");
const financeAmounts = ["recebido", "saidas", "agendaPrevista", "fiadoAberto"];

function demoFinanceiro(days) {
  const serie = serieDemoMetricas(days).serie.map(day => ({
    data: day.data, recebido: day.faturamento, saidas: Math.round(day.faturamento * 0.2),
    agendaPrevista: day.agendamentos * 10, fiadoAberto: 0,
  }));
  const totais = Object.fromEntries(financeAmounts.map(field => [field, serie.reduce((sum, day) => sum + day[field], 0)]));
  totais.saldo = totais.recebido - totais.saidas;
  totais.previsto = totais.agendaPrevista + totais.fiadoAberto;
  return { inicio: serie[0].data, fim: serie.at(-1).data, totais, serie, pendencias: 0 };
}

function useCashMetrics(days) {
  const key = useStore(adminKeyStore);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const request = useMemo(() => ({ key, days, attempt }), [key, days, attempt]);
  useEffect(() => {
    if (!ENV.hasBackend) return;
    const { key, days } = request;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let active = true;
    api.metricasFinanceiras(key, days, controller.signal).then(data => {
      const valid = data?.success === true && data.dias === days && data.serie?.length === days
        && data.inicio === data.serie[0]?.data && data.fim === data.serie.at(-1)?.data && typeof data.fuso === "string"
        && [...financeAmounts, "saldo", "previsto"].every(field => Number.isFinite(data.totais?.[field]))
        && data.serie.every(day => /^\d{4}-\d{2}-\d{2}$/.test(day?.data)
          && financeAmounts.every(field => Number.isFinite(day[field])));
      if (active) setResult({ request, data: valid ? data : null });
    }).catch(() => {
      if (active) setResult({ request, data: null });
    }).finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [request]);

  if (!ENV.hasBackend) return { data: demoFinanceiro(days) };
  const current = result?.request === request;
  return {
    pending: !current,
    data: current ? result.data : null,
    errors: current && !result.data ? ["o Financeiro"] : [],
    retry: () => setAttempt(value => value + 1),
  };
}

const DailyCash = ({ entries }) => {
  const [active, setActive] = useState(null);
  const plot = useRef(null);
  useEffect(() => {
    plot.current.scrollLeft = plot.current.scrollWidth;
  }, []);
  const maximum = Math.max(1, ...entries.map(entry => Math.max(entry.recebido, entry.saidas)));
  const latestMovement = entries.reduce((latest, day) => day.recebido || day.saidas ? day : latest, entries[0]);
  const selected = entries.find(entry => entry.data === active) ?? latestMovement;
  return (
    <BusinessPanel title="Movimentação por dia">
      <div className="aq-weekly-readout" aria-live="polite">
        <span>{financeDay(selected.data)}</span>
        <span className="aq-finance-readout">
          <span>Recebido <strong>{moneyBRL.format(selected.recebido)}</strong></span>
          <span>Saídas <strong>{moneyBRL.format(selected.saidas)}</strong></span>
        </span>
      </div>
      <div ref={plot} className="aq-weekly-plot" role="group" aria-label="Recebimentos e saídas por dia">
        {entries.map(({ data, recebido, saidas }) => (
          <button type="button" key={data} className="aq-weekly-day" aria-pressed={data === selected.data}
            aria-label={`${financeDay(data)}, recebido ${moneyBRL.format(recebido)}, saídas ${moneyBRL.format(saidas)}`}
            onFocus={() => setActive(data)} onClick={() => setActive(data)}>
            <span className="aq-weekly-track" aria-hidden="true">
              <span className="aq-weekly-fill" style={{ height: `${(recebido / maximum) * 100}%` }}/>
              <span className="aq-weekly-fill aq-finance-outflow" style={{ height: `${(saidas / maximum) * 100}%` }}/>
            </span>
            <span>{financeDay(data).slice(0, 5)}</span>
          </button>
        ))}
      </div>
    </BusinessPanel>
  );
};

const FinanceiroPage = () => {
  const [days, setDays] = useState(7);
  const { data, pending, errors, retry } = useCashMetrics(days);
  const cashMovement = data && (data.totais.recebido > 0 || data.totais.saidas > 0);

  return (
    <div className="aq-page aq-business">
      <header className="aq-page-head"><div>
        <h1>Financeiro</h1>
        <p>{ENV.hasBackend ? "Origem dos dados · Comandas, Caixa, Financeiro e Agendamentos" : "Dados de demonstração"}</p>
      </div></header>
      <div className="aq-business-actions">
        <label htmlFor="finance-period">Período</label>
        <select id="finance-period" className="aq-input aq-finance-period" value={days} onChange={event => setDays(Number(event.target.value))}>
          {[7, 30, 90].map(value => <option key={value} value={value}>Últimos {value} dias</option>)}
        </select>
      </div>
      <BusinessLoadState pending={pending} errors={errors ?? []} retry={retry}/>
      {data && <>
        <p className="aq-business-note" role="status">{financeDay(data.inicio)} a {financeDay(data.fim)}{data.fuso && ` · ${data.fuso}`}</p>
        <BusinessMetrics label="Indicadores financeiros do período" items={[
          { label:"Recebido", value:moneyBRL.format(data.totais.recebido) },
          { label:"Saídas", value:moneyBRL.format(data.totais.saidas), detail:"Inclui sangrias e estornos" },
          { label:"Saldo da movimentação", value:moneyBRL.format(data.totais.saldo), detail:"Recebido menos saídas" },
          { label:"Previsto a receber", value:moneyBRL.format(data.totais.previsto),
            detail:`Agenda ${moneyBRL.format(data.totais.agendaPrevista)} · Fiado em aberto ${moneyBRL.format(data.totais.fiadoAberto)}` },
        ]}/>
        {data.pendencias > 0 && <p className="aq-business-note">Há registros que precisam de conciliação por falta de data ou valor confirmado.</p>}
        {cashMovement
          ? <DailyCash key={days} entries={data.serie}/>
          : <BusinessPanel title="Movimentação por dia"><p className="aq-business-note" role="status">Nenhuma entrada ou saída registrada no período.</p></BusinessPanel>}
      </>}
    </div>
  );
};

// ─── AGENDA PAGE ──────────────────────────────────────────────────────────
const NOVO_AGENDAMENTO_ETAPAS = [
  { id:"cliente", titulo:"Cliente" },
  { id:"servico", titulo:"Serviço" },
  { id:"profissional", titulo:"Profissional" },
  { id:"data", titulo:"Data" },
  { id:"horario", titulo:"Horário" },
  { id:"resumo", titulo:"Resumo" },
];

const NewAppointment = ({ onClose, time }) => {
  const toast = useToast();
  const live = useLive();
  const configLocal = useStore(configStore) || DEFAULT_CONFIG;
  const [catalogo, setCatalogo] = useState(null);
  const [erroCatalogo, setErroCatalogo] = useState("");
  const [consulta, setConsulta] = useState(null);
  const [revisao, atualizarHorarios] = useState(0);
  const [etapa, setEtapa] = useState(0);
  const [erroEtapa, setErroEtapa] = useState(null);
  const [erroConfirmacao, setErroConfirmacao] = useState("");
  const [novoEnviando, setNovoEnviando] = useState(false);
  const [novoForm, setNovoForm] = useState({ nome:"", telefone:"", servId:"", barbeiroId:"", data:"", hora:"" });
  const headingRef = useRef(null);
  const previousStep = useRef(0);
  const fieldsRef = useRef({});
  const enviandoRef = useRef(false);
  const horaInicialRef = useRef(time || "");
  const requestIdRef = useRef("");
  if (!requestIdRef.current) requestIdRef.current = "adm_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
  const setNF = patch => {
    setNovoForm(form => ({ ...form, ...patch }));
    setErroEtapa(null);
    setErroConfirmacao("");
  };
  const { servId, barbeiroId, data, hora } = novoForm;
  const conf = ENV.hasBackend ? catalogo : configLocal;
  const servicos = (conf?.servicos || []).filter(servico => servico.ativo !== false);
  const sv = servicos.find(servico => String(servico.id) === servId);
  const preview = sv && valoresServico(sv, barbeiroId);
  const chave = JSON.stringify([data, servId, barbeiroId, revisao]);
  const resposta = consulta?.chave === chave ? consulta : null;
  const slotsDemo = useMemo(
    () => preview && data ? horariosDemo(data, preview.duracao, conf) : [],
    [data, preview?.duracao, conf],
  );
  const slots = ENV.hasBackend ? resposta?.slots || [] : slotsDemo;
  const cotacao = resposta?.cotacao;
  const valores = cotacao || preview;
  const profissional = (conf?.barbeiros || []).find(item => String(item.id) === barbeiroId);
  const etapaAtual = NOVO_AGENDAMENTO_ETAPAS[etapa];
  const etapaFinal = NOVO_AGENDAMENTO_ETAPAS.length - 1;
  const erroEtapaId = "novo-agendamento-erro-" + etapa;
  const carregandoHorarios = ENV.hasBackend && !!data && !!servId && !resposta;

  useEffect(() => {
    if (previousStep.current !== etapa) headingRef.current?.focus({ preventScroll:true });
    previousStep.current = etapa;
  }, [etapa]);

  useEffect(() => {
    if (!ENV.hasBackend) return;
    let ativa = true;
    api.getConfig().then(respostaConfig => {
      if (!respostaConfig?.config || !Array.isArray(respostaConfig.config.servicos)) throw new Error();
      if (ativa) setCatalogo(respostaConfig.config);
    }).catch(() => {
      if (ativa) setErroCatalogo("Não foi possível carregar o catálogo. Feche o formulário e tente novamente.");
    });
    return () => { ativa = false; };
  }, []);

  useEffect(() => {
    if (!ENV.hasBackend || !data || !servId) return;
    let ativa = true;
    api.slotsManual(adminKeyStore.get(), { data, barbeiroId, servicos:[{ id:servId }] }).then(respostaSlots => {
      if (!respostaSlots?.cotacao || !Array.isArray(respostaSlots.slots)) {
        const message = respostaSlots?.error === "Ação não reconhecida" ? "" : respostaSlots?.error;
        throw new Error(message || "O servidor precisa da atualização de horários por profissional.");
      }
      if (ativa) setConsulta({ chave, slots:respostaSlots.slots, cotacao:respostaSlots.cotacao, motivo:respostaSlots.motivo });
    }).catch(errorConsulta => {
      if (ativa) setConsulta({ chave, error:errorConsulta.message || "Não foi possível consultar os horários." });
    });
    return () => { ativa = false; };
  }, [chave, data, servId, barbeiroId]);

  useEffect(() => {
    if (!hora || !data || !servId) return;
    if (ENV.hasBackend && !resposta) return;
    if (!slots.includes(hora)) setNovoForm(form => ({ ...form, hora:"" }));
  }, [hora, data, servId, chave, resposta?.chave, slots]);

  const mudarAgenda = patch => {
    const mudouData = Object.prototype.hasOwnProperty.call(patch, "data");
    const horaPreservada = mudouData && !data && patch.data ? horaInicialRef.current : "";
    if (mudouData) horaInicialRef.current = "";
    setNovoForm(form => ({ ...form, ...patch, hora:horaPreservada }));
    setErroEtapa(null);
    setErroConfirmacao("");
    setConsulta(null);
    atualizarHorarios(revisaoAtual => revisaoAtual + 1);
  };
  const exibirErroEtapa = (message, field) => {
    setErroEtapa({ message, field });
    if (field) requestAnimationFrame(() => {
      const control = fieldsRef.current[field];
      if (control && !control.disabled) control.focus();
    });
  };
  const avancarEtapa = () => {
    setErroEtapa(null);
    setErroConfirmacao("");
    if (etapaAtual.id === "cliente") {
      if (!novoForm.nome.trim()) return exibirErroEtapa("Informe o nome do cliente.", "nome");
      if (!novoForm.telefone.trim()) return exibirErroEtapa("Informe o telefone ou WhatsApp do cliente.", "telefone");
    }
    if (etapaAtual.id === "servico" && !sv) return exibirErroEtapa("Escolha um serviço.", "servico");
    if (etapaAtual.id === "data" && !data) return exibirErroEtapa("Escolha uma data.", "data");
    if (etapaAtual.id === "horario" && !slots.includes(hora)) {
      return exibirErroEtapa("Escolha um horário disponível para continuar.", slots.length ? "hora" : null);
    }
    setEtapa(etapaAtualIndex => Math.min(etapaFinal, etapaAtualIndex + 1));
  };
  const voltarEtapa = () => {
    setErroEtapa(null);
    setErroConfirmacao("");
    setEtapa(etapaAtualIndex => Math.max(0, etapaAtualIndex - 1));
  };
  const handleNovoSubmit = async event => {
    event?.preventDefault();
    if (etapa < etapaFinal) {
      avancarEtapa();
      return;
    }
    if (enviandoRef.current) return;
    setErroConfirmacao("");
    if (!sv || !data || !slots.includes(hora)) {
      setEtapa(NOVO_AGENDAMENTO_ETAPAS.findIndex(item => item.id === "horario"));
      exibirErroEtapa("Esse horário não está disponível. Escolha outro horário.", slots.length ? "hora" : null);
      return;
    }
    if (!ENV.hasBackend) {
      setErroConfirmacao("Modo demonstração: nenhum agendamento foi gravado. Conecte o painel para confirmar uma reserva.");
      return;
    }
    if (!cotacao) {
      setEtapa(NOVO_AGENDAMENTO_ETAPAS.findIndex(item => item.id === "horario"));
      exibirErroEtapa("A cotação precisa ser atualizada. Consulte os horários e escolha novamente.", null);
      setConsulta(null);
      atualizarHorarios(revisaoAtual => revisaoAtual + 1);
      return;
    }
    enviandoRef.current = true;
    setNovoEnviando(true);
    try {
      const respostaAgendamento = await api.agendarManual(adminKeyStore.get(), {
        nome:novoForm.nome.trim(), telefone:novoForm.telefone.trim(),
        data, horario:hora, servico:{ id:sv.id }, barbeiroId,
        requestId:requestIdRef.current,
        cotacao:{ preco:cotacao.preco, duracao:cotacao.duracao, intervalo:cotacao.intervalo },
      });
      if (respostaAgendamento?.success) {
        toast("Agendamento criado: " + novoForm.nome.trim() + " · " + data + " " + hora + " ✓ (recarregue p/ ver na agenda)", A.green, "check");
        onClose();
      } else {
        const message = respostaAgendamento?.error || "Não foi possível criar o agendamento.";
        if (/horário não disponível|preço ou a duração mudou|consulte os horários novamente/i.test(message)) {
          setNovoForm(form => ({ ...form, hora:"" }));
          setEtapa(NOVO_AGENDAMENTO_ETAPAS.findIndex(item => item.id === "horario"));
          setErroEtapa({ message:message + " Escolha outro horário disponível.", field:null });
          setConsulta(null);
          atualizarHorarios(revisaoAtual => revisaoAtual + 1);
        } else {
          setErroConfirmacao(message);
        }
      }
    } catch(error) {
      setErroConfirmacao("Falha de rede. Confira a conexão e tente novamente.");
    } finally {
      enviandoRef.current = false;
      setNovoEnviando(false);
    }
  };

  const vincularCampo = nome => node => { fieldsRef.current[nome] = node; };
  const erroDoCampo = nome => erroEtapa?.field === nome;
  const descricaoErroDoCampo = nome => erroDoCampo(nome) ? erroEtapaId : undefined;
  const dataResumo = data
    ? new Date(data + "T12:00:00").toLocaleDateString("pt-BR", { weekday:"long", day:"2-digit", month:"long", year:"numeric" })
    : "—";

  let conteudoEtapa;
  if (etapaAtual.id === "cliente") {
    conteudoEtapa = <>
      <h3 className="aq-booking-step-title" id={"novo-agendamento-titulo-" + etapa} data-stage-heading ref={headingRef} tabIndex={-1}>Dados do cliente</h3>
      <p className="aq-booking-step-copy">Informe quem ficará vinculado a esta reserva.</p>
      <div className="aq-form-grid">
        <label>Nome do cliente<input ref={vincularCampo("nome")} className="aq-input" name="nome" autoComplete="name" required data-initial-focus
          value={novoForm.nome} aria-invalid={erroDoCampo("nome") || undefined} aria-describedby={descricaoErroDoCampo("nome")}
          onChange={event => setNF({ nome:event.target.value })}/></label>
        <label>Telefone / WhatsApp<input ref={vincularCampo("telefone")} className="aq-input" type="tel" name="telefone" autoComplete="tel" required
          value={novoForm.telefone} aria-invalid={erroDoCampo("telefone") || undefined} aria-describedby={descricaoErroDoCampo("telefone")}
          onChange={event => setNF({ telefone:event.target.value })}/></label>
      </div>
    </>;
  } else if (etapaAtual.id === "servico") {
    conteudoEtapa = <>
      <h3 className="aq-booking-step-title" id={"novo-agendamento-titulo-" + etapa} data-stage-heading ref={headingRef} tabIndex={-1}>Escolha o serviço</h3>
      <p className="aq-booking-step-copy">O preço e a duração seguem o catálogo atual.</p>
      {ENV.hasBackend && !catalogo && !erroCatalogo && <p className="aq-booking-inline-note" role="status">Carregando catálogo…</p>}
      {erroCatalogo && <p className="aq-form-error" role="alert">{erroCatalogo}</p>}
      <label>Serviço<select ref={vincularCampo("servico")} className="aq-input" name="servico" required value={servId}
        aria-invalid={erroDoCampo("servico") || undefined} aria-describedby={descricaoErroDoCampo("servico")}
        onChange={event => mudarAgenda({ servId:event.target.value })}>
        <option value="">Selecione um serviço</option>
        {servicos.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}
      </select></label>
      {sv && valores && <p className="aq-booking-quote" role="status"><strong>{moneyBRL.format(valores.preco)}</strong><span>{valores.duracao} min</span></p>}
      {!servicos.length && !erroCatalogo && <p className="aq-booking-inline-note" role="status">Nenhum serviço ativo está disponível no catálogo.</p>}
    </>;
  } else if (etapaAtual.id === "profissional") {
    conteudoEtapa = <>
      <h3 className="aq-booking-step-title" id={"novo-agendamento-titulo-" + etapa} data-stage-heading ref={headingRef} tabIndex={-1}>Escolha o profissional</h3>
      <p className="aq-booking-step-copy">A escolha é opcional. Você também pode deixar o profissional em aberto.</p>
      <label>Profissional<select className="aq-input" name="barbeiroId" value={barbeiroId} onChange={event => mudarAgenda({ barbeiroId:event.target.value })}>
        <option value="">Sem profissional definido</option>
        {(conf?.barbeiros || []).filter(item => item.ativo !== false).map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}
      </select></label>
    </>;
  } else if (etapaAtual.id === "data") {
    conteudoEtapa = <>
      <h3 className="aq-booking-step-title" id={"novo-agendamento-titulo-" + etapa} data-stage-heading ref={headingRef} tabIndex={-1}>Escolha a data</h3>
      <p className="aq-booking-step-copy">A disponibilidade será consultada para o serviço e profissional selecionados.</p>
      <label>Data<input ref={vincularCampo("data")} className="aq-input" type="date" name="data" required value={data}
        aria-invalid={erroDoCampo("data") || undefined} aria-describedby={descricaoErroDoCampo("data")}
        onChange={event => mudarAgenda({ data:event.target.value })}/></label>
    </>;
  } else if (etapaAtual.id === "horario") {
    conteudoEtapa = <>
      <h3 className="aq-booking-step-title" id={"novo-agendamento-titulo-" + etapa} data-stage-heading ref={headingRef} tabIndex={-1}>Escolha o horário</h3>
      <p className="aq-booking-step-copy">{dataResumo}{valores ? " · " + valores.duracao + " min" : ""}</p>
      {carregandoHorarios && <p className="aq-booking-inline-note" role="status">Consultando horários…</p>}
      {resposta?.error && <div className="aq-booking-query-error" role="alert" id="novo-agendamento-erro-consulta">
        <span>{resposta.error}</span>
        <button className="aq-btn" type="button" onClick={() => { setErroEtapa(null); setConsulta(null); atualizarHorarios(revisaoAtual => revisaoAtual + 1); }}>Tentar novamente</button>
      </div>}
      {data && servId && !carregandoHorarios && !resposta?.error && !slots.length && <p className="aq-booking-inline-note" role="status">{resposta?.motivo || "Sem horários disponíveis nessa data."} Volte para escolher outro dia.</p>}
      <label>Horário<select ref={vincularCampo("hora")} className="aq-input" name="hora" required value={slots.includes(hora) ? hora : ""}
        disabled={carregandoHorarios || !!resposta?.error || !slots.length}
        aria-invalid={erroDoCampo("hora") || undefined}
        aria-describedby={[descricaoErroDoCampo("hora"), resposta?.error ? "novo-agendamento-erro-consulta" : undefined].filter(Boolean).join(" ") || undefined}
        onChange={event => setNF({ hora:event.target.value })}>
        <option value="">Selecione um horário</option>
        {slots.map(slot => <option key={slot} value={slot}>{slot}</option>)}
      </select></label>
    </>;
  } else {
    conteudoEtapa = <>
      <h3 className="aq-booking-step-title" id={"novo-agendamento-titulo-" + etapa} data-stage-heading ref={headingRef} tabIndex={-1}>Confira os dados da reserva</h3>
      <p className="aq-booking-step-copy">Revise as escolhas antes de confirmar.</p>
      <dl className="aq-booking-summary">
        <div><dt>Cliente</dt><dd>{novoForm.nome.trim()}<small>{novoForm.telefone.trim()}</small></dd></div>
        <div><dt>Serviço</dt><dd>{sv?.nome || "—"}</dd></div>
        <div><dt>Profissional</dt><dd>{profissional?.nome || "Sem profissional definido"}</dd></div>
        <div><dt>Data e horário</dt><dd>{dataResumo}<small>{hora || "—"}</small></dd></div>
        <div className="aq-booking-summary-total"><dt>Valor e duração</dt><dd>{valores ? moneyBRL.format(valores.preco) + " · " + valores.duracao + " min" : "Cotação indisponível"}</dd></div>
      </dl>
      {erroConfirmacao && <p className="aq-form-error" role="alert">{erroConfirmacao}</p>}
    </>;
  }

  return (
    <AdminDialog title="Novo agendamento" variant="aq-form-dialog" onClose={onClose} busy={novoEnviando}>
      <form className="aq-booking-form" noValidate onSubmit={handleNovoSubmit}>
        <div className="aq-dialog-body">
          <div className="aq-booking-progress">
            <div><span>Etapa {etapa + 1} de {NOVO_AGENDAMENTO_ETAPAS.length}</span><strong>{etapaAtual.titulo}</strong></div>
            <progress max={NOVO_AGENDAMENTO_ETAPAS.length} value={etapa + 1} aria-label={"Etapa " + (etapa + 1) + " de " + NOVO_AGENDAMENTO_ETAPAS.length + ": " + etapaAtual.titulo}/>
          </div>
          <p className="aq-form-note">{ENV.hasBackend
            ? (live.perfil === "admin" ? "Agendamento manual, sem cobrança de sinal." : "O sinal segue as regras do agendamento online.")
            : "Modo demonstração: use dados fictícios. A reserva não será gravada."}</p>
          <section className="aq-booking-step" aria-labelledby={"novo-agendamento-titulo-" + etapa}>
            {conteudoEtapa}
            {erroEtapa?.message && <p className="aq-form-error" id={erroEtapaId} role="alert">{erroEtapa.message}</p>}
          </section>
        </div>
        <div className="aq-dialog-footer">
          <div className="aq-booking-actions">
            <button className="aq-btn" type="button" onClick={onClose} disabled={novoEnviando}>Cancelar</button>
            <div className="aq-booking-actions-next">
              {etapa > 0 && <button className="aq-btn" type="button" onClick={voltarEtapa} disabled={novoEnviando}>Voltar</button>}
              {etapa < etapaFinal
                ? <button className="aq-btn aq-primary" type="button" onClick={avancarEtapa}>Continuar</button>
                : <button className="aq-btn aq-primary" type="button" onClick={() => { void handleNovoSubmit(); }} disabled={novoEnviando}>{novoEnviando ? "Agendando…" : "Confirmar agendamento"}</button>}
            </div>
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
      if (r?.success) {
        setAgendaState(prev => r.naAgendaHoje
          ? prev.map(x => x.id === s.id ? { ...x, hora:r.horario, status:r.status, recursos:r.recursos } : x)
            .sort((a,b) => String(a.hora).localeCompare(String(b.hora)))
          : prev.filter(x => x.id !== s.id));
        toast(`${s.nome} reagendado para ${data} às ${hora}`, A.cyan, "calendar");
      } else toast(r?.error || "Não foi possível reagendar", A.amber, "warning");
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
  const registrarComparecimento = async (s, falta) => {
    const status = falta ? "faltou" : "realizado";
    const mensagem = falta ? "Falta registrada" : "Atendimento concluído";
    if (!ENV.hasBackend) {
      setAgendaState(prev => prev.map(x => x.id === s.id ? { ...x, status } : x));
      toast(mensagem + " (demo)", A.green, "check");
      return;
    }
    if (falta && !window.confirm(`Registrar falta de ${s.nome} às ${s.hora}?`)) return;
    try {
      const action = falta ? api.marcarFalta : api.concluirAtendimento;
      const r = await action(adminKeyStore.get(), s.id);
      if (!r?.success) {
        toast(r?.error || "Não foi possível registrar o comparecimento", A.amber, "warning");
        return;
      }
      aplicarComparecimento(r, s.id);
      setAgendaState(prev => prev.map(x => x.id === s.id ? { ...x, status:r.status } : x));
      toast(mensagem, A.green, "check");
    } catch {
      toast("Falha de rede ao registrar o comparecimento", A.red, "warning");
    }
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

  const canMarkAttendance = slot => ["confirmado", "presenca_confirmada", "risco"].includes(slot.status);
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
                      aria-label={`Concluir atendimento de ${slot.nome}`} onClick={() => perform(s => registrarComparecimento(s, false), slot)}><Ico n="check" size={17}/>Concluir</button>}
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
          <p className="aq-form-note">{viewingSlot.hora} · {viewingSlot.servico} · ID {viewingSlot.id}</p>
          <div className="aq-action-list">
            <button className="aq-btn" type="button" onClick={() => perform(handleReagendar, viewingSlot)}>Reagendar</button>
            {viewingSlot.status === "risco" && <button className="aq-btn" type="button" disabled={sinaisAtivos[viewingSlot.id]}
              onClick={() => perform(slot => handleSinal(slot, DB.clientes.find(client => client.id === slot.clienteId)), viewingSlot)}>
              {sinaisAtivos[viewingSlot.id] ? "Sinal enviado" : "Solicitar sinal"}
            </button>}
            {viewingSlot.sinalStatus === "pago" && <button className="aq-btn" type="button" onClick={() => perform(handleEstornar, viewingSlot)}>Estornar sinal</button>}
            {canMarkAttendance(viewingSlot) && <button className="aq-btn" type="button" onClick={() => perform(s => registrarComparecimento(s, true), viewingSlot)}>Registrar falta</button>}
            <button className="aq-btn aq-danger" type="button" onClick={() => perform(handleCancelar, viewingSlot)}>Cancelar atendimento</button>
          </div>
        </div>
      </AdminDialog>}
    </div>
  );
};

const ORIGEM_CLIENTE_OPTIONS = [
  ["portal", "Portal"], ["indicacao", "Indicação"], ["instagram", "Instagram"], ["google", "Google"],
  ["whatsapp", "WhatsApp"], ["presencial", "Presencial"], ["painel", "Painel"],
  ["importacao", "Importação"], ["outro", "Outro"],
];
const ORIGEM_CLIENTE_LABEL = Object.fromEntries(ORIGEM_CLIENTE_OPTIONS);

const ClientesPage = ({ initialFilter = "todos" }) => {
  const toast = useToast();
  const live = useLive();
  const canReview = ENV.hasBackend && live.mode === "real" && live.perfil === "admin";
  const [filter, setFilter] = useState(initialFilter);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [cliTab, setCliTab] = useState("ficha");
  const [importOpen, setImportOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importEnviando, setImportEnviando] = useState(false);
  const [importError, setImportError] = useState("");
  const [importStatus, setImportStatus] = useState("");
  const [clientAction, setClientAction] = useState(null);
  const [clientFeedback, setClientFeedback] = useState(null);
  const [origemForm, setOrigemForm] = useState("");
  const [codigoIndicador, setCodigoIndicador] = useState("");
  const [origemDias, setOrigemDias] = useState(30);
  const [origemResumo, setOrigemResumo] = useState(null);
  const [origemResumoErro, setOrigemResumoErro] = useState("");
  const [origemResumoLoading, setOrigemResumoLoading] = useState(false);
  const searchRef = useRef(null);
  const searchId = useId();
  const origemPeriodId = useId();
  const origemSelectId = useId();
  const codigoIndicadorId = useId();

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
  const loadOrigemResumo = useCallback(async (dias) => {
    if (!canReview) return;
    setOrigemResumo(null);
    setOrigemResumoLoading(true);
    setOrigemResumoErro("");
    try {
      const result = await api.clienteIndicacaoResumo(adminKeyStore.get(), dias);
      if (result?.success) setOrigemResumo(result);
      else setOrigemResumoErro("Não foi possível consultar as origens. Confira a conexão e tente novamente.");
    } catch {
      setOrigemResumoErro("Falha de conexão ao consultar as origens. Tente novamente.");
    } finally {
      setOrigemResumoLoading(false);
    }
  }, [canReview]);
  useEffect(() => { void loadOrigemResumo(origemDias); }, [loadOrigemResumo, origemDias]);
  useEffect(() => {
    setOrigemForm(sel?.origem || "");
    setCodigoIndicador("");
  }, [sel?.id, sel?.origem]);
  const openClient = client => {
    setClientFeedback(null);
    setCliTab("ficha");
    setOrigemForm(client.origem || "");
    setCodigoIndicador("");
    setSelected(client.id);
  };
  const refreshAfterMerge = async () => {
    const result = await api.dashboard(adminKeyStore.get());
    if (!result?.success || !result.autenticado) throw new Error("Falha ao atualizar clientes");
    liveDataStore.set(adaptDashboard(result));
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

  const handleOrigemSalvar = async () => {
    if (clientAction || !canReview) return;
    setClientAction("origin");
    giveFeedback("pending", "Salvando a origem do cadastro…");
    try {
      const result = await api.clienteOrigemAtualizar(
        adminKeyStore.get(), sel.id, origemForm, codigoIndicador.trim(),
      );
      if (result?.success) {
        refreshClientLocally(clients => clients.map(client => String(client.id) === String(sel.id)
          ? { ...client, origem:result.origem || "", origemEm:result.origemEm || "", temIndicacao:!!result.temIndicacao }
          : client));
        setCodigoIndicador("");
        giveFeedback("success", result.unchanged ? "A origem já estava atualizada." : "Origem do cadastro atualizada.");
        void loadOrigemResumo(origemDias);
      } else {
        const messages = {
          codigo_indicacao_invalido: "Código inválido, indisponível ou pertencente a este cadastro. Confira o código e tente novamente.",
          origem_invalida: "Escolha uma origem disponível.",
          cadastro_indisponivel: "Este cadastro não está mais disponível. Atualize a base e tente novamente.",
          estrutura_origem_clientes_incompativel: "A estrutura da planilha de clientes tem colunas ocupadas. Revise-a antes de salvar.",
        };
        giveFeedback("error", messages[result?.code] || "Não foi possível salvar a origem. Confira os dados e tente novamente.");
      }
    } catch {
      giveFeedback("error", "Falha de conexão ao salvar a origem. Confira a internet e tente novamente.");
    } finally {
      setClientAction(null);
    }
  };

  const handleCodigoIndicacao = async () => {
    if (clientAction || !canReview) return;
    setClientAction("referral-code");
    giveFeedback("pending", "Preparando o código de indicação…");
    try {
      const result = await api.clienteCodigoIndicacao(adminKeyStore.get(), sel.id);
      if (result?.success && result.codigo) {
        refreshClientLocally(clients => clients.map(client => String(client.id) === String(sel.id)
          ? { ...client, codigoIndicacao:result.codigo }
          : client));
        giveFeedback("success", "Código pronto para compartilhar com novos clientes.");
      } else giveFeedback("error", "Não foi possível gerar o código. Confira a conexão e tente novamente.");
    } catch {
      giveFeedback("error", "Falha de conexão ao preparar o código. Tente novamente.");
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
        <div className="aq-clients-head-actions">
          {canReview && <button className="aq-btn" type="button" onClick={() => setMergeOpen(true)}>Revisar duplicatas</button>}
          <button className="aq-btn aq-primary" type="button" onClick={() => { setImportError(""); setImportStatus(""); setImportOpen(true); }}>
            <Ico n="plus" size={17}/> Importar CSV colado
          </button>
        </div>
      </header>

        <ShadcnCard size="sm" className="aq-clients-summary-card" role="region" aria-label="Resumo da base de clientes">
        <dl className="aq-clients-summary">
          {summary.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
        </dl>
      </ShadcnCard>

      {canReview && <ShadcnCard size="sm" className="aq-clients-origin-card" role="region" aria-labelledby="aq-clients-origin-title">
        <ShadcnCardHeader className="aq-clients-origin-header">
          <div className="aq-shadcn-card-heading">
            <ShadcnCardTitle id="aq-clients-origin-title">Origem dos cadastros</ShadcnCardTitle>
            <ShadcnCardDescription>Resumo por canal, sem nomes ou contatos de quem indicou.</ShadcnCardDescription>
          </div>
          <label className="aq-clients-origin-period" htmlFor={origemPeriodId}>
            Período
            <select id={origemPeriodId} className="aq-input" value={origemDias}
              onChange={event => setOrigemDias(Number(event.target.value))}>
              <option value={7}>Últimos 7 dias</option>
              <option value={30}>Últimos 30 dias</option>
              <option value={90}>Últimos 90 dias</option>
              <option value={365}>Últimos 365 dias</option>
            </select>
          </label>
        </ShadcnCardHeader>
        <ShadcnCardContent>
          {origemResumoLoading && <p className="aq-clients-origin-state" role="status">Consultando atribuições…</p>}
          {origemResumoErro && <p className="aq-clients-feedback aq-clients-feedback-error" role="alert">{origemResumoErro}</p>}
          {origemResumo && !origemResumoErro && <>
            <p className="aq-clients-origin-range">{origemResumo.inicio?.split("-").reverse().join("/")} a {origemResumo.fim?.split("-").reverse().join("/")}</p>
            <dl className="aq-clients-origin-grid">
              <div><dt>Total atribuído no período</dt><dd>{origemResumo.total}</dd></div>
              {origemResumo.canais.map(canal => <div key={canal.origem}>
                <dt>{ORIGEM_CLIENTE_LABEL[canal.origem] || canal.rotulo}</dt><dd>{canal.total}</dd>
              </div>)}
              <div className="aq-clients-origin-legacy"><dt>Cadastros ativos antigos sem origem</dt><dd>{origemResumo.semOrigemLegada}</dd></div>
            </dl>
          </>}
        </ShadcnCardContent>
      </ShadcnCard>}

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
            <button type="button" className="aq-btn" aria-pressed={cliTab === "historico"} onClick={() => setCliTab("historico")}>Histórico{canReview ? "" : ` (${sel.historico?.length || 0})`}</button>
            {canReview && <button type="button" className="aq-btn" aria-pressed={cliTab === "comandas"} onClick={() => setCliTab("comandas")}>Comandas</button>}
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

            {canReview && <section className="aq-clients-origin-editor" aria-labelledby="aq-clients-origin-editor-title">
              <div>
                <h3 id="aq-clients-origin-editor-title">Origem e indicação</h3>
                <dl className="aq-clients-origin-profile">
                  <div><dt>Canal registrado</dt><dd>{ORIGEM_CLIENTE_LABEL[sel.origem] || "Não informado (cadastro anterior)"}</dd></div>
                  <div><dt>Atribuição de indicação</dt><dd>{sel.temIndicacao ? "Código válido associado" : "Sem indicação associada"}</dd></div>
                </dl>
                {sel.temIndicacao && <p className="aq-clients-origin-note">O nome e os contatos de quem indicou não são exibidos.</p>}
              </div>
              <div className="aq-clients-origin-form">
                <label htmlFor={origemSelectId}>Canal de origem</label>
                <select id={origemSelectId} className="aq-input" value={origemForm} disabled={!!clientAction}
                  onChange={event => setOrigemForm(event.target.value)}>
                  <option value="">Sem indicação ou origem não informada</option>
                  {ORIGEM_CLIENTE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                {origemForm === "indicacao" && <>
                  <label htmlFor={codigoIndicadorId}>Código de quem indicou</label>
                  <input id={codigoIndicadorId} className="aq-input" type="text" inputMode="text" autoComplete="off"
                    maxLength={15} value={codigoIndicador} disabled={!!clientAction}
                    onChange={event => setCodigoIndicador(event.target.value.toUpperCase().replace(/\s+/g, ""))}
                    placeholder={sel.temIndicacao ? "Vazio mantém a atribuição atual" : "AQ-000000000000"}/>
                  <p className="aq-clients-origin-note">Informe um código válido para corrigir ou registrar a indicação. A pessoa não será identificada.</p>
                </>}
                <button className="aq-btn aq-primary" type="button" disabled={!!clientAction} onClick={() => void handleOrigemSalvar()}>
                  {clientAction === "origin" ? "Salvando origem…" : "Salvar origem"}
                </button>
              </div>
              <div className="aq-clients-origin-code">
                <div><span>Código para compartilhar</span><code>{sel.codigoIndicacao || "Ainda não gerado"}</code></div>
                {!sel.codigoIndicacao && <button className="aq-btn" type="button" disabled={!!clientAction} onClick={() => void handleCodigoIndicacao()}>
                  {clientAction === "referral-code" ? "Gerando código…" : "Gerar código"}
                </button>}
              </div>
            </section>}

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
          </div> : cliTab === "comandas" ? <ClientOrders key={sel.id} clientId={sel.id}/> :
            <ClientHistory key={sel.id} client={sel} fullHistory={canReview}/>}
        </div>
      </AdminDialog>}

      {canReview && mergeOpen && <ClientMergeReview
        Dialog={AdminDialog} clientes={DB.clientes} request={requestClientReview}
        onClose={() => setMergeOpen(false)} refresh={refreshAfterMerge}
        onOpenClient={id => { setMergeOpen(false); openClient({ id }); }}/>}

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

function useClientDetails(action, clientId) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    if (!clientId) return;
    requestClientReview(action, { clienteId:clientId }, controller.signal)
      .then(response => { if (!controller.signal.aborted) setResult(response); })
      .catch(() => { if (!controller.signal.aborted) setResult({ success:false }); });
    return () => controller.abort();
  }, [action, clientId, attempt]);
  const retry = () => { setResult(null); setAttempt(n => n + 1); };
  return { result, retry };
}

const ClientOrders = ({ clientId }) => {
  const { result, retry } = useClientDetails("clienteComandas", clientId);
  return <section className="aq-clients-history" aria-label="Comandas do cliente">
    {!result ? <p role="status">Consultando comandas…</p> : !result.success ? <div>
      <p role="alert">Não foi possível consultar as comandas do cliente.</p>
      <button className="aq-btn" type="button" onClick={retry}>Tentar novamente</button>
    </div> : result.comandas.length === 0 ? <p className="aq-clients-history-empty">Nenhuma comanda vinculada a este cadastro.</p> :
      <ul className="aq-clients-history-list">{result.comandas.map(order => <li key={order.id}>
        <span><strong>Comanda {order.id}</strong><small>Caixa {order.caixaId} · {order.status}</small></span>
        <strong className="aq-clients-money">{moneyBRL.format(order.total)}</strong>
      </li>)}</ul>}
  </section>;
};

const ClientHistory = ({ client, fullHistory }) => {
  const toast = useToast();
  const { result, retry } = useClientDetails("clienteHistorico", fullHistory ? client.id : null);
  const history = result?.success
    ? result.historico.map(h => ({ d:h.data?.split("-").reverse().join("/"), s:h.servico, v:h.preco }))
    : client.historico || [];
  return <section className="aq-clients-history" aria-labelledby="aq-clients-history-title">
    <header className="aq-clients-history-head">
      <div><h3 id="aq-clients-history-title">Histórico de visitas</h3><p>{history.length} registros{result?.success ? "" : " recentes"}</p></div>
      <button className="aq-btn" type="button" disabled={!history.length || (fullHistory && !result)} onClick={() => {
        exportCSV(`historico_${String(client.nome || "cliente").toLowerCase().replace(/\s+/g, "_")}.csv`, ["Data", "Serviço", "Valor (R$)"], history.map(item => [item.d, item.s, item.v]));
        toast(`Histórico de ${client.nome} exportado.`, A.green, "check");
      }}>Exportar CSV</button>
    </header>
    {fullHistory && !result && <p role="status">Consultando histórico completo…</p>}
    {fullHistory && result && !result.success && <div>
      <p role="alert">Não foi possível consultar o histórico completo.</p>
      <button className="aq-btn" type="button" onClick={retry}>Tentar novamente</button>
    </div>}
    {history.length > 0
      ? <ul className="aq-clients-history-list">{history.map((item, index) => <li key={index}><span><strong>{item.s || "Visita"}</strong><small>{item.d || "Data não informada"}</small></span><strong className="aq-clients-money">{moneyBRL.format(item.v)}</strong></li>)}</ul>
      : (!fullHistory || result?.success) && <p className="aq-clients-history-empty">Ainda não há visitas registradas no histórico deste cliente.</p>}
  </section>;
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
const cashMethods = [["dinheiro", "Dinheiro"], ["pix", "Pix"], ["credito", "Crédito"], ["debito", "Débito"]];
const blankPayments = () => ({ dinheiro:"", pix:"", credito:"", debito:"" });
const blankCoupon = () => ({ codigo:"", tipo:"percent", valor:"", validade:"", usoMax:"", ativo:true });
const cashAmount = value => Number(value) || 0;
const cashTotal = (items, discount) => Math.max(0, Math.round((items.reduce((sum, item) =>
  sum + cashAmount(item.preco) * (Number(item.qtd) || 1), 0) - cashAmount(discount)) * 100) / 100);
const paymentLabel = payment => {
  if (!payment) return "";
  let parts = payment;
  if (typeof parts === "string" && parts.startsWith("{")) {
    try { parts = JSON.parse(parts); } catch { return payment; }
  }
  if (typeof parts !== "object") return cashMethods.find(([id]) => id === parts)?.[1] || (parts === "fiado" ? "Fiado" : parts);
  return Object.entries(parts).map(([id, value]) => `${cashMethods.find(([key]) => id === key)?.[1] || id} ${moneyBRL.format(cashAmount(value))}`).join(" · ");
};

const CashInput = ({ label, type = "text", amount = false, ...props }) => (
  <label className="aq-cash-field"><span>{label}</span>
    <input className="aq-input" type={amount ? "number" : type} {...(amount ? { min:0, step:"0.01", inputMode:"decimal" } : {})} {...props}/>
  </label>
);

const CashDialog = ({ title, description, busy, error, onClose, onSubmit, submitLabel, children, summary, extraAction, wide }) => (
  <AdminDialog title={title} onClose={onClose} busy={busy} variant={`aq-cash-dialog${wide ? " aq-cash-dialog-wide" : ""}`}>
    <form className="aq-cash-form" onSubmit={event => { event.preventDefault(); if (!wide) onSubmit(); }}>
      <div className="aq-dialog-body aq-cash-scroll">
        <fieldset className="aq-cash-body" disabled={busy}>
          {description && <p className="aq-business-note">{description}</p>}
          {children}
        </fieldset>
      </div>
      <footer className="aq-dialog-footer aq-cash-footer">
        {summary}
        {error && <p className="aq-form-error" role="alert">{error}</p>}
        <div>
          {extraAction}
          <button type={wide ? "button" : "submit"} className="aq-btn aq-primary" disabled={busy}
            onClick={wide ? event => { if (event.currentTarget.form.reportValidity()) onSubmit(); } : undefined}
          >{busy ? "Salvando…" : submitLabel}</button>
        </div>
      </footer>
    </form>
  </AdminDialog>
);

const CaixaPage = () => {
  const toast = useToast();
  const conf = useStore(configStore) || DEFAULT_CONFIG;
  const key = useStore(adminKeyStore);
  const [cash, setCash] = useState(null);
  const [orders, setOrders] = useState([]);
  const [coupons, setCoupons] = useState(null);
  const [commission, setCommission] = useState(null);
  const [debts, setDebts] = useState(null);
  const [pending, setPending] = useState(ENV.hasBackend);
  const [loadError, setLoadError] = useState("");
  const [auxErrors, setAuxErrors] = useState([]);
  const [debtState, setDebtState] = useState("idle");
  const [dialog, setDialog] = useState(null);
  const [draft, setDraft] = useState({});
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [couponFeedback, setCouponFeedback] = useState("");
  const [draftItem, setDraftItem] = useState({ name:"", price:"" });
  const submitting = useRef(false);
  const request = useRef(0);
  const debtRequest = useRef(0);

  const refresh = useCallback(async () => {
    if (!ENV.hasBackend) return;
    const id = ++request.current;
    setPending(true);
    setLoadError("");
    setAuxErrors([]);
    const updates = await Promise.allSettled([api.caixaStatus(key), api.cupomListar(key), api.comissao(key, "")]);
    if (id !== request.current) return;
    const [state, couponList, commissionList] = updates.map(item => item.status === "fulfilled" ? item.value : null);
    if (state?.success && typeof state.aberto === "boolean" && (!state.aberto || state.caixa)) {
      setCash(state.aberto ? state.caixa : null);
      setOrders(state.aberto ? state.comandas || [] : []);
    } else setLoadError("Não foi possível consultar o caixa. Atualize antes de realizar outra operação.");
    if (couponList?.success) setCoupons(couponList.cupons || []);
    if (commissionList?.success) setCommission(commissionList);
    setAuxErrors([!couponList?.success && "cupons", !commissionList?.success && "comissões"].filter(Boolean));
    setPending(false);
  }, [key]);

  useEffect(() => {
    void refresh();
    return () => { request.current += 1; debtRequest.current += 1; };
  }, [refresh]);

  const loadDebts = async () => {
    const id = ++debtRequest.current;
    setDebtState("loading");
    try {
      const result = await api.fiadoListar(key);
      if (id !== debtRequest.current) return;
      if (!result?.success) throw new Error();
      setDebts(result);
      setDebtState("ready");
    } catch {
      if (id === debtRequest.current) setDebtState("error");
    }
  };

  const openDialog = (type, values = {}) => {
    setError("");
    setDraft(values);
    setDialog(type);
  };
  const closeDialog = () => setDialog(null);
  const getValue = (field) => draft[field] ?? "";
  const edit = field => event => setDraft(current => ({ ...current, [field]:event.target.value }));
  const mutate = async (action, onSuccess, fallback, { reload = true } = {}) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await action();
      if (result?.success !== true) {
        setError(result?.error || fallback);
        return;
      }
      await onSuccess(result);
      if (reload) await refresh();
    } catch {
      setError("A conexão foi interrompida. Confira o estado do caixa antes de repetir a operação.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const confirm = (action, message, fallback) => mutate(action, result => {
    closeDialog();
    toast(typeof message === "function" ? message(result) : message, A.green, "check");
  }, fallback);

  const openOrder = item => {
    setOrder({ ...item, items:item.itens || [], discount:item.desconto || 0, code:"", applied:"", payments:blankPayments(), tip:"", credit:false });
    setDraftItem({ name:"", price:"" });
    setCouponFeedback("");
    openDialog("order");
  };
  const patchOrder = changes => setOrder(current => ({ ...current, ...changes }));
  const setItems = items => {
    patchOrder({ items, ...(order.applied ? { applied:"", discount:0 } : {}) });
    if (order.applied) setCouponFeedback("Os itens mudaram. Aplique o cupom novamente.");
    setError("");
  };
  const addCatalogItem = (items, id, inventory = false) => {
    const item = items.find(entry => String(entry.id) === id && entry.ativo !== false);
    if (item) setItems([...order.items, { nome:item.nome, preco:cashAmount(item.preco), qtd:1, ...(inventory ? { produtoId:item.id } : {}) }]);
  };
  const changeQuantity = (index, delta) => setItems(order.items.map((item, itemIndex) =>
    itemIndex === index ? { ...item, qtd:Math.max(1, (Number(item.qtd) || 1) + delta) } : item));
  const cart = order ? cashTotal(order.items, order.discount) : 0;
  const paid = order ? cashAmount(Object.values(order.payments).reduce((sum, value) => sum + cashAmount(value), 0).toFixed(2)) : 0;
  const difference = Math.round((cart - paid) * 100) / 100;
  const payStatus = order?.credit ? "Pagamento em aberto no fiado" : difference > 0
    ? `Falta ${moneyBRL.format(difference)}` : difference < 0 ? `Excedente de ${moneyBRL.format(-difference)}` : "Valor da comanda coberto";
  const updateOrder = () => api.comandaAtualizar(key, order.id, order.items,
    order.applied && (order.cupomMarco || order.cupomSorteio) ? 0 : cashAmount(order.discount));
  const finishOrder = () => {
    if (!order.items.length) { setError("Adicione pelo menos um item."); return; }
    if (order.code.trim() && !order.applied) { setError("Aplique o cupom ou apague o código antes de fechar."); return; }
    if (!order.credit && (Math.abs(difference) > 0.01 || Object.values(order.payments).some(value => Number(value) < 0))) {
      setError("Confira os valores. A soma das formas de pagamento precisa corresponder ao total."); return;
    }
    const payments = Object.fromEntries(Object.entries(order.payments).filter(([, value]) => Number(value) > 0)
      .map(([method, value]) => [method, Number(value)]));
    confirm(async () => {
      const updated = await updateOrder();
      if (updated?.success !== true) return updated;
      const validacao = {};
      if (order.applied && order.cupomMarco) Object.assign(validacao, { descontoMarco:cashAmount(order.discount), totalMarco:cart });
      if (order.applied && order.cupomSorteio) Object.assign(validacao, { descontoSorteio:cashAmount(order.discount), totalSorteio:cart });
      const result = await api.comandaFechar(key, order.id, order.credit ? "fiado" : payments, order.applied, cashAmount(order.tip), order.credit, validacao);
      if (result?.success && result.marcosFidelidade) aplicarComparecimento(result);
      if (result?.reaplicarCupom) {
        patchOrder({ applied:"", discount:0 });
        setCouponFeedback("");
      }
      return result;
    }, result => `${result.fiado ? "Comanda lançada no fiado" : "Comanda fechada"} · ${moneyBRL.format(result.total)}`, "Não foi possível fechar a comanda.");
  };

  const activeOrders = orders.filter(item => item.status === "aberta").length;
  const cashDialog = (title, submitLabel, onSubmit, fields, description) =>
    <CashDialog title={title} submitLabel={submitLabel} onSubmit={onSubmit} onClose={closeDialog} busy={busy} error={error} description={description}>{fields}</CashDialog>;
  const newOrder = () => {
    const name = getValue("name").trim();
    const phone = getValue("phone").trim();
    if (!name && !phone) { setError("Informe o nome ou o telefone do cliente."); return; }
    mutate(() => api.comandaCriar(key, phone, name), result => openOrder({
      id:result.id, nome:result.nome || name || "Cliente", itens:[], desconto:0,
    }), "Não foi possível criar a comanda.");
  };

  return (
    <div className="aq-page aq-business aq-cash">
      <header className="aq-page-head"><div><h1>Caixa</h1><p>Comandas, pagamentos e movimentação do turno.</p></div></header>
      {ENV.hasBackend && pending && <p role="status" className="aq-business-note">Atualizando o caixa…</p>}
      {loadError && <div className="aq-business-note aq-business-notice" role="alert">{loadError}
        <button type="button" className="aq-btn" onClick={refresh}>Tentar novamente</button>
      </div>}
      {!cash && !loadError && (!pending || !ENV.hasBackend) && <BusinessPanel className="aq-cash-closed"
        title={ENV.hasBackend ? "Caixa fechado" : "Caixa indisponível"}
        description={ENV.hasBackend ? "Abra o caixa para registrar comandas e pagamentos neste turno." : "O caixa precisa de um backend conectado para registrar pagamentos e movimentações."}>
        {ENV.hasBackend ? <button type="button" className="aq-btn aq-primary" disabled={busy} onClick={() => openDialog("open")}><Ico n="plus" size={18}/>Abrir caixa</button> :
          <span className="aq-business-chip">Modo demonstração</span>}
      </BusinessPanel>}
      {cash && <>
        <BusinessMetrics label="Totais do caixa aberto" items={[
          { label:"Saldo esperado", value:moneyBRL.format(cash.saldoEsperado), detail:"Caixa aberto" },
          { label:"Vendas", value:moneyBRL.format(cash.vendas), detail:"Neste caixa" },
          { label:"Abertura", value:moneyBRL.format(cash.valorAbertura), detail:"Valor inicial" },
          { label:"Sangrias", value:moneyBRL.format(cash.totalSangria), detail:"Retiradas registradas" },
        ]}/>
        <div className="aq-cash-layout">
          <BusinessPanel title="Comandas" description={`${activeOrders} abertas · ${orders.length - activeOrders} encerradas`}
            action={<button type="button" className="aq-btn aq-primary" disabled={busy || pending || !!loadError} onClick={() => openDialog("new")}><Ico n="plus" size={18}/>Nova comanda</button>}>
            {orders.length ? <ul className="aq-cash-list">
              {orders.map(item => <li key={item.id}>
                <div><strong>{item.nome || "Cliente"}</strong><small>{item.itens?.length || 0} itens {item.formaPagamento && `· ${paymentLabel(item.formaPagamento)}`}</small>
                  {item.cupomSorteio && <small>{item.cupomSorteio} · Resgatado</small>}</div>
                <strong>{moneyBRL.format(item.total)}</strong>
                {item.status === "aberta"
                  ? <button type="button" className="aq-btn" disabled={busy || pending || !!loadError} onClick={() => openOrder(item)}>Abrir comanda</button>
                  : <span className="aq-business-chip">Encerrada</span>}
              </li>)}
            </ul> : <p className="aq-business-note">Nenhuma comanda neste caixa.</p>}
          </BusinessPanel>
          <div className="aq-cash-side">
            <BusinessPanel title="Movimentação">
              <div className="aq-business-actions">
                <button type="button" className="aq-btn" disabled={busy || pending || !!loadError} onClick={() => openDialog("withdraw")}>Registrar sangria</button>
                <button type="button" className="aq-btn aq-danger" disabled={busy || pending || !!loadError} onClick={() => openDialog("close")}>Fechar caixa</button>
              </div>
              {!!cash.sangrias?.length && <ul className="aq-cash-list aq-cash-list-compact">{cash.sangrias.map((item, index) =>
                <li key={`${item.ts}-${index}`}><div>{item.motivo || "Sangria"}</div><strong>{moneyBRL.format(item.valor)}</strong></li>)}</ul>}
            </BusinessPanel>
            <details className="aq-panel aq-cash-disclosure">
              <summary>Fiado{debts && ` · ${moneyBRL.format(debts.total)}`}</summary>
              <div>
                <button type="button" className="aq-btn" disabled={debtState === "loading" || busy} onClick={loadDebts}>{debtState === "error" ? "Tentar novamente" : "Atualizar fiados"}</button>
                {debtState === "loading" && <p role="status">Consultando fiados…</p>}
                {debtState === "error" && <p role="alert">Não foi possível atualizar os fiados.</p>}
                {debts?.fiados?.length ? <ul className="aq-cash-list">
                  {debts.fiados.map(item => <li key={item.comandaId}><div><strong>{item.descricao}</strong><small>{item.data}</small></div>
                    <strong>{moneyBRL.format(item.valor)}</strong><button type="button" className="aq-btn" disabled={busy || debtState !== "ready"} onClick={() => openDialog("settle", item)}>Quitar</button></li>)}
                </ul> : debts && <p className="aq-business-note">Nenhum fiado em aberto.</p>}
              </div>
            </details>
            <details className="aq-panel aq-cash-disclosure">
              <summary>Cupons{coupons && ` · ${coupons.length}`}</summary>
              <div>
                <button type="button" className="aq-btn" disabled={busy} onClick={() => openDialog("coupon", blankCoupon())}>Novo cupom</button>
                {coupons?.length ? <ul className="aq-cash-list">
                  {coupons.map(item => <li key={item.codigo}><div><strong>{item.codigo}</strong>
                    <small>{item.sorteio && "Sorteio · "}{item.sorteio && item.usoCount > 0 ? "Resgatado" : item.ativo ? "Ativo" : "Inativo"} · {item.tipo === "percent" ? `${item.valor}%` : moneyBRL.format(item.valor)}
                      {item.validade && ` · até ${String(item.validade).slice(0, 10).split("-").reverse().join("/")}`}
                      {item.usoMax > 0 && ` · ${item.usoCount}/${item.usoMax} usos`}</small></div>
                    {!item.sorteio && <button type="button" className="aq-btn" disabled={busy} onClick={() => openDialog("coupon", { ...item, validade:String(item.validade || "").slice(0, 10) })}>Editar</button>}</li>)}
                </ul> : coupons && <p className="aq-business-note">Nenhum cupom cadastrado.</p>}
              </div>
            </details>
          </div>
        </div>
      </>}
      {auxErrors.length > 0 && <BusinessLoadState pending={false} errors={auxErrors} retry={refresh}/>}
      {commission && <details className="aq-panel aq-cash-disclosure">
        <summary>Comissões · {formatMonth(commission.mes)} · {moneyBRL.format(commission.totalComissao)}</summary>
        <div><p className="aq-business-note">{moneyBRL.format(commission.totalFaturado)} faturados no mês</p>
          {!!commission.barbeiros?.length && <ul className="aq-cash-list aq-cash-list-compact">
            {commission.barbeiros.map(item => <li key={item.barbeiro}><div><strong>{item.barbeiro}</strong><small>{item.atendimentos} atendimentos · {moneyBRL.format(item.faturado)}{item.pct != null && ` · ${item.pct}%`}</small></div><strong>{moneyBRL.format(item.comissao)}</strong></li>)}
          </ul>}
        </div>
      </details>}

      {dialog === "open" && cashDialog("Abrir caixa", "Confirmar abertura", () => confirm(() => api.caixaAbrir(key, cashAmount(draft.value)), "Caixa aberto.", "Não foi possível abrir o caixa."),
        <CashInput label="Valor de abertura (R$)" amount placeholder="0,00" value={getValue("value")} onChange={edit("value")} data-initial-focus/>, "Informe o troco disponível no início do turno.")}
      {dialog === "withdraw" && cashDialog("Registrar sangria", "Registrar retirada", () => confirm(() => api.caixaSangria(key, cashAmount(draft.value), getValue("reason").trim()), "Sangria registrada.", "Não foi possível registrar a retirada."),
        <><CashInput label="Valor da retirada (R$)" amount min="0.01" required value={getValue("value")} onChange={edit("value")} data-initial-focus/>
          <CashInput label="Motivo" maxLength={120} value={getValue("reason")} onChange={edit("reason")}/></>)}
      {dialog === "close" && cash && cashDialog("Fechar caixa", "Confirmar fechamento", () => confirm(() => api.caixaFechar(key, cashAmount(draft.value)),
        result => `Caixa fechado · diferença de ${moneyBRL.format(result.diferenca)}`, "Não foi possível fechar o caixa."),
        <><CashInput label="Valor contado (R$)" amount required value={getValue("value")} onChange={edit("value")} data-initial-focus/>
          <dl className="aq-business-facts"><div><dt>Saldo esperado</dt><dd>{moneyBRL.format(cash.saldoEsperado)}</dd></div>
          {draft.value !== undefined && draft.value !== "" && <div><dt>Diferença</dt><dd>{moneyBRL.format(cashAmount(draft.value) - cash.saldoEsperado)}</dd></div>}</dl>
          {activeOrders > 0 && <p className="aq-business-note">Há {activeOrders} {activeOrders === 1 ? "comanda aberta" : "comandas abertas"} neste caixa.</p>}</>)}
      {dialog === "new" && cashDialog("Nova comanda", "Criar comanda", newOrder,
        <><CashInput label="Nome do cliente" value={getValue("name")} onChange={edit("name")} data-initial-focus/>
          <CashInput label="WhatsApp (opcional)" type="tel" autoComplete="tel" value={getValue("phone")} onChange={edit("phone")}/></>)}
      {dialog === "settle" && cashDialog("Quitar fiado", "Confirmar recebimento", () => confirm(async () => {
        const result = await api.fiadoQuitar(key, draft.comandaId, "dinheiro");
        if (result?.success) await loadDebts();
        return result;
      }, "Fiado quitado.", "Não foi possível quitar o fiado."), <p className="aq-business-note">Registrar recebimento em dinheiro de {moneyBRL.format(draft.valor)} · {draft.descricao}.</p>)}
      {dialog === "coupon" && cashDialog("Cupom", "Salvar cupom", () => confirm(() => api.cupomSalvar(key, {
        ...draft, codigo:draft.codigo.trim(), valor:cashAmount(draft.valor), usoMax:cashAmount(draft.usoMax),
      }), "Cupom salvo.", "Não foi possível salvar o cupom."),
      <div className="aq-cash-fields">
        <CashInput label="Código" required value={getValue("codigo")} onChange={event => setDraft(current => ({ ...current, codigo:event.target.value.toUpperCase() }))} data-initial-focus/>
        <label className="aq-cash-field">Tipo<select className="aq-input" value={draft.tipo} onChange={edit("tipo")}><option value="percent">Percentual</option><option value="fixo">Valor fixo</option></select></label>
        <CashInput label={draft.tipo === "percent" ? "Desconto (%)" : "Desconto (R$)"} amount required max={draft.tipo === "percent" ? 100 : undefined} value={getValue("valor")} onChange={edit("valor")}/>
        <CashInput label="Validade (opcional)" type="date" value={getValue("validade")} onChange={edit("validade")}/>
        <CashInput label="Limite de usos (0 = ilimitado)" type="number" min="0" step="1" value={getValue("usoMax")} onChange={edit("usoMax")}/>
        <label className="aq-cash-check"><input type="checkbox" checked={draft.ativo} onChange={event => setDraft(current => ({ ...current, ativo:event.target.checked }))}/>Cupom ativo</label>
      </div>)}
      {dialog === "order" && order && <CashDialog title={`Comanda · ${order.nome}`} wide busy={busy} error={error} onClose={closeDialog}
        onSubmit={finishOrder} submitLabel="Fechar comanda"
        extraAction={<button type="button" className="aq-btn" disabled={busy} onClick={event => {
          if (!event.currentTarget.form.querySelector("#aq-cash-discount").reportValidity()) return;
          mutate(updateOrder, () => toast("Comanda salva.", A.green, "check"), "Não foi possível salvar a comanda.");
        }}>Salvar itens</button>}
        summary={<div className="aq-cash-total"><span><small>Total da comanda</small><strong>{moneyBRL.format(cart)}</strong></span>
          <span role="status">{payStatus}</span></div>}>
        <section className="aq-cash-editor-section">
          <h3>Itens da comanda</h3>
          <div className="aq-cash-fields">
            {[[conf.servicos || [], "Adicionar serviço", false], [conf.produtos || [], "Adicionar produto", true]].map(([items, label, inventory]) =>
              items.some(item => item.ativo !== false) && <label className="aq-cash-field" key={label}>{label}
                <select className="aq-input" value="" onChange={event => addCatalogItem(items, event.target.value, inventory)}>
                  <option value="" disabled>Selecione</option>
                  {items.filter(item => item.ativo !== false).map(item => <option key={item.id} value={item.id}>{item.nome} · {moneyBRL.format(cashAmount(item.preco))}</option>)}
                </select>
              </label>)}
          </div>
          <details className="aq-cash-disclosure"><summary>Adicionar item avulso</summary><div className="aq-cash-fields">
            <CashInput label="Nome do item" value={draftItem.name} onChange={event => setDraftItem(current => ({ ...current, name:event.target.value }))}/>
            <CashInput label="Preço (R$)" amount value={draftItem.price} onChange={event => setDraftItem(current => ({ ...current, price:event.target.value }))}/>
            <button type="button" className="aq-btn" disabled={!draftItem.name.trim() || cashAmount(draftItem.price) <= 0}
              onClick={() => { setItems([...order.items, { nome:draftItem.name.trim(), preco:cashAmount(draftItem.price), qtd:1 }]); setDraftItem({ name:"",price:"" }); }}>Adicionar item</button>
          </div></details>
          {order.items.length ? <ul className="aq-cash-list aq-cash-items">
            {order.items.map((item, index) => <li key={index}><div><strong>{item.nome}</strong><small>{moneyBRL.format(cashAmount(item.preco))} por unidade</small></div>
              <div className="aq-cash-quantity"><button type="button" className="aq-icon-btn" aria-label={`Diminuir quantidade de ${item.nome}`} disabled={(item.qtd || 1) <= 1} onClick={() => changeQuantity(index, -1)}>−</button>
                <span>{item.qtd || 1}</span><button type="button" className="aq-icon-btn" aria-label={`Aumentar quantidade de ${item.nome}`} onClick={() => changeQuantity(index, 1)}>+</button></div>
              <strong>{moneyBRL.format(cashAmount(item.preco) * (item.qtd || 1))}</strong>
              <button type="button" className="aq-icon-btn" aria-label={`Remover ${item.nome}`} onClick={() => setItems(order.items.filter((_, itemIndex) => itemIndex !== index))}><Ico n="close" size={17}/></button>
            </li>)}
          </ul> : <p className="aq-business-note">Adicione um serviço ou produto para começar.</p>}
        </section>
        <section className="aq-cash-editor-section">
          <h3>Desconto e pagamento</h3>
          <div className="aq-cash-fields aq-cash-coupon-fields">
            <CashInput label="Código do cupom" value={order.code} onChange={event => {
              patchOrder({ code:event.target.value, ...(order.applied ? { applied:"", discount:0 } : {}) });
              setCouponFeedback("");
              setError("");
            }}/>
            <CashInput id="aq-cash-discount" label="Desconto (R$)" amount value={order.discount} onChange={event => { patchOrder({ discount:event.target.value, applied:"" }); setCouponFeedback(""); }}/>
            <button type="button" className="aq-btn" disabled={!order.code.trim() || !order.items.length}
              onClick={() => mutate(() => api.cupomValidar(key, order.code.trim(), cashTotal(order.items, 0), order.id), result => {
                patchOrder({ discount:result.desconto, cupomMarco:result.marco, cupomSorteio:result.sorteio, applied:result.codigo || order.code.trim().toUpperCase() });
                setCouponFeedback(`${result.premio ? `${result.premio} · ` : ""}Cupom aplicado · ${moneyBRL.format(result.desconto)} de desconto`);
              }, "Cupom inválido.", { reload:false })}>Aplicar cupom</button>
          </div>
          {couponFeedback && <p className="aq-business-note" role="status">{couponFeedback}</p>}
          <label className="aq-cash-check"><input type="checkbox" checked={order.credit} onChange={event => patchOrder({ credit:event.target.checked })}/>Fechar no fiado</label>
          {!order.credit && <><div className="aq-cash-fields">
            {cashMethods.map(([id, name]) => <CashInput key={id} label={`${name} (R$)`} amount value={order.payments[id]}
              onChange={event => setOrder(current => ({ ...current, payments:{ ...current.payments, [id]:event.target.value } }))}/>)}
          </div><button type="button" className="aq-btn" onClick={() => patchOrder({ payments:{ ...blankPayments(), dinheiro:String(cart) } })}>Preencher tudo em dinheiro</button>
          <p className="aq-business-note">Informado nas formas de pagamento: {moneyBRL.format(paid)}</p></>}
          <CashInput label="Gorjeta (R$, registrada à parte)" amount value={order.tip} onChange={event => patchOrder({ tip:event.target.value })}/>
        </section>
      </CashDialog>}
    </div>
  );
};

// ─── LOYALTY PAGE ─────────────────────────────────────────────────────────
const aplicarComparecimento = (result, id) => {
  liveDataStore.set(current => current && ({
    ...current,
    agenda:current.agenda.map(slot => slot.id === id ? { ...slot, status:result.status } : slot),
    clientes:current.clientes.map(cliente => cliente.id === result.clienteId
      ? { ...cliente, marcosFidelidade:result.marcosFidelidade }
      : cliente),
  }));
};

const MarcosFidelidadeAdmin = ({ setAgenda }) => {
  const { perfil } = useLive();
  const live = useStore(liveDataStore);
  const key = useStore(adminKeyStore);
  const [clienteId, setClienteId] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const clientes = live?.clientes || [];
  const progresso = clientes.find(cliente => String(cliente.id) === clienteId)?.marcosFidelidade;
  const nomesStatus = { disponivel:"Disponível no Caixa", usada:"Usada", em_revisao:"Em revisão", indisponivel:"Cupom indisponível" };

  const revisar = async event => {
    event.preventDefault();
    if (saving) return;
    const dados = new FormData(event.currentTarget);
    const id = String(dados.get("agendamento")).trim();
    const motivo = String(dados.get("motivo")).trim();
    if (!id || !motivo) {
      setFeedback({ error:true, message:"Informe o ID e a evidência consultada." });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const action = dados.get("resultado") === "realizado" ? api.concluirAtendimento : api.marcarFalta;
      const result = await action(key, id, motivo);
      if (!result?.success) {
        setFeedback({ error:true, message:result?.error || "Não foi possível registrar a revisão." });
        return;
      }
      aplicarComparecimento(result, id);
      setAgenda(agenda => agenda.map(slot => slot.id === id ? { ...slot, status:result.status } : slot));
      if (result.clienteId) setClienteId(String(result.clienteId));
      setFeedback({ message:result.alterado ? "Revisão registrada." : "O atendimento já estava com esse resultado." });
    } catch {
      setFeedback({ error:true, message:"Falha de conexão. Confira o registro antes de tentar novamente." });
    } finally { setSaving(false); }
  };

  if (!live) return <p className="aq-loyalty-empty">Conecte o backend para consultar e revisar atendimentos.</p>;
  return <>
    <label htmlFor="aq-marcos-cliente">Cliente</label>
    <select id="aq-marcos-cliente" className="aq-loyalty-input" value={clienteId} onChange={event => setClienteId(event.target.value)}>
      <option value="">Selecione um cliente</option>
      {clientes.map(cliente => <option key={cliente.id} value={cliente.id}>{cliente.nome} · {cliente.id}</option>)}
    </select>
    {clienteId && (progresso ? <>
      <p className="aq-loyalty-form-note">{progresso.visitasConcluidas} visitas concluídas · {progresso.proximoMarco ? `Próximo marco na ${progresso.proximoMarco}ª visita` : "Todos os marcos alcançados"}</p>
      {progresso.recompensas.length > 0 && <ul className="aq-loyalty-benefits">{progresso.recompensas.map(r =>
        <li key={r.marco}>{r.codigo} · {nomesStatus[r.status]}</li>)}</ul>}
    </> : <p className="aq-loyalty-form-note">Progresso indisponível.</p>)}
    {perfil === "admin" && <form onSubmit={revisar} className="aq-loyalty-edit-form">
      <label>ID do agendamento<input name="agendamento" className="aq-loyalty-input" required /></label>
      <label>Resultado da revisão<select name="resultado" className="aq-loyalty-input"><option value="realizado">Realizado</option><option value="faltou">Faltou</option></select></label>
      <label className="aq-loyalty-wide-field">Motivo e evidência consultada<textarea name="motivo" className="aq-loyalty-textarea" rows={2} maxLength={300} required /></label>
      <button className="aq-btn aq-loyalty-row-button" type="submit" disabled={saving}>{saving ? "Registrando…" : "Registrar revisão"}</button>
      {feedback && <p className="aq-loyalty-sync" data-state={feedback.error ? "error" : "success"} role={feedback.error ? "alert" : "status"}>{feedback.message}</p>}
    </form>}
  </>;
};

const LoyaltyPage = ({ setAgenda }) => {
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
    { id:"marcos", label:"Marcos por cliente" },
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
            : ({
              cupom_sorteio_invalido:"Confira o nome do prêmio, o valor do desconto e os dias de validade na aba Sorteio.",
              sorteio_webhook_sem_assinatura:"Configure a assinatura do webhook do WhatsApp antes de ativar cupons de sorteio.",
              config_invalida:"O servidor recusou a configuração. Confira os campos e tente novamente.",
            })[code] || "Não foi possível salvar a configuração. Confira a conexão e tente novamente.";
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

        <section className="aq-loyalty-panel" id={idPrefix + "-panel-marcos"} role="tabpanel" aria-labelledby={idPrefix + "-tab-marcos"} tabIndex={0} hidden={aba !== "marcos"}>
          <ShadcnCard className="aq-loyalty-content-card">
            <ShadcnCardHeader><ShadcnCardTitle>Marcos por cliente</ShadcnCardTitle></ShadcnCardHeader>
            <ShadcnCardContent className="aq-loyalty-section-content"><MarcosFidelidadeAdmin setAgenda={setAgenda}/></ShadcnCardContent>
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
                          <div className="aq-loyalty-prize-redemption">
                            <label>
                              <span>Resgate</span>
                              <select className="aq-loyalty-input" value={premio.cupom?.tipo || ""} onChange={event => {
                                const tipo = event.target.value;
                                updatePrize(index, { cupom:tipo ? { ...premio.cupom, tipo } : null });
                              }}>
                                <option value="">Manual no atendimento</option>
                                <option value="percent">Cupom em % sobre o total</option>
                                <option value="fixo">Cupom em R$ sobre o total</option>
                              </select>
                            </label>
                            {premio.cupom && <>
                              <label>
                                <span>Desconto ({premio.cupom.tipo === "percent" ? "%" : "R$"})</span>
                                <input className="aq-loyalty-input" type="number" min="0.01" step="0.01"
                                  max={premio.cupom.tipo === "percent" ? 100 : undefined} value={premio.cupom.valor ?? ""}
                                  onChange={event => updatePrize(index, { cupom:{ ...premio.cupom, valor:event.target.valueAsNumber || null } })}/>
                              </label>
                              <label>
                                <span>Validade (dias após o sorteio)</span>
                                <input className="aq-loyalty-input" type="number" min="1" step="1" value={premio.cupom.validadeDias ?? ""}
                                  onChange={event => updatePrize(index, { cupom:{ ...premio.cupom, validadeDias:event.target.valueAsNumber || null } })}/>
                              </label>
                            </>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <button className="aq-btn aq-loyalty-add" type="button" onClick={addPrize}>Adicionar prêmio</button>
                <p className="aq-loyalty-form-note">O WhatsApp informa o prêmio. Quando o resgate é por cupom, também envia o código de uso único e a validade.</p>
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
  const cfg = useStore(configStore) || DEFAULT_CONFIG;
  const { metrics, month, pending, errors, retry } = useFinancialData(30);
  const [formats, setFormats] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const connected = ENV.hasBackend;
  const clients = DB.clientes;
  const monthLabel = formatMonth(month?.mes);
  const reports = [
    connected ? {
      id:"month", title:"Resumo mensal", type:"Financeiro", period:monthLabel, remote:"resumo mensal",
      headers:["Métrica", "Valor"],
      rows:month && [
        ["Faturamento (R$)", month.faturamento], ["Atendimentos", month.atendimentos], ["Ticket médio (R$)", month.ticket],
        ["Faltas", month.faltas], ["Cancelamentos", month.cancelados],
      ],
    } : {
      id:"month", title:"Faturamento por serviço", type:"Financeiro", period:"Maio de 2026 · exemplo",
      headers:["Serviço", "Quantidade", "Faturamento (R$)", "% do total"],
      rows:MOCK_DB.financeiro.servicos.map(item => [item.nome, item.qtd, item.valor, `${item.pct}%`]),
    },
    {
      id:"retention", title:"Base para análise de retenção", type:"CRM", period:connected ? "Cadastro carregado no painel" : "Cadastro de exemplo",
      headers:["Cliente", "Nível", "Visitas", "Dias sem visitar", "Score"],
      rows:clients.map(item => [item.nome, item.nivel, item.visitas, item.diasSemVisitar, item.score]),
    },
    {
      id:"services", title:"Catálogo de serviços", type:"Operação", period:"Configurações deste navegador",
      headers:["Serviço", "Preço (R$)", "Duração (min)", "Ativo"],
      rows:cfg.servicos.map(item => [item.nome, item.preco, item.duracao, item.ativo === false ? "Não" : "Sim"]),
    },
    {
      id:"scores", title:"Score de clientes", type:"CRM", period:connected ? "Cadastro carregado no painel" : "Cadastro de exemplo",
      headers:["Cliente", "Score", "Cancelamentos", "Gasto total (R$)", "Último lembrete"],
      rows:clients.map(item => [item.nome, item.score, item.cancelamentos, item.gasto, item.ultimoLembrete]),
    },
    connected ? {
      id:"series", title:"Faturamento diário", type:"Financeiro", period:"Últimos 30 dias", remote:"indicadores",
      headers:["Data", "Faturamento (R$)", "Comparecimentos", "Faltas", "Cancelamentos"],
      rows:metrics && (metrics.serie || []).map(day => [day.data || day.dataBR, day.faturamento, day.comparecimentos, day.faltas, day.cancelamentos]),
    } : {
      id:"series", title:"Projeção financeira", type:"Financeiro", period:"Junho de 2026 · exemplo",
      headers:["Métrica", "Valor"],
      rows:[["Faturamento projetado (R$)", 12800], ["Ticket médio (R$)", 66.40], ["Recorrência", "74%"]],
    },
  ];
  const statusOf = report => report.rows
    ? (report.rows.length ? "Pronto" : "Sem registros")
    : pending ? "Preparando" : "Indisponível";
  const ready = reports.filter(report => statusOf(report) === "Pronto").length;
  const deliver = (report, format) => {
    if (!report.rows?.length) return;
    const filename = report.title.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "")
      .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    const ok = format === "CSV"
      ? exportCSV(`${filename}.csv`, report.headers, report.rows)
      : exportPDF(report.title, report.headers, report.rows);
    setFeedback({ id:report.id, error:!ok, message:ok
      ? (format === "CSV" ? "Download do CSV iniciado." : "Janela de impressão aberta. Escolha Salvar como PDF para gerar o arquivo.")
      : (format === "CSV" ? "Não foi possível exportar o CSV. Tente novamente." : "Não foi possível abrir a impressão. Permita pop-ups para este painel e tente novamente.") });
    if (ok) setFormats(null);
  };
  const showFeedback = id => feedback?.id === id &&
    <p className={feedback.error ? "aq-form-error" : "aq-business-note"} role={feedback.error ? "alert" : "status"}>{feedback.message}</p>;

  return (
    <div className="aq-page aq-business aq-reports">
      <header className="aq-page-head"><div><h1>Relatórios</h1><p>{ready} disponíveis para exportação{!connected && " · dados de demonstração"}</p></div>
        {connected && <button type="button" className="aq-btn" onClick={retry} disabled={pending}>Atualizar dados</button>}
      </header>
      {month && <BusinessPanel title="Resumo do mês" description={monthLabel}>
        <BusinessMetrics label="Resumo mensal" items={[
          { label:"Faturamento", value:moneyBRL.format(month.faturamento) }, { label:"Atendimentos", value:month.atendimentos },
          { label:"Ticket médio", value:moneyBRL.format(month.ticket) }, { label:"Faltas e cancelamentos", value:`${month.faltas} · ${month.cancelados}` },
        ]}/>
        <div className="aq-business-columns aq-report-rankings">
          <div><h3>Serviços mais realizados</h3><dl className="aq-business-facts">
            {(month.topServicos || []).map(item => <div key={item.servico}><dt>{item.servico}</dt><dd>{item.qtd}</dd></div>)}
          </dl>{!month.topServicos?.length && <p className="aq-business-note">Sem registros neste mês.</p>}</div>
          <div><h3>Clientes por faturamento</h3><dl className="aq-business-facts">
            {(month.topClientes || []).map(item => <div key={item.cliente}><dt>{item.cliente}</dt><dd>{moneyBRL.format(item.gasto)}</dd></div>)}
          </dl>{!month.topClientes?.length && <p className="aq-business-note">Sem registros neste mês.</p>}</div>
        </div>
      </BusinessPanel>}
      <BusinessPanel title="Arquivos disponíveis">
        <div className="aq-report-toolbar">
          <button type="button" className="aq-btn" onClick={() => deliver({
            id:"index", title:"Índice de relatórios", headers:["Relatório", "Tipo", "Período ou origem", "Estado", "Linhas"],
            rows:reports.map(item => [item.title, item.type, item.period, statusOf(item), item.rows?.length ?? ""]),
          }, "CSV")}><Ico n="reports" size={17}/>Baixar índice CSV</button>
          <button type="button" className="aq-btn" onClick={() => deliver(reports[0], "CSV")} disabled={statusOf(reports[0]) !== "Pronto"}>Financeiro CSV</button>
          <button type="button" className="aq-btn" onClick={() => deliver(reports[1], "CSV")} disabled={statusOf(reports[1]) !== "Pronto"}>CRM CSV</button>
        </div>
        {showFeedback("index")}
        <ul className="aq-report-list">
          {reports.map(item => {
            const status = statusOf(item);
            return <li key={item.id}>
              <div><strong>{item.title}</strong><small>{item.type} · {item.period}{item.rows && ` · ${item.rows.length} linhas`}</small>
                {item.remote && errors.includes(item.remote) && <p className="aq-form-error" role="status">Falha na última atualização.</p>}
                {feedback?.error !== true && showFeedback(item.id)}
              </div>
              <span className="aq-business-chip" data-state={status}>{status}</span>
              {status === "Pronto" && <button type="button" className="aq-btn" aria-haspopup="dialog" aria-label={`Exportar ${item.title}`} onClick={() => {
                setFeedback(null);
                setFormats(item);
              }}>Exportar</button>}
              {status === "Indisponível" && <button type="button" className="aq-btn" onClick={retry}>Tentar novamente</button>}
              {formats?.id !== item.id && feedback?.error === true && showFeedback(item.id)}
            </li>;
          })}
        </ul>
      </BusinessPanel>
      {formats && <AdminDialog title={`Exportar ${formats.title}`} variant="aq-export-dialog" onClose={() => setFormats(null)}>
        <div className="aq-dialog-body">
          <p className="aq-form-note">{formats.period} · {formats.rows.length} linhas</p>
          {showFeedback(formats.id)}
          <div className="aq-business-actions">
            <button type="button" className="aq-btn aq-primary" onClick={() => deliver(formats, "CSV")}>Baixar CSV</button>
            <button type="button" className="aq-btn" onClick={() => deliver(formats, "PDF")}>Imprimir / salvar PDF</button>
          </div>
        </div>
      </AdminDialog>}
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
    { label:"Agenda", items:[{id:"horarios",label:"Horários"},{id:"recursos",label:"Recursos"},{id:"bloqueios",label:"Bloqueios"},{id:"operacao",label:"Operação"},{id:"agenda",label:"Google Agenda"}] },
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
      setConfigSaveStatus({ state:"error", message:reason || "O servidor recusou o salvamento. Confira a chave de admin e tente novamente." });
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
  const [profissionalDoServico, setProfissionalDoServico] = useState("");
  const [serviceToDelete, setServiceToDelete] = useState(null);
  const openServiceDialog = service => {
    setServiceForm(service
      ? { id:service.id, nome:service.nome || "", preco:String(service.preco ?? ""), duracao:String(service.duracao ?? ""), intervalo:String(service.intervalo ?? 0), ativo:service.ativo !== false, porProfissional:service.porProfissional || {} }
      : { id:null, nome:"", preco:"", duracao:"", intervalo:"0", ativo:true, porProfissional:{} });
    setProfissionalDoServico("");
    setServiceFormError("");
    setServiceDialogOpen(true);
  };
  const saveService = event => {
    event.preventDefault();
    if(!serviceForm.nome.trim()){ setServiceFormError("Informe o nome do serviço."); return; }
    if (!Number.isInteger(Number(serviceForm.intervalo)) || Number(serviceForm.intervalo) < 0 || Number(serviceForm.intervalo) > 1440 || serviceForm.intervalo === "") { setServiceFormError("Informe um intervalo entre 0 e 1440 minutos."); return; }
    const porProfissional = {};
    for (const b of barbeiros) {
      const ajuste = serviceForm.porProfissional[b.id];
      if (!ajuste) continue;
      const campos = {};
      if (ajuste.preco != null && ajuste.preco !== "") campos.preco = Number(ajuste.preco);
      if (ajuste.duracao != null && ajuste.duracao !== "") campos.duracao = Number(ajuste.duracao);
      if (ajuste.intervalo != null && ajuste.intervalo !== "") campos.intervalo = Number(ajuste.intervalo);
      if ((campos.intervalo != null && (!Number.isInteger(campos.intervalo) || campos.intervalo < 0 || campos.intervalo > 1440)) || (campos.preco != null && (!Number.isFinite(campos.preco) || campos.preco < 0)) ||
          (campos.duracao != null && (!Number.isInteger(campos.duracao) || campos.duracao < 1 || campos.duracao > 1440))) {
        setProfissionalDoServico(String(b.id));
        setServiceFormError(`Confira o preço, a duração e o intervalo de ${b.nome}.`);
        return;
      }
      if (Object.keys(campos).length) porProfissional[b.id] = campos;
    }
    configStore.set(current => {
      const list = Array.isArray(current.servicos) ? current.servicos : [];
      if(serviceForm.id !== null) {
        return { ...current, servicos:list.map(service => service.id === serviceForm.id
          ? { ...service, nome:serviceForm.nome.trim(), preco:Number(serviceForm.preco)||0, duracao:Number(serviceForm.duracao)||45, ativo:serviceForm.ativo, intervalo:Number(serviceForm.intervalo), porProfissional }
          : service) };
      }
      const id = Math.max(Date.now(), ...list.map(service => Number(service.id)||0)) + 1;
      return { ...current, servicos:[...list, {
        id, nome:serviceForm.nome.trim(), preco:Number(serviceForm.preco)||0, duracao:Number(serviceForm.duracao)||30, ativo:serviceForm.ativo, intervalo:Number(serviceForm.intervalo), porProfissional,
      }] };
    });
    setServiceDialogOpen(false);
    toast(serviceForm.id === null ? "Serviço adicionado localmente" : "Serviço atualizado localmente", A.green, "check");
  };
  const excluirServico = () => {
    if(!serviceToDelete) return;
    if (!ENV.hasBackend && (cfg.recursosDemo || []).some(r => r.servicoIds.includes(String(serviceToDelete.id)))) {
      setServiceToDelete(null);
      toast("Desvincule o serviço dos recursos antes de removê-lo do catálogo.", A.amber, "warning");
      return;
    }
    configStore.set(current => ({ ...current, servicos:(current.servicos||[]).filter(service => service.id !== serviceToDelete.id) }));
    setServiceToDelete(null);
    toast("Serviço removido localmente", A.textSec, "check");
  };

  // ── Barbeiros ──
  const [novoBarbeiro, setNovoBarbeiro] = useState("");
  const [editId, setEditId] = useState(null);
  const [editNome, setEditNome] = useState("");
  const barbeiros = cfg.barbeiros || [];
  const alterarAjuste = (campo, valor) => setServiceForm(form => ({
    ...form,
    porProfissional: {
      ...form.porProfissional,
      [profissionalDoServico]: { ...form.porProfissional[profissionalDoServico], [campo]:valor },
    },
  }));
  const addBarbeiro = () => {
    if(!novoBarbeiro.trim()){ toast("Informe o nome do barbeiro", A.amber, "warning"); return; }
    const id = Math.max(Date.now(), ...barbeiros.map(b=>b.id)) + 1;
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
    configStore.set(c => ({
      ...c,
      barbeiros:(c.barbeiros || []).filter(x => x.id !== id),
      servicos:(c.servicos || []).map(service => {
        if (!service.porProfissional?.[id]) return service;
        const { [id]: removido, ...porProfissional } = service.porProfissional;
        return { ...service, porProfissional };
      }),
    }));
    toast(`Barbeiro "${b?.nome||""}" removido`, A.textSec, "check");
  };

  return (
    <div className="aq-config-page">
      <header className="aq-config-header">
        <div>
          <h1>Configurações</h1>
          <p>{services.filter(service => service.ativo !== false).length} serviços ativos</p>
        </div>
        {ENV.hasBackend && tab !== "recursos" && <Btn onClick={salvarConfigGAS} disabled={configSaveStatus.state === "pending"}>
          <Ico n="check" size={12} color="#fff"/>{configSaveStatus.state === "pending" ? "Enviando…" : "Salvar no servidor"}
        </Btn>}
      </header>

      {tab !== "recursos" && <div className="aq-config-persistence" data-state={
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
      </div>}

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

      {tab === "recursos" && <ResourceSettings
        demo={ENV.hasBackend ? null : { recursos:cfg.recursosDemo || [], horarios:cfg.horarios, servicos:services }}
        loadResources={api.recursosListar}
        saveResource={ENV.hasBackend ? api.recursoSalvar : salvarRecursoDemo}
      />}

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
          <label className="aq-config-field">
            <span>Intervalo após o serviço (min)</span>
            <input className="aq-config-input" type="number" min="0" max="1440" step="1" value={serviceForm.intervalo} onChange={event=>setServiceForm(current=>({...current,intervalo:event.target.value}))}/>
            <small>Tempo de preparação reservado após o atendimento.</small>
          </label>
          <fieldset className="aq-config-professional-terms">
            <legend>Preço, duração e intervalo por profissional</legend>
            {barbeiros.length ? <>
              <label className="aq-config-field">
                <span>Profissional</span>
                <select className="aq-config-input" value={profissionalDoServico} onChange={event => setProfissionalDoServico(event.target.value)}>
                  <option value="">Selecione um profissional</option>
                  {barbeiros.map(b => <option key={b.id} value={b.id}>{b.nome}{b.ativo === false ? " (inativo)" : ""}</option>)}
                </select>
              </label>
              {profissionalDoServico && <div className="aq-form-grid">
                <label className="aq-config-field">
                  <span>Preço individual (R$)</span>
                  <input className="aq-config-input" type="number" min="0" step="0.01"
                    value={serviceForm.porProfissional[profissionalDoServico]?.preco ?? ""}
                    onChange={event => alterarAjuste("preco", event.target.value)}/>
                  <small>Padrão {moneyBRL.format(Number(serviceForm.preco) || 0)}</small>
                </label>
                <label className="aq-config-field">
                  <span>Duração individual (min)</span>
                  <input className="aq-config-input" type="number" min="1" max="1440" step="1"
                    value={serviceForm.porProfissional[profissionalDoServico]?.duracao ?? ""}
                    onChange={event => alterarAjuste("duracao", event.target.value)}/>
                  <small>Padrão {Number(serviceForm.duracao) || (serviceForm.id === null ? 30 : 45)} min</small>
                </label>
                <label className="aq-config-field">
                  <span>Intervalo individual (min)</span>
                  <input className="aq-config-input" type="number" min="0" max="1440" step="1" value={serviceForm.porProfissional[profissionalDoServico]?.intervalo ?? ""} onChange={event => alterarAjuste("intervalo", event.target.value)}/>
                  <small>Padrão {Number(serviceForm.intervalo) || 0} min</small>
                </label>
              </div>}
              <small>Deixe o campo em branco para usar o padrão do serviço.</small>
            </> : <small>Cadastre um profissional em Barbeiros para definir valores individuais.</small>}
          </fieldset>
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
const HomePage = ({ agenda, navigate, live, canAccess }) => {
  const now = useLiveTime();
  if (live.mode === "real" && live.perfil === "barbeiro") {
    return (
      <div className="aq-page">
        <div className="aq-page-head"><div><h1>Hoje</h1><p>{formatDateBR(now)}</p></div></div>
        <section className="aq-panel" role="status">
          <h2>Visão individual indisponível</h2>
          <p>O servidor ainda não vincula este perfil a uma agenda individual. Os dados de clientes e atendimentos ficam ocultos nesta sessão.</p>
        </section>
      </div>
    );
  }
  return (
    <div className="aq-page">
      <div className="aq-page-head">
        <div><h1>Hoje</h1><p>{formatDateBR(now)}</p></div>
        {canAccess("agenda") && <button className="aq-btn" type="button" onClick={() => navigate("agenda")}><Ico n="calendar" size={18}/>Ver agenda</button>}
      </div>
      <DailyMetrics agenda={agenda} showRevenue={canAccess("finance")}/>
      <div className="aq-today-layout">
        <MorningBriefing agenda={agenda} navigate={navigate} canAccess={canAccess}/>
        <AgendaDia agenda={agenda} navigate={navigate} canOpen={canAccess("agenda")}/>
      </div>
      {canAccess("finance") && <div className="aq-analysis">
        <h2>Indicadores do negócio</h2>
        <div className="aq-analysis-grid"><RetencaoChart/><ScoreDistrib/>{canAccess("clients") && <ClientesRisco/>}{canAccess("waitlist") && <WaitlistHome/>}</div>
        <MetricasReais/>
      </div>}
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
  const [{ active: activeNav, denied: accessDenied }, setRoute] = useState(() => resolveInitialNavigation(live));
  const [agenda, setAgenda] = useState(() => DB.agenda);
  const [focusSlot, setFocusSlot] = useState(null);
  const [clientFilter, setClientFilter] = useState("todos");
  const [overlay, setOverlay] = useState(null);
  const [bookingTime, setBookingTime] = useState("");
  const [showOnboard, setShowOnboard] = useState(() => canAccessNavigation("config", live) && !isOnboarded());
  const [notifications, setNotifications] = useState(() => live.mode === "demo" ? NOTIFS_DATA : []);
  const mainRef = useRef(null);
  const closeOverlay = () => setOverlay(null);
  const navigation = navigationForSession(live);
  const availablePages = navigation.flatMap(group => group.items);
  const fallbackPage = availablePages.find(item => item.id === "dash")?.id || availablePages[0]?.id || null;
  const canAccess = pageId => canAccessNavigation(pageId, live);
  const canCreateBooking = canAccess("agenda");

  const navigate = (page, slotId, filter) => {
    if (!canAccess(page)) {
      setRoute({ active: null, denied: page });
      setOverlay(null);
      return;
    }
    setFocusSlot(slotId != null ? { id: slotId } : null);
    setClientFilter(filter || "todos");
    setRoute({ active: page, denied: null });
    setOverlay(null);
    writePageUrl(page);
    mainRef.current?.scrollTo(0, 0);
  };
  const returnFromDenied = () => {
    if (!fallbackPage) {
      live.logout();
      return;
    }
    setRoute({ active: fallbackPage, denied: null });
    setOverlay(null);
    writePageUrl(fallbackPage, true);
    mainRef.current?.scrollTo(0, 0);
  };
  const openBooking = time => {
    if (!canCreateBooking) {
      setRoute({ active: null, denied: "agenda" });
      return;
    }
    setBookingTime(typeof time === "string" ? time : "");
    setOverlay("booking");
  };

  useEffect(() => {
    const syncRoute = () => {
      setRoute(resolveInitialNavigation(live));
      setOverlay(null);
      setFocusSlot(null);
      setClientFilter("todos");
      mainRef.current?.scrollTo(0, 0);
    };
    window.addEventListener("popstate", syncRoute);
    return () => window.removeEventListener("popstate", syncRoute);
  }, [live.mode, live.perfil, live.permissoes, fallbackPage]);

  useEffect(() => {
    const shortcut = event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && (!showOnboard || accessDenied) && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        setOverlay("search");
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [showOnboard, accessDenied]);

  const page = availablePages.find(item => item.id === activeNav);
  const deniedItem = ADMIN_NAV.flatMap(group => group.items).find(item => item.id === accessDenied);
  const isCriticalPage = activeNav === "dash" || activeNav === "agenda";
  const renderPage = () => {
    if (accessDenied) return <AccessDeniedPage target={deniedItem?.label || "área solicitada"} profile={live.perfil} canReturn={!!fallbackPage} onReturn={returnFromDenied}/>;
    switch (activeNav) {
      case "dash":     return <HomePage agenda={agenda} navigate={navigate} live={live} canAccess={canAccess}/>;
      case "agenda":   return <AgendaPage agendaState={agenda} setAgendaState={setAgenda} onNew={openBooking} focusSlot={focusSlot} navigate={navigate}/>;
      case "clients":  return <ClientesPage key={clientFilter} initialFilter={clientFilter}/>;
      case "crm":      return <CRMPage/>;
      case "flyer":    return <FlyerPage configStore={configStore} fallbackConfig={DEFAULT_CONFIG} demo={live.mode === "demo"} navigate={navigate}/>;
      case "finance":  return <FinanceiroPage/>;
      case "caixa":    return <CaixaPage/>;
      case "loyalty":   return <LoyaltyPage setAgenda={setAgenda}/>;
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
      {showOnboard && !accessDenied && <Onboarding onDone={() => setShowOnboard(false)}/>}
      <aside className="aq-sidebar">
        <Brand/>
        <AdminNavigation active={activeNav} navigate={navigate} groups={navigation}/>
        <AdminAccount {...live}/>
      </aside>
      <div className="aq-workspace">
        <Topbar title={accessDenied ? "Acesso não autorizado" : isCriticalPage ? "Painel de gestão" : page?.label || "Painel de gestão"}
          onSearch={() => setOverlay("search")} onNotifications={() => setOverlay("notifications")}
          unread={notifications.filter(item => item.unread).length} onNew={openBooking} canCreate={canCreateBooking}/>
        <main className="aq-main" ref={mainRef} aria-label={accessDenied ? "Acesso não autorizado" : page?.label || "Painel de gestão"}>
          <div className={isCriticalPage ? "aq-content" : "aq-content aq-legacy"} key={activeNav}>
            {renderPage()}
          </div>
        </main>
      </div>
      <MobileNav active={activeNav} navigation={navigation} navigate={navigate} onNew={openBooking} onMore={() => setOverlay("navigation")} canCreate={canCreateBooking} canSignOut={live.mode === "real"}/>
      {overlay === "navigation" && <AdminDialog title="Mais opções" variant="aq-navigation-dialog" onClose={closeOverlay}>
        <div className="aq-dialog-body"><AdminNavigation active={activeNav} navigate={navigate} groups={navigation}/><AdminAccount {...live}/></div>
      </AdminDialog>}
      {overlay === "search" && <SearchModal agenda={agenda} onClose={closeOverlay} onNavigate={navigate} navigation={navigation} canAccess={canAccess}/>}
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
  const authAttempt = useRef(0);

  // tenta abrir o painel com a chave atual (no 1º carregamento e no refresh)
  const load = useCallback(async () => {
    const attempt = ++authAttempt.current;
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
      if (attempt !== authAttempt.current) return false;
      if (r?.success === true && r.autenticado === true && Object.hasOwn(PROFILE_LABEL, r.perfil)) {
        liveDataStore.set(adaptDashboardForProfile(r));
        setMeta({ mode:"real", perfil:r.perfil||null, permissoes:r.permissoes||null });
        setError(""); setStatus("ready"); return;
      }
      adminKeyStore.set("");
      liveDataStore.set(null);
      setError("Chave incorreta. Tente novamente.");
      setStatus("login");
    } catch (e) {
      if (attempt !== authAttempt.current) return false;
      liveDataStore.set(null);
      setError("Não consegui falar com o servidor. Verifique a conexão.");
      setStatus("login");
    }
  }, []);

  useEffect(() => { load(); /* 1ª vez */ }, [load]);

  // chamado pela tela de login
  const doLogin = useCallback(async (k) => {
    const attempt = ++authAttempt.current;
    setError("");
    try {
      const r = await api.dashboard(k);
      if (attempt !== authAttempt.current) return false;
      if (r?.success === true && r.autenticado === true && Object.hasOwn(PROFILE_LABEL, r.perfil)) {
        adminKeyStore.set(k);                 // persiste só neste aparelho
        liveDataStore.set(adaptDashboardForProfile(r));
        setMeta({ mode:"real", perfil:r.perfil||null, permissoes:r.permissoes||null });
        setStatus("ready");
        return true;
      }
      setError("Chave incorreta. Tente novamente.");
      return false;
    } catch (e) {
      if (attempt !== authAttempt.current) return false;
      liveDataStore.set(null);
      setError("Não consegui falar com o servidor. Verifique a conexão e tente de novo.");
      return false;
    }
  }, []);

  const logout = useCallback(() => {
    authAttempt.current++;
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

