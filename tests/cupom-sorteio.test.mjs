import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { fixtureMesclagem, keys } from "./fixtures/sheets-mesclagem.mjs";

function cenario() {
  const f = fixtureMesclagem();
  const { ctx, rows } = f;
  const tel = "5500000000001", agId = "AG-SORTEIO-FICTICIO";
  const mensagens = [];
  const config = {
    ativo:true,
    premios:[{ nome:"Desconto fictício", peso:10, cupom:{ tipo:"percent", valor:10, validadeDias:2 } }],
  };
  ctx.hojeISO_ = () => "2026-12-14";
  ctx.checarRateLimit_ = () => true;
  ctx.getConfig_ = () => ({ barbearia:{}, sorteio:config, produtos:[] });
  ctx.enviarWhatsApp_ = (_, texto) => mensagens.push(texto);
  ctx.limparEstado_ = () => {};
  for (const nome of ["Cupons", "Feedbacks", "Comandas"]) rows(nome)[0].pop();
  const ag = ["AG-SORTEIO-FICTICIO", "Cliente Fictício", "", tel, "CLI-002", "Corte", 30, "2026-12-14", "09:00", 100, "realizado"];
  ag[ctx.AG.PRESENCA_HIST] = JSON.stringify([{ para:"realizado", em:"2026-12-14T12:00:00Z" }]);
  rows("Agendamentos").push(ag);
  const avaliar = (nota = "5", telefone = tel, id = agId) => ctx.fluxoNPS_(telefone, nota, { agId:id }, true);
  const emitir = () => { avaliar(); return rows("Cupons")[1][ctx.CP.CODIGO]; };
  const abrir = (id, cliente = "CLI-002", preco = 100) => rows("Comandas").push(
    [id, "CX-SIMULADO", cliente, "Cliente Fictício", JSON.stringify([{ nome:"Corte", preco, qtd:1 }]), 0, preco, "", "aberta", "", ""],
  );
  const validar = (id, codigo, key = keys.admin) => f.post("cupomValidar", { comandaId:id, codigo, total:100 }, key);
  const fechar = (id, codigo, extras) => f.post("comandaFechar", {
    id, cupom:codigo, descontoSorteio:10, totalSorteio:90, formaPagamento:{ pix:90 }, ...extras,
  });
  return { ...f, ag, agId, config, mensagens, avaliar, emitir, abrir, validar, fechar };
}

test("o webhook assinado entrega o prêmio; webhook permissivo sem assinatura não registra a participação", () => {
  const { ctx, rows, agId, ag, mensagens } = cenario();
  const segredo = "assinatura-ficticia";
  ctx.props_().setProperty(ctx.PROP.META_APP_SECRET, segredo);
  ctx.getEstado_ = () => ({ etapa:"NPS", agId });
  ctx.reservarMensagemWhatsApp_ = () => true;
  const erros = [];
  ctx.logErro_ = (origem, erro) => erros.push(`${origem} ${erro.message}`);
  const feedbacksAntes = rows("Feedbacks").length;
  function receber(id, assinar) {
    const contents = JSON.stringify({
      object:"whatsapp_business_account",
      entry:[{ changes:[{ value:{ messages:[{
        id, type:"text", from:ag[ctx.AG.TEL], timestamp:String(Math.floor(Date.now() / 1000)),
        text:{ body:"5" },
      }] } }] }],
    });
    const parameter = assinar === "valida"
      ? { sig:"sha256=" + createHmac("sha256", segredo).update(contents).digest("hex") }
      : assinar === "invalida" ? { sig:"sha256=assinatura-ficticia-invalida" } : {};
    ctx.doPost({ parameter, postData:{ contents } });
  }
  receber("sem-assinatura");
  receber("assinatura-invalida", "invalida");
  assert.equal(rows("Feedbacks").length, feedbacksAntes);
  assert.equal(rows("Cupons").length, 1);
  assert.equal(mensagens.length, 0);
  receber("assinatura-valida", "valida");
  receber("outra-entrega-assinada", "valida");
  assert.deepEqual(erros, []);
  assert.equal(rows("Feedbacks").length, feedbacksAntes + 1);
  assert.equal(rows("Cupons").length, 2);
  assert.match(mensagens.at(-1), new RegExp(rows("Cupons")[1][ctx.CP.CODIGO]));
});

test("NPS concorrente ou repetido mantém uma participação, um código e a regra original", () => {
  const { ctx, rows, control, config, agId, mensagens, avaliar, emitir } = cenario();
  control.busy = true;
  avaliar();
  assert.match(mensagens.at(-1), /andamento/);
  assert.equal(rows("Cupons").length, 1);
  control.busy = false;
  const codigo = emitir();
  config.ativo = false;
  config.premios[0].nome = "Outra campanha fictícia";
  avaliar();
  assert.equal(rows("Cupons").length, 2);
  assert.equal(rows("Feedbacks").filter(row => row[ctx.FB.AG_ID] === agId).length, 1);
  assert.equal(rows("Cupons")[1][ctx.CP.PARTICIPACAO], agId);
  assert.match(mensagens.at(-1), new RegExp(codigo));
  assert.match(mensagens.at(-1), /Desconto fictício[\s\S]*16\/12\/2026/);
});

test("uma emissão interrompida retoma o resultado gravado, inclusive após resposta perdida", () => {
  for (const depoisDeGravar of [false, true]) {
    const { ctx, rows, config, mensagens, avaliar } = cenario();
    ctx.logErro_ = () => {};
    const sheet = ctx.sheet_;
    ctx.sheet_ = nome => {
      const aba = sheet(nome);
      if (nome !== "Cupons") return aba;
      return { ...aba, appendRow(row) {
        if (depoisDeGravar) aba.appendRow(row);
        throw Error("Falha fictícia");
      } };
    };
    avaliar();
    const codigoAnterior = rows("Cupons")[1]?.[ctx.CP.CODIGO];
    assert.equal(mensagens.length, 1);
    assert.match(mensagens[0], /Envie a nota novamente/);
    ctx.sheet_ = sheet;
    config.premios[0].cupom = { tipo:"fixo", valor:50, validadeDias:9 };
    avaliar();
    assert.equal(rows("Cupons").length, 2);
    const cupom = rows("Cupons")[1];
    if (depoisDeGravar) assert.equal(cupom[ctx.CP.CODIGO], codigoAnterior);
    assert.equal(cupom[ctx.CP.TIPO], "percent");
    assert.equal(cupom[ctx.CP.VALIDADE], "2026-12-16");
  }
});

test("sorteio desligado, nota baixa, atendimento inválido e prêmio manual não emitem cupom", () => {
  for (const modo of ["desligado", "nota baixa", "outro telefone", "falta", "duplicado", "manual", "resposta legada"]) {
    const { ctx, rows, config, ag, mensagens, avaliar } = cenario();
    if (modo === "desligado") config.ativo = false;
    if (modo === "falta") ag[ctx.AG.STATUS] = "faltou";
    if (modo === "duplicado") rows("Agendamentos").push(ag.slice());
    if (modo === "manual") delete config.premios[0].cupom;
    if (modo === "resposta legada") rows("Feedbacks").push(["", ag[ctx.AG.CLI_ID], ag[ctx.AG.TEL], ag[ctx.AG.ID], 5, ""]);
    avaliar(modo === "nota baixa" ? "3" : "5", modo === "outro telefone" ? "5500000000003" : undefined);
    assert.equal(rows("Cupons").length, 1, modo);
    avaliar(); // A segunda nota não pode transformar a participação original em uma premiação.
    if (modo !== "outro telefone") assert.equal(rows("Cupons").length, 1, modo);
    else assert.equal(rows("Cupons").length, 2);
    if (modo === "manual") assert.match(mensagens.at(-1), /Mostre esta mensagem/);
  }
});

test("caixa revalida titularidade, vencimento e desconto antes de encerrar; só a primeira comanda resgata", () => {
  const { ctx, control, post, rows, emitir, abrir, validar, fechar } = cenario();
  const codigo = emitir();
  abrir("primeira"); abrir("segunda"); abrir("terceiro", "CLI-021"); abrir("sem-cliente", "");
  assert.equal(validar("primeira", codigo, keys.barbeiro).success, false);
  assert.equal(validar("primeira", codigo).premio, "Desconto fictício");
  assert.equal(validar("segunda", codigo).success, true);
  assert.match(fechar("terceiro", codigo).error, /outro cliente/);
  assert.match(fechar("sem-cliente", codigo).error, /Vincule uma comanda aberta/);
  assert.equal(post("cupomSalvar", { codigo, valor:100 }).success, false);
  assert.equal(post("cupomSalvar", { codigo:"SORTEIO-112233445566", valor:100 }).success, false);
  ctx.hojeISO_ = () => "2026-12-17";
  assert.match(fechar("primeira", codigo).error, /vencido/);
  assert.match(validar("primeira", codigo).error, /vencido/);
  ctx.hojeISO_ = () => "2026-12-16";
  assert.match(fechar("primeira", codigo, { descontoSorteio:30 }).error, /Reaplique/);
  control.busy = true;
  assert.match(fechar("primeira", codigo).error, /andamento/);
  control.busy = false;
  assert.equal(fechar("primeira", codigo).total, 90);
  assert.match(fechar("primeira", codigo).error, /já fechada/);
  assert.match(fechar("segunda", codigo).error, /já usado/);
  assert.match(validar("segunda", codigo).error, /já usado/);
  assert.equal(post("caixaStatus").comandas.find(c => c.id === "primeira").cupomSorteio, codigo);
  assert.equal(post("cupomListar").cupons.find(c => c.codigo === codigo).usoCount, 1);
  assert.equal(rows("Financeiro").filter(row => row[6] === "primeira" || row[6] === "segunda").length, 1);
});

test("configuração exige condições explícitas; cupom fixo tem desconto limitado ao valor da comanda", () => {
  const { ctx, config, post, emitir, abrir, fechar } = cenario();
  const premio = config.premios[0];
  premio.cupom = { tipo:"percent", valor:101, validadeDias:2 };
  assert.equal(post("salvarConfig", { config:{ sorteio:config } }).error, "cupom_sorteio_invalido");
  premio.cupom = { tipo:"fixo", valor:30 };
  assert.equal(post("salvarConfig", { config:{ sorteio:config } }).error, "cupom_sorteio_invalido");
  premio.cupom.validadeDias = 2;
  assert.equal(post("salvarConfig", { config:{ sorteio:config } }).error, "sorteio_webhook_sem_assinatura");
  ctx.props_().setProperty(ctx.PROP.META_APP_SECRET, "assinatura-ficticia");
  assert.equal(post("salvarConfig", { config:{ sorteio:config } }).success, true);
  const codigo = emitir();
  abrir("gratuita", "CLI-002", 15);
  const result = fechar("gratuita", codigo, { descontoSorteio:15, totalSorteio:0, formaPagamento:{} });
  assert.equal(result.success, true);
  assert.equal(result.total, 0);
});

test("coluna reservada ocupada impede o resgate sem baixar o cupom ou fechar a comanda", () => {
  const { ctx, rows, emitir, abrir, fechar, validar } = cenario();
  const codigo = emitir();
  abrir("comanda-com-coluna-ocupada");
  rows("Comandas")[0][ctx.CM.CUPOM_SORTEIO] = "Campo legado";
  assert.equal(fechar("comanda-com-coluna-ocupada", codigo).success, false);
  const comanda = rows("Comandas").at(-1);
  assert.equal(comanda[ctx.CM.STATUS], "aberta");
  assert.equal(comanda[ctx.CM.TOTAL], 100);
  assert.equal(rows("Comandas")[0][ctx.CM.CUPOM_SORTEIO], "Campo legado");
  assert.equal(validar("comanda-com-coluna-ocupada", codigo).success, true);
});

test("o cupom fica vinculado ao cadastro principal após mesclagem e conserva o limite de um uso", () => {
  const { ctx, ag, avaliar, rows, post, abrir, validar, fechar } = cenario();
  ag[ctx.AG.TEL] = "5500000000002";
  ag[ctx.AG.CLI_ID] = "CLI-019";
  avaliar("5", ag[ctx.AG.TEL]);
  const codigo = rows("Cupons")[1][ctx.CP.CODIGO];
  const par = { principalId:"CLI-002", duplicadoId:"CLI-019" };
  const previa = post("clienteMesclagemPrevia", par);
  assert.equal(previa.success, true);
  assert.equal(post("clienteMesclagemConfirmar", {
    ...par, operacaoId:previa.operacaoId, assinatura:previa.assinatura, confirmado:true,
  }).success, true);
  abrir("principal");
  assert.equal(validar("principal", codigo).success, true);
  assert.equal(fechar("principal", codigo).total, 90);
  abrir("segunda");
  assert.match(validar("segunda", codigo).error, /já usado/);
});
