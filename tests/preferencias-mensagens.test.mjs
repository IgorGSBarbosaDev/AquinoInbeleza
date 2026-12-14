import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { fixtureMesclagem } from "./fixtures/sheets-mesclagem.mjs";

const tel = "5500000000001";
const outroTel = "5500000000002";

function cenario() {
  const { ctx, rows, get, post, control } = fixtureMesclagem();
  const props = ctx.props_();
  const envios = [];
  let statusMeta = 200;
  let aoEnviar = () => {};
  props.setProperties({
    WHATSAPP_TOKEN:"token-ficticio", PHONE_NUMBER_ID:"numero-ficticio",
    META_APP_SECRET:"segredo-ficticio", EMAIL_ATIVO:"1",
  });
  ctx.Utilities.sleep = () => {};
  ctx.UrlFetchApp = { fetch:(_, { payload }) => {
    envios.push(JSON.parse(payload));
    aoEnviar();
    return { getResponseCode:() => statusMeta, getContentText:() => "{}" };
  } };

  // A fixture compartilhada modela as abas. Acrescenta apenas a busca usada
  // pelo histórico de preferências e a falha de escrita desta aba.
  const ss = ctx.ss_();
  const aba = ss.getSheetByName;
  ss.getSheetByName = nome => {
    const sh = aba(nome);
    if (nome !== ctx.SHEETS.PREFERENCIAS) return sh;
    const range = sh.getRange;
    const append = sh.appendRow;
    sh.getRange = (linha, coluna, altura, largura) => ({
      ...range(linha, coluna, altura, largura),
      createTextFinder:valor => ({
        matchEntireCell:() => ({
          findAll:() => rows(nome).slice(linha - 1, linha - 1 + altura)
            .flatMap((cells, i) => String(cells[coluna - 1]).replace(/^'/, "") === valor
              ? [{ getRow:() => linha + i }] : []),
        }),
      }),
    });
    sh.appendRow = row => {
      if (control.failure === "preferencias") throw Error("Gravação interrompida");
      append(row);
    };
    return sh;
  };
  ctx.SpreadsheetApp.getActiveSpreadsheet = () => ss;
  const salvar = (escolhas, telefone = tel) => ctx.salvarPreferenciasMensagens_(telefone, escolhas, "portal");
  return { ctx, rows, get, post, envios, salvar, props, control,
    falharMeta:fn => { statusMeta = 400; aoEnviar = fn ?? (() => {}); },
    recuperarMeta:() => { statusMeta = 200; aoEnviar = () => {}; },
  };
}

test("aplica escolhas independentes por categoria e canal, com auditoria e veto legado", () => {
  const { ctx, props, salvar, rows, control } = cenario();
  const permite = (categoria, canal, telefone = tel) => ctx.podeEnviarMensagem_(telefone, categoria, canal);
  assert.equal(permite("marketing", "whatsapp"), false);
  assert.equal(salvar({ marketing_whatsapp:true, atendimento_email:false }).success, true);
  assert.equal(permite("marketing", "whatsapp", "(00) 00000-0001"), true);
  assert.equal(permite("atendimento", "whatsapp"), true);
  assert.equal(permite("atendimento", "email"), false);
  assert.equal(permite("atendimento", "email", outroTel), true);
  assert.equal(salvar({ avaliacao_whatsapp:false }).success, true);
  assert.equal(permite("avaliacao", "whatsapp"), false);
  assert.equal(permite("atendimento", "email"), false);
  const historico = rows(ctx.SHEETS.PREFERENCIAS);
  assert.equal(historico.length, 3);
  assert.equal(historico.at(-1)[2], "portal");
  assert.equal(JSON.parse(historico.at(-1)[3]).marketing_whatsapp, true);
  assert.equal(salvar({ marketing_whatsapp:"true" }).success, false);
  assert.equal(salvar({ marketing_email:true }).success, false);
  control.failure = "preferencias";
  assert.equal(salvar({ atendimento_email:true }).success, false);
  assert.equal(historico.length, 3);
  assert.equal(permite("atendimento", "email"), false);

  props.setProperty("optout_" + tel, "1");
  assert.equal(permite("marketing", "whatsapp"), false);
  assert.equal(props.getProperty("optout_" + tel), "1");
  assert.equal(permite("atendimento", "whatsapp"), true);
});

test("telefone, token público e chaves de painel não abrem rotas de preferências", () => {
  const { ctx, get, post, rows } = cenario();
  const dados = { tel, escolhas:{ marketing_whatsapp:true } };
  for (const action of ["lerPreferenciasMensagens", "salvarPreferenciasMensagens", "salvarPreferenciasMensagens_"]) {
    assert.equal(get(action, dados).error, "Ação não reconhecida");
    assert.equal(post(action, dados).error, "Ação não reconhecida");
  }
  assert.equal(post("enviarLembrete", dados, "").success, false);
  assert.equal(post("enviarSinal", dados, "").success, false);
  const cliente = get("verificarCliente", dados);
  assert.equal(cliente.encontrado, true);
  assert.equal(cliente.escolhas, undefined);
  assert.equal(rows(ctx.SHEETS.PREFERENCIAS).length, 1);
});

test("campanhas de texto ou template respeitam a escolha antes de enviar e de enfileirar", () => {
  const { ctx, props, post, salvar, envios, rows, falharMeta } = cenario();
  const campanhas = { mensagens:[{ tel, texto:"Oferta fictícia" }] };
  assert.equal(post("campanha", campanhas).ignorados, 1);
  assert.equal(envios.length, 0);
  salvar({ marketing_whatsapp:true });
  assert.equal(post("campanha", campanhas).enviados, 1);
  assert.equal(envios[0].type, "text");
  props.setProperties({ TEMPLATES_ATIVOS:"1", CAMPANHA_TEMPLATE:"campanha_ficticia" });
  assert.equal(post("campanha", campanhas).enviados, 1);
  assert.equal(envios[1].template.name, "campanha_ficticia");
  falharMeta(() => { salvar({ marketing_whatsapp:false }); });
  const optOutDuranteEnvio = post("campanha", campanhas);
  assert.equal(optOutDuranteEnvio.enviados, 0);
  assert.equal(optOutDuranteEnvio.ignorados, 1);
  assert.equal(rows(ctx.SHEETS.PENDENTES).length, 1);
});

test("reenvio suprime promoção revogada e legado sem categoria, sem duplicar pendências", () => {
  const { ctx, rows, envios, falharMeta, salvar } = cenario();
  const pendencias = rows(ctx.SHEETS.PENDENTES);
  pendencias[0].pop(); // layout anterior da aba
  pendencias.push(["legado", "", "texto", tel, "Mensagem legada fictícia", 0, "", "pendente"]);
  salvar({ marketing_whatsapp:true });
  falharMeta();
  ctx.enviarWhatsAppTemplate_(tel, "campanha_ficticia", ["oferta"], "marketing");
  ctx.enviarWhatsApp_(tel, "Lembrete fictício", "atendimento");
  assert.equal(pendencias.length, 4);
  assert.equal(pendencias[0][8], "Categoria");
  salvar({ marketing_whatsapp:false });

  for (let tentativa = 1; tentativa <= 5; tentativa++) ctx.reenviarPendentes();
  assert.equal(envios.length, 7);
  assert.equal(pendencias.length, 4);
  assert.deepEqual(pendencias.slice(1).map(row => row.slice(5, 8)), [
    [0, "sem categoria", "suprimido"],
    [0, "preferencia", "suprimido"],
    [5, "esgotou tentativas", "falha"],
  ]);
});

test("reenvio entrega pendência permitida uma vez e bloqueia consentimento com descadastro legado", () => {
  const { ctx, rows, envios, salvar, props, falharMeta, recuperarMeta } = cenario();
  falharMeta();
  salvar({ marketing_whatsapp:true });
  ctx.enviarWhatsAppTemplate_(tel, "campanha_ficticia", ["oferta"], "marketing");
  ctx.enviarWhatsApp_(tel, "Confirmação fictícia", "atendimento");
  props.setProperty("optout_" + tel, "1");
  recuperarMeta();

  ctx.reenviarPendentes();
  ctx.reenviarPendentes();

  assert.deepEqual(envios.slice(2).map(payload => payload.text?.body), ["Confirmação fictícia"]);
  const pendencias = rows(ctx.SHEETS.PENDENTES);
  assert.equal(pendencias[1][ctx.MP_.STATUS], "suprimido");
  assert.equal(pendencias[2][ctx.MP_.STATUS], "enviado");
  assert.equal(props.getProperty("optout_" + tel), "1");
});

test("descadastro assinado vale em conversa pausada e nunca confirma uma gravação que falhou", () => {
  const { ctx, envios, salvar, control } = cenario();
  salvar({ marketing_whatsapp:true });
  ctx.reservarMensagemWhatsApp_ = () => true;
  ctx.botPausado_ = () => true;
  const acionar = assinar => {
    const msg = { id:"wamid.ficticio", from:tel, timestamp:Math.floor(Date.now() / 1000), type:"text", text:{ body:"SAIR" } };
    const contents = JSON.stringify({
      object:"whatsapp_business_account", entry:[{ changes:[{ value:{ messages:[msg] } }] }],
    });
    const sig = assinar && "sha256=" + createHmac("sha256", "segredo-ficticio").update(contents).digest("hex");
    ctx.doPost({ parameter:{ sig }, postData:{ contents } });
  };

  acionar(false);
  assert.equal(envios.length, 0);
  assert.equal(ctx.podeEnviarMensagem_(tel, "marketing", "whatsapp"), true);
  control.failure = "preferencias";
  acionar(true);
  assert.match(envios.at(-1).text.body, /novamente/);
  assert.equal(ctx.podeEnviarMensagem_(tel, "marketing", "whatsapp"), true);
  control.failure = null;
  acionar(true);
  assert.match(envios.at(-1).text.body, /Descadastro confirmado/);
  assert.equal(ctx.podeEnviarMensagem_(tel, "marketing", "whatsapp"), false);
  assert.equal(ctx.podeEnviarMensagem_(tel, "atendimento", "whatsapp"), true);
});

test("preferência de e-mail bloqueia MailApp e convite, preservando o evento e o WhatsApp", () => {
  const { ctx, salvar, envios } = cenario();
  const eventos = [], emails = [];
  ctx.getCalendar_ = () => ({ createEvent:(_, __, ___, opts) => {
    eventos.push(opts);
    return { getId:() => "evento-ficticio" };
  } });
  ctx.MailApp = { getRemainingDailyQuota:() => 100, sendEmail:opts => emails.push(opts) };
  const contato = "cliente@example.invalid";
  const confirmar = () => {
    ctx.criarEventoCalendar_("FIXT", "2026-12-15", "10:00", 30, "Cliente Fictício", "Corte", tel, contato);
    ctx.enviarEmailConfirmacao_(tel, contato, "Cliente Fictício", "Corte", "2026-12-15", "10:00", 30, 40);
    ctx.enviarConfirmacaoWhatsApp_(tel, "Cliente Fictício", "Corte", "2026-12-15", "10:00", 30, 40);
  };

  confirmar();
  salvar({ atendimento_email:false });
  confirmar();
  assert.equal(eventos.length, 2);
  assert.equal(eventos[0].guests, contato);
  assert.equal(eventos[1].guests, undefined);
  assert.equal(emails.length, 1);
  assert.equal(envios.length, 2);
});

test("a fila de espera procura o próximo contato elegível sem marcar o anterior como notificado", () => {
  const { ctx, rows, salvar, envios } = cenario();
  const fila = rows(ctx.SHEETS.FILA_ESPERA);
  const data = fila[1][ctx.FE.DATA], horario = fila[1][ctx.FE.HORA];
  fila.push(["FE-TESTE", "CLI-002", tel, "Pessoa Fictícia", "Corte", data, horario, "mesmo_dia", "aguardando"]);
  salvar({ atendimento_whatsapp:false }, outroTel);
  ctx.ordenarFila_ = itens => itens; // primeiro contato pediu para não receber o aviso

  ctx.verificarFilaEspera_(data, horario);
  assert.equal(fila[1][ctx.FE.STATUS], "aguardando");
  assert.equal(fila[2][ctx.FE.STATUS], "notificado");
  assert.deepEqual(envios.map(payload => payload.to), [tel]);
});
