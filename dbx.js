// Dropbox 自動備份：每次儲存後，把記錄（JSON＋CSV）和收據上傳到私人 Dropbox 的「應用程式／Vincent Expense Backup」
const Sync = (() => {
  const KEY = '3axn510kch2drc5';
  let timer = null, busy = false, again = false;
  const status = (t, cls) => { const s = document.getElementById('sync'); if (s) { s.textContent = t; s.className = cls || ''; } };
  // Dropbox-API-Arg 標頭只能放 ASCII，中文要轉成 \uXXXX
  const argHdr = o => JSON.stringify(o).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  async function connect() {
    const v = b64url(crypto.getRandomValues(new Uint8Array(48)));
    const ch = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
    await put('kv', v, 'dbxVerifier');
    const url = `https://www.dropbox.com/oauth2/authorize?client_id=${KEY}&response_type=code&token_access_type=offline&code_challenge=${ch}&code_challenge_method=S256`;
    window.open(url, '_blank');
  }
  async function finishConnect(code) {
    const v = await get('kv', 'dbxVerifier'); if (!v) throw new Error('請先按「連接 Dropbox」');
    const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ code: code.trim(), grant_type: 'authorization_code', client_id: KEY, code_verifier: v }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error_description || j.error || r.status);
    await put('kv', { refresh: j.refresh_token, access: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000, synced: {} }, 'dbx');
    await del('kv', 'dbxVerifier');
  }
  async function token(st) {
    if (st.access && Date.now() < st.exp) return st.access;
    const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: st.refresh, client_id: KEY }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error_description || j.error || r.status);
    st.access = j.access_token; st.exp = Date.now() + (j.expires_in - 60) * 1000; return st.access;
  }
  async function upload(tk, path, body) {
    const r = await fetch('https://content.dropboxapi.com/2/files/upload', { method: 'POST',
      headers: { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': argHdr({ path, mode: 'overwrite', mute: true }) }, body });
    if (!r.ok) throw new Error('upload ' + r.status + ' ' + (await r.text()).slice(0, 120));
  }
  async function download(tk, path) {
    const r = await fetch('https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: { Authorization: 'Bearer ' + tk, 'Dropbox-API-Arg': argHdr({ path }) } });
    if (!r.ok) throw new Error('download ' + r.status); return r.blob();
  }
  const fpath = f => `/receipts/${f.id}__${(f.name || 'file').replace(/[\\/:*?"<>|]/g, '_')}`;

  async function csv() {
    const reps = await getAll('reports'), items = await getAll('items'), q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const rows = [['報銷單', '日期', '說明', '類別', '金額', '幣別', '付款方式', '帳單 USD', '收據張數', '備註']];
    for (const r of reps) for (const i of items.filter(x => x.reportId === r.id).sort((a, b) => (a.date || '').localeCompare(b.date || '')))
      rows.push([r.title, i.date, i.desc, i.cat, i.amount, i.cur, i.pay === 'cash' ? '付現' : '刷卡', i.usdBilled, (i.receipts || []).length, i.remark]);
    return '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n');
  }

  async function run() {
    const st = await get('kv', 'dbx'); if (!st || !st.refresh) return status('');
    if (busy) { again = true; return; } busy = true; status('☁︎ 備份中…', 'muted');
    try {
      if (!(await getAll('reports')).length) { busy = false; return status('☁︎ 已連接'); } // 沒有資料時不覆蓋雲端（換手機時避免把空資料蓋過去）
      const tk = await token(st); st.synced = st.synced || {};
      const files = await getAll('files');
      for (const f of files) if (!st.synced[f.id]) { await upload(tk, fpath(f), f.blob); st.synced[f.id] = 1; }
      const sg = await get('kv', 'sigImage'); if (sg && !st.synced.__sig) { await upload(tk, '/signature.img', sg); st.synced.__sig = 1; }
      const data = { v: 1, savedAt: new Date().toISOString(), reports: await getAll('reports'), items: await getAll('items'),
        files: files.map(f => ({ id: f.id, name: f.name, type: f.type || f.blob.type, path: fpath(f) })), settings: await get('kv', 'settings') };
      const json = JSON.stringify(data, null, 1);
      await upload(tk, '/expense-data.json', json);
      await upload(tk, `/history/expense-data-${today()}.json`, json);
      await upload(tk, '/報銷記錄.csv', await csv());
      await put('kv', st, 'dbx');
      const t = new Date(); status(`☁︎ 已備份 ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`, 'ok');
    } catch (e) { console.error(e); await put('kv', st, 'dbx').catch(() => { }); status('⚠︎ 備份失敗，下次儲存會再試', 'bad'); }
    busy = false; if (again) { again = false; schedule(); }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(run, 1500); }

  async function restoreAll() {
    const st = await get('kv', 'dbx'); if (!st) throw new Error('尚未連接 Dropbox');
    const tk = await token(st), d = JSON.parse(await (await download(tk, '/expense-data.json')).text());
    for (const r of d.reports || []) await put('reports', r);
    for (const i of d.items || []) await put('items', i);
    for (const f of d.files || []) if (!(await get('files', f.id))) { const b = await download(tk, f.path); await put('files', { id: f.id, name: f.name, type: f.type, blob: new Blob([b], { type: f.type }) }); }
    if (d.settings) await put('kv', { ...(await get('kv', 'settings') || {}), ...d.settings }, 'settings');
    try { const sg = await download(tk, '/signature.img'); await put('kv', sg, 'sigImage'); } catch (e) { }
    st.synced = {}; (d.files || []).forEach(f => st.synced[f.id] = 1); await put('kv', st, 'dbx');
    return d;
  }
  async function hasRemote() { const st = await get('kv', 'dbx'); try { await download(await token(st), '/expense-data.json'); return true; } catch (e) { return false; } }
  async function disconnect() { await del('kv', 'dbx'); status(''); }
  async function connected() { const st = await get('kv', 'dbx'); return !!(st && st.refresh); }
  return { hasRemote, connect, finishConnect, schedule, run, restoreAll, disconnect, connected };
})();
