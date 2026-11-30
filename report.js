// 報銷單 → Excel（照公司 STAR NOVA Expense Report 格式）
// 可在瀏覽器與 Node 共用：buildWorkbook(ExcelJS, report, items, settings)
(function (root) {
  const CATS = ['Hotel', 'Transport', 'Fuel', 'Meals', 'Phone', 'Insurance', 'Internet', 'Misc'];
  const CAT_COL = { Hotel: 'E', Transport: 'F', Fuel: 'G', Meals: 'H', Phone: 'I', Insurance: 'J', Internet: 'K', Misc: 'L' };
  const ACC = '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)';

  const lab = c => c === 'TWD' ? 'NTD' : c;
  function r2(x) { return Math.round(x * 100) / 100; }

  // 每筆換算成 USD：USD 直接用；刷卡用帳單實際 USD；付現用當日匯率
  function usdOf(it) {
    const amt = Number(it.amount) || 0;
    if (it.cur === 'USD') return amt;
    if (it.pay === 'card') return Number(it.usdBilled) || 0;
    const rate = Number(it.rate) || 0;
    return rate ? amt / rate : 0;
  }

  function sortItems(items) {
    return items.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.order || 0) - (b.order || 0));
  }

  function num2(n) { return String(n).padStart(2, '0'); }

  // 問題清單：缺收據、缺匯率、缺刷卡金額
  function issues(items) {
    const out = [];
    sortItems(items).forEach((it, i) => {
      const no = num2(i + 1);
      if (!it.noReceipt && !(it.receipts && it.receipts.length)) out.push(`${no} ${it.desc}：缺收據`);
      if (it.noReceipt) out.push(`${no} ${it.desc}：無收據（已註明）`);
      if (it.cur !== 'USD' && it.pay === 'card' && !Number(it.usdBilled)) out.push(`${no} ${it.desc}：刷卡，缺帳單 USD 金額`);
      if (it.cur !== 'USD' && it.pay !== 'card' && !Number(it.rate)) out.push(`${no} ${it.desc}：付現，缺匯率`);
    });
    return out;
  }

  function toDate(s) { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }

  async function buildWorkbook(ExcelJS, report, items, st) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet((report.title || 'Report').slice(0, 31));
    const font = { name: 'Arial', size: 10 };
    const widths = { A: 2, B: 11, C: 6, D: 42, E: 11, F: 11, G: 9, H: 11, I: 9, J: 11, K: 11, L: 10, M: 13, N: 40, O: 16, P: 9, Q: 17 };
    Object.entries(widths).forEach(([c, w]) => ws.getColumn(c).width = w);

    ws.mergeCells('B2:M3');
    const t = ws.getCell('B2');
    t.value = 'STAR NOVA USA LLC Expense Report';
    t.font = { name: 'Arial', size: 18, color: { argb: 'FFC55A11' } };
    t.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell('L1').value = 'For Office Use Only'; ws.getCell('L1').font = { ...font, italic: true, size: 8 };

    ws.getCell('K4').value = 'PAY PERIOD:'; ws.getCell('L4').value = 'From'; ws.getCell('L5').value = 'To';
    ws.getCell('M4').value = toDate(report.from); ws.getCell('M5').value = toDate(report.to);
    ['M4', 'M5'].forEach(c => ws.getCell(c).numFmt = 'yyyy-mm-dd');
    ws.getCell('B6').value = 'EMPLOYEE INFORMATION:'; ws.getCell('B6').font = { ...font, bold: true, size: 9 };
    const info = [['B7', 'Name', 'C7', st.name], ['F7', 'Position', 'G7', st.position], ['B8', 'Department', 'C8', st.dept], ['F8', 'Manager', 'G8', st.manager], ['K7', 'SSN', 'L7', ''], ['K8', 'Employee ID', 'L8', '']];
    info.forEach(([a, l, b, v]) => { ws.getCell(a).value = l; ws.getCell(a).font = { ...font, color: { argb: 'FF808080' } }; ws.getCell(b).value = v || ''; ws.getCell(b).font = font; ws.getCell(b).border = { bottom: { style: 'thin' } }; });

    const head = ['Date', 'Account', 'Description', ...CATS.map(c => c === 'Misc' ? 'Misc.' : c), 'Total USD', 'Remarks', 'Original Amount', 'Currency', 'Ex. Rate (1 USD =)'];
    const hr = ws.getRow(10);
    head.forEach((h, i) => { const c = hr.getCell(i + 2); c.value = h; c.font = { ...font, bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC55A11' } }; c.alignment = { horizontal: 'center' }; });

    const sorted = sortItems(items);
    const first = 11;
    sorted.forEach((it, i) => {
      const r = first + i, row = ws.getRow(r);
      const usd = r2(usdOf(it));
      row.getCell('B').value = toDate(it.date); row.getCell('B').numFmt = 'yyyy-mm-dd';
      row.getCell('D').value = `${num2(i + 1)} ${it.desc || ''}`;
      const col = CAT_COL[it.cat] || 'L';
      let remark = it.remark || '';
      if (it.cur === 'USD') {
        row.getCell(col).value = Number(it.amount) || 0;
      } else if (it.pay === 'card') {
        row.getCell(col).value = Number(it.usdBilled) || 0;
        row.getCell('O').value = Number(it.amount) || 0; row.getCell('P').value = lab(it.cur);
        remark = [remark, `Card: ${lab(it.cur)} ${Number(it.amount).toLocaleString('en-US')} billed USD ${Number(it.usdBilled || 0).toFixed(2)}`].filter(Boolean).join('; ');
      } else {
        row.getCell('O').value = Number(it.amount) || 0; row.getCell('P').value = lab(it.cur); row.getCell('Q').value = Number(it.rate) || null;
        row.getCell(col).value = { formula: `IF(Q${r}>0,O${r}/Q${r},0)`, result: usd };
        remark = [remark, 'Cash'].filter(Boolean).join('; ');
      }
      if (it.noReceipt) remark = [remark, 'No receipt'].filter(Boolean).join('; ');
      row.getCell('N').value = remark;
      row.getCell('M').value = { formula: `SUM(E${r}:L${r})`, result: usd };
      'EFGHIJKLM'.split('').forEach(c => row.getCell(c).numFmt = ACC);
      row.getCell('O').numFmt = '#,##0.##'; row.getCell('Q').numFmt = '0.0000';
      for (let c = 2; c <= 17; c++) row.getCell(c).font = row.getCell(c).font && row.getCell(c).font.bold ? row.getCell(c).font : font;
    });
    const last = Math.max(first, first + sorted.length - 1);
    const tr = last + 1, total = r2(sorted.reduce((s, it) => s + usdOf(it), 0));
    'EFGHIJKLM'.split('').forEach(c => {
      const res = c === 'M' ? total : r2(sorted.filter(it => CAT_COL[it.cat] === c).reduce((s, it) => s + usdOf(it), 0));
      const cell = ws.getCell(`${c}${tr}`); cell.value = { formula: `SUM(${c}${first}:${c}${last})`, result: res }; cell.numFmt = ACC; cell.font = { ...font, bold: true }; cell.border = { top: { style: 'thin' } };
    });
    ws.getCell(`L${tr + 1}`).value = 'Subtotal'; ws.getCell(`M${tr + 1}`).value = { formula: `M${tr}`, result: total };
    ws.getCell(`L${tr + 2}`).value = 'Advances'; ws.getCell(`M${tr + 2}`).value = 0;
    ws.getCell(`L${tr + 3}`).value = 'Total'; ws.getCell(`M${tr + 3}`).value = { formula: `M${tr + 1}-M${tr + 2}`, result: total };
    [1, 2, 3].forEach(k => { ws.getCell(`M${tr + k}`).numFmt = ACC; ws.getCell(`L${tr + k}`).font = font; ws.getCell(`M${tr + k}`).font = { ...font, bold: k === 3 }; });
    ws.getCell(`B${tr + 1}`).value = 'Prepared by US Accounting'; ws.getCell(`D${tr + 1}`).value = st.preparedBy || '';
    ws.getCell(`B${tr + 2}`).value = 'Manager Approval'; ws.getCell(`D${tr + 2}`).value = st.approver || '';
    ws.getCell(`B${tr + 3}`).value = 'China Accounting Approval';
    ws.getCell(`F${tr + 1}`).value = 'NOTES:'; ws.getCell(`G${tr + 1}`).value = 'Currency: USD';
    ws.getCell(`G${tr + 2}`).value = 'Card payments use the actual USD amount on the card statement; cash payments use the market rate of the day.';
    ws.getCell(`G${tr + 2}`).font = { ...font, size: 8 };
    ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printArea: `A1:N${tr + 3}` };
    return { wb, total };
  }

  function receiptName(i, it, k, n, ext) {
    const safe = (it.desc || 'Receipt').replace(/[\\/:*?"<>|]/g, ' ').trim();
    const sub = n > 1 ? ` ${String.fromCharCode(97 + k)}` : '';
    return `${num2(i + 1)}${sub} ${safe}.${ext}`;
  }

  function emailDraft(report, items, st) {
    const total = r2(sortItems(items).reduce((s, it) => s + usdOf(it), 0));
    const subject = `Reimbursement Report / Receipts - ${report.title}, ${st.name}`;
    const docs = report.type === 'trip' ? 'the attached trip approval, reimbursement report, and receipts' : 'the attached reimbursement report and receipts';
    const lines = [
      `Dear ${st.greeting || 'Carol and Audrey'},`, '',
      `I'd like to submit to you ${docs} (${report.title}).${report.notes ? ' ' + report.notes : ''} Let me know if you require further information.`, '',
      `The total amount is USD${total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, '',
      st.payment || '', '',
      'Thank you very much.', '', 'Best regards,', '', st.signature || st.name,
    ];
    return { to: st.to || '', cc: st.cc || '', subject, body: lines.join('\n'), total };
  }

  const api = { CATS, usdOf, sortItems, issues, buildWorkbook, receiptName, emailDraft, num2 };
  if (typeof module !== 'undefined') module.exports = api; else root.Report = api;
})(this);
