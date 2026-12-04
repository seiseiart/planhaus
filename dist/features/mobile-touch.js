/* 築間 Planhaus — 手機／平板觸控繪製（Cloud）
 * 只處理觸控（pointerType === 'touch'）；滑鼠與觸控筆行為不變。
 *
 * 1. 單指繪製＋雙指縮放：手指按下後先等 90 ms（或移動超過 10 px）才交給繪圖工具；
 *    這段時間內第二指落下＝雙指手勢（縮放＋平移），第一指不會畫出東西。
 *    單指操作進行中才放第二指 → 取消剛才的單指操作（還原圖面）並改成雙指手勢。
 * 2. 長按選單：選取工具下長按物件 0.5 秒 → 複製／旋轉／翻轉／刪除等大按鈕選單（有震動回饋）。
 * 3. 底部工作面板：手機版選取物件時，工具列上方出現精簡屬性（尺寸、方向、刪除、更多）。
 * 4. 手指放大鏡：單指拖曳或繪製時，在手指上方顯示 2 倍放大鏡與大字即時尺寸，手指不會擋住對齊位置。
 *
 * 實作：在 window 捕獲階段攔截觸控事件（早於 app.js 與 canvas-navigation.js），
 *      延遲後以合成 PointerEvent 重新送給原目標；合成事件帶 __phTouch 標記直接放行。
 */
(() => {
  const P = window.Planhaus;
  if (!P) return;
  const { svg, el, $ } = P;
  const SLOP = 10, DELAY = 90, LONG = 520, PX = 40;
  const byId = id => P.state.items.find(i => i.id === id);
  const r1 = n => Math.round(n * 10) / 10;
  // 手機直向（≤820px）或手機橫向（高度 ≤520px）都用底部面板與底部選單
  const compact = matchMedia('(max-width:820px), (max-height:520px) and (orientation:landscape)');

  // 自行載入樣式
  if (!document.querySelector('link[href$="features/mobile-touch.css"]')) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = 'features/mobile-touch.css'; document.head.append(link);
  }

  /* ================= 1. 手勢判斷 ================= */
  const touches = new Map(); // pointerId → { x, y }
  let mode = 'idle';         // idle | pending | single | pinch | menu
  let first = null;          // { id, init, target, sx, sy, moved, snap, itemId }
  let pendTimer = 0, longTimer = 0, pinch = null, aborting = false;

  const inCanvas = t => t instanceof Element && svg.contains(t);
  const stop = e => { e.preventDefault(); e.stopImmediatePropagation(); };
  const initOf = e => ({ bubbles: true, cancelable: true, composed: true, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, pointerId: e.pointerId, pointerType: 'touch', isPrimary: true, width: e.width, height: e.height, pressure: e.pressure || .5, button: 0, buttons: 1 });
  function fire(type, target, init) {
    const ev = new PointerEvent(type, init); ev.__phTouch = true;
    (target?.isConnected ? target : (document.elementFromPoint(init.clientX, init.clientY) || svg)).dispatchEvent(ev);
  }
  function restore(snap) {
    if (!snap || snap === P.snapshot()) return;
    P.state = JSON.parse(snap); P.persist('已取消'); P.render();
  }
  // 把等待中的單指按下交給繪圖工具
  function flush() {
    clearTimeout(pendTimer); pendTimer = 0;
    if (mode !== 'pending' || !first) return;
    mode = 'single';
    first.snap = P.snapshot();
    fire('pointerdown', first.target, first.init);
  }
  // 取消進行中的單指操作：移回起點再放開，若圖面仍有變化（例如放下了門）就還原
  function abortSingle() {
    if (mode !== 'single' || !first) return;
    const back = { ...first.init, buttons: 1 };
    // 標記「取消中」：連續畫牆等模組據此忽略這次合成的 move/up，不當成一次點擊
    aborting = true;
    try { fire('pointermove', svg, back); fire('pointerup', svg, { ...back, buttons: 0 }); } finally { aborting = false; }
    restore(first.snap);
    loupe.hide();
  }
  function startPinch() {
    const [a, b] = [...touches.values()];
    if (!a || !b) return;
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    pinch = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), anchor: P.screenToPlan(c.x, c.y), view: { ...P.view } };
    mode = 'pinch';
    P.cancelInteraction?.(); loupe.hide();
  }
  function movePinch() {
    const [a, b] = [...touches.values()];
    if (!pinch || !a || !b) return;
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, scale = Math.hypot(a.x - b.x, a.y - b.y) / pinch.dist;
    const w = Math.max(300, Math.min(3000, pinch.view.w / scale)), h = w * pinch.view.h / pinch.view.w;
    // 讓兩指中點下的圖面位置跟著手指（縮放＋平移）
    const box = svg.getBoundingClientRect(), rx = (c.x - box.left) / box.width, ry = (c.y - box.top) / box.height;
    P.setView({ x: pinch.anchor.x - rx * w, y: pinch.anchor.y - ry * h, w, h });
  }
  function reset() { mode = 'idle'; first = null; pinch = null; clearTimeout(pendTimer); clearTimeout(longTimer); loupe.hide(); }

  addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || e.__phTouch) return;
    if (mode === 'menu') { if (!menu.contains(e.target)) closeMenu(); else return; }
    if (!inCanvas(e.target)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mode === 'idle') {
      stop(e);
      const itemNode = e.target.closest?.('[data-id], [data-dim-id]');
      first = { id: e.pointerId, init: initOf(e), target: e.target, sx: e.clientX, sy: e.clientY, moved: false, itemId: itemNode?.dataset.id || itemNode?.dataset.dimId || null };
      mode = 'pending';
      pendTimer = setTimeout(flush, DELAY);
      if (P.tool === 'select' && first.itemId) longTimer = setTimeout(onLongPress, LONG);
    } else if (mode === 'pending') { stop(e); clearTimeout(pendTimer); clearTimeout(longTimer); startPinch(); }
    else if (mode === 'single') { stop(e); clearTimeout(longTimer); abortSingle(); startPinch(); }
    else stop(e); // 第三指以上忽略
  }, true);

  addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch' || e.__phTouch || !touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mode === 'pinch') { stop(e); movePinch(); return; }
    if (mode === 'menu') { stop(e); return; }
    if (!first || e.pointerId !== first.id) return;
    if (!first.moved && Math.hypot(e.clientX - first.sx, e.clientY - first.sy) > SLOP) { first.moved = true; clearTimeout(longTimer); }
    if (mode === 'pending') { if (first.moved) flush(); else { stop(e); return; } }
    if (mode === 'single') loupe.update(e.clientX, e.clientY);
  }, true);

  function onUp(e) {
    if (e.pointerType !== 'touch' || e.__phTouch) return;
    if (!touches.has(e.pointerId)) return;
    touches.delete(e.pointerId);
    clearTimeout(longTimer);
    if (mode === 'pinch' || mode === 'menu') { stop(e); if (!touches.size && mode === 'pinch') reset(); return; }
    if (mode === 'pending' && first?.id === e.pointerId) flush(); // 點一下：先送出按下，再讓放開正常傳遞
    if (first?.id === e.pointerId) { const m = mode; reset(); if (m === 'menu') stop(e); }
  }
  addEventListener('pointerup', onUp, true);
  addEventListener('pointercancel', onUp, true);

  /* ================= 2. 長按選單 ================= */
  const menu = document.createElement('div');
  menu.className = 'touch-menu hidden'; menu.setAttribute('role', 'menu');
  document.body.append(menu);
  function closeMenu() { menu.classList.add('hidden'); if (mode === 'menu') reset(); renderSheet(true); }
  function onLongPress() {
    if (!first?.itemId || first.moved) return;
    if (mode === 'pending') flush();
    abortSingle(); // 結束剛開始的拖曳（沒有移動，不會改變圖面）
    const it = byId(first.itemId);
    if (!it) return reset();
    navigator.vibrate?.(12);
    P.selected = it.id; P.render();
    mode = 'menu';
    openMenu(it, first.sx, first.sy);
    renderSheet(true);
  }
  function openMenu(it, x, y) {
    const acts = [];
    if (it.type === 'room') acts.push(['編輯角點', () => { P.editingRoomId = it.id; P.selected = it.id; P.render(); P.toast('拖曳角點變形；拖曳邊上 ＋ 新增角點'); }]);
    if (it.type === 'furniture') acts.push(['旋轉 90°', () => edit(it, () => { it.rotation = ((it.rotation || 0) + 90) % 360; it.rotationManual = true; delete it.wallRef; }, '已旋轉')]);
    if (it.type === 'door') {
      acts.push([it.swing === 'out' ? '改為內開' : '改為外開', () => edit(it, () => { it.swing = it.swing === 'out' ? 'in' : 'out'; }, '門片方向已更新')]);
      if (['single', 'mother', 'pocket', 'sliding'].includes(it.kind || 'single')) acts.push(['換鉸鏈邊', () => edit(it, () => { it.hinge = it.hinge === 'right' ? 'left' : 'right'; }, '門片左右已更新')]);
    }
    if (it.type === 'window') acts.push(['翻轉方向', () => edit(it, () => { it.flipped = !it.flipped; }, '窗戶方向已翻轉')]);
    acts.push(['複製', () => duplicate(it)]);
    acts.push(['屬性', () => openInspector()]);
    acts.push(['刪除', () => remove(it), 'danger']);
    menu.innerHTML = '';
    const title = document.createElement('div'); title.className = 'touch-menu-title'; title.textContent = label(it); menu.append(title);
    for (const [text, fn, cls] of acts) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.setAttribute('role', 'menuitem'); if (cls) b.className = cls;
      b.onclick = () => { closeMenu(); fn(); };
      menu.append(b);
    }
    menu.classList.remove('hidden');
    // 位置：手指旁，避開畫面邊緣；手機寬度改成底部選單
    if (compact.matches) { menu.style.left = menu.style.top = ''; menu.classList.add('as-sheet'); return; }
    menu.classList.remove('as-sheet');
    const r = menu.getBoundingClientRect(), left = Math.min(innerWidth - r.width - 8, Math.max(8, x - r.width / 2)), top = y - r.height - 24 > 8 ? y - r.height - 24 : Math.min(innerHeight - r.height - 8, y + 24);
    menu.style.left = left + 'px'; menu.style.top = top + 'px';
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.classList.contains('hidden')) closeMenu(); });
  const label = it => it.type === 'dimension' ? '尺寸標註' : P.itemLabel(it);
  function edit(it, fn, msg) { const before = P.snapshot(); fn(); P.commit(msg, before); }
  function openInspector() { if (document.body.classList.contains('inspector-hidden')) $('inspectorToggle')?.click(); }
  function remove(it) {
    const before = P.snapshot(), gone = new Set([it.id, ...P.state.items.filter(i => i.parentRoomId === it.id).map(i => i.id)]);
    P.state.items = P.state.items.filter(i => !gone.has(i.id));
    P.selected = null; P.editingRoomId = null;
    P.commit('物件已刪除', before); P.toast(gone.size > 1 ? `已刪除，含房內 ${gone.size - 1} 個設施（可復原）` : '已刪除（可復原）');
  }
  // 複製：房間連同房內設施，放在右側（重疊就改放下方）；其他物件偏移 0.5 m
  function duplicate(it) {
    const before = P.snapshot(), clone = o => { const c = JSON.parse(JSON.stringify(o)); c.id = P.uid(); delete c.edgeIds; return c; };
    if (it.type === 'room') {
      const pts = P.getPoints(it), xs = pts.map(p => p.x), ys = pts.map(p => p.y), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
      const offset = [[w + 40, 0], [0, h + 40], [-(w + 40), 0], [0, -(h + 40)]].find(([dx, dy]) => !P.overlapsRoom(pts.map(p => ({ x: p.x + dx, y: p.y + dy })), null));
      if (!offset) { P.toast('附近沒有空位可放複製的房間'); return; }
      const [dx, dy] = offset, room = clone(it);
      room.points = pts.map(p => ({ x: r1(p.x + dx), y: r1(p.y + dy) })); room.name = (it.name || '房間') + ' 複本'; P.syncBounds(room);
      const kids = P.state.items.filter(i => i.parentRoomId === it.id).map(k => { const c = clone(k); c.x = r1(c.x + dx); c.y = r1(c.y + dy); c.parentRoomId = room.id; if (c.wallRef?.id === it.id) c.wallRef.id = room.id; return c; });
      P.state.items.push(room, ...kids); P.selected = room.id;
    } else {
      const c = clone(it);
      if (it.type === 'wall') { c.x1 += 20; c.x2 += 20; c.y1 += 20; c.y2 += 20; }
      else if (it.type === 'dimension') { c.a = { x: c.a.x + 20, y: c.a.y + 20 }; c.b = { x: c.b.x + 20, y: c.b.y + 20 }; delete c.aRef; delete c.bRef; delete c.aVid; delete c.bVid; }
      else if ((it.type === 'door' || it.type === 'window') && it.wallRef) {
        const r = (it.rotation || 0) * Math.PI / 180, step = (it.width || 1) * PX + 8; c.x = r1(c.x + Math.cos(r) * step); c.y = r1(c.y + Math.sin(r) * step);
      } else { c.x = r1(c.x + 20); c.y = r1(c.y + 20); if (c.wallRef) { delete c.wallRef; c.rotationManual = true; } }
      P.state.items.push(c); P.selected = c.id;
    }
    P.commit('已複製', before); P.toast('已複製（可復原）');
  }

  /* ================= 3. 底部工作面板（手機） ================= */
  const sheet = document.createElement('section');
  sheet.className = 'quick-sheet hidden'; sheet.setAttribute('aria-label', '選取物件快速設定');
  document.body.append(sheet);
  let sheetFor = '';
  function num(labelText, value, onChange) {
    const lab = document.createElement('label'), input = document.createElement('input');
    lab.textContent = labelText;
    Object.assign(input, { type: 'number', inputMode: 'decimal', step: .05, min: .1, max: 12, value: value.toFixed(2) });
    input.addEventListener('change', () => { const v = Number(input.value); if (v >= .1 && v <= 12) onChange(v); else { P.toast('請輸入 0.1–12 之間的數值'); renderSheet(true); } });
    lab.append(input); return lab;
  }
  // 門窗種類（簡易模式只列常用種類，見 simple-mode.js）
  const ALL_KINDS = { door: ['single', 'mother', 'double', 'swing', 'sliding', 'doublesliding', 'bypass', 'pocket', 'folding', 'revolving', 'rolling', 'curtain', 'entry'], window: ['opening', 'fixed', 'slider', 'louver', 'casement', 'screen', 'bay'] };
  function kindSelect(it) {
    const lab = document.createElement('label'); lab.className = 'quick-kind'; lab.textContent = '種類';
    const sel = document.createElement('select');
    const kinds = window.PlanhausSimple ? window.PlanhausSimple.kinds(it.type, it.kind) : ALL_KINDS[it.type];
    kinds.forEach(k => { const o = document.createElement('option'); o.value = k; o.textContent = P.openingName ? P.openingName(k) : k; o.selected = k === it.kind; sel.append(o); });
    sel.addEventListener('change', () => edit(it, () => { it.kind = sel.value; }, '已改為' + (P.openingName ? P.openingName(sel.value) : sel.value)));
    lab.append(sel); return lab;
  }
  function btn(text, fn, cls = '') { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; if (cls) b.className = cls; b.onclick = fn; return b; }
  function renderSheet(force) {
    const it = byId(P.selected);
    const show = compact.matches && it && P.tool === 'select' && document.body.classList.contains('inspector-hidden') && !svg.classList.contains('dragging') && mode !== 'menu';
    sheet.classList.toggle('hidden', !show);
    if (!show) { sheetFor = ''; return; }
    const key = JSON.stringify(it);
    if (!force && (sheetFor === key || sheet.contains(document.activeElement))) return;
    sheetFor = key;
    sheet.innerHTML = '';
    const head = document.createElement('div'); head.className = 'quick-head';
    const name = document.createElement('b'); name.textContent = label(it);
    head.append(name, btn('更多', openInspector, 'ghost'), btn('✕', () => { P.selected = null; P.editingRoomId = null; P.render(); }, 'ghost close'));
    sheet.append(head);
    const row = document.createElement('div'); row.className = 'quick-row';
    if (it.type === 'furniture') {
      const d = P.furnitureDims(it);
      row.append(num('寬 m', d.w / PX, v => edit(it, () => { it.width = v; }, '家具尺寸已更新')), num('深 m', d.h / PX, v => edit(it, () => { it.height = v; }, '家具尺寸已更新')));
      row.append(btn('⟳ 90°', () => edit(it, () => { it.rotation = ((it.rotation || 0) + 90) % 360; it.rotationManual = true; delete it.wallRef; }, '已旋轉')));
    } else if (it.type === 'door' || it.type === 'window') {
      row.append(kindSelect(it), num('寬 m', it.width || 1, v => edit(it, () => { it.width = v; }, '屬性已更新')));
      if (it.type === 'door') row.append(btn(it.swing === 'out' ? '外開→內開' : '內開→外開', () => edit(it, () => { it.swing = it.swing === 'out' ? 'in' : 'out'; }, '門片方向已更新')));
      else row.append(btn('翻轉', () => edit(it, () => { it.flipped = !it.flipped; }, '窗戶方向已翻轉')));
    } else if (it.type === 'room') {
      const pts = P.getPoints(it), xs = pts.map(p => p.x), ys = pts.map(p => p.y);
      const info = document.createElement('span'); info.className = 'quick-info';
      info.textContent = `${((Math.max(...xs) - Math.min(...xs)) / PX).toFixed(2)} × ${((Math.max(...ys) - Math.min(...ys)) / PX).toFixed(2)} m · ${pts.length} 角`;
      row.append(info, btn('編輯角點', () => { P.editingRoomId = it.id; P.render(); }));
    } else if (it.type === 'wall') {
      const info = document.createElement('span'); info.className = 'quick-info';
      info.textContent = `長 ${(Math.hypot(it.x2 - it.x1, it.y2 - it.y1) / PX).toFixed(2)} m`; row.append(info);
    }
    row.append(btn('複製', () => duplicate(it)), btn('刪除', () => remove(it), 'danger'));
    sheet.append(row);
  }
  P.hooks.afterRender.push(() => renderSheet(false));
  compact.addEventListener('change', () => renderSheet(true));
  new MutationObserver(() => renderSheet(false)).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // 拖曳結束（svg 移除 dragging）時不一定會再 render，也要更新面板，否則點選後面板不出現
  new MutationObserver(() => renderSheet(false)).observe(svg, { attributes: true, attributeFilter: ['class'] });

  /* ================= 4. 手指放大鏡 ================= */
  const loupe = (() => {
    const SIZE = 132, ZOOM = 2.2;
    const wrap = document.createElement('div'); wrap.className = 'touch-loupe hidden'; wrap.setAttribute('aria-hidden', 'true');
    const lens = document.createElement('div'); lens.className = 'loupe-lens';
    const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
    s.setAttribute('width', SIZE); s.setAttribute('height', SIZE);
    const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('x', -1e5); bg.setAttribute('y', -1e5); bg.setAttribute('width', 2e5); bg.setAttribute('height', 2e5); bg.setAttribute('fill', '#fdfcf7');
    const grid = document.createElementNS(NS, 'use'); grid.setAttribute('href', '#gridRect');
    const draw = document.createElementNS(NS, 'use'); draw.setAttribute('href', '#drawingLayer');
    const prev = document.createElementNS(NS, 'use'); prev.setAttribute('href', '#previewLayer');
    s.append(bg, grid, draw, prev);
    const cross = document.createElement('i'); cross.className = 'loupe-cross';
    const text = document.createElement('b'); text.className = 'loupe-text';
    lens.append(s, cross); wrap.append(lens, text); document.body.append(wrap);
    let raf = 0, last = null;
    function paint() {
      raf = 0; if (!last) return;
      const { x, y } = last, box = svg.getBoundingClientRect(), unitsPerPx = P.view.w / box.width, span = SIZE * unitsPerPx / ZOOM, c = P.screenToPlan(x, y);
      s.setAttribute('viewBox', `${c.x - span / 2} ${c.y - span / 2} ${span} ${span}`);
      // 放在手指上方；太靠上時改放左／右側
      const above = y - SIZE - 70 > 8, left = above ? x - SIZE / 2 : (x > innerWidth / 2 ? x - SIZE - 60 : x + 60), top = above ? y - SIZE - 70 : Math.max(8, y - SIZE / 2);
      wrap.style.transform = `translate(${Math.round(Math.min(innerWidth - SIZE - 6, Math.max(6, left)))}px, ${Math.round(top)}px)`;
      // 大字尺寸：繪製中的即時長度，或尺寸線草稿
      const live = [...P.preview.querySelectorAll('.dim-live text, .dim-draft text')].map(t => t.textContent);
      text.textContent = live.length ? live.map(t => t.replace(/\s*m$/, '')).join(' × ') + ' m' : '';
      text.hidden = !live.length;
      wrap.classList.remove('hidden');
    }
    return {
      update(x, y) {
        // 選取工具只在拖曳物件時顯示；繪圖工具與尺寸標註模式一律顯示
        const drawing = P.tool !== 'select' || window.PlanhausDimensions?.dimMode || svg.classList.contains('dragging');
        if (!drawing) return;
        last = { x, y }; if (!raf) raf = requestAnimationFrame(paint);
      },
      hide() { last = null; if (raf) cancelAnimationFrame(raf); raf = 0; wrap.classList.add('hidden'); }
    };
  })();

  window.PlanhausTouch = { get mode() { return mode; }, get aborting() { return aborting; }, openMenu: id => { const it = byId(id); if (it) { P.selected = id; P.render(); openMenu(it, innerWidth / 2, innerHeight / 2); mode = 'menu'; } }, closeMenu, duplicate: id => { const it = byId(id); if (it) duplicate(it); } };
})();
