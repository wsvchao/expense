// 文件掃描：拍照 → 自動找紙張邊緣（可拖四個角微調）→ 拉正、加強 → 多頁合成一個 PDF
const Scanner = (() => {
  const MAX = 1600; // 輸出長邊像素
  let pages = [], img = null, quad = null, mode = 'doc', onDone = null, drag = -1, scale = 1;
  const el = () => document.getElementById('scan');

  function open(cb) {
    onDone = cb; pages = [];
    let d = el(); if (!d) { d = document.createElement('div'); d.id = 'scan'; document.body.appendChild(d); }
    d.classList.add('on'); shoot();
  }
  function close() { el().classList.remove('on'); el().innerHTML = ''; img = null; }

  function shoot() {
    el().innerHTML = `<div class="scanbar"><button class="btn" id="sc_x">取消</button><b>掃描文件${pages.length ? `（已 ${pages.length} 頁）` : ''}</b>
      ${pages.length ? '<button class="btn primary" id="sc_done">完成</button>' : '<span style="width:60px"></span>'}</div>
      <div class="scanbody center">${pages.length ? `<div class="thumbs" style="justify-content:center">${pages.map(p => `<img class="pg" src="${p.url}">`).join('')}</div>` : ''}
      <label class="btn primary wide" style="margin-top:20px">📷 ${pages.length ? '再掃一頁' : '拍收據'}<input type="file" id="sc_cam" accept="image/*" capture="environment" hidden></label>
      <label class="btn wide">🖼 從相簿選照片<input type="file" id="sc_lib" accept="image/*" hidden></label>
      <p class="sub">拍照時讓收據完整入鏡、背景顏色和紙張不同，邊緣會比較好抓。</p></div>`;
    document.getElementById('sc_x').onclick = () => { if (!pages.length || confirm('放棄已掃描的頁面？')) close(); };
    if (pages.length) document.getElementById('sc_done').onclick = finish;
    const pick = e => { const f = e.target.files[0]; if (f) load(f); };
    document.getElementById('sc_cam').onchange = pick; document.getElementById('sc_lib').onchange = pick;
  }

  async function load(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
    const s = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); img = c;
    quad = detect(c); mode = 'doc'; adjust();
  }

  // ---- 自動偵測紙張：縮小 → 灰階 → Otsu 門檻 → 取最大亮區 → 四個角 ----
  function detect(c) {
    const W = 200, H = Math.round(c.height * W / c.width), t = document.createElement('canvas'); t.width = W; t.height = H;
    const x = t.getContext('2d'); x.drawImage(c, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data;
    const g = new Uint8Array(W * H), hist = new Array(256).fill(0);
    for (let i = 0; i < W * H; i++) { const v = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000 | 0; g[i] = v; hist[v]++; }
    let sum = 0, sB = 0, wB = 0, best = 0, th = 128; for (let i = 0; i < 256; i++) sum += i * hist[i];
    for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = W * H - wB; if (!wF) break; sB += i * hist[i];
      const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (v > best) { best = v; th = i; } }
    // 最大連通亮區
    const lab = new Int32Array(W * H).fill(-1); let bestN = 0, bestId = -1, id = 0; const st = [];
    for (let i = 0; i < W * H; i++) if (g[i] > th && lab[i] < 0) {
      let n = 0; st.push(i); lab[i] = id;
      while (st.length) { const p = st.pop(); n++; const px = p % W, py = (p / W) | 0;
        for (const q of [px > 0 ? p - 1 : -1, px < W - 1 ? p + 1 : -1, py > 0 ? p - W : -1, py < H - 1 ? p + W : -1])
          if (q >= 0 && lab[q] < 0 && g[q] > th) { lab[q] = id; st.push(q); } }
      if (n > bestN) { bestN = n; bestId = id; } id++;
    }
    const k = c.width / W;
    const inset = () => [[.06, .06], [.94, .06], [.94, .94], [.06, .94]].map(([a, b]) => [a * c.width, b * c.height]);
    if (bestN < W * H * 0.08 || bestN > W * H * 0.97) return inset();
    // 四角：x+y 最小=左上，x−y 最大=右上，x+y 最大=右下，y−x 最大=左下
    let tl, tr, br, bl, a = 1e9, b = -1e9, cc = -1e9, dd = -1e9;
    for (let i = 0; i < W * H; i++) if (lab[i] === bestId) { const px = i % W, py = (i / W) | 0;
      if (px + py < a) { a = px + py; tl = [px, py]; } if (px - py > b) { b = px - py; tr = [px, py]; }
      if (px + py > cc) { cc = px + py; br = [px, py]; } if (py - px > dd) { dd = py - px; bl = [px, py]; } }
    return [tl, tr, br, bl].map(([px, py]) => [px * k, py * k]);
  }

  function adjust() {
    el().innerHTML = `<div class="scanbar"><button class="btn" id="sc_back">重拍</button><b>拖曳四個角對齊收據</b><button class="btn primary" id="sc_ok">下一步</button></div>
      <div class="scanbody"><canvas id="sc_cv"></canvas></div>`;
    const cv = document.getElementById('sc_cv'), wmax = Math.min(window.innerWidth - 24, 680), hmax = window.innerHeight - 140;
    scale = Math.min(wmax / img.width, hmax / img.height); cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
    const draw = () => { const x = cv.getContext('2d'); x.drawImage(img, 0, 0, cv.width, cv.height);
      x.fillStyle = 'rgba(224,120,43,.18)'; x.strokeStyle = '#e0782b'; x.lineWidth = 2; x.beginPath();
      quad.forEach(([a, b], i) => i ? x.lineTo(a * scale, b * scale) : x.moveTo(a * scale, b * scale)); x.closePath(); x.fill(); x.stroke();
      quad.forEach(([a, b]) => { x.beginPath(); x.arc(a * scale, b * scale, 14, 0, 7); x.fillStyle = 'rgba(224,120,43,.85)'; x.fill(); x.strokeStyle = '#fff'; x.stroke(); }); };
    draw();
    const pos = e => { const r = cv.getBoundingClientRect(), t = e.touches ? e.touches[0] : e; return [(t.clientX - r.left) / scale, (t.clientY - r.top) / scale]; };
    const down = e => { const [a, b] = pos(e); let m = 1e9; drag = -1;
      quad.forEach(([qx, qy], i) => { const dd = Math.hypot(qx - a, qy - b) * scale; if (dd < m && dd < 44) { m = dd; drag = i; } }); if (drag >= 0) e.preventDefault(); };
    const move = e => { if (drag < 0) return; e.preventDefault(); const [a, b] = pos(e); quad[drag] = [Math.max(0, Math.min(img.width, a)), Math.max(0, Math.min(img.height, b))]; draw(); };
    const up = () => drag = -1;
    cv.addEventListener('touchstart', down, { passive: false }); cv.addEventListener('touchmove', move, { passive: false }); cv.addEventListener('touchend', up);
    cv.addEventListener('mousedown', down); cv.addEventListener('mousemove', move); cv.addEventListener('mouseup', up);
    document.getElementById('sc_back').onclick = shoot;
    document.getElementById('sc_ok').onclick = preview;
  }

  // ---- 透視校正 ----
  function solve(A, b) { const n = b.length; for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; } }
    const x = new Array(n); for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; } return x; }
  function homography(src, dst) { const A = [], b = [];
    for (let i = 0; i < 4; i++) { const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
    return [...solve(A, b), 1]; }
  function warp() {
    const [tl, tr, br, bl] = quad, d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    let w = (d(tl, tr) + d(bl, br)) / 2, h = (d(tl, bl) + d(tr, br)) / 2; const s = Math.min(1, MAX / Math.max(w, h)); w = Math.round(w * s); h = Math.round(h * s);
    const H = homography([[0, 0], [w, 0], [w, h], [0, h]], quad); // 輸出座標 → 原圖座標
    const si = img.getContext('2d').getImageData(0, 0, img.width, img.height), sd = si.data, SW = img.width, SH = img.height;
    const o = document.createElement('canvas'); o.width = w; o.height = h; const oc = o.getContext('2d'), od = oc.createImageData(w, h), D = od.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const z = H[6] * x + H[7] * y + 1, sx = (H[0] * x + H[1] * y + H[2]) / z, sy = (H[3] * x + H[4] * y + H[5]) / z;
      const x0 = Math.max(0, Math.min(SW - 2, sx | 0)), y0 = Math.max(0, Math.min(SH - 2, sy | 0)), fx = sx - x0, fy = sy - y0, j = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) { const p = (y0 * SW + x0) * 4 + c;
        D[j + c] = (sd[p] * (1 - fx) + sd[p + 4] * fx) * (1 - fy) + (sd[p + SW * 4] * (1 - fx) + sd[p + SW * 4 + 4] * fx) * fy; }
      D[j + 3] = 255; }
    oc.putImageData(od, 0, 0); return o;
  }
  // ---- 加強：doc＝灰階並把紙張拉白；bw＝黑白；color＝原色稍微提亮 ----
  function enhance(src, m) {
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const x = c.getContext('2d'); x.drawImage(src, 0, 0);
    if (m === 'orig') return c;
    const im = x.getImageData(0, 0, c.width, c.height), d = im.data, n = d.length / 4, hist = new Array(256).fill(0);
    for (let i = 0; i < n; i++) hist[(d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000 | 0]++;
    const pct = q => { let a = 0; for (let i = 0; i < 256; i++) { a += hist[i]; if (a >= n * q) return i; } return 255; };
    const lo = pct(0.02), hi = Math.max(lo + 30, pct(0.6)); // 大部分是紙 → 把紙張的亮度拉到白
    for (let i = 0; i < n; i++) { const j = i * 4;
      if (m === 'color') { for (let c2 = 0; c2 < 3; c2++) d[j + c2] = Math.max(0, Math.min(255, (d[j + c2] - lo) * 255 / (hi - lo))); continue; }
      let g = (d[j] * 299 + d[j + 1] * 587 + d[j + 2] * 114) / 1000; g = Math.max(0, Math.min(255, (g - lo) * 255 / (hi - lo)));
      if (m === 'bw') g = g > 170 ? 255 : g < 110 ? 0 : (g - 110) * 255 / 60;
      d[j] = d[j + 1] = d[j + 2] = g; }
    x.putImageData(im, 0, 0); return c;
  }

  function preview() {
    const flat = warp(); let rot = 0;
    const show = () => {
      let c = enhance(flat, mode);
      if (rot % 360) { const r = document.createElement('canvas'), odd = rot % 180 !== 0; r.width = odd ? c.height : c.width; r.height = odd ? c.width : c.height;
        const x = r.getContext('2d'); x.translate(r.width / 2, r.height / 2); x.rotate(rot * Math.PI / 180); x.drawImage(c, -c.width / 2, -c.height / 2); c = r; }
      const v = document.getElementById('sc_prev'); v.src = c.toDataURL('image/jpeg', 0.6); return c; };
    el().innerHTML = `<div class="scanbar"><button class="btn" id="sc_back">調整</button><b>第 ${pages.length + 1} 頁</b><button class="btn primary" id="sc_keep">保留這頁</button></div>
      <div class="scanbody center"><img id="sc_prev" style="max-width:100%;max-height:calc(100vh - 220px);background:#fff;border-radius:6px">
      <div class="row gap" style="justify-content:center;margin-top:10px">${[['doc', '文件（灰階）'], ['bw', '黑白'], ['color', '彩色'], ['orig', '原圖']].map(([k, l]) => `<button class="btn small ${k === mode ? 'primary' : ''}" data-m="${k}">${l}</button>`).join('')}
      <button class="btn small" id="sc_rot">↻ 旋轉</button></div></div>`;
    show();
    el().querySelectorAll('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; el().querySelectorAll('[data-m]').forEach(x => x.classList.toggle('primary', x === b)); show(); });
    document.getElementById('sc_rot').onclick = () => { rot = (rot + 90) % 360; show(); };
    document.getElementById('sc_back').onclick = adjust;
    document.getElementById('sc_keep').onclick = async () => {
      const c = show(); const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
      pages.push({ blob, w: c.width, h: c.height, url: URL.createObjectURL(blob) }); shoot(); };
  }

  // ---- 多頁 JPEG → PDF（每頁 A4 寬，等比例）----
  async function makePdf(ps) {
    const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
    const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { offs[n] = len; add(`${n} 0 obj\n`); body(); add('\nendobj\n'); };
    add('%PDF-1.4\n'); add(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    const N = ps.length, kids = ps.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
    obj(1, () => add('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => add(`<< /Type /Pages /Kids [${kids}] /Count ${N} >>`));
    for (let i = 0; i < N; i++) {
      const p = ps[i], jpg = new Uint8Array(await p.blob.arrayBuffer()), pw = 595.28, ph = +(pw * p.h / p.w).toFixed(2), n = 3 + i * 3;
      obj(n, () => add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im${i} ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`));
      obj(n + 1, () => { add(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`); add(jpg); add('\nendstream'); });
      const cs = `q ${pw} 0 0 ${ph} 0 0 cm /Im${i} Do Q`;
      obj(n + 2, () => add(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    }
    const total = 3 + N * 3, xref = len;
    add(`xref\n0 ${total}\n0000000000 65535 f \n` + offs.slice(1, total).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
    add(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  async function finish() {
    const b = document.getElementById('sc_done'); b.disabled = true; b.textContent = '處理中…';
    const pdf = await makePdf(pages), t = new Date(), p2 = n => String(n).padStart(2, '0');
    const name = `Scan ${t.getFullYear()}${p2(t.getMonth() + 1)}${p2(t.getDate())}-${p2(t.getHours())}${p2(t.getMinutes())}.pdf`;
    const cb = onDone; close(); cb && cb(new File([pdf], name, { type: 'application/pdf' }));
  }
  return { open, makePdf, enhance, detect };
})();
