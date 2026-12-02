// 報銷記錄 App — 資料只存在這台裝置（IndexedDB），不會上傳到 GitHub
const CUR = [['TWD', 'NTD'], ['USD', 'USD'], ['JPY', 'JPY'], ['CNY', 'RMB'], ['INR', 'INR'], ['EUR', 'EUR'], ['THB', 'THB'], ['IDR', 'IDR'], ['SGD', 'SGD'], ['MYR', 'MYR'], ['HKD', 'HKD'], ['KRW', 'KRW']];
const CAT_ZH = { Hotel: '住宿', Transport: '交通／機票', Fuel: '油資', Meals: '餐費', Phone: '電話', Insurance: '保險', Internet: '網路／eSIM', Misc: '其他' };
const DEFAULT_SETTINGS = {
  name: 'Vincent Chao', position: 'Global Director of Project Management', dept: 'Project Management', manager: 'Rowland Liu',
  preparedBy: 'Carol Li', approver: 'Rowland S. T. Liu',
  to: 'lcarol@starnovausllc.net, audrey.wang@starnovausllc.net', cc: 'rliu@starnovausllc.net', greeting: 'Carol and Audrey',
  payment: '', signature: 'Vincent Chao | Global Director of Project Management',
  approverEmail: 'rliu@starnovausllc.net', deploc: 'Puli, Taiwan', boxUrl: 'https://app.box.com/folder/0',
};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const curLabel = c => (CUR.find(x => x[0] === c) || [c, c])[1];
const money = n => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------- IndexedDB ----------
let db;
function openDB() {
  return new Promise((res, rej) => {
    const rq = indexedDB.open('expense-app', 1);
    rq.onupgradeneeded = () => {
      const d = rq.result;
      d.createObjectStore('reports', { keyPath: 'id' });
      d.createObjectStore('items', { keyPath: 'id' }).createIndex('report', 'reportId');
      d.createObjectStore('files', { keyPath: 'id' });
      d.createObjectStore('kv');
    };
    rq.onsuccess = () => { db = rq.result; res(); };
    rq.onerror = () => rej(rq.error);
  });
}
function tx(store, mode, fn) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode), s = t.objectStore(store);
    const r = fn(s); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
  });
}
// iPhone Safari 存在 IndexedDB 裡的 Blob/File 有時讀回來是壞的（顯示 ?），所以一律存成 ArrayBuffer
const packB = async b => ({ __blob: 1, buf: await b.arrayBuffer(), type: b.type || '' });
const unpackB = o => new Blob([o.buf], { type: o.type });
async function pack(v) { if (v instanceof Blob) return packB(v); if (v && v.blob instanceof Blob) return { ...v, blob: await packB(v.blob) }; return v; }
function unpack(v) { if (v && v.__blob) return unpackB(v); if (v && v.blob && v.blob.__blob) return { ...v, blob: unpackB(v.blob) }; return v; }
const getAll = async s => (await tx(s, 'readonly', st => st.getAll())).map(unpack);
const get = async (s, k) => unpack(await tx(s, 'readonly', st => st.get(k)));
const SYNC_KEYS = ['settings', 'sigImage'];
const touched = (s, k) => { if (typeof Sync !== 'undefined' && (s !== 'kv' || SYNC_KEYS.includes(k))) Sync.schedule(); };
const put = async (s, v, k) => { const p = await pack(v); const r = await tx(s, 'readwrite', st => k === undefined ? st.put(p) : st.put(p, k)); touched(s, k); return r; };
const del = async (s, k) => { const r = await tx(s, 'readwrite', st => st.delete(k)); touched(s, k); return r; };
async function itemsOf(rid) { return (await getAll('items')).filter(i => i.reportId === rid); }
async function settings() { return { ...DEFAULT_SETTINGS, ...((await get('kv', 'settings')) || {}) }; }

// ---------- 畫面 ----------
let view = { name: 'list' };
function go(v) { view = v; render(); window.scrollTo(0, 0); }

async function render() {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === (view.name === 'settings' ? 'settings' : 'list')));
  if (view.name === 'list') return renderList();
  if (view.name === 'report') return renderReport(view.id);
  if (view.name === 'settings') return renderSettings();
}

async function renderList() {
  const reps = (await getAll('reports')).sort((a, b) => (b.from || '').localeCompare(a.from || ''));
  const all = await getAll('items');
  const rows = reps.map(r => {
    const its = all.filter(i => i.reportId === r.id);
    const tot = its.reduce((s, i) => s + Report.usdOf(i), 0);
    const miss = Report.issues(its).filter(x => !x.includes('已註明')).length;
    return `<div class="card rep" data-id="${r.id}">
      <div class="row"><b>${esc(r.title)}</b><span class="badge ${r.status === 'submitted' ? 'ok' : r.status === 'paid' ? 'paid' : ''}">${{ draft: '記錄中', submitted: '已送出', paid: '已付款' }[r.status || 'draft']}</span></div>
      <div class="sub">${r.type === 'trip' ? '出差' : '其他費用'} · ${its.length} 筆 · USD ${money(tot)}${miss ? ` · <span class="warn">${miss} 項待補</span>` : ''}</div></div>`;
  }).join('');
  $('#main').innerHTML = `<button class="btn primary wide" id="newRep">＋ 新增報銷單</button>${rows || '<p class="sub center">還沒有報銷單。出差一開始（訂機票時）就可以先建立。</p>'}`;
  $('#newRep').onclick = () => editReport();
  document.querySelectorAll('.rep').forEach(el => el.onclick = () => go({ name: 'report', id: el.dataset.id }));
}

async function renderReport(id) {
  const r = await get('reports', id); if (!r) return go({ name: 'list' });
  const its = Report.sortItems(await itemsOf(id));
  const tot = its.reduce((s, i) => s + Report.usdOf(i), 0);
  const iss = Report.issues(its);
  $('#main').innerHTML = `
    <button class="link" id="back">‹ 報銷單</button>
    <div class="card"><div class="row"><h2>${esc(r.title)}</h2><button class="btn small" id="editRep">編輯</button></div>
      <div class="sub">${r.type === 'trip' ? '出差' : '其他費用'} · ${esc(r.from || '')}${r.to ? ' ～ ' + esc(r.to) : ''}${r.dest ? ' · ' + esc(r.dest) : ''}</div>
      <div class="total">USD ${money(tot)}</div></div>
    ${iss.length ? `<div class="card warnbox"><b>待補（${iss.length}）</b><ul>${iss.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    <button class="btn primary wide" id="add">＋ 記一筆</button>
    <a class="btn wide" href="${esc(r.boxUrl || (await settings()).boxUrl)}" target="_blank" rel="noopener">📦 開啟 Box${r.boxUrl ? '（這趟的資料夾）' : ''}</a>
    ${its.map((i, k) => `<div class="card item" data-id="${i.id}">
      <div class="row"><span><span class="no">${Report.num2(k + 1)}</span> ${esc(i.desc)}</span><b>USD ${money(Report.usdOf(i))}</b></div>
      <div class="sub">${esc(i.date)} · ${CAT_ZH[i.cat]} · ${curLabel(i.cur)} ${Number(i.amount).toLocaleString('en-US')} · ${i.cur === 'USD' ? '' : i.pay === 'card' ? '刷卡' : '付現'}
      · ${i.noReceipt ? '<span class="warn">無收據</span>' : (i.receipts || []).length ? `<span class="clip" data-id="${i.id}">📎${i.receipts.length} 查看</span>` : '<span class="warn">缺收據</span>'}</div></div>`).join('')}
    ${r.type === 'trip' ? `<div class="card"><b>出差申請表</b> <span class="sub">${r.signedForm ? '✅ 已上傳簽核版 <span class="clip" id="viewSigned">查看</span>' : '尚未簽核'}</span>
      <button class="btn wide" id="form">📝 產生申請表（Word）</button>
      <button class="btn wide" id="sendForm">✍︎ 送 Rowland 簽核（Email／Slack）</button>
      <button class="btn wide" id="signDbx">✒︎ 用 Dropbox Sign 送簽</button>
      <label class="btn wide">⬆︎ 上傳簽核後的申請表<input type="file" id="signed" accept="application/pdf,image/*,.docx" hidden></label></div>` : ''}
    <button class="btn wide" id="export" ${its.length ? '' : 'disabled'}>⬇︎ 輸出報銷包（Excel＋收據＋電郵草稿）</button>
    <button class="btn wide" id="mail" ${its.length ? '' : 'disabled'}>✉︎ 開啟報銷電郵草稿</button>
    <div class="row gap"><select id="status"><option value="draft">記錄中</option><option value="submitted">已送出</option><option value="paid">已付款</option></select>
    <button class="btn small danger" id="delRep">刪除</button></div>`;
  $('#status').value = r.status || 'draft';
  $('#status').onchange = async e => { r.status = e.target.value; await put('reports', r); };
  $('#back').onclick = () => go({ name: 'list' });
  $('#editRep').onclick = () => editReport(r);
  $('#add').onclick = () => editItem(r);
  document.querySelectorAll('.item').forEach(el => el.onclick = async () => editItem(r, await get('items', el.dataset.id)));
  document.querySelectorAll('.clip').forEach(el => el.onclick = async e => { e.stopPropagation(); const it = await get('items', el.dataset.id); const fs = []; for (const f of it.receipts || []) { const x = await get('files', f); if (x) fs.push(x); } Viewer.open(fs, 0, it.desc); });
  $('#export').onclick = () => exportPack(r);
  if (r.type === 'trip') {
    $('#form').onclick = async () => shareFile(await makeForm(r), `Business Trip Approval Form ${r.title}`);
    $('#sendForm').onclick = () => sendForm(r);
    if (r.signedForm) $('#viewSigned').onclick = async () => { const f = await get('files', r.signedForm); if (f) Viewer.open([f], 0, '出差申請表（簽核版）'); };
    $('#signDbx').onclick = () => sendDropboxSign(r);
    $('#signed').onchange = async e => { const f = e.target.files[0]; if (!f) return; const id = uid(); await put('files', { id, name: f.name, type: f.type, blob: f }); if (r.signedForm) await del('files', r.signedForm); r.signedForm = id; await put('reports', r); render(); };
  }
  $('#mail').onclick = () => openMail(r);
  $('#delRep').onclick = async () => {
    if (!confirm(`確定刪除「${r.title}」和裡面所有記錄與收據？`)) return;
    for (const i of its) { for (const f of i.receipts || []) await del('files', f); await del('items', i.id); }
    await del('reports', r.id); go({ name: 'list' });
  };
}

// ---------- 編輯報銷單 ----------
function editReport(r) {
  const isNew = !r; r = r || { id: uid(), type: 'trip', from: today(), status: 'draft' };
  modal(`<h3>${isNew ? '新增報銷單' : '編輯報銷單'}</h3>
    <label>類型<select id="f_type"><option value="trip">出差</option><option value="other">其他費用（電信、104、Canva、設備…）</option></select></label>
    <label>開始日期<input type="date" id="f_from" value="${esc(r.from || '')}"></label>
    <label>結束日期<input type="date" id="f_to" value="${esc(r.to || '')}"></label>
    <label>地點／名稱（例：Japan、Ningbo China、104 招募）<input id="f_dest" value="${esc(r.dest || '')}"></label>
    <label>報銷單名稱<input id="f_title" value="${esc(r.title || '')}" placeholder="自動：20261209-1212 Japan"></label>
    <div id="tripbox"><h4>出差申請表資料</h4>
    <div class="row gap"><label class="grow">出發時間<input id="f_dept" value="${esc(r.depTime || '')}" placeholder="0800"></label><label class="grow">回程時間<input id="f_rett" value="${esc(r.retTime || '')}" placeholder="2200"></label></div>
    <label>出發地<input id="f_deploc" value="${esc(r.deploc || '')}" placeholder="Puli, Taiwan"></label>
    <label>目的地 1（英文）<input id="f_d1" value="${esc(r.dest1 || '')}" placeholder="Tokyo, Japan"></label>
    <label>目的地 2（選填）<input id="f_d2" value="${esc(r.dest2 || '')}"></label>
    <label>同行人員<input id="f_part" value="${esc(r.part || '')}" placeholder="Bin Ren"></label>
    <label>交通（去回）</label><div class="checks">${[['flight','Flight'],['train','Train'],['car','Car Rental']].map(([k,l])=>`<label class="chk"><input type="checkbox" name="t" value="${k}" ${(r.t||[]).includes(k)?'checked':''}> ${l}</label>`).join('')}</div>
    <label>其他交通<input id="f_toth" value="${esc(r.tOth || '')}" placeholder="Taxi、Own vehicle"></label>
    <label>當地交通</label><div class="checks">${[['taxi','Taxi'],['public','Public Transit'],['car','Rental Car']].map(([k,l])=>`<label class="chk"><input type="checkbox" name="l" value="${k}" ${(r.l||[]).includes(k)?'checked':''}> ${l}</label>`).join('')}</div>
    <label>其他當地交通<input id="f_loth" value="${esc(r.lOth || '')}"></label>
    <label>出差目的（英文，印在申請表上）<textarea id="f_purpose" rows="2" placeholder="Visiting AWS APAC / NRT080 GC">${esc(r.purpose || '')}</textarea></label>
    <label>申請日期<input type="date" id="f_appd" value="${esc(r.appDate || today())}"></label></div>
    <label>Box 資料夾連結（選填，在 Box 資料夾按「分享 → 複製連結」貼上）<input id="f_boxurl" value="${esc(r.boxUrl || '')}" placeholder="https://app.box.com/folder/..."></label>
    <label>電郵補充說明（選填）<textarea id="f_notes" rows="2" placeholder="例：Please note that some costs cover the expense of Mr. Bin (hotel, meal, train).">${esc(r.notes || '')}</textarea></label>
    <div class="row gap"><button class="btn" id="m_cancel">取消</button><button class="btn primary" id="m_ok">儲存</button></div>`);
  $('#f_type').value = r.type;
  const tb = () => $('#tripbox').style.display = $('#f_type').value === 'trip' ? '' : 'none'; $('#f_type').onchange = tb; tb();
  $('#m_cancel').onclick = closeModal;
  $('#m_ok').onclick = async () => {
    r.type = $('#f_type').value; r.from = $('#f_from').value; r.to = $('#f_to').value; r.dest = $('#f_dest').value.trim(); r.notes = $('#f_notes').value.trim(); r.boxUrl = $('#f_boxurl').value.trim();
    Object.assign(r, { depTime: $('#f_dept').value.trim(), retTime: $('#f_rett').value.trim(), deploc: $('#f_deploc').value.trim(), dest1: $('#f_d1').value.trim(), dest2: $('#f_d2').value.trim(), part: $('#f_part').value.trim(), t: [...document.querySelectorAll('input[name=t]:checked')].map(x => x.value), tOth: $('#f_toth').value.trim(), l: [...document.querySelectorAll('input[name=l]:checked')].map(x => x.value), lOth: $('#f_loth').value.trim(), purpose: $('#f_purpose').value.trim(), appDate: $('#f_appd').value });
    if (!r.dest && r.dest1) r.dest = r.dest1.split(',')[0];
    const auto = (r.from || '').replace(/-/g, '') + (r.to && r.to !== r.from ? '-' + (r.to.slice(0, 4) === r.from.slice(0, 4) ? r.to.slice(5).replace('-', '') : r.to.replace(/-/g, '')) : '') + (r.dest ? ' ' + r.dest : '');
    r.title = $('#f_title').value.trim() || auto || '未命名';
    await put('reports', r); closeModal(); go({ name: 'report', id: r.id });
  };
}

// ---------- 記一筆 ----------
async function editItem(rep, it) {
  const isNew = !it;
  const dflt = (rep.from && (today() < rep.from || (rep.to && today() > rep.to))) ? rep.from : today();
  it = it || { id: uid(), reportId: rep.id, date: dflt, cat: 'Meals', cur: rep.lastCur || 'TWD', pay: 'card', receipts: [], order: Date.now() };
  let files = []; for (const f of it.receipts || []) { const x = await get('files', f); if (x) files.push(x); }
  modal(`<h3>${isNew ? '記一筆' : '編輯'}</h3>
    <label>📷 收據（可多張）</label><div class="row gap"><button class="btn grow" id="f_scan">📄 掃描文件</button><label class="btn grow">📎 照片／檔案<input type="file" id="f_file" accept="image/*,application/pdf" multiple hidden></label></div>
    <a class="btn wide" id="f_box" href="#" target="_blank" rel="noopener">📦 開啟 Box 掃描收據</a>
    <div id="thumbs" class="thumbs"></div>
    <label class="chk"><input type="checkbox" id="f_norec" ${it.noReceipt ? 'checked' : ''}> 沒有收據（備註會註明 No receipt）</label>
    <label>日期<input type="date" id="f_date" value="${esc(it.date)}"></label>
    <label>類別<select id="f_cat">${Report.CATS.map(c => `<option value="${c}">${CAT_ZH[c]}（${c}）</option>`).join('')}</select></label>
    <label>說明（英文，會出現在報銷表）<input id="f_desc" value="${esc(it.desc || '')}" placeholder="例：Dinner、Taxi (Home to Airport)、Hotel - 2 nights"></label>
    <div class="row gap"><label class="grow">金額<input type="number" inputmode="decimal" step="any" id="f_amt" value="${esc(it.amount ?? '')}"></label>
    <label>幣別<select id="f_cur">${CUR.map(c => `<option value="${c[0]}">${c[1]}</option>`).join('')}</select></label></div>
    <div id="paybox"><label>付款方式<select id="f_pay"><option value="card">刷卡（用帳單實際 USD）</option><option value="cash">付現（用當日市場匯率）</option></select></label>
    <label id="l_usd">帳單上的 USD 金額<input type="number" inputmode="decimal" step="any" id="f_usd" value="${esc(it.usdBilled ?? '')}" placeholder="帳單出來後再補也可以"></label>
    <div id="l_rate" class="row gap"><label class="grow">匯率（1 USD = ? <span id="curname"></span>）<input type="number" inputmode="decimal" step="any" id="f_rate" value="${esc(it.rate ?? '')}"></label><button class="btn small" id="getRate">查當日匯率</button></div></div>
    <label>備註（選填）<input id="f_rem" value="${esc(it.remark || '')}" placeholder="例：Bin and Vincent、Booking.com 4968861857"></label>
    <div class="usdprev" id="prev"></div>
    <div class="row gap">${isNew ? '' : '<button class="btn danger" id="m_del">刪除</button>'}<button class="btn" id="m_cancel">取消</button><button class="btn primary" id="m_ok">儲存</button></div>`);
  $('#f_cat').value = it.cat; $('#f_cur').value = it.cur; $('#f_pay').value = it.pay || 'card';
  const thumbs = () => {
    $('#thumbs').innerHTML = files.map((f, k) => `<div class="th" data-v="${k}">${isPdf(f) ? '<div class="pdf">PDF</div>' : `<img src="${URL.createObjectURL(f.blob)}">`}<button data-k="${k}">✕</button></div>`).join('');
    $('#thumbs').querySelectorAll('button').forEach(b => b.onclick = e => { e.stopPropagation(); if (!confirm('移除這張收據？')) return; files.splice(+b.dataset.k, 1); thumbs(); });
    $('#thumbs').querySelectorAll('.th').forEach(t => t.onclick = () => Viewer.open(files, +t.dataset.v));
    $('#thumbs').querySelectorAll('.th').forEach(t => { const f = files[+t.dataset.v]; if (isPdf(f)) Viewer.thumb(f, t.querySelector('.pdf')); });
  };
  thumbs();
  const sync = () => {
    const cur = $('#f_cur').value, pay = $('#f_pay').value;
    $('#paybox').style.display = cur === 'USD' ? 'none' : '';
    $('#l_usd').style.display = pay === 'card' ? '' : 'none';
    $('#l_rate').style.display = pay === 'cash' ? '' : 'none';
    $('#curname').textContent = curLabel(cur);
    const tmp = { cur, pay, amount: $('#f_amt').value, usdBilled: $('#f_usd').value, rate: $('#f_rate').value };
    const u = Report.usdOf(tmp); $('#prev').textContent = u ? `≈ USD ${money(u)}` : '';
  };
  ['f_cur', 'f_pay', 'f_amt', 'f_usd', 'f_rate'].forEach(i => $('#' + i).oninput = sync); sync();
  $('#f_box').href = rep.boxUrl || (await settings()).boxUrl;
  $('#f_scan').onclick = () => Scanner.open(f => { files.push({ id: uid(), name: f.name, type: f.type, blob: f }); $('#f_norec').checked = false; thumbs(); });
  $('#f_file').onchange = e => { for (const f of e.target.files) files.push({ id: uid(), name: f.name, type: f.type, blob: f }); thumbs(); e.target.value = ''; };
  $('#getRate').onclick = async () => {
    const d = $('#f_date').value, c = $('#f_cur').value.toLowerCase();
    $('#getRate').textContent = '查詢中…';
    const urls = [`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${d}/v1/currencies/usd.json`, `https://${d}.currency-api.pages.dev/v1/currencies/usd.json`];
    for (const u of urls) { try { const j = await (await fetch(u)).json(); if (j.usd && j.usd[c]) { $('#f_rate').value = Number(j.usd[c].toFixed(4)); break; } } catch (e) { } }
    $('#getRate').textContent = $('#f_rate').value ? '查當日匯率' : '查不到，請手動輸入'; sync();
  };
  $('#m_cancel').onclick = closeModal;
  if (!isNew) $('#m_del').onclick = async () => { if (!confirm('刪除這一筆？')) return; for (const f of it.receipts || []) await del('files', f); await del('items', it.id); closeModal(); render(); };
  $('#m_ok').onclick = async () => {
    const desc = $('#f_desc').value.trim(), amt = $('#f_amt').value;
    if (!desc || amt === '') return alert('請填說明和金額');
    for (const old of it.receipts || []) if (!files.find(f => f.id === old)) await del('files', old);
    for (const f of files) await put('files', f);
    Object.assign(it, { date: $('#f_date').value, cat: $('#f_cat').value, desc, amount: Number(amt), cur: $('#f_cur').value, pay: $('#f_cur').value === 'USD' ? 'card' : $('#f_pay').value, usdBilled: $('#f_usd').value === '' ? '' : Number($('#f_usd').value), rate: $('#f_rate').value === '' ? '' : Number($('#f_rate').value), remark: $('#f_rem').value.trim(), noReceipt: $('#f_norec').checked, receipts: files.map(f => f.id) });
    await put('items', it); rep.lastCur = it.cur; await put('reports', rep); closeModal(); render();
  };
}

// ---------- 輸出 ----------
async function exportPack(r) {
  const st = await settings(), its = Report.sortItems(await itemsOf(r.id));
  const { wb, total } = await Report.buildWorkbook(ExcelJS, r, its, st);
  const zip = new JSZip(), folder = `Receipts ${r.title}`;
  zip.file(`Reimbursement Report ${r.title}.xlsx`, await wb.xlsx.writeBuffer());
  for (let i = 0; i < its.length; i++) {
    const ids = its[i].receipts || [];
    for (let k = 0; k < ids.length; k++) {
      const f = await get('files', ids[k]); if (!f) continue;
      const ext = (f.name && f.name.includes('.') ? f.name.split('.').pop() : (f.type.split('/')[1] || 'jpg')).toLowerCase();
      zip.file(`${folder}/${Report.receiptName(i, its[i], k, ids.length, ext)}`, f.blob);
    }
  }
  if (r.type === 'trip') {
    const sf = r.signedForm && await get('files', r.signedForm);
    if (sf) zip.file(`Business Trip Approval Form ${r.title} (signed).${(sf.name.split('.').pop() || 'pdf').toLowerCase()}`, sf.blob);
    else { try { zip.file(`Business Trip Approval Form ${r.title}.docx`, await makeForm(r)); } catch (e) { } }
  }
  const m = Report.emailDraft(r, its, st), iss = Report.issues(its);
  if (r.type === 'trip' && !r.signedForm) iss.push('出差申請表尚未上傳簽核版');
  zip.file('Email draft.txt', `To: ${m.to}\nCc: ${m.cc}\nSubject: ${m.subject}\n\n${m.body}\n${iss.length ? '\n--- 送出前請確認 ---\n' + iss.join('\n') + '\n' : ''}`);
  const blob = await zip.generateAsync({ type: 'blob' });
  const file = new File([blob], `Reimbursement ${r.title}.zip`, { type: 'application/zip' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: file.name }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  if (iss.length) alert('已輸出。還有待補項目：\n' + iss.join('\n'));
}
async function openMail(r) {
  const st = await settings(), m = Report.emailDraft(r, await itemsOf(r.id), st);
  location.href = `mailto:${encodeURIComponent(m.to)}?cc=${encodeURIComponent(m.cc)}&subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body + '\n\n(請附上：報銷表 Excel、收據 zip' + (r.type === 'trip' ? '、主管簽核的出差申請表' : '') + ')')}`;
}

// ---------- 出差申請表 ----------
function xmlEsc(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function days(a, b) { if (!a) return ''; const d = (new Date(b || a) - new Date(a)) / 864e5 + 1; return String(Math.max(1, Math.round(d))); }
function hhmm(t) { t = (t || '').replace(/[^0-9]/g, ''); return t ? t.padStart(4, '0').slice(0, 2) + 'h' + t.padStart(4, '0').slice(2, 4) : ''; }
async function makeForm(r) {
  const st = await settings();
  const tpl = await (await fetch('trip_form_template.docx')).arrayBuffer();
  const z = await JSZip.loadAsync(tpl);
  const ck = b => b ? 'V' : '□', ymd = d => (d || '').replace(/-/g, '');
  const intl = !/taiwan|台灣/i.test((r.dest1 || '') + (r.dest2 || '')) && (r.dest1 || '') !== '';
  const m = { NAME: st.name, DEPT: st.dept, APPDATE: ymd(r.appDate || today()), DOM: ck(!intl), INTL: ck(intl), DAYS: days(r.from, r.to), DEPLOC: r.deploc || st.deploc,
    DEST1: r.dest1 || r.dest || '', DEST2: r.dest2 || '', DEPTIME: `${ymd(r.from)} ${hhmm(r.depTime)}`.trim(), RETTIME: `${ymd(r.to || r.from)} ${hhmm(r.retTime)}`.trim(), PART: r.part || '',
    T_FLIGHT: ck((r.t || []).includes('flight')), T_TRAIN: ck((r.t || []).includes('train')), T_CAR: ck((r.t || []).includes('car')), T_OTH: ck(!!r.tOth), T_OTHTXT: r.tOth || '',
    L_TAXI: ck((r.l || []).includes('taxi')), L_PUBLIC: ck((r.l || []).includes('public')), L_CAR: ck((r.l || []).includes('car')), L_OTH: ck(!!r.lOth), L_OTHTXT: r.lOth || '', DESC: r.purpose || '' };
  let x = await z.file('word/document.xml').async('string');
  for (const [k, v] of Object.entries(m)) x = x.split(`{{${k}}}`).join(xmlEsc(v));
  const sig = await get('kv', 'sigImage');
  if (sig) {
    const bmp = await createImageBitmap(sig); const cy = 689675, cx = Math.round(cy * bmp.width / bmp.height);
    x = x.replace(/<wp:extent cx="\d+" cy="\d+"\/>/, `<wp:extent cx="${cx}" cy="${cy}"/>`).replace(/<a:ext cx="\d+" cy="\d+"\/>/, `<a:ext cx="${cx}" cy="${cy}"/>`);
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
    z.file('word/media/image1.png', await new Promise(res => c.toBlob(res, 'image/png')));
  }
  z.file('word/document.xml', x);
  return await z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
async function shareFile(blob, name, text) {
  const ext = blob.type.includes('word') ? 'docx' : 'zip';
  const file = new File([blob], `${name}.${ext}`, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], text }); return true; } catch (e) { if (e.name === 'AbortError') return true; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); return false;
}
async function sendForm(r) {
  const st = await settings();
  const subject = `Business Trip Approval - ${r.title}, ${st.name}`;
  const body = `Hi Rowland,\n\nPlease find attached my business trip approval form (${r.title}) for your review and signature.\n\nThank you very much.\n\nBest regards,\n${st.name}`;
  const shared = await shareFile(await makeForm(r), `Business Trip Approval Form ${r.title}`, body);
  if (!shared) location.href = `mailto:${encodeURIComponent(st.approverEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body + '\n\n(請附上剛下載的申請表)')}`;
}

// Dropbox Sign：先把申請表存到 Dropbox「報銷／待簽」，再開 Dropbox Sign 選檔送給 Rowland
async function sendDropboxSign(r) {
  const st = await settings();
  const msg = `Hi Rowland, please review and sign my business trip approval form (${r.title}). Thank you.`;
  if (!confirm('步驟 1／2：接下來會開分享選單，請選「Dropbox」，存到「Wen Sheng Chao／報銷／待簽」。')) return;
  await shareFile(await makeForm(r), `Business Trip Approval Form ${r.title}`);
  try { await navigator.clipboard.writeText(`${st.approverEmail}\n${msg}`); } catch (e) { }
  if (!confirm(`步驟 2／2：開啟 Dropbox Sign → 選「從 Dropbox 選檔」→ 找剛存的申請表 → 簽署人填 ${st.approverEmail}。\n（Rowland 的 Email 和訊息已複製，可直接貼上）\n\n也可以跟 Claude 說「幫我把待簽的申請表用 Dropbox Sign 送給 Rowland」，由 Claude 送出。`)) return;
  window.open('https://app.hellosign.com/', '_blank');
}

// ---------- 設定、備份 ----------
async function renderSettings() {
  const st = await settings();
  const f = (k, l, ta) => `<label>${l}${ta ? `<textarea id="s_${k}" rows="5">${esc(st[k])}</textarea>` : `<input id="s_${k}" value="${esc(st[k])}">`}</label>`;
  $('#main').innerHTML = `<div class="card"><h3>報銷表資料</h3>${f('name', '姓名')}${f('position', '職稱')}${f('dept', '部門')}${f('manager', '主管')}${f('preparedBy', 'Prepared by')}${f('approver', 'Manager Approval')}</div>
    <div class="card"><h3>報銷電郵</h3>${f('to', '收件人（逗號分隔）')}${f('cc', '副本')}${f('greeting', '稱呼（Dear …）')}${f('payment', '收款資訊（Zelle／銀行帳戶）', 1)}<p class="sub">收款資訊只存在這台裝置，不會放進 GitHub。</p>${f('signature', '署名', 1)}${f('approverEmail', '簽核主管 Email（Rowland）')}${f('deploc', '預設出發地')}${f('boxUrl', 'Box 預設開啟的資料夾連結')}
    <button class="btn primary wide" id="s_save">儲存設定</button></div>
    <div class="card"><h3>我的簽名（申請表用）</h3><div id="sigprev" class="sigprev"></div>
    <label class="btn wide">⬆︎ 上傳簽名圖檔（白底黑字）<input type="file" id="sig" accept="image/*" hidden></label><p class="sub">簽名只存在這台裝置，不會放進 GitHub。</p></div>
    <div class="card"><h3>☁︎ Dropbox 自動備份（私人帳號）</h3><div id="dbxbox"></div></div>
    <div class="card"><h3>Dropbox（公司）</h3><p class="sub">輸出報銷包或申請表時，在分享選單選「Dropbox」→ 存到「Wen Sheng Chao／報銷」資料夾。要用 Dropbox Sign 送簽時，把申請表存到「報銷／待簽」，再請 Claude 發簽名請求。</p></div>
    <div class="card"><h3>備份／換裝置</h3><p class="sub">資料只存在這台裝置的瀏覽器裡。換手機或要在 Mac 上用時，先備份再匯入。</p>
    <button class="btn wide" id="bk">⬇︎ 備份全部（含收據）</button><label class="btn wide">⬆︎ 匯入備份<input type="file" id="rs" accept=".json,application/json" hidden></label></div>`;
  $('#s_save').onclick = async () => { const o = {}; Object.keys(DEFAULT_SETTINGS).forEach(k => o[k] = $('#s_' + k).value); await put('kv', o, 'settings'); alert('已儲存'); };
  const sp = async () => { const b = await get('kv', 'sigImage'); $('#sigprev').innerHTML = b ? `<img src="${URL.createObjectURL(b)}">` : '<span class="sub">尚未上傳</span>'; }; sp();
  $('#sig').onchange = async e => { const f = e.target.files[0]; if (f) { await put('kv', f, 'sigImage'); sp(); } };
  $('#bk').onclick = backup; $('#rs').onchange = e => restore(e.target.files[0]);
  dbxBox();
}
async function dbxBox() {
  const b = $('#dbxbox'); if (!b) return;
  if (await Sync.connected()) {
    b.innerHTML = `<p class="sub">✅ 已連接。每次儲存後，記錄和收據會自動備份到 Dropbox「應用程式／Vincent Expense Backup」（含每日一份歷史版本和一份可用 Excel 打開的「報銷記錄.csv」）。</p>
      <button class="btn wide" id="dbx_now">☁︎ 立即備份全部</button><button class="btn wide" id="dbx_rs">⬇︎ 從 Dropbox 還原（換手機時用）</button><button class="btn wide" id="dbx_off">中斷連接</button>`;
    $('#dbx_now').onclick = () => Sync.run();
    $('#dbx_rs').onclick = async () => { if (!confirm('從 Dropbox 還原會合併到這台手機的資料（同一筆以 Dropbox 為準），繼續？')) return;
      try { const d = await Sync.restoreAll(); alert(`還原完成：${(d.reports || []).length} 張報銷單、${(d.items || []).length} 筆、${(d.files || []).length} 張收據`); go({ name: 'list' }); } catch (e) { alert('還原失敗：' + e.message); } };
    $('#dbx_off').onclick = async () => { if (confirm('中斷後不再自動備份（Dropbox 裡已備份的檔案不會刪除），繼續？')) { await Sync.disconnect(); dbxBox(); } };
  } else {
    b.innerHTML = `<p class="sub">連接一次後，每次儲存都會自動備份，不用再按任何東西。</p>
      <button class="btn primary wide" id="dbx_go">① 連接 Dropbox</button>
      <p class="sub">在打開的 Dropbox 頁面登入私人帳號 → 按「允許／Allow」→ 複製畫面上的代碼，回到這裡貼上：</p>
      <input id="dbx_code" placeholder="貼上 Dropbox 給的代碼"><button class="btn wide" id="dbx_ok">② 完成連接</button>`;
    $('#dbx_go').onclick = () => Sync.connect();
    $('#dbx_ok').onclick = async () => { const c = $('#dbx_code').value; if (!c.trim()) return alert('請先貼上代碼');
      try { await Sync.finishConnect(c);
        if (!(await getAll('reports')).length && await Sync.hasRemote()) {
          if (confirm('已連接 Dropbox。這台裝置還沒有資料，Dropbox 裡有之前的備份，要現在還原嗎？')) { const d = await Sync.restoreAll(); alert(`還原完成：${(d.reports || []).length} 張報銷單、${(d.items || []).length} 筆、${(d.files || []).length} 張收據`); return go({ name: 'list' }); }
        } else { alert('已連接 Dropbox，現在開始第一次完整備份。'); Sync.run(); }
        dbxBox(); } catch (e) { alert('連接失敗：' + e.message + '\n請重新按「① 連接 Dropbox」再試一次。'); } };
  }
}
const b64 = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
async function backup() {
  const files = []; for (const f of await getAll('files')) files.push({ ...f, blob: await b64(f.blob) });
  const sg = await get('kv', 'sigImage');
  const data = { v: 1, reports: await getAll('reports'), items: await getAll('items'), files, settings: await get('kv', 'settings'), sigImage: sg ? await b64(sg) : null };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = new File([blob], `expense-backup-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
}
async function restore(file) {
  if (!file || !confirm('匯入會合併到現有資料（同一筆會被覆蓋），繼續？')) return;
  const d = JSON.parse(await file.text());
  for (const r of d.reports || []) await put('reports', r);
  for (const i of d.items || []) await put('items', i);
  for (const f of d.files || []) await put('files', { ...f, blob: await (await fetch(f.blob)).blob() });
  if (d.settings) await put('kv', d.settings, 'settings');
  if (d.sigImage) await put('kv', await (await fetch(d.sigImage)).blob(), 'sigImage');
  alert('匯入完成'); go({ name: 'list' });
}

const isPdf = f => f && ((f.type || f.blob && f.blob.type) === 'application/pdf' || /\.pdf$/i.test(f.name || ''));

// ---------- 收據檢視（圖片可放大；PDF 逐頁顯示）----------
const Viewer = (() => {
  let list = [], idx = 0, title = '';
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
  const box = () => { let d = document.getElementById('viewer'); if (!d) { d = document.createElement('div'); d.id = 'viewer'; document.body.appendChild(d); } return d; };
  async function renderPdf(blob, host, width, maxPages) {
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    const n = Math.min(pdf.numPages, maxPages || 99);
    for (let p = 1; p <= n; p++) {
      const page = await pdf.getPage(p), v0 = page.getViewport({ scale: 1 }), dpr = Math.min(2, window.devicePixelRatio || 1);
      const vp = page.getViewport({ scale: width / v0.width * dpr }), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height; c.style.width = width + 'px';
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; host.appendChild(c);
    }
    return pdf.numPages;
  }
  async function show() {
    const f = list[idx], d = box();
    d.innerHTML = `<div class="scanbar"><button class="btn" id="v_x">關閉</button><b>${esc(title || '收據')} ${list.length > 1 ? `${idx + 1}／${list.length}` : ''}</b><button class="btn" id="v_sh">分享</button></div>
      <div class="vbody" id="v_body"><p class="sub center">載入中…</p></div>
      ${list.length > 1 ? '<div class="vnav"><button class="btn" id="v_prev">‹ 上一張</button><button class="btn" id="v_next">下一張 ›</button></div>' : ''}`;
    d.classList.add('on');
    document.getElementById('v_x').onclick = close;
    document.getElementById('v_sh').onclick = async () => { const file = new File([f.blob], f.name || 'receipt', { type: f.blob.type || f.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { } } else window.open(URL.createObjectURL(f.blob), '_blank'); };
    if (list.length > 1) { document.getElementById('v_prev').onclick = () => { idx = (idx - 1 + list.length) % list.length; show(); };
      document.getElementById('v_next').onclick = () => { idx = (idx + 1) % list.length; show(); }; }
    const body = document.getElementById('v_body'), w = Math.min(window.innerWidth - 16, 900);
    try {
      if (isPdf(f)) { body.innerHTML = ''; const n = await renderPdf(f.blob, body, w); if (n > 1) body.insertAdjacentHTML('afterbegin', `<p class="sub center">共 ${n} 頁，往下捲動</p>`); }
      else { const u = URL.createObjectURL(f.blob); body.innerHTML = `<img src="${u}" style="width:${w}px">`;
        body.querySelector('img').onerror = () => body.innerHTML = '<p class="warn center">這張收據的檔案已損壞，無法顯示。請刪除後重新拍照或掃描。</p>'; }
    } catch (e) { body.innerHTML = `<p class="warn center">無法顯示這個檔案（${esc(e.message || e)}）。可以按「分享」用其他 App 開啟。</p>`; }
  }
  function open(files, i, t) { if (!files.length) return alert('沒有收據'); list = files; idx = i || 0; title = t || ''; show(); }
  function close() { const d = box(); d.classList.remove('on'); d.innerHTML = ''; }
  async function thumb(f, el) { try { el.innerHTML = ''; await renderPdf(f.blob, el, 72, 1); el.style.background = '#fff'; } catch (e) { el.textContent = 'PDF'; } }
  return { open, thumb };
})();

// ---------- modal ----------
function modal(html) { $('#modal').innerHTML = `<div class="sheet">${html}</div>`; $('#modal').classList.add('on'); }
function closeModal() { $('#modal').classList.remove('on'); $('#modal').innerHTML = ''; }

document.querySelectorAll('.tab').forEach(b => b.onclick = () => go({ name: b.dataset.tab }));
openDB().then(() => { render(); if (typeof Sync !== 'undefined') Sync.schedule(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
