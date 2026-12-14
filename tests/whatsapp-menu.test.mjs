import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../backend/Codigo.gs', import.meta.url), 'utf8');

function criarRuntime() {
  const cache = new Map();
  const mensagens = [];
  const chamadasMeta = [];
  const registro = [];
  let bloqueado = false;
  let metaStatus = 200;
  let metaCode;
  const aba = {
    getLastRow: () => registro.length,
    getRange: (linha, coluna, tamanho) => ({
      createTextFinder: chave => ({
        matchEntireCell: () => ({
          matchCase: () => ({ findNext: () => registro.slice(linha - 1, linha - 1 + tamanho).find(item => item[coluna - 1] === chave) })
        })
      })
    }),
    appendRow: item => {
      assert.equal(bloqueado, true);
      registro.push(item);
    }
  };
  const props = {};
  const runtime = {
    LockService: { getScriptLock: () => ({
      waitLock() { assert.equal(bloqueado, false); bloqueado = true; },
      releaseLock() { assert.equal(bloqueado, true); bloqueado = false; }
    }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (algoritmo, valor) => createHash(algoritmo).update(valor).digest(),
      base64EncodeWebSafe: bytes => bytes.toString('base64url')
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: () => registro.length ? aba : null,
        insertSheet: () => aba
      }),
      flush: () => assert.equal(bloqueado, true)
    },
    ContentService: { createTextOutput: valor => valor },
    CacheService: { getScriptCache: () => ({
      get: chave => cache.get(chave) || null,
      put: (chave, valor) => cache.set(chave, valor)
    }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: chave => props[chave] || '',
      setProperty: (chave, valor) => { props[chave] = valor; }
    }) },
    UrlFetchApp: { fetch: (url, options) => {
      chamadasMeta.push({ url, payload: JSON.parse(options.payload) });
      return { getResponseCode: () => metaStatus, getContentText: () => JSON.stringify({ error: { code: metaCode } }) };
    } }
  };
  Object.assign(props, { WHATSAPP_TOKEN: 'token-ficticio', PHONE_NUMBER_ID: 'phone-id-ficticio' });
  vm.runInNewContext(source, runtime);
  Object.assign(runtime, {
    logErro_: () => {},
    telLimpo_: tel => String(tel || '').replace(/\D/g, ''),
    resetarSugestoes_: () => {},
    botPausado_: () => false,
    retomarBot_: () => {},
    limparEstado_: () => {},
    getEstado_: () => null,
    registrarMetrica_: () => {},
    getSecret_: chave => chave === 'MODO_COEXISTENCIA' ? '0'
      : chave === 'SAC_NUMERO' ? '5531999990000'
      : props[chave] || '',
    linkAgendamento_: () => 'https://example.test/agendar',
    enviarWhatsApp_: (tel, texto) => { mensagens.push({ tel, texto }); return true; },
    meusAgendamentosTexto_: () => 'Agendamentos fictícios: nenhum horário futuro.',
    findClienteByTel_: () => null,
    getConfig_: () => ({ barbearia: { nome: 'AQUINO' }, servicos: [] }),
    actionConfirmarPresenca_: () => ({ success: true }),
    iniciarCancelamento_: () => true,
    listarServicosTexto_: () => 'Serviços fictícios',
    pausarBot_: () => {},
    notificarDono_: () => {}
  });
  return {
    runtime, mensagens, chamadasMeta, registro,
    limparCache: () => cache.clear(),
    setMetaStatus: (status, codigo) => { metaStatus = status; metaCode = codigo; }
  };
}

function evento(...msgs) {
  return {
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ value: { messages: msgs.map(msg => ({
      timestamp: String(Math.floor(Date.now() / 1000)), ...msg
    })) } }] }]
  };
}

function receber(runtime, payload) {
  assert.equal(runtime.doPost({ postData: { contents: JSON.stringify(payload) } }), '');
}

test('os três reply buttons roteiam para ações textuais existentes', () => {
  const { runtime, mensagens } = criarRuntime();
  const base = { from: '5531999991111', type: 'interactive' };

  receber(runtime, evento({ ...base, id: 'wamid.fake.agendar', interactive: { button_reply: { id: 'aqv2_menu_agendar', title: 'Agendar' } } }));
  receber(runtime, evento({ ...base, id: 'wamid.fake.consultar', interactive: { button_reply: { id: 'aqv2_menu_consultar', title: 'Consultar' } } }));
  receber(runtime, evento({ ...base, id: 'wamid.fake.atendente', interactive: { button_reply: { id: 'aqv2_menu_atendente', title: 'Falar com equipe' } } }));

  assert.match(mensagens[0].texto, /https:\/\/example\.test\/agendar/);
  assert.match(mensagens[1].texto, /Agendamentos fictícios/);
  assert.match(mensagens[2].texto, /wa\.me\/5531999990000/);
});

test('os comandos de texto preservam a navegação equivalente', () => {
  const { runtime, mensagens } = criarRuntime();
  const base = { from: '5531999991111', type: 'text' };

  receber(runtime, evento({ ...base, id: 'wamid.fake.texto.agendar', text: { body: 'AGENDAR' } }));
  receber(runtime, evento({ ...base, id: 'wamid.fake.texto.consultar', text: { body: 'CONSULTAR' } }));
  receber(runtime, evento({ ...base, id: 'wamid.fake.texto.atendente', text: { body: 'ATENDENTE' } }));

  assert.match(mensagens[0].texto, /https:\/\/example\.test\/agendar/);
  assert.match(mensagens[1].texto, /Agendamentos fictícios/);
  assert.match(mensagens[2].texto, /wa\.me\/5531999990000/);
});

test('a reentrega de um wamid não executa a ação duas vezes', () => {
  const { runtime, mensagens, limparCache, registro } = criarRuntime();
  const payload = evento({
    from: '5531999991111', id: 'wamid.fake.duplicado', type: 'interactive',
    interactive: { button_reply: { id: 'aqv2_menu_agendar', title: 'Agendar' } }
  });

  receber(runtime, payload);
  limparCache();
  receber(runtime, payload);

  assert.equal(mensagens.length, 1);
  assert.equal(registro.length, 2);
});

test('uma rejeição de formato aciona o menu textual pelo webhook', () => {
  const { runtime, chamadasMeta, setMetaStatus } = criarRuntime();
  const msg = { from: '5531999991111', type: 'text', text: { body: 'Oi' } };
  receber(runtime, evento({ ...msg, id: 'wamid.fake.menu' }));
  assert.deepEqual(chamadasMeta[0].payload.interactive.action.buttons.map(item => item.reply.id), [
    'aqv2_menu_agendar', 'aqv2_menu_consultar', 'aqv2_menu_atendente'
  ]);
  assert.match(chamadasMeta[0].payload.interactive.body.text, /MENU TEXTO/);

  setMetaStatus(400);
  receber(runtime, evento({ ...msg, id: 'wamid.fake.fallback' }));
  assert.deepEqual(chamadasMeta.map(({ payload }) => payload.type), ['interactive', 'interactive', 'text']);
  assert.match(chamadasMeta[2].payload.text.body, /AGENDAR, CONSULTAR ou ATENDENTE/);
});

test('MENU TEXTO abre todas as opções e eventos atrasados não reabrem a janela', () => {
  const { runtime, chamadasMeta, registro } = criarRuntime();
  const msg = { from: '5531999991111', type: 'text', text: { body: 'MENU TEXTO' } };
  receber(runtime, evento({ ...msg, id: 'wamid.fake.atraso', timestamp: String(Math.floor(Date.now() / 1000) - 86401) }));
  assert.equal(chamadasMeta.length, 0);
  assert.equal(registro.length, 0);
  assert.equal(runtime.clienteAtivouJanela_(msg.from), false);
  receber(runtime, evento({ ...msg, id: 'wamid.fake.texto' }));
  assert.deepEqual(chamadasMeta.map(({ payload }) => payload.type), ['text']);
  assert.match(chamadasMeta[0].payload.text.body, /Ver serviços[\s\S]*Cancelar agendamento/);
});

test('recusa de janela e falha ambígua não disparam outro envio', () => {
  const { runtime, chamadasMeta, setMetaStatus } = criarRuntime();
  const msg = { from: '5531999991111', type: 'text', text: { body: 'Oi' } };
  setMetaStatus(400, 131047);
  receber(runtime, evento({ ...msg, id: 'wamid.fake.janela' }));
  setMetaStatus(503);
  receber(runtime, evento({ ...msg, id: 'wamid.fake.indisponivel' }));
  assert.deepEqual(chamadasMeta.map(({ payload }) => payload.type), ['interactive', 'interactive']);
});

test('lote com quick reply de template trata IDs distintos e ignora repetição', () => {
  const { runtime, mensagens, chamadasMeta } = criarRuntime();
  const base = { from: '5531999991111', type: 'button' };
  const consultar = { ...base, id: 'wamid.fake.template', button: { payload: 'aqv2_menu_consultar', text: 'Consultar' } };
  const agendar = { ...base, id: 'wamid.fake.lote', button: { payload: 'aqv2_menu_agendar' } };
  receber(runtime, evento(consultar, consultar, agendar));
  assert.equal(mensagens.length, 2);
  assert.equal(chamadasMeta.length, 0);
  assert.match(mensagens[0].texto, /Agendamentos fictícios/);
  assert.match(mensagens[1].texto, /agendar/);
});
