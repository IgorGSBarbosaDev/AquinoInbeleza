import assert from "node:assert/strict";
import test from "node:test";
import { fixtureMesclagem, keys } from "./fixtures/sheets-mesclagem.mjs";

const pair = { principalId:"CLI-002", duplicadoId:"CLI-019" };
const preview = fixture => fixture.post("clienteMesclagemPrevia", pair);
const review = result => ({ ...pair, operacaoId:result.operacaoId, assinatura:result.assinatura, confirmado:true });
const confirm = (fixture, body) => fixture.post("clienteMesclagemConfirmar", body);

test("sugestões e prévia não alteram a base; todas as novas rotas exigem ADMIN_KEY", () => {
  const f = fixtureMesclagem(), before = f.snapshot();
  for (const action of ["clienteMesclagemListar", "clienteMesclagemPrevia", "clienteMesclagemConfirmar", "clienteHistorico", "clienteComandas"]) {
    const auth = fixtureMesclagem();
    for (const key of ["", keys.recepcao, keys.barbeiro]) {
      assert.equal(auth.post(action, pair, key).code, "admin_invalido");
    }
    assert.equal(auth.get(action, pair).code, "acao_desconhecida");
    assert.equal(auth.post(action, { ...pair, token:"incorreto" }).code, "nao_autorizado");
  }
  const suggestions = f.post("clienteMesclagemListar");
  assert.deepEqual(suggestions.sugestoes[0].clientes.map(x => x.id), ["CLI-002", "CLI-019"]);
  const p = preview(f);
  assert.equal(p.success, true);
  assert.equal(p.resultado.telefone, p.principal.telefone);
  assert.equal(p.resultado.email, p.duplicado.email);
  assert.equal(p.resultado.pontos, 50);
  assert.equal(p.resultado.agendamentos, 5);
  assert.equal(p.resultado.dependentes.length, 2);
  assert.equal(confirm(f, { ...review(p), confirmado:false }).code, "revisao_obrigatoria");
  assert.equal(confirm(f, { ...review(p), duplicadoId:"CLI-021" }).code, "previa_desatualizada");
  assert.deepEqual(f.snapshot(), before);
});

test("arquiva o duplicado e preserva os IDs da agenda, caixa, comanda e financeiro", () => {
  const f = fixtureMesclagem(), before = f.snapshot(), p = preview(f);
  const result = confirm(f, review(p));
  assert.equal(result.success, true);
  assert.equal(result.registro.perfil, "admin");
  assert.equal(f.rows("MesclagensClientes").length, 2);
  const audit = JSON.stringify(f.rows("MesclagensClientes"));
  assert.doesNotMatch(audit, /Caio|5500000000002|example\.invalid|admin-ficticio/);
  const after = f.snapshot();
  assert.deepEqual(after.Financeiro, before.Financeiro);
  assert.deepEqual(after.Caixa, before.Caixa);
  for (const [sheet, index] of [["Agendamentos",4], ["Comandas",2], ["FilaEspera",1], ["Feedbacks",1], ["Pontos",1]]) {
    const expected = structuredClone(before[sheet]);
    expected.rows.slice(1).forEach(row => { if (row[index] === pair.duplicadoId) row[index] = pair.principalId; });
    assert.deepEqual(after[sheet], expected);
  }
  assert.equal(after.Clientes.rows[0][14], "MescladoPara");
  assert.deepEqual(after.Clientes.rows[2].slice(0,14), before.Clientes.rows[2]);
  assert.equal(after.Clientes.rows[2][14], pair.principalId);
  const dashboard = f.post("dashboard");
  assert.deepEqual(dashboard.clientes.map(c => c.clienteID).sort(), ["CLI-002", "CLI-021"]);
  assert.equal(dashboard.agenda.find(a => a.id === "AG-HOJE").clienteId, pair.principalId);
  assert.equal(f.get("verificarCliente", { tel:"5500000000002" }).encontrado, false);
  assert.equal(f.get("meusAgendamentos", { tel:"5500000000002" }).agendamentos[0].id, "AG-HOJE");
  assert.equal(f.post("clienteComandas", { clienteId:pair.principalId }).comandas[0].id, "CMD-FICTICIA");
  assert.equal(f.post("clienteHistorico", { clienteId:pair.principalId }).historico.length, 2);
  assert.equal(f.post("comandaCriar", { clienteId:pair.duplicadoId }).code, "cadastro_indisponivel");
  assert.deepEqual(confirm(f, review(p)), result);
  assert.equal(f.control.batches, 1);
});

test("recupera tanto falha antes do lote quanto resposta perdida depois do commit", () => {
  const f = fixtureMesclagem(), before = f.snapshot(), p = preview(f);
  f.control.failure = "before";
  assert.equal(confirm(f, review(p)).code, "resultado_mesclagem_incerto");
  assert.deepEqual(f.snapshot(), before);
  f.control.failure = "after";
  assert.equal(confirm(f, review(p)).code, "resultado_mesclagem_incerto");
  const after = f.snapshot();
  assert.equal(confirm(f, review(p)).success, true);
  assert.deepEqual(f.snapshot(), after);
  assert.equal(f.control.batches, 2);
  assert.equal(f.post("clienteMesclagemListar").recentes.length, 1);
});

test("revalida a prévia, recusa conflitos e aceita outra mesclagem na mesma auditoria", () => {
  const f = fixtureMesclagem(), p = preview(f);
  f.control.busy = true;
  assert.equal(confirm(f, review(p)).code, "ocupado");
  f.control.busy = false;
  f.rows("Comandas").push(["CMD-NOVA","CX-SIMULADO","CLI-019","Caio","[]",0,50,"","aberta"]);
  assert.equal(confirm(f, review(p)).code, "previa_desatualizada");
  assert.equal(f.control.batches, 0);
  const next = review(preview(f));
  assert.equal(confirm(f, next).success, true);
  assert.equal(confirm(f, review(p)).code, "cadastro_indisponivel");
  f.rows("Clientes").push(["CLI-1000","","Cadastro de Teste"]);
  const third = { principalId:pair.principalId, duplicadoId:"CLI-1000" };
  const plan = f.post("clienteMesclagemPrevia", third);
  assert.equal(confirm(f, { ...review(plan), ...third }).success, true);
  assert.equal(f.rows("MesclagensClientes").length, 3);
  assert.equal(f.ctx.gerarClienteId_(), "CLI-1001");
});

test("bloqueia ID ambíguo, coluna conflitante e ambiente sem serviço avançado", () => {
  const f = fixtureMesclagem(), p = preview(f);
  f.rows("Clientes").push([...f.rows("Clientes")[2]]);
  assert.equal(preview(f).code, "id_cliente_duplicado");
  f.rows("Clientes").pop();
  f.rows("Clientes")[0][14] = "Dado reservado";
  assert.equal(preview(f).code, "estrutura_clientes_incompativel");
  f.rows("Clientes")[0].pop();
  delete f.ctx.Sheets;
  assert.equal(confirm(f, review(p)).code, "mesclagem_indisponivel");
  assert.equal(f.control.batches, 0);
});

test("histórico consolidado inclui mais de vinte visitas e importação não reativa a linha arquivada", () => {
  const f = fixtureMesclagem();
  for (let i = 0; i < 24; i++) {
    f.rows("Agendamentos").push([`AG-ANTIGO-${i}`,"Caio Teste Lima","Caio L.","5500000000002","CLI-019","Corte",40,"2025-06-10","10:30",40,"realizado"]);
  }
  assert.equal(confirm(f, review(preview(f))).success, true);
  assert.equal(f.post("clienteHistorico", { clienteId:pair.principalId }).historico.length, 26);
  assert.equal(f.post("importarClientes", { clientes:[{ nome:"Outro Cadastro", telefone:"5500000000002" }] }).novos, 1);
  assert.equal(f.rows("Clientes")[2][14], pair.principalId);
  assert.equal(f.get("verificarCliente", { tel:"5500000000002" }).clienteID, "CLI-022");
});

test("marcos preservam visitas verificadas, resgates e emissões legadas após mesclagens em cadeia", () => {
  const f = fixtureMesclagem();
  const { AG, CM } = f.ctx;
  for (let i = 0; i < 10; i++) {
    const row = [`AG-MARCO-${i}`, "Caio Teste Lima", "Caio L.", "5500000000002",
      i < 5 ? pair.principalId : pair.duplicadoId, "Corte", 40, "2025-06-10", "10:30", 40, "realizado"];
    row[AG.PRESENCA_HIST] = JSON.stringify([{ para:"realizado", origem:"admin" }]);
    f.rows("Agendamentos").push(row);
  }
  f.rows("Comandas")[1][CM.CUPOM_MARCO] = "FIEL5";
  f.rows("Cupons").push(["OURO10","percentual",10,"",0,0,true]);
  f.ctx.props_().setProperty("done_marco_CLI-019_10", "1");

  assert.equal(confirm(f, review(preview(f))).success, true);
  const nextPair = { principalId:"CLI-021", duplicadoId:pair.principalId };
  const next = f.post("clienteMesclagemPrevia", nextPair);
  assert.equal(confirm(f, { ...review(next), ...nextPair }).success, true);
  const client = f.post("dashboard").clientes.find(c => c.clienteID === nextPair.principalId);
  assert.equal(client.marcosFidelidade.visitasConcluidas, 10);
  assert.deepEqual(client.marcosFidelidade.recompensas.map(r => [r.codigo, r.status]),
    [["FIEL5", "usada"], ["OURO10", "em_revisao"]]);
  assert.equal(f.rows("Comandas")[1][CM.CUPOM_MARCO], "FIEL5");
  assert.equal(f.ctx.props_().getProperty("done_marco_CLI-021_10"), "");
});

test("agendamento existente e fechamento de comanda continuam operando com a trava compartilhada", () => {
  const f = fixtureMesclagem();
  for (const fn of ["criarEventoCalendar_", "enviarConfirmacaoWhatsApp_", "enviarEmailConfirmacao_", "notificarDonoNovoAgendamento_"]) {
    f.ctx[fn] = () => {};
  }
  assert.equal(confirm(f, review(preview(f))).success, true);
  const { CM } = f.ctx;
  const order = f.rows("Comandas")[1];
  order[CM.STATUS] = "aberta";
  order[CM.ITENS] = JSON.stringify([{ nome:"Corte", preco:40, qtd:1 }]);
  const closed = f.post("comandaFechar", { id:order[CM.ID] });
  assert.equal(closed.success, true);
  assert.equal(f.rows("Pontos").at(-1)[1], pair.principalId);
  f.post("clienteBloquear", { tel:"5500000000001", bloquear:false });
  const booking = f.post("agendamento", {
    origem:"admin", telefone:"5500000000001", nome:"Caio Teste Lima", data:"2099-02-03", horario:"10:30",
    servico:{ nome:"Corte", duracao:40, preco:40 },
  });
  assert.equal(booking.success, true);
  assert.equal(booking.clienteID, pair.principalId);
});
