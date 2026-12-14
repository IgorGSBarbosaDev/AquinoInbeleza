import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../../backend/Codigo.gs", import.meta.url), "utf8");
export const keys = { admin:"admin-ficticio", recepcao:"recepcao-ficticia", barbeiro:"barbeiro-ficticio" };

export function fixtureMesclagem({ withOrigin = false } = {}) {
  let abas = {}, marcadores = new Set(), locked = false;
  const control = { failure:null, busy:false, batches:0 };
  const secrets = { ADMIN_KEY:keys.admin, RECEPCAO_KEY:keys.recepcao, BARBEIRO_KEY:keys.barbeiro, SITE_TOKEN:"site-ficticio" };
  const cache = new Map();
  function aba(name) {
    if (!abas[name]) return null;
    const data = abas[name];
    return {
      getSheetId:() => data.id,
      getMaxColumns:() => data.columns,
      getLastRow:() => data.rows.length,
      getDataRange:() => ({ getValues:() => {
        const width = Math.max(1, ...data.rows.map(row => row.length));
        return data.rows.map(row => Array.from({ length:width }, (_, i) => row[i] ?? ""));
      } }),
      getRange:(r, c, height = 1, width = 1) => ({
        getValue:() => data.rows[r - 1]?.[c - 1] ?? "",
        getValues:() => Array.from({ length:height }, (_, row) =>
          Array.from({ length:width }, (_, col) => data.rows[r - 1 + row]?.[c - 1 + col] ?? "")),
        isBlank:() => data.rows.slice(r - 1, r - 1 + height).every(row => row[c - 1] == null || row[c - 1] === ""),
        setValue:v => { data.rows[r-1] ??= []; data.rows[r-1][c-1] = v; },
        setValues:values => values.forEach((valuesRow, i) => valuesRow.forEach((value, j) => {
          data.rows[r - 1 + i] ??= [];
          data.rows[r - 1 + i][c - 1 + j] = value;
        })),
      }),
      insertColumnsAfter:(_, count) => { data.columns += count; },
      clearContents:() => { data.rows = []; },
      appendRow:row => data.rows.push(Array.from(row)),
    };
  }
  function batchUpdate({ requests }, ssid) {
    if (!locked || ssid !== "planilha-ficticia") throw Error("Lote sem trava ou fora da planilha");
    control.batches++;
    if (control.failure === "before") throw Error("Lote interrompido");
    const next = structuredClone(abas), names = new Set(marcadores);
    const byId = id => Object.values(next).find(s => s.id === id);
    for (const req of requests) {
      if (req.addSheet) {
        const { sheetId:id, title } = req.addSheet.properties;
        if (byId(id) || next[title]) throw Error("Aba já existe");
        next[title] = { id, rows:[], columns:26 };
      } else if (req.addNamedRange) {
        const { namedRangeId:id, range } = req.addNamedRange.namedRange;
        if (names.has(id) || !byId(range.sheetId)) throw Error("Marcador inválido");
        names.add(id);
      } else if (req.appendDimension) {
        const { sheetId:id, length } = req.appendDimension;
        byId(id).columns += length;
      } else {
        const update = req.updateCells || req.appendCells;
        const sheet = byId(update.start?.sheetId ?? update.sheetId);
        const start = update.start || { rowIndex:sheet.rows.length, columnIndex:0 };
        update.rows.forEach(({values}, offset) => {
          const index = start.rowIndex + offset;
          sheet.rows[index] ??= [];
          if (start.columnIndex + values.length > sheet.columns) throw Error("Coluna fora da grade");
          values.forEach(({userEnteredValue:v}, j) => { sheet.rows[index][start.columnIndex + j] = v.numberValue ?? v.stringValue; });
        });
      }
    }
    abas = next;
    marcadores = names;
    if (control.failure === "after") throw Error("Resposta perdida");
  }
  const ss = {
    getId:() => "planilha-ficticia", getSheetByName:aba,
    getSheets:() => Object.keys(abas).map(aba),
  };
  const ctx = vm.createContext({
    SpreadsheetApp:{ getActiveSpreadsheet:() => ss, flush:() => {} },
    PropertiesService:{ getScriptProperties:() => ({
      getProperty:key => secrets[key] ?? "",
      getProperties:() => ({ ...secrets }),
      setProperty:(key, value) => { secrets[key] = value; },
      setProperties:values => Object.assign(secrets, values),
      deleteProperty:key => { delete secrets[key]; },
    }) },
    LockService:{ getScriptLock:() => ({
      tryLock:() => { if (control.busy || locked) return false; locked = true; return true; },
      releaseLock:() => { locked = false; },
    }) },
    CacheService:{ getScriptCache:() => ({
      get:key => { const entry = cache.get(key); return entry?.expiresAt > Date.now() ? entry.value : null; },
      put:(key, value, ttl) => cache.set(key, { value, expiresAt:Date.now() + ttl * 1000 }),
    }) },
    Utilities:{
      getUuid:randomUUID,
      formatDate:(d, tz, spec) => spec === "yyyy-MM-dd" ? d.toISOString().slice(0,10) : d.toISOString(),
      computeHmacSha256Signature:(data,key) => Array.from(createHmac("sha256", key).update(data).digest(), byte => byte < 128 ? byte : byte - 256),
      base64EncodeWebSafe:bytes => Buffer.from(bytes).toString("base64url"),
    },
    Session:{ getScriptTimeZone:() => "America/Sao_Paulo" },
    ContentService:{ MimeType:{JSON:"json"}, createTextOutput:value => ({ setMimeType:() => value }) },
    Sheets:{ Spreadsheets:{ batchUpdate } },
  });
  vm.runInContext(source, ctx);
  for (const [k, v] of Object.entries(ctx.SHEETS)) {
    abas[v] = { id:Object.keys(abas).length + 1, columns:26, rows:[Array.from(ctx.HEADERS[k])] };
  }
  const clientes = abas.Clientes;
  clientes.columns = 14;
  clientes.rows[0] = Array.from(ctx.HEADERS.CLIENTES).slice(0, 14);
  clientes.rows.push(
    ["CLI-002","5500000000001","Caio Teste Lima","Caio L.","2026-08-10",2,15,"","","","[{\"nome\":\"Iara Fictícia\",\"nascimento\":\"20/02/2015\"}]","","",20],
    ["CLI-019","5500000000002","Cáio Teste Lima","Cáio L.","2026-09-10",3,30,"11/05/1994","2026-09-03_reativ","caio@example.invalid","[{\"nome\":\"Iara Fictícia\",\"nascimento\":\"20/02/2015\"},{\"nome\":\"Lia Fictícia\",\"nascimento\":\"\"}]","","true",30],
    ["CLI-021","5500000000003","Outra Pessoa","Outra P.","",0,15],
  );
  if (withOrigin) {
    clientes.columns = 26;
    clientes.rows[0] = Array.from(ctx.HEADERS.CLIENTES);
    clientes.rows[2][12] = "";
    const hoje = new Date().toISOString().slice(0,10);
    const ontem = new Date(Date.now() - 86400000).toISOString().slice(0,10);
    clientes.rows[1].push("", "portal", "", hoje, "AQ-111111111111", "");
    clientes.rows[2].push("", "indicacao", "CLI-002", ontem, "AQ-222222222222", ontem);
    clientes.rows[3].push("", "", "", "", "", "");
  }
  const ag = (id, owner, tel, date, status) => [id,"Caio Teste Lima","Caio L.",tel,owner,"Corte",40,date,"10:30",40,status];
  abas.Agendamentos.rows.push(
    ag("AG-PRINCIPAL","CLI-002","5500000000001","2026-08-10","realizado"),
    ag("AG-DUPLICADO","CLI-019","5500000000002","2026-09-10","realizado"),
    ag("AG-HOJE","CLI-019","5500000000002",new Date().toISOString().slice(0,10),"confirmado"),
    ag("AG-SEM-ID","","5500000000002","2026-09-11","cancelado"),
    ag("AG-TERCEIRO","CLI-021","5500000000002","2026-09-12","realizado"),
  );
  abas.Financeiro.rows.push(["2026-09-10","entrada","fiado","Comanda fictícia",40,"Aquino","CMD-FICTICIA","fiado","aberto"]);
  abas.Caixa.rows.push(["CX-SIMULADO","2026-09-10","","",0,40,"[]","aberto",""]);
  abas.Comandas.rows.push(["CMD-FICTICIA","CX-SIMULADO","CLI-019","Caio","[]",0,40,"fiado","fechada","2026-09-10"]);
  abas.FilaEspera.rows.push(["FE-FICTICIA","CLI-019","5500000000002","Caio","Corte","2026-12-15","10:00","mesmo_dia","aguardando"]);
  abas.Feedbacks.rows.push(["2026-09-10","CLI-019","5500000000002","AG-DUPLICADO",5,""]);
  abas.Pontos.rows.push(["2026-09-10","CLI-019",30,30,"Venda fictícia"]);
  return {
    control, ctx,
    rows:name => abas[name]?.rows,
    snapshot:() => structuredClone(abas),
    post:(action, body = {}, key = keys.admin) => JSON.parse(ctx.doPost({ postData:{ contents:JSON.stringify({ action, token:"site-ficticio", key, ...body }) } })),
    get:(action, body) => JSON.parse(ctx.doGet({ parameter:{ action, token:"site-ficticio", ...body } })),
  };
}
