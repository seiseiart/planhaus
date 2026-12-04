/* 築間 Planhaus — 新手模式（Cloud）
 * 目標：完全新手第一次使用就能畫完一張房屋平面圖。以「畫房間」為主：拉一個方框就是房間，房間的邊就是牆。
 *  1. 工具列只有 4 個：選取、房間、門窗、構件。牆體、輸入尺寸、刪除收進「⋯」（刪除改用長按選單／底部面板）
 *  2. 門窗：一個工具，選了之後畫面上方出現 4 種常用類型（單開門、拉門、固定窗、橫拉窗），點牆面就放
 *  3. 構件：只有結構柱、樓梯
 *  4. 引導：空白畫面說明怎麼開始；第一個房間、第一扇門窗完成時提示下一步
 *  5. 隱藏「標註」（手動尺寸線），自動尺寸照常顯示
 * 偏好存在 localStorage「planhaus-simple-mode」（on／off），預設 on。
 */
(() => {
  const P = window.Planhaus;
  if (!P) return;
  const { $ } = P;
  const KEY = 'planhaus-simple-mode', TIPS = 'planhaus-simple-tips';
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* 無痕模式 */ } },
  };
  if (!document.querySelector('link[href$="features/simple-mode.css"]')) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = 'features/simple-mode.css'; document.head.append(link);
  }

  const ADVANCED = ['wall', 'dimension', 'erase'];
  const DOORS = ['single', 'mother', 'double', 'swing', 'sliding', 'doublesliding', 'bypass', 'pocket', 'folding', 'revolving', 'rolling', 'curtain', 'entry'];
  const WINDOWS = ['opening', 'fixed', 'slider', 'louver', 'casement', 'screen', 'bay'];
  const COMMON = { door: ['single', 'sliding'], window: ['fixed', 'slider'] };
  const PICKS = {
    opening: [['single', '單開門'], ['sliding', '拉門'], ['fixed', '固定窗'], ['slider', '橫拉窗']],
    furniture: [['column', '結構柱'], ['stairs', '樓梯']],
  };
  const compact = matchMedia('(max-width:1180px)');
  let simple = store.get(KEY) !== 'off';
  // app.js 沒有公開 furnitureType，這裡跟著圖例按鈕記錄（預設 stairs）
  let furnType = P.furnitureType || 'stairs';
  document.querySelectorAll('[data-furniture]').forEach(b => b.addEventListener('click', () => { furnType = b.dataset.furniture; requestAnimationFrame(renderBar); }));

  // 工具名稱：門 → 門窗、設施 → 構件（全部工具模式還原）
  const doorBtn = document.querySelector('.tool[data-tool="door"]'), furnBtn = document.querySelector('.tool[data-tool="furniture"]');
  const labelOf = b => b && [...b.querySelectorAll('span')].find(s => !s.classList.contains('tool-icon'));
  const orig = { door: labelOf(doorBtn)?.textContent, furn: labelOf(furnBtn)?.textContent };

  // 「⋯」切換全部工具，放在工具列最後
  const rail = document.querySelector('.tool-rail');
  const group = document.createElement('div'); group.className = 'tool-group more-group';
  const more = document.createElement('button'); more.type = 'button'; more.className = 'tool more-tool';
  more.innerHTML = '<span class="tool-icon">⋯</span><span class="more-label"></span>';
  group.append(more);
  const scale = rail?.querySelector('.scale-card');
  if (rail) scale ? rail.insertBefore(group, scale) : rail.append(group);
  more.onclick = () => apply(!simple, true);

  // 類型選擇列（門窗、構件）：畫布上方一列大按鈕，取代手機上跳出的圖例面板
  const bar = document.createElement('div'); bar.className = 'pick-bar hidden'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', '選擇類型');
  ($('canvasWrap') || document.body).append(bar);
  let barFor = '';
  function current(kind) {
    if (kind === 'furniture') return furnType;
    return P.tool === 'window' ? (WINDOWS.includes(P.openingType) ? P.openingType : 'fixed') : (DOORS.includes(P.openingType) ? P.openingType : 'single');
  }
  function renderBar() {
    const kind = P.tool === 'door' || P.tool === 'window' ? 'opening' : P.tool === 'furniture' ? 'furniture' : '';
    const show = simple && !!kind;
    bar.classList.toggle('hidden', !show);
    if (!show) { barFor = ''; return; }
    const cur = current(kind);
    if (barFor !== kind) {
      barFor = kind; bar.innerHTML = '';
      PICKS[kind].forEach(([k, name]) => {
        const b = document.createElement('button'); b.type = 'button'; b.dataset.pick = k; b.textContent = name;
        b.onclick = () => {
          // 交給原本的圖例按鈕處理（會設定類型、切換門／窗工具）
          const src = document.querySelector(kind === 'opening' ? `[data-opening="${k}"]` : `[data-furniture="${k}"]`);
          src?.click(); if (compact.matches) closeInspector(); renderBar();
        };
        bar.append(b);
      });
    }
    bar.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pick === cur)));
  }
  function closeInspector() { requestAnimationFrame(() => { if (!document.body.classList.contains('inspector-hidden')) $('closeInspector')?.click(); }); }

  // 空白畫面的說明
  const tip = $('emptyTip'), tipTitle = tip?.querySelector('strong'), tipText = tip?.querySelector('p');
  const tipOrig = { title: tipTitle?.textContent, text: tipText?.textContent };

  function apply(on, byUser) {
    simple = on;
    document.body.classList.toggle('ph-simple', on);
    more.setAttribute('aria-pressed', String(!on));
    more.title = more.ariaLabel = on ? '更多工具：牆體、輸入尺寸、刪除' : '回到新手模式';
    more.querySelector('.more-label').textContent = on ? '更多' : '精簡';
    if (labelOf(doorBtn)) labelOf(doorBtn).textContent = on ? '門窗' : orig.door;
    if (labelOf(furnBtn)) labelOf(furnBtn).textContent = on ? '構件' : orig.furn;
    if (tipTitle) tipTitle.textContent = on ? '先畫一個房間' : tipOrig.title;
    if (tipText) tipText.textContent = on ? '按下方按鈕，再用手指或滑鼠拖出房間大小。房間的邊就是牆，之後點牆面就能放門窗。' : tipOrig.text;
    if (on && ADVANCED.includes(P.tool)) P.setTool('select');
    if (on && P.tool === 'furniture' && !['column', 'stairs'].includes(furnType)) document.querySelector('[data-furniture="stairs"]')?.click();
    renderBar();
    if (byUser) { store.set(KEY, on ? 'on' : 'off'); P.toast(on ? '新手模式：選取、房間、門窗、構件' : '已顯示全部工具'); }
  }

  // 工具提示：每種工具在這次開啟時提示一次
  const HINT = {
    room: '用手指或滑鼠拖出房間大小，放開就完成',
    door: '選上方的類型，再點一下牆面放置',
    furniture: '選結構柱或樓梯，再點一下要放的位置',
  };
  const hinted = new Set();
  P.hooks.toolChange.push(t => {
    document.body.classList.toggle('ph-window-tool', t === 'window');
    renderBar();
    if (!simple) return;
    const title = { door: '放置門窗', window: '放置門窗', furniture: '放置構件' }[t];
    if (title && $('toolTitle')) $('toolTitle').textContent = title;
    // 手機：門窗、構件不跳出圖例面板，改用上方類型列
    if (compact.matches && ['door', 'window', 'furniture'].includes(t)) closeInspector();
    if (t === 'furniture' && !['column', 'stairs'].includes(furnType)) document.querySelector('[data-furniture="stairs"]')?.click();
    const h = HINT[t === 'window' ? 'door' : t];
    if (h && !hinted.has(t === 'window' ? 'door' : t)) { hinted.add(t === 'window' ? 'door' : t); setTimeout(() => P.toast(h), 60); }
  });

  // 引導：第一個房間、第一個門窗完成時提示下一步（每台裝置各一次）
  const done = new Set((store.get(TIPS) || '').split(',').filter(Boolean));
  const count = type => P.state.items.filter(i => i.type === type).length;
  const snap = () => ({ room: count('room'), opening: count('door') + count('window') });
  // 以載入時的數量為起點（開舊圖不會誤觸發提示）
  let last = snap();
  P.hooks.afterRender.push(() => {
    const now = snap(), prev = last; last = now;
    if (!simple) return;
    const step = (id, msg) => { if (done.has(id)) return; done.add(id); store.set(TIPS, [...done].join(',')); setTimeout(() => P.toast(msg), 400); };
    if (now.room > prev.room && now.room === 1) step('room', '完成第一個房間！可以再畫相鄰的房間，或選「門窗」點牆面放門');
    else if (now.opening > prev.opening && now.opening === 1) step('opening', '放好了！需要的話用「構件」放柱子或樓梯，完成後按右上角匯出');
  });

  window.PlanhausSimple = {
    get on() { return simple; },
    set: on => apply(!!on, true),
    // 底部面板的種類清單：新手模式只列常用種類（目前的種類一定在清單內）
    kinds(type, cur) {
      const all = type === 'door' ? DOORS : WINDOWS;
      if (!simple) return all;
      const list = COMMON[type].slice();
      if (cur && all.includes(cur) && !list.includes(cur)) list.push(cur);
      return list;
    },
  };
  apply(simple, false);
})();
