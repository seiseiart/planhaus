/* 築間 Planhaus — 手機網頁版版面修正（Cloud）
 * 1. 畫布視野比例跟著畫布實際大小（手機直向不再只用中間一條、上下留白）；格線鋪滿整個視野
 * 2. 手機第一次開啟有圖面時，自動「適合畫面」
 * 3. 底部快速面板出現時，把縮放按鈕往上移，避免被蓋住
 * 樣式在 features/mobile-layout.css（收合的設定面板不再壓住工具列、手機橫向版面、精簡快速面板）
 */
(() => {
  const P = window.Planhaus;
  if (!P) return;
  const { svg, $ } = P;
  if (!document.querySelector('link[href$="features/mobile-layout.css"]')) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = 'features/mobile-layout.css'; document.head.append(link);
  }
  // 格線鋪滿（原本只有 0..1200 × 0..760）
  const grid = $('gridRect');
  if (grid) { grid.setAttribute('x', -20000); grid.setAttribute('y', -20000); grid.setAttribute('width', 40000); grid.setAttribute('height', 40000); }

  const compact = matchMedia('(max-width:1180px)');
  let fittedOnce = false;
  const onResize = () => {
    P.fitAspect?.();
    if (!fittedOnce && compact.matches && P.state.items.length && P.fitContent) { fittedOnce = true; P.fitContent(); }
  };
  if ('ResizeObserver' in window) new ResizeObserver(() => requestAnimationFrame(onResize)).observe(svg);
  addEventListener('orientationchange', () => setTimeout(onResize, 250));
  requestAnimationFrame(onResize);

  // 縮放按鈕避開快速面板
  const zoom = document.querySelector('.zoom-control');
  function lift() {
    const sheet = document.querySelector('.quick-sheet');
    if (!zoom) return;
    // 有 transition 時 getBoundingClientRect 會拿到動畫中的位置，先關掉 transition 量原始位置
    const prev = zoom.style.transform;
    zoom.style.transition = 'none'; zoom.style.transform = '';
    if (!sheet || sheet.classList.contains('hidden')) { if (prev) { zoom.style.transform = prev; void zoom.offsetWidth; zoom.style.transition = ''; zoom.style.transform = ''; } else zoom.style.transition = ''; return; }
    const z = zoom.getBoundingClientRect(), s = sheet.getBoundingClientRect();
    zoom.style.transform = prev; void zoom.offsetWidth; zoom.style.transition = '';
    const overlap = z.bottom - s.top + 8;
    zoom.style.transform = overlap > 0 && z.right > s.left && z.left < s.right ? `translateY(${-Math.round(overlap)}px)` : '';
  }
  const watch = () => { const sheet = document.querySelector('.quick-sheet'); if (sheet) new MutationObserver(() => requestAnimationFrame(lift)).observe(sheet, { attributes: true, childList: true, subtree: true }); };
  watch(); addEventListener('resize', () => requestAnimationFrame(lift));
})();
