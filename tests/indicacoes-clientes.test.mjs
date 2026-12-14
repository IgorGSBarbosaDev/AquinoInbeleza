import assert from "node:assert/strict";
import test from "node:test";
import { fixtureMesclagem, keys } from "./fixtures/sheets-mesclagem.mjs";

const pair = { principalId:"CLI-002", duplicadoId:"CLI-019" };
const review = result => ({ ...pair, operacaoId:result.operacaoId, assinatura:result.assinatura, confirmado:true });
const ago = days => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

function bookingFixture() {
  const f = fixtureMesclagem({ withOrigin:true });
  const config = f.ctx.defaultConfig_();
  config.barbeiros = [{ id:1, nome:"Bruno Fictício" }];
  config.servicos = [{ id:1, nome:"Corte", preco:40, duracao:30 }];
  config.operacao.antecedencia = 0;
  f.ctx.saveConfig_(config);
  const proximaSemana = new Date();
  proximaSemana.setUTCDate(proximaSemana.getUTCDate() + 8 - proximaSemana.getUTCDay());
  return { f, data:proximaSemana.toISOString().slice(0, 10) };
}

test("cadastro sem código continua possível e código inválido não grava agendamento", () => {
  const { f, data } = bookingFixture();
  const created = f.ctx.gravarAgendamento_({
    nome:"Ana Fictícia", telefone:"5500000000004", data, horario:"09:00", barbeiroId:1, servicos:[{ id:1 }],
  });
  assert.equal(created.success, true);
  const row = f.rows("Clientes").find(item => item[0] === created.clienteId);
  assert.equal(row[f.ctx.CLI.ORIGEM], "portal");
  assert.equal(row[f.ctx.CLI.INDICADOR_ID], "");
  assert.match(row[f.ctx.CLI.CODIGO_INDICACAO], /^AQ-[A-F0-9]{12}$/);

  const before = f.snapshot();
  const result = f.ctx.gravarAgendamento_({
    nome:"Pessoa Fictícia", telefone:"5500000000005", data, horario:"10:00", barbeiroId:1,
    servicos:[{ id:1 }], codigoIndicacao:"AQ-FFFFFFFFFFFF",
  });
  assert.equal(result.code, "codigo_indicacao_invalido");
  assert.deepEqual(f.rows("Clientes").slice(1).map(item => item[0]), before.Clientes.rows.slice(1).map(item => item[0]));
  assert.equal(f.rows("Agendamentos").length, before.Agendamentos.rows.length);
});

test("código válido atribui indicação sem revelar o indicador na consulta pública", () => {
  const { f, data } = bookingFixture();
  const created = f.ctx.gravarAgendamento_({
    nome:"Lia Fictícia", telefone:"5500000000006", data, horario:"10:00", barbeiroId:1,
    servicos:[{ id:1 }], codigoIndicacao:"AQ-111111111111",
  });
  assert.equal(created.success, true);
  const row = f.rows("Clientes").find(item => item[0] === created.clienteId);
  assert.equal(row[f.ctx.CLI.ORIGEM], "indicacao");
  assert.equal(row[f.ctx.CLI.INDICADOR_ID], "CLI-002");
  assert.ok(row[f.ctx.CLI.INDICACAO_EM]);
  const publicProfile = f.get("verificarCliente", { tel:"5500000000006" });
  assert.equal(publicProfile.encontrado, true);
  assert.equal(Object.hasOwn(publicProfile, "indicadorID"), false);
  assert.equal(Object.hasOwn(publicProfile, "codigoIndicacao"), false);
  assert.equal(Object.hasOwn(publicProfile, "origem"), false);
});

test("resumo é agregado, limitado ao período e protegido por ADMIN_KEY", () => {
  const f = fixtureMesclagem({ withOrigin:true });
  const start = ago(2), end = ago(0);
  assert.equal(f.post("clienteIndicacaoResumo", { inicio:start, fim:end }, keys.recepcao).code, "admin_invalido");
  const result = f.post("clienteIndicacaoResumo", { inicio:start, fim:end });
  assert.equal(result.success, true);
  assert.equal(result.total, 2);
  assert.equal(result.semOrigemLegada, 1);
  assert.deepEqual(result.canais.filter(channel => channel.total).map(({ origem, total }) => ({ origem, total })), [
    { origem:"portal", total:1 }, { origem:"indicacao", total:1 },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /Caio|550000000000|example\.invalid|CLI-/);
  assert.equal(f.post("clienteIndicacaoResumo", { inicio:"data-invalida", fim:end }).code, "periodo_invalido");
});

test("mesclagem conserva atribuição e redireciona código antigo ao cadastro principal", () => {
  const f = fixtureMesclagem({ withOrigin:true });
  const preview = f.post("clienteMesclagemPrevia", pair);
  assert.equal(preview.success, true);
  assert.equal(preview.principal.origem, "portal");
  assert.equal(preview.duplicado.temIndicacao, true);
  assert.equal(preview.resultado.origem, "indicacao");
  assert.equal(preview.resultado.temIndicacao, true);
  assert.ok(preview.camposAlterados.includes("Atribuição de indicação"));

  const result = f.post("clienteMesclagemConfirmar", review(preview));
  assert.equal(result.success, true);
  const principal = f.rows("Clientes").find(row => row[0] === pair.principalId);
  const archived = f.rows("Clientes").find(row => row[0] === pair.duplicadoId);
  assert.equal(principal[f.ctx.CLI.INDICADOR_ID], pair.principalId);
  assert.equal(archived[f.ctx.CLI.INDICADOR_ID], pair.principalId);
  assert.equal(archived[f.ctx.CLI.CODIGO_INDICACAO], "AQ-222222222222");
  assert.equal(f.ctx.resolverIndicadorPorCodigo_("AQ-222222222222").clienteId, pair.principalId);

  const summary = f.post("clienteIndicacaoResumo", { inicio:ago(2), fim:ago(0) });
  assert.equal(summary.total, 1);
  assert.equal(summary.canais.find(channel => channel.origem === "indicacao").total, 1);
});

test("correção de origem exige código para indicação e deixa auditoria sem dados de contato", () => {
  const f = fixtureMesclagem({ withOrigin:true });
  const missingCode = f.post("clienteOrigemAtualizar", { clienteId:"CLI-021", origem:"indicacao" });
  assert.equal(missingCode.code, "codigo_indicacao_invalido");
  const result = f.post("clienteOrigemAtualizar", {
    clienteId:"CLI-021", origem:"indicacao", codigoIndicacao:"AQ-111111111111",
  });
  assert.equal(result.success, true);
  assert.equal(result.temIndicacao, true);
  assert.equal(f.rows("Clientes")[3][f.ctx.CLI.INDICADOR_ID], "CLI-002");
  const metrics = JSON.stringify(f.rows("Metricas"));
  assert.match(metrics, /origem_cliente_corrigida/);
  assert.doesNotMatch(metrics, /550000000000|Outra Pessoa|Caio Teste/);
});

test("novos importados recebem origem própria sem sobrescrever a de clientes existentes", () => {
  const f = fixtureMesclagem({ withOrigin:true });
  const result = f.post("importarClientes", { clientes:[
    { nome:"Renata Fictícia", telefone:"5500000000102", email:"renata@example.invalid" },
    { nome:"Caio Atualizado", telefone:"5500000000001" },
  ] });
  assert.equal(result.success, true);
  assert.equal(result.novos, 1);
  assert.equal(result.atualizados, 1);
  const imported = f.rows("Clientes").find(row => row[f.ctx.CLI.TEL] === "5500000000102");
  assert.equal(imported[f.ctx.CLI.ORIGEM], "importacao");
  assert.ok(imported[f.ctx.CLI.ORIGEM_EM]);
  assert.match(imported[f.ctx.CLI.CODIGO_INDICACAO], /^AQ-[A-F0-9]{12}$/);
  const existing = f.rows("Clientes").find(row => row[f.ctx.CLI.ID] === "CLI-002");
  assert.equal(existing[f.ctx.CLI.ORIGEM], "portal");
  assert.equal(existing[f.ctx.CLI.CODIGO_INDICACAO], "AQ-111111111111");
  assert.equal(f.rows("Clientes").find(row => row[f.ctx.CLI.TEL] === "5500000000001")[f.ctx.CLI.EMAIL], "");
  const summary = f.post("clienteIndicacaoResumo", { inicio:ago(0), fim:ago(0) });
  assert.equal(summary.canais.find(channel => channel.origem === "importacao").total, 1);
});
