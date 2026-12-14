import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureMesclagem, keys } from "./fixtures/sheets-mesclagem.mjs";

const telefone = "5500000000051";
const servico = { id:1 };
const admin = { origem:"admin", key:keys.admin };

function agenda() {
  const f = fixtureMesclagem();
  const { ctx } = f;
  const config = ctx.defaultConfig_();
  config.barbeiros = [{ id:1, nome:"Ana Fictícia" }, { id:2, nome:"Bruno Fictício" }];
  config.servicos = [
    { id:1, nome:"Corte", preco:45, duracao:45, porProfissional:{ 1:{ preco:65, duracao:75 } } },
    { id:2, nome:"Barba", preco:30, duracao:30, porProfissional:{ 1:{ preco:0 } } },
  ];
  config.operacao.antecedencia = 0;
  ctx.saveConfig_(config);
  for (const fn of ["enviarConfirmacaoWhatsApp_", "enviarEmailConfirmacao_", "notificarDonoNovoAgendamento_"]) {
    ctx[fn] = () => {};
  }
  const proximaSemana = new Date();
  proximaSemana.setUTCDate(proximaSemana.getUTCDate() + 8 - proximaSemana.getUTCDay());
  const data = proximaSemana.toISOString().slice(0, 10);
  return {
    ...f, config, data,
    slots:(barbeiroId, servicos = [servico]) => f.get("slots", { data, barbeiroId, servicos:JSON.stringify(servicos) }),
    painel:barbeiroId => f.post("slotsAdmin", { data, barbeiroId, servicos:[servico] }),
    agendar:(barbeiroId, horario, extra = {}) => f.post("agendamento", {
      data, barbeiroId, horario, telefone, nome:"Cliente Fictício", servicos:[servico], ...extra,
    }),
  };
}

test("painel e portal aplicam a mesma cotação e horários; campos vazios herdam o catálogo", () => {
  const f = agenda();
  for (const [id, preco, duracao, ultimoHorario] of [[1, 65, 75, "17:45"], [2, 45, 45, "18:15"], ["", 45, 45, "18:15"]]) {
    const publicos = f.slots(id);
    assert.deepEqual(f.painel(id), publicos);
    assert.deepEqual([publicos.cotacao.preco, publicos.cotacao.duracao, publicos.slots.at(-1)], [preco, duracao, ultimoHorario]);
  }
  const combinado = f.slots(1, [servico, { id:2 }]).cotacao;
  assert.deepEqual([combinado.bruto, combinado.preco, combinado.duracao], [65, 58.5, 105]);
});

test("a gravação aplica valores oficiais e a trava de operação protege horários por profissional", () => {
  const f = agenda();
  const pedido = { requestId:"ficticio", servicos:[{ id:1, preco:0, duracao:1 }] };
  f.control.busy = true;
  assert.equal(f.agendar(1, "09:00", pedido).code, "ocupado");
  f.control.busy = false;
  const reserva = f.agendar(1, "09:00", pedido);
  assert.deepEqual([reserva.success, reserva.preco, reserva.duracao], [true, 65, 75]);
  assert.deepEqual(f.agendar(1, "09:00", pedido), reserva);
  assert.equal(f.slots(1).slots.includes("10:00"), false);
  assert.equal(f.agendar(1, "10:00").success, false);
  assert.equal(f.agendar(1, "18:00").success, false);
  assert.equal(f.agendar(2, "09:00", { ...admin, telefone:"5500000000052" }).success, true);
});

test("coluna R preserva presença em Q e reagendamento usa o preço e a duração aceitos", () => {
  const f = agenda();
  const { AG, STATUS } = f.ctx;
  const linhas = f.rows("Agendamentos");
  linhas[0].splice(17);
  const antiga = ["ANTIGA", "Pessoa Fictícia", "Pessoa F.", telefone, "CLI-090", "Corte", 45, f.data, "11:00", 41,
    STATUS.CONFIRMADO, "", "", "Ana Fictícia", "", "", '[{"para":"confirmado"}]'];
  linhas.push(antiga.slice());
  const consulta = f.slots(1);
  const primeira = f.agendar(1, "09:00", { cotacao:consulta.cotacao });
  assert.equal(primeira.success, true);
  assert.deepEqual(linhas[0].slice(AG.PRESENCA_HIST), ["HistoricoPresenca", "BarbeiroID", "IntervaloMin"]);
  assert.deepEqual(linhas.at(-1).slice(AG.PRESENCA_HIST), ["", 1, 0]);
  assert.deepEqual(linhas.at(-2), antiga);
  f.config.servicos[0].porProfissional[1] = { preco:85, duracao:30 };
  assert.equal(f.post("salvarConfig", { config:f.config }).success, true);
  assert.equal(f.agendar(1, "17:45", { cotacao:consulta.cotacao }).success, false);
  const params = { agendamentoId:primeira.id, tel:telefone };
  const remarcacao = f.get("slots", { data:f.data, ...params });
  assert.deepEqual(remarcacao.cotacao, { preco:65, duracao:75 });
  assert.equal(remarcacao.slots.includes("18:00"), false);
  assert.equal(f.post("reagendar", { ...params, novoHorario:{ hora:"09:15" } }).success, true);
  assert.deepEqual([linhas.at(-1)[AG.PRECO], linhas.at(-1)[AG.DUR]], [65, 75]);
  linhas.at(-1)[AG.STATUS] = STATUS.REALIZADO;
  assert.equal(f.post("reagendar", params).success, false);
  assert.equal(f.get("slots", { data:f.data, ...params }).success, false);
});

test("Google Agenda externo bloqueia a equipe e o espelho de uma reserva não bloqueia outro profissional", () => {
  const f = agenda();
  const { AG } = f.ctx;
  assert.equal(f.agendar(1, "09:00").success, true);
  const agendamentoId = f.rows("Agendamentos").at(-1)[AG.ID];
  const evento = (inicio, fim, descricao) => ({
    getStartTime:() => f.ctx.parseDataHora_(f.data, inicio),
    getEndTime:() => f.ctx.parseDataHora_(f.data, fim),
    isAllDayEvent:() => false,
    getDescription:() => descricao,
  });
  f.ctx.props_().setProperty("CALENDAR_ID", "ficticio");
  f.ctx.CalendarApp = { getCalendarById:() => ({ getEvents:() => [
    evento("09:00", "10:15", "Agendamento: " + agendamentoId),
    evento("14:00", "15:00", "Bloqueio fictício"),
  ] }) };
  assert.equal(f.slots(2).slots.includes("09:00"), true);
  assert.equal(f.slots(2).slots.includes("14:00"), false);
  assert.equal(f.agendar(2, "14:00").success, false);
  f.ctx.CalendarApp.getCalendarById = () => null;
  assert.match(f.slots(2).error, /Google Agenda/);
  assert.match(f.agendar(2, "16:00").error, /Google Agenda/);
});

test("recusa coluna ocupada e configuração inválida sem alterar as reservas", () => {
  const f = agenda();
  const { BARBEIRO_ID } = f.ctx.AG;
  const linhas = f.rows("Agendamentos");
  linhas[0].splice(17);
  linhas[1][BARBEIRO_ID] = "Conteúdo anterior";
  const antes = structuredClone(linhas);
  assert.match(f.agendar(1, "09:00").error, /coluna/);
  assert.deepEqual(linhas, antes);
  f.config.servicos[0].porProfissional[1] = { duracao:0 };
  assert.equal(f.post("salvarConfig", { config:f.config }).success, false);
  assert.deepEqual(linhas, antes);
});


test("intervalo é ocupado por profissional, preservado na remarcação e liberado no cancelamento", () => {
  const f = agenda();
  f.config.servicos[0].intervalo = 15;
  f.config.servicos[0].porProfissional[1].intervalo = 30;
  assert.equal(f.post("salvarConfig", { config:f.config }).success, true);
  const consulta = f.slots(1);
  assert.equal(consulta.cotacao.intervalo, 30);
  assert.equal(f.slots(2).cotacao.intervalo, 15);
  const reserva = f.agendar(1, "09:00", { cotacao:consulta.cotacao });
  assert.equal(reserva.success, true);
  assert.equal(f.rows("Agendamentos").at(-1)[f.ctx.AG.INTERVALO], 30);
  assert.equal(f.slots(1).slots.includes("10:30"), false);
  assert.equal(f.slots(1).slots.includes("10:45"), true);
  assert.equal(f.slots(2).slots.includes("09:00"), true);
  assert.equal(f.agendar(1, "10:30").success, false);
  f.config.servicos[0].porProfissional[1].intervalo = 0;
  assert.equal(f.post("salvarConfig", { config:f.config }).success, true);
  const parametros = { agendamentoId:reserva.id, tel:telefone };
  assert.equal(f.get("slots", { data:f.data, ...parametros }).cotacao.intervalo, 30);
  assert.equal(f.post("reagendar", { ...parametros, novoHorario:{ hora:"09:15" } }).success, true);
  assert.equal(f.rows("Agendamentos").at(-1)[f.ctx.AG.INTERVALO], 30);
  assert.equal(f.post("cancelar", { ...parametros, ...admin }).success, true);
  assert.equal(f.slots(1).slots.includes("09:15"), true);
});

test("intervalo da nova reserva impede conflito anterior e usa o maior entre serviços", () => {
  const f = agenda();
  f.config.servicos[0].intervalo = 15;
  f.config.servicos[1].intervalo = 30;
  assert.equal(f.post("salvarConfig", { config:f.config }).success, true);
  assert.equal(f.slots(2, [servico, {id:2}]).cotacao.intervalo, 30);
  assert.equal(f.agendar(2, "10:00").success, true);
  assert.equal(f.slots(2).slots.includes("09:00"), true);
  assert.equal(f.slots(2).slots.includes("09:15"), false);
  assert.equal(f.agendar(2, "09:15").success, false);
  f.config.servicos[0].intervalo = -1;
  assert.equal(f.post("salvarConfig", { config:f.config }).success, false);
});

test("coluna de intervalo ocupada e cotação de intervalo desatualizada não gravam", () => {
  const f = agenda();
  const linhas = f.rows("Agendamentos");
  linhas[0].pop();
  linhas[1][f.ctx.AG.INTERVALO] = "dado existente";
  const antes = structuredClone(linhas);
  assert.match(f.agendar(1, "09:00").error, /coluna/);
  assert.deepEqual(linhas, antes);
  linhas[1][f.ctx.AG.INTERVALO] = "";
  const cotacao = f.slots(1).cotacao;
  f.config.servicos[0].intervalo = 15;
  assert.equal(f.post("salvarConfig", {config:f.config}).success, true);
  assert.equal(f.agendar(1, "09:00", {cotacao}).success, false);
});

test("portal, painel e remarcação liberam 10h15 quando o atendimento acaba às 10h", () => {
  const f = agenda();
  f.config.servicos[0].intervalo = 15;
  assert.equal(f.post("salvarConfig", { config:f.config }).success, true);
  const anterior = f.agendar(2, "09:15");
  const posterior = f.agendar(2, "14:00");
  assert.equal(anterior.duracao, 45);
  assert.equal(posterior.success, true);
  const params = { data:f.data, agendamentoId:posterior.id, tel:telefone };
  for (const consulta of [f.slots(2), f.painel(2), f.get("slots", params), f.post("slotsAdmin", params)]) {
    assert.equal(consulta.slots.find(hora => hora >= "10:00"), "10:15");
  }
  assert.equal(f.post("reagendar", { ...params, novoHorario:{ hora:"10:00" } }).success, false);
  assert.equal(f.post("reagendar", { ...params, novoHorario:{ hora:"10:15" } }).success, true);
  assert.equal(f.post("cancelar", { agendamentoId:anterior.id, ...admin }).success, true);
  assert.equal(f.slots(2).slots.includes("09:15"), true);
});
