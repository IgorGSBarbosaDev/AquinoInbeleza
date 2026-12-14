import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

const codigo = readFileSync(new URL("../backend/Codigo.gs", import.meta.url), "utf8");
const agora = Date.parse("2026-12-13T12:00:00");

function criarCenario() {
  const tabelas = new Map();
  const propriedades = new Map();
  const mensagens = [];
  let ocupado = false;
  class Relogio extends Date {
    constructor(...args) { super(...(args.length ? args : [agora])); }
    static now() { return agora; }
  }
  function aba(nome) {
    const linhas = tabelas.get(nome);
    if (!linhas) return null;
    return {
      appendRow: row => linhas.push(Array.from(row)),
      getDataRange: () => ({ getValues: () => linhas.map(row => row.slice()) }),
      getRange: (row, col, altura = 1, largura = 1) => {
        const ler = () => linhas[row - 1][col - 1] ?? "";
        const gravar = valores => valores.forEach((linha, i) =>
          linha.forEach((value, j) => { linhas[row - 1 + i][col - 1 + j] = value; }));
        return {
          getValue: ler,
          setValue: value => gravar([[value]]),
          getValues: () => Array.from({ length:altura }, (_, i) =>
            Array.from({ length:largura }, (_, j) => linhas[row - 1 + i][col - 1 + j] ?? "")),
          setValues: gravar,
        };
      },
    };
  }
  const gas = createContext({
    Date: Relogio,
    Session: { getScriptTimeZone: () => "UTC" },
    Utilities: { formatDate: (date, _, fmt) =>
      fmt === "yyyy-MM-dd" ? date.toISOString().slice(0, 10) : date.toISOString() },
    SpreadsheetApp: {
      flush() {},
      getActiveSpreadsheet: () => ({
        getSheetByName: aba,
        insertSheet: nome => { tabelas.set(nome, []); return aba(nome); },
      }),
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => Object.fromEntries(propriedades),
      getProperty: key => propriedades.get(key),
      setProperty: (key, value) => propriedades.set(key, value),
    }) },
    LockService: { getScriptLock: () => ({
      tryLock() { if (ocupado) return false; ocupado = true; return true; },
      releaseLock() { ocupado = false; },
    }) },
  });
  runInContext(codigo, gas);
  gas.setEstado_ = () => {};
  gas.enviarWhatsApp_ = (tel, msg) => mensagens.push({ tel, msg });
  gas.removerEventoCalendar_ = () => {};
  gas.registrarMetrica_ = () => {};
  gas.registrarFinanceiro_ = () => {};
  gas.getConfig_ = () => ({ produtos:[] });
  gas.addPontos_ = () => 0;
  const { SHEETS, HEADERS, AG, STATUS, CM } = gas;
  // Emula os cabeçalhos anteriores à atualização.
  tabelas.set(SHEETS.AGENDAMENTOS, [Array.from(HEADERS.AGENDAMENTOS).slice(0, AG.PRESENCA_HIST)]);
  tabelas.set(SHEETS.COMANDAS, [Array.from(HEADERS.COMANDAS).slice(0, CM.CUPOM_MARCO)]);
  aba(SHEETS.AGENDAMENTOS);
  for (const [codigo, valor] of [["FIEL5", 10], ["OURO10", 15], ["VIP20", 20]]) {
    gas.actionCupomSalvar_({ codigo, valor });
  }

  function agenda(id, status = STATUS.CONFIRMADO, data = "2026-12-13", hora = "09:00", cliente = "CLI-001") {
    const row = [id, "Cliente Fictício", "C. F.", "5500000000000", cliente, "Corte", 30, data, hora, 100, status];
    aba(SHEETS.AGENDAMENTOS).appendRow(row);
  }
  function concluir(id, motivo) { return gas.actionConcluirAtendimento_({ agendamentoId:id, motivo }); }
  function falta(id, motivo) { return gas.actionMarcarFalta_({ agendamentoId:id, motivo }); }
  function progresso(cliente = "CLI-001") {
    return gas.progressoMarcos_(cliente, gas.dadosMarcos_(gas.getAgendamentos_()));
  }
  function comanda(id, cliente = "CLI-001") {
    aba(SHEETS.COMANDAS).appendRow([id, "CAIXA-FICTICIO", cliente, "Cliente Fictício",
      '[{"nome":"Corte","preco":100,"qtd":1}]', 0, 100, "", "aberta", "", ""]);
  }
  const fechar = id => gas.actionComandaFechar_({
    id, cupom:"FIEL5", descontoMarco:10, totalMarco:90, formaPagamento:{ dinheiro:90 },
  });
  return { gas, status:STATUS, tabelas, propriedades, mensagens, agenda, concluir, falta, progresso, comanda, fechar };
}

test("apenas conclusões comprovadas contam e a pesquisa nunca promove uma reserva", () => {
  const { gas, status, agenda, progresso, concluir, mensagens } = criarCenario();
  agenda("reserva", status.CONFIRMADO, "2026-12-13", "10:00");
  agenda("nps-cliente", status.PRESENCA, "2026-12-13", "10:00");
  agenda("cancelado", status.CANCELADO);
  agenda("faltou", status.FALTOU);
  agenda("legado", status.REALIZADO, "2026-12-01");
  agenda("futuro", status.CONFIRMADO, "2026-12-13", "12:30");
  agenda("em-servico", status.CONFIRMADO, "2026-12-13", "11:45");
  agenda("hora-invalida", status.CONFIRMADO, "2026-12-13", "agora");
  gas.verificarFeedback();
  assert.equal(mensagens.length, 0);
  assert.equal(gas.getAgendamentos_()[0][gas.AG.STATUS], status.CONFIRMADO);
  assert.equal(gas.getAgendamentos_()[1][gas.AG.STATUS], status.PRESENCA);
  assert.equal(progresso().visitasConcluidas, 0);
  for (const id of ["cancelado", "futuro", "em-servico", "hora-invalida", "legado"]) {
    assert.equal(concluir(id).success, false, id);
  }
  assert.equal(concluir("reserva").success, true);
  assert.equal(concluir("reserva").alterado, false);
  assert.equal(concluir("legado", "Conferido com registro fictício").success, true);
  gas.verificarFeedback();
  gas.verificarFeedback();
  assert.equal(mensagens.length, 1);
  assert.equal(progresso().visitasConcluidas, 2);
  agenda("duplicado");
  agenda("duplicado");
  assert.equal(concluir("duplicado").success, false);
  assert.equal(progresso().visitasConcluidas, 2);
});

test("os marcos abrem exatamente nas visitas 5, 10 e 20", () => {
  const { agenda, concluir, progresso } = criarCenario();
  for (let visita = 1; visita <= 21; visita++) {
    agenda("ag-" + visita);
    assert.equal(concluir("ag-" + visita).success, true);
    const atual = progresso();
    const marcos = [5, 10, 20];
    assert.equal(atual.visitasConcluidas, visita);
    assert.equal(atual.proximoMarco, marcos.find(m => m > visita) ?? null);
    assert.deepEqual(Array.from(atual.recompensas, r => r.marco), marcos.filter(m => m <= visita));
    assert.ok(atual.recompensas.every(r => r.status === "disponivel"));
  }
});

test("correção exige evidência, suspende o cupom e conserva o resgate já feito", () => {
  const { gas, agenda, concluir, falta, progresso, comanda, fechar } = criarCenario();
  for (let visita = 1; visita <= 5; visita++) {
    agenda("ag-" + visita);
    concluir("ag-" + visita);
  }
  comanda("comanda-1");
  comanda("comanda-2");
  comanda("outro-cliente", "CLI-002");
  assert.equal(fechar("outro-cliente").success, false);
  assert.equal(falta("ag-5").success, false);
  assert.equal(falta("ag-5", "Conferida falta no registro fictício").success, true);
  assert.equal(progresso().visitasConcluidas, 4);
  assert.equal(fechar("comanda-1").success, false);
  assert.equal(concluir("ag-5", "Evidência fictícia de comparecimento recuperada").success, true);
  assert.equal(fechar("comanda-1").total, 90);
  assert.equal(fechar("comanda-1").success, false);
  assert.equal(fechar("comanda-2").success, false);
  assert.equal(falta("ag-5", "Comparecimento invalidado após revisão fictícia").success, true);
  assert.equal(progresso().visitasConcluidas, 4);
  assert.equal(progresso().recompensas[0].status, "usada");
  concluir("ag-5", "Confirmação fictícia final");
  assert.equal(progresso().recompensas[0].status, "usada");
  assert.equal(fechar("comanda-2").success, false);
  const historico = JSON.parse(gas.getAgendamentos_()[4][gas.AG.PRESENCA_HIST]);
  assert.deepEqual(historico.map(e => e.para), ["realizado", "faltou", "realizado", "faltou", "realizado"]);
  assert.equal(gas.actionCupomListar_().cupons.find(c => c.codigo === "FIEL5").usoCount, 1);
});

test("promessa legada e cupom desativado ficam indisponíveis para resgate", () => {
  const { gas, agenda, concluir, progresso, propriedades, comanda, fechar } = criarCenario();
  for (let visita = 1; visita <= 5; visita++) {
    agenda("ag-" + visita);
    concluir("ag-" + visita);
  }
  gas.actionCupomSalvar_({ codigo:"FIEL5", valor:10, ativo:false });
  comanda("comanda");
  assert.equal(progresso().recompensas[0].status, "indisponivel");
  assert.equal(fechar("comanda").success, false);
  gas.actionCupomSalvar_({ codigo:"FIEL5", valor:10 });
  propriedades.set("done_marco_CLI-001_5", "1");
  assert.equal(progresso().recompensas[0].status, "em_revisao");
  assert.equal(fechar("comanda").success, false);
});

test("a API de conclusão exige perfil administrativo e avisa quando o lock está ocupado", () => {
  const { gas, agenda, propriedades, progresso } = criarCenario();
  agenda("ag-1");
  gas.json_ = value => value;
  gas.checarRateLimit_ = () => true;
  propriedades.set(gas.PROP.SITE_TOKEN, "site-ficticio");
  propriedades.set(gas.PROP.ADMIN_KEY, "admin-ficticio");
  propriedades.set(gas.PROP.BARBEIRO_KEY, "barbeiro-ficticio");
  const concluir = key => gas.doPost({ postData:{ contents:JSON.stringify({
    token:"site-ficticio", action:"concluirAtendimento", agendamentoId:"ag-1", key,
  }) } });
  assert.equal(concluir("").success, false);
  assert.equal(concluir("barbeiro-ficticio").success, false);
  const concorrente = gas.LockService.getScriptLock();
  assert.equal(concorrente.tryLock(), true);
  assert.match(concluir("admin-ficticio").error, /andamento/);
  assert.equal(progresso().visitasConcluidas, 0);
  concorrente.releaseLock();
  assert.equal(concluir("admin-ficticio").success, true);
  assert.equal(progresso().visitasConcluidas, 1);
});
