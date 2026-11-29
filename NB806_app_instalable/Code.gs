/**
 * NB806 Cableado · sincronización de la app con esta hoja de Google.
 * Pega este código en Extensiones › Apps Script de la hoja «NB806 Cableado · datos app»,
 * ejecuta una vez la función «preparar» y publica como aplicación web (ver la guía).
 */
const TOKEN = 'd24f66682e8a13325efc7218c885f9c9df33bd766eef23d5ff278faf00d107d5';

function hoja_() { return SpreadsheetApp.getActiveSpreadsheet().getSheets()[0]; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Ejecutar una sola vez: deja las columnas como texto y pone la cabecera. */
function preparar() {
  const sh = hoja_();
  sh.getRange('A:C').setNumberFormat('@');
  sh.getRange('F:F').setNumberFormat('@');
  if (sh.getLastRow() === 0) sh.appendRow(['clave', 'coleccion', 'id', 'json', 'ts', 'borrado']);
  sh.setFrozenRows(1);
}

function doGet(e) {
  if ((e.parameter.t || '') !== TOKEN) return json_({ error: 'auth' });
  const since = Number(e.parameter.since || 0);
  const v = hoja_().getDataRange().getValues();
  const items = [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i]; const ts = Number(r[4]) || 0;
    if (!r[1] || ts < since) continue;
    const del = String(r[5]) === '1';
    let data = null;
    if (!del) { try { data = JSON.parse(r[3]); } catch (err) { continue; } }
    items.push({ col: String(r[1]), id: String(r[2]), data: data, del: del, ts: ts });
  }
  return json_({ ok: true, now: Date.now(), items: items });
}

function doPost(e) {
  let b; try { b = JSON.parse(e.postData.contents); } catch (err) { return json_({ error: 'json' }); }
  if ((b.t || '') !== TOKEN) return json_({ error: 'auth' });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = hoja_(); const v = sh.getDataRange().getValues(); const idx = {};
    for (let i = 1; i < v.length; i++) idx[v[i][0]] = i + 1;
    const out = [];
    (b.ops || []).forEach(function (op) {
      if (!op.col || op.id == null) return;
      const key = op.col + '|' + op.id; const ts = Date.now(); const del = op.op === 'del';
      const row = [key, op.col, String(op.id), del ? '' : JSON.stringify(op.data), ts, del ? '1' : ''];
      if (idx[key]) sh.getRange(idx[key], 1, 1, 6).setValues([row]);
      else { sh.appendRow(row); idx[key] = sh.getLastRow(); }
      out.push(ts);
    });
    return json_({ ok: true, ts: out });
  } finally { lock.releaseLock(); }
}
