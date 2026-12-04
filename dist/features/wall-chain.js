/* 築間 Planhaus — 連續畫牆＋自動產生房間（Cloud）
 * 牆體工具改成「一筆接一筆」：
 *  - 點一下起點，之後每點一下（或拖曳放開）就接一段牆；下一段從上一段終點開始
 *  - 接近水平／垂直時自動拉直（按住 Alt 可關閉），格線與牆角吸附沿用原本規則
 *  - 預覽線上顯示長度；下方面板可直接輸入長度（m）往目前方向接一段
 *  - 回到起點（至少 3 段）會自動封閉：這幾段牆變成一個房間，牆上的門窗改依附在房間邊上
 *    （與既有房間重疊或線段交叉時保留為牆，並提示原因）
 *  - 結束：點最後一點兩下、按「完成」、Enter 或 Esc；切換工具也會結束
 *  - 每段牆各自一步復原；復原時連續線會跟著退回
 */
(() => {
  const P = window.Planhaus;
  if (!P) return;
  const { svg, $, el } = P;
  const PX = 40;
  const items = () => P.state.items;
  const byId = id => items().find(i => i.id === id);
  if (!document.querySelector('link[href$="features/wall-chain.css"]')) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = 'features/wall-chain.css'; document.head.append(link);
  }

  // chain：[{ x, y, wallId }]，第 0 點沒有 wallId；第 k 點的 wallId 是從 k-1 到 k 的那段牆
  let chain = [], down = null, hover = null, dir = { x: 1, y: 0 };
  const aborting = () => !!window.PlanhausTouch?.aborting;
  const near = (a, b, r) => Math.hypot(a.x - b.x, a.y - b.y) <= r;
  const snapR = () => { const box = svg.getBoundingClientRect(); return Math.max(14, 22 * P.view.w / (box.width || 1)); };
  const lenM = (a, b) => Math.hypot(b.x - a.x, b.y - a.y) / PX;

  // 既有牆端點與房間角點（用來判斷是否已吸附到角點，吸附時不再拉直）
  function vertices() {
    const out = [];
    for (const it of items()) {
      if (it.type === 'wall') out.push({ x: it.x1, y: it.y1 }, { x: it.x2, y: it.y2 });
      else if (it.type === 'room') out.push(...P.getPoints(it));
    }
    return out;
  }
  // 計算下一點：起點吸附 → 角點吸附（P.point 已處理）→ 接近水平／垂直時拉直
  function target(e) {
    const p = P.point(e, true), last = chain[chain.length - 1];
    if (!last) return p;
    if (chain.length >= 3 && near(p, chain[0], snapR())) return { x: chain[0].x, y: chain[0].y, close: true };
    if (e.altKey || vertices().some(v => near(v, p, 0.5))) return p;
    const dx = p.x - last.x, dy = p.y - last.y, ang = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI);
    if (ang < 10 || ang > 170) return { x: p.x, y: last.y };
    if (Math.abs(ang - 90) < 10) return { x: last.x, y: p.y };
    return p;
  }

  /* ---------- 預覽 ---------- */
  let g = null;
  function drawPreview() {
    g?.remove(); g = null;
    if (P.tool !== 'wall' || !chain.length) return;
    g = el('g', { class: 'wall-chain-preview' });
    const last = chain[chain.length - 1];
    g.append(el('circle', { cx: chain[0].x, cy: chain[0].y, r: chain.length >= 3 ? 9 : 5, class: 'chain-start' + (chain.length >= 3 ? ' closable' : '') }));
    chain.slice(1).forEach(p => g.append(el('circle', { cx: p.x, cy: p.y, r: 4, class: 'chain-node' })));
    if (hover && !near(hover, last, 1)) {
      g.append(el('line', { x1: last.x, y1: last.y, x2: hover.x, y2: hover.y, class: 'plan-wall preview' }));
      const mx = (last.x + hover.x) / 2, my = (last.y + hover.y) / 2, live = el('g', { class: 'dim-live' }), t = el('text', { x: mx, y: my - 12, class: 'chain-len', 'text-anchor': 'middle' });
      t.textContent = lenM(last, hover).toFixed(2) + ' m';
      live.append(t); g.append(live);
      if (hover.close) { const h = el('text', { x: chain[0].x, y: chain[0].y - 16, class: 'chain-hint', 'text-anchor': 'middle' }); h.textContent = '封閉成房間'; g.append(h); }
    }
    P.preview.append(g);
  }

  /* ---------- 加一段牆／結束／封閉 ---------- */
  function addSegment(b) {
    const a = chain[chain.length - 1];
    if (lenM(a, b) < 0.5) return false;
    const id = 'w' + Math.random().toString(36).slice(2, 10);
    P.addItem({ type: 'wall', id, x1: a.x, y1: a.y, x2: b.x, y2: b.y }); // addItem 保留傳入的 id
    dir = { x: (b.x - a.x) / (lenM(a, b) * PX), y: (b.y - a.y) / (lenM(a, b) * PX) };
    chain.push({ x: b.x, y: b.y, wallId: id });
    return true;
  }
  function finish(msg) {
    const segs = chain.length - 1;
    chain = []; hover = null; down = null; drawPreview(); renderBar();
    if (msg !== false && segs > 0) P.toast(msg || `已完成 ${segs} 段牆`);
  }
  function closeLoop() {
    const pts = chain.slice(0, -1).map(p => ({ x: p.x, y: p.y })), wallIds = chain.slice(1).map(p => p.wallId).filter(Boolean);
    const problem = loopProblem(pts);
    if (problem) { finish(false); P.toast(problem + '，已保留為牆體'); return; }
    const before = P.snapshot();
    const rooms = items().filter(i => i.type === 'room');
    const room = { id: 'r' + Math.random().toString(36).slice(2, 10), type: 'room', name: '房間 ' + (rooms.length + 1), points: pts };
    P.syncBounds(room); P.ensureRoomTopology(room);
    // 這幾段牆變成房間的邊：牆上的門窗改依附房間邊
    items().forEach(it => {
      if ((it.type !== 'door' && it.type !== 'window') || it.wallRef?.kind !== 'wall') return;
      const k = wallIds.indexOf(it.wallRef.id); if (k < 0) return;
      it.wallRef = { kind: 'room', id: room.id, edge: k, edgeId: P.roomEdgeId(room, k) };
      it.parentRoomId = room.id;
    });
    P.state.items = items().filter(i => !wallIds.includes(i.id));
    P.state.items.unshift(room); // 房間放在最前面（畫在牆與設施下方）
    // 房間內的柱子、樓梯歸入新房間
    items().forEach(it => { if (it.type === 'furniture' && !it.parentRoomId && P.pointInPoly({ x: it.x, y: it.y }, pts)) it.parentRoomId = room.id; });
    P.commit('已圍成房間', before);
    finish(false);
    P.selected = room.id; P.render();
    P.toast(`已圍成「${room.name}」，面積 ${(Math.abs(P.polyArea(pts)) / PX / PX).toFixed(1)} m²`);
  }
  function loopProblem(pts) {
    if (pts.length < 3) return '至少需要 3 段牆';
    const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const hit = (a, b, c, d) => { const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b); return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6)); };
    const n = pts.length;
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; if (hit(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return '牆線交叉'; }
    if (Math.abs(P.polyArea(pts)) < PX * PX) return '面積太小';
    if (P.overlapsRoom(pts)) return '和既有房間重疊';
    return '';
  }
  // 依目前方向接一段指定長度的牆（下方面板輸入）
  function addByLength(m) {
    if (!chain.length || !(m >= 0.5 && m <= 100)) { P.toast(chain.length ? '請輸入 0.5–100 之間的長度' : '先點一下起點'); return; }
    const last = chain[chain.length - 1];
    let d = hover && !near(hover, last, 1) ? { x: hover.x - last.x, y: hover.y - last.y } : dir;
    // 方向取最接近的 45° 倍數（輸入長度時多半是水平、垂直或斜 45°）
    const ang = Math.round(Math.atan2(d.y, d.x) / (Math.PI / 4)) * (Math.PI / 4); d = { x: Math.cos(ang), y: Math.sin(ang) };
    const b = { x: Math.round(last.x + d.x * m * PX), y: Math.round(last.y + d.y * m * PX) };
    if (chain.length >= 3 && near(b, chain[0], 1)) { addSegment({ x: chain[0].x, y: chain[0].y }); closeLoop(); return; }
    addSegment(b); hover = null; drawPreview(); renderBar();
  }

  /* ---------- 指標事件（在 app.js 的牆體工具之前處理） ---------- */
  P.hooks.pointerdown.push(e => {
    if (P.tool !== 'wall' || e.button > 0) return;
    if (aborting()) return true;
    const p = target(e);
    if (!chain.length) chain = [{ x: p.x, y: p.y }];
    down = { x: e.clientX, y: e.clientY, startedChain: chain.length === 1 && near(chain[0], p, .5) && !chain[0].wallId, id: e.pointerId };
    try { svg.setPointerCapture(e.pointerId); } catch { /* 合成事件 */ }
    hover = p; drawPreview(); renderBar();
    return true;
  });
  P.hooks.pointermove.push(e => {
    if (P.tool !== 'wall' || !chain.length) return;
    hover = target(e); drawPreview();
    return true;
  });
  P.hooks.pointerup.push(e => {
    if (P.tool !== 'wall' || !down) return;
    if (aborting()) { if (down.startedChain && chain.length === 1) chain = []; down = null; hover = null; drawPreview(); renderBar(); return true; }
    const d = down; down = null;
    const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8, p = target(e), last = chain[chain.length - 1];
    if (!moved && d.startedChain && chain.length === 1) { renderBar(); return true; } // 第一次點：只定起點
    if (!moved && near(p, last, snapR()) && chain.length > 1) { finish(); return true; } // 在最後一點再點一下：完成
    if (p.close) { if (addSegment({ x: chain[0].x, y: chain[0].y })) closeLoop(); return true; }
    if (addSegment(p)) { hover = p; drawPreview(); }
    renderBar();
    return true;
  });
  P.hooks.keydown.push(e => {
    if (P.tool !== 'wall' || !chain.length) return;
    if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); finish(); return true; }
    if (e.key === 'Backspace' && chain.length > 1) { e.preventDefault(); $('undoBtn')?.click(); return true; }
  });
  P.hooks.toolChange.push(t => { if (t !== 'wall' && chain.length) finish(false); renderBar(); });
  // 復原／重做後：連續線退回到最後一段仍存在的牆
  P.hooks.afterRender.push(() => {
    if (!chain.length) return;
    let k = chain.length - 1;
    while (k > 0 && !byId(chain[k].wallId)) k--;
    if (k < chain.length - 1) { chain = chain.slice(0, k + 1); if (k === 0) chain = []; hover = null; renderBar(); }
    if (!g?.isConnected) drawPreview();
  });

  /* ---------- 下方面板：長度輸入、上一段、完成 ---------- */
  const bar = document.createElement('div'); bar.className = 'chain-bar hidden';
  bar.innerHTML = '<span class="chain-msg"></span><label class="chain-input">長度<input type="number" inputmode="decimal" step="0.05" min="0.5" max="100" placeholder="m"></label><button type="button" data-act="back">↶ 上一段</button><button type="button" data-act="done" class="primary">完成</button>';
  ($('canvasWrap') || document.body).append(bar);
  const msg = bar.querySelector('.chain-msg'), input = bar.querySelector('input');
  // Enter：有數字就接一段，空白就完成（手機鍵盤的「完成」同樣觸發 change）
  const submit = () => { const raw = input.value.trim(); input.value = ''; if (!raw) return finish(); addByLength(Number(raw)); };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submit(); } });
  input.addEventListener('change', () => { if (input.value.trim()) submit(); });
  bar.querySelector('[data-act="back"]').onclick = () => { if (chain.length > 1) $('undoBtn')?.click(); else { chain = []; drawPreview(); renderBar(); } };
  bar.querySelector('[data-act="done"]').onclick = () => finish();
  function renderBar() {
    const show = P.tool === 'wall';
    bar.classList.toggle('hidden', !show);
    if (!show) return;
    const segs = Math.max(0, chain.length - 1);
    msg.textContent = !chain.length ? '點一下起點開始畫牆' : segs === 0 ? '點下一點，或輸入長度' : segs < 3 ? `已畫 ${segs} 段，繼續點下一點` : `已畫 ${segs} 段，回到起點即成為房間`;
    bar.querySelector('.chain-input').hidden = !chain.length;
    bar.querySelector('[data-act="back"]').hidden = !chain.length;
    bar.querySelector('[data-act="done"]').hidden = segs === 0;
  }
  renderBar();

  window.PlanhausWallChain = { get chain() { return chain.map(p => ({ ...p })); }, finish, addByLength };
})();
