/* 築間 Planhaus — 互動防護與重畫節流（Cloud）
 * 1. 修正：畫完房間後，瀏覽器會把房間名稱當成選取文字，下一次拖曳變成原生「拖曳文字」→ pointercancel，
 *    放門、拖家具、拖房間會失效，且拖曳狀態卡住（下一次放開滑鼠在舊位置補放一扇門）。
 *    → 畫布禁止選取文字、阻擋 dragstart；若仍收到 pointercancel，轉成 pointerup 讓各模組正常收尾。
 * 2. 效能：P.requestRender() 以 requestAnimationFrame 合併同一影格內的多次重畫（拖曳時使用）；
 *    P.flushRender() 立即執行尚未完成的重畫（放開滑鼠時使用）。
 */
(() => {
  const P = window.Planhaus;
  if (!P) return;
  const { svg } = P;

  const css = document.createElement('style');
  css.id = 'planhaus-interaction-guard';
  css.textContent = '#planCanvas,#planCanvas *{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}';
  document.head.append(css);

  svg.addEventListener('dragstart', e => e.preventDefault());
  svg.addEventListener('selectstart', e => e.preventDefault());
  // 已經存在的文字選取（例如舊版畫過的）在按下畫布時清除
  svg.addEventListener('pointerdown', () => { const s = getSelection(); if (s && !s.isCollapsed) s.removeAllRanges(); }, true);

  // pointercancel → 合成 pointerup，讓 app.js 與各模組結束拖曳（避免狀態卡住）
  svg.addEventListener('pointercancel', e => {
    if (e.__planhausSynthetic) return;
    const up = new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, pointerType: e.pointerType, button: 0, buttons: 0, isPrimary: e.isPrimary });
    up.__planhausSynthetic = true;
    queueMicrotask(() => svg.dispatchEvent(up));
  });

  let frame = 0;
  P.requestRender = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; P.render(); }); };
  P.flushRender = () => { if (frame) { cancelAnimationFrame(frame); frame = 0; P.render(); } };
})();
