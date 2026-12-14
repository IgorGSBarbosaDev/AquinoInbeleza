import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureMesclagem, keys } from "./fixtures/sheets-mesclagem.mjs";

function cadastro(ctx, patch = {}) {
  return {
    id:"ead99745-b100-4ff9-a418-2eca48946eed",
    versao:0,
    nome:" Sala Fictícia ",
    ativo:true,
    capacidade:2,
    horarios:JSON.parse(JSON.stringify(ctx.defaultConfig_().horarios)),
    servicoIds:["1", "2", "1"],
    ...patch,
  };
}

test("admin cadastra e lista recurso com capacidade, expediente normalizado e serviços por ID", () => {
  const f = fixtureMesclagem();
  assert.deepEqual(f.post("recursosListar").recursos, []);
  const r = f.post("recursoSalvar", { recurso:cadastro(f.ctx) });
  assert.equal(r.success, true);
  const salvo = r.recurso;
  assert.deepEqual([salvo.nome, salvo.ativo, salvo.capacidade, salvo.versao], ["Sala Fictícia", true, 2, 1]);
  assert.deepEqual(salvo.servicoIds, ["1", "2"]);
  assert.deepEqual(salvo.horarios.at(-1), { dia:"Domingo", fechado:true, abre:"", fecha:"" });
  assert.deepEqual(f.post("recursosListar").recursos, [salvo]);
  assert.equal(f.get("getConfig").config.recursos, undefined);
  assert.equal(f.get("recursosListar").success, false);
  assert.equal(f.post("recursosListar", {}, keys.recepcao).code, "sem_permissao");
  assert.equal(f.post("recursoSalvar", { recurso:cadastro(f.ctx) }, keys.barbeiro).code, "sem_permissao");
});

test("cadastro rejeita dados inválidos sem persistir registros parciais", () => {
  const f = fixtureMesclagem();
  const valido = cadastro(f.ctx);
  const horas = valido.horarios;
  for (const patch of [
    { id:"chave_invalida" },
    { nome:" " },
    { ativo:"true" },
    { capacidade:0 },
    { capacidade:1.5 },
    { servicoIds:["999"] },
    { horarios:horas.slice(1) },
    { horarios:[...horas.slice(1), horas[1]] },
    { horarios:[{ ...horas[0], abre:"17:00", fecha:"11:00" }, ...horas.slice(1)] },
    { horarios:[{ ...horas[0], abre:"08:00", fecha:"24:00" }, ...horas.slice(1)] },
  ]) {
    assert.equal(f.post("recursoSalvar", { recurso:{ ...valido, ...patch } }).success, false);
  }
  assert.deepEqual(f.post("recursosListar").recursos, []);
});

test("reenvio é idempotente e edição concorrente não sobrescreve a versão atual", () => {
  const f = fixtureMesclagem();
  const recurso = cadastro(f.ctx);
  f.control.busy = true;
  assert.equal(f.post("recursoSalvar", { recurso }).code, "ocupado");
  f.control.busy = false;
  const primeira = f.post("recursoSalvar", { recurso });
  assert.equal(primeira.success, true);
  assert.deepEqual(f.post("recursoSalvar", { recurso }), primeira);
  const inativada = f.post("recursoSalvar", { recurso:{ ...primeira.recurso, ativo:false } });
  assert.equal(inativada.success, true);
  assert.deepEqual([inativada.recurso.id, inativada.recurso.versao, inativada.recurso.ativo], [recurso.id, 2, false]);
  assert.equal(f.post("recursoSalvar", { recurso:{ ...primeira.recurso, capacidade:3 } }).code, "recurso_desatualizado");
  assert.deepEqual(f.post("recursosListar").recursos, [inativada.recurso]);
});

test("vínculos sobrevivem à gravação geral e impedem excluir serviços até a desvinculação", () => {
  const f = fixtureMesclagem();
  const { recurso } = f.post("recursoSalvar", { recurso:cadastro(f.ctx, { ativo:false }) });
  const config = f.get("getConfig").config;
  const semCorte = { ...config, servicos:config.servicos.filter(s => s.id !== 1) };
  assert.equal(f.post("salvarConfig", { config:semCorte }).code, "servico_vinculado");
  assert.equal(f.post("servicoDelete", { id:1 }).code, "servico_vinculado");
  assert.equal(f.post("salvarConfig", { config }).success, true);
  assert.deepEqual(f.post("recursosListar").recursos, [recurso]);
  assert.equal(f.post("recursoSalvar", { recurso:{ ...recurso, servicoIds:["2"] } }).success, true);
  assert.equal(f.post("servicoDelete", { id:1 }).success, true);
  assert.equal(f.post("servicoCreate", { nome:"Novo serviço fictício" }).servico.id > 5, true);
  assert.deepEqual(f.post("recursosListar").recursos[0].servicoIds, ["2"]);
});

function agendaRecursos(capacidade = 1, patch = {}) {
  const f = fixtureMesclagem();
  const { ctx } = f;
  const cfg = ctx.defaultConfig_();
  cfg.barbeiros = [1, 2, 3].map(id => ({ id, nome:"Profissional fictício " + id }));
  cfg.servicos[0].duracao = 30;
  cfg.servicos[0].intervalo = 15;
  cfg.operacao.antecedencia = 0;
  ctx.saveConfig_(cfg);
  for (const fn of ["enviarConfirmacaoWhatsApp_", "enviarEmailConfirmacao_", "notificarDonoNovoAgendamento_", "verificarFilaEspera_"]) {
    ctx[fn] = () => {};
  }
  const segunda = new Date();
  segunda.setUTCDate(segunda.getUTCDate() + 8 - segunda.getUTCDay());
  const data = segunda.toISOString().slice(0,10);
  const tel = id => "550000000006" + id;
  const payload = (id, servicos) => ({ data, barbeiroId:id, servicos:servicos.map(id => ({ id })) });
  const recurso = f.post("recursoSalvar", { recurso:cadastro(ctx, { capacidade, servicoIds:["1"], ...patch }) }).recurso;
  assert.ok(recurso);
  return {
    ...f, data, tel, recurso,
    slots:(id, servicos = [1]) => f.get("slots", { ...payload(id, servicos), servicos:JSON.stringify(payload(id, servicos).servicos) }),
    reservar:(id, horario, servicos = [1]) => f.post("agendamento", {
      ...payload(id, servicos), horario, nome:"Cliente fictício " + id, telefone:tel(id), origem:"admin",
    }),
    alocacao:reserva => JSON.parse(f.rows("Agendamentos").find(a => a[ctx.AG.ID] === reserva.id)[ctx.AG.RECURSOS]),
  };
}

test("capacidade compartilhada, folga da #10 e serviço sem recurso usam a mesma validação em consulta e gravação", () => {
  const f = agendaRecursos(2);
  const par = [f.reservar(1, "09:00"), f.reservar(2, "09:00")];
  assert.ok(par.every(r => r.success));
  assert.equal(f.post("recursoSalvar", { recurso:{ ...f.recurso, capacidade:1 } }).success, false);
  f.control.busy = true;
  assert.equal(f.reservar(3, "09:00").code, "ocupado");
  f.control.busy = false;
  assert.match(f.reservar(3, "09:00").error, /capacidade/);
  const slots = f.slots(3).slots;
  assert.equal(slots.includes("09:30"), false);
  assert.equal(slots.includes("09:45"), true);
  assert.equal(f.slots(3, [2]).slots.includes("09:00"), true);
  assert.equal(f.reservar(3, "09:00", [2]).success, true);
  assert.equal(f.rows("Agendamentos").at(-1)[f.ctx.AG.RECURSOS], undefined);
});

test("remarcar escolhe outro recurso no expediente, libera o anterior e cancelar libera a nova vaga", () => {
  const f = agendaRecursos();
  const segunda = cadastro(f.ctx, {
    id:"ead99745-b100-4ff9-a418-2eca48946eeb", nome:"Sala fictícia da tarde", capacidade:1, servicoIds:["1"],
  });
  segunda.horarios[0].abre = "13:00";
  segunda.horarios[0].fecha = "16:00";
  assert.equal(f.post("recursoSalvar", { recurso:segunda }).success, true);
  assert.equal(f.post("recursoSalvar", { recurso:{ ...f.recurso,
    horarios:f.recurso.horarios.map(h => h.dia === "Segunda" ? { ...h, fecha:"12:00" } : h)
  } }).success, true);
  const r = f.reservar(1, "09:00");
  assert.equal(r.success, true);
  assert.deepEqual(f.alocacao(r).recursos, [{ id:f.recurso.id, nome:"Sala Fictícia" }]);
  const opts = { agendamentoId:r.id, tel:f.tel(1), origem:"admin" };
  const mover = hora => f.post("reagendar", { ...opts, novoHorario:{ hora } });
  const slots = f.get("slots", { ...opts, data:f.data }).slots;
  assert.equal(slots.includes("09:00"), true);
  assert.equal(slots.includes("12:15"), false);
  assert.match(mover("12:15").error, /expediente/);
  assert.match(mover("15:30").error, /expediente/);
  assert.equal(f.slots(2).slots.includes("09:00"), false);
  assert.equal(mover("13:00").success, true);
  assert.equal(f.alocacao(r).recursos[0].id, segunda.id);
  assert.equal(f.slots(2).slots.includes("09:00"), true);
  assert.equal(f.slots(2).slots.includes("13:00"), false);
  assert.equal(f.post("cancelar", opts).success, true);
  assert.equal(f.slots(2).slots.includes("13:00"), true);
});

test("capacidade considera o pico simultâneo, mesmo quando o pedido toca duas reservas consecutivas", () => {
  const f = agendaRecursos(2);
  assert.equal(f.reservar(1, "09:00").success, true);
  assert.equal(f.reservar(2, "09:45").success, true);
  assert.equal(f.slots(3).slots.includes("09:15"), true);
  assert.equal(f.reservar(3, "09:15").success, true);
});

test("multi-serviço reutiliza recurso compatível e protege coluna ocupada", () => {
  const f = agendaRecursos(2, { servicoIds:["1", "2"] });
  const linhas = f.rows("Agendamentos");
  linhas[1][f.ctx.AG.RECURSOS] = "dado personalizado";
  assert.match(f.reservar(1, "09:00", [1, 2]).error, /coluna de RecursosReserva/);
  assert.equal(linhas[1][f.ctx.AG.RECURSOS], "dado personalizado");
  delete linhas[1][f.ctx.AG.RECURSOS];
  const r = f.reservar(1, "09:00", [1, 2]);
  assert.equal(r.success, true);
  assert.deepEqual(f.alocacao(r).servicoIds, ["1", "2"]);
  assert.equal(f.alocacao(r).recursos.length, 1);
  assert.equal(f.post("recursoSalvar", { recurso:{ ...f.recurso, ativo:false } }).success, true);
  assert.match(f.slots(2).motivo, /Nenhum recurso ativo/);
});
