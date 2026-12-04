/* 築間 Planhaus — 構造圖模式（Cloud）
 * 本工具繪製房屋構造平面圖，不放家具；只保留結構設施：樓梯、結構柱、電梯、坡道。
 * 介面已移除家具按鈕。舊圖面或匯入的 JSON 若含家具（沙發、床、桌、衛浴、櫃體…），
 * 會詢問一次是否移除（可按復原還原）；選擇保留則同一份圖面不再詢問。
 */
(() => {
  const P = window.Planhaus;
  if (!P) return;
  const STRUCTURE = new Set(['stairs', 'column', 'elevator', 'ramp']);
  const KEY = 'planhaus-keep-furniture';
  const extras = () => P.state.items.filter(i => i.type === 'furniture' && !STRUCTURE.has(i.name));
  const sig = list => `${P.state.project || ''}|${list.map(i => i.id).sort().join(',')}`;
  let asked = '';
  function check() {
    const list = extras();
    if (!list.length) return;
    const s = sig(list);
    let kept = ''; try { kept = localStorage.getItem(KEY) || ''; } catch {}
    if (s === asked || s === kept) return;
    if (!document.getElementById('appModal')?.classList.contains('hidden')) return; // 其他對話框開著時稍後再問
    asked = s;
    const names = [...new Set(list.map(i => P.furnitureName(i.name)))].join('、');
    P.openModal({
      title: '移除圖面中的家具？',
      message: `構造圖不需要家具。這份圖面有 ${list.length} 件家具（${names}）。\n勾選後移除，可按「復原」找回；不勾選則保留且不再詢問。`,
      fields: [{ key: 'remove', label: '移除這些家具', type: 'checkbox', checked: true }],
      confirmLabel: '套用',
      onConfirm: ({ remove }) => {
        if (!remove) { try { localStorage.setItem(KEY, s); } catch {} return; }
        const before = P.snapshot(), ids = new Set(list.map(i => i.id));
        P.state.items = P.state.items.filter(i => !ids.has(i.id));
        if (ids.has(P.selected)) P.selected = null;
        P.commit(`已移除 ${ids.size} 件家具`, before);
        P.toast(`已移除 ${ids.size} 件家具，可按復原還原`);
      }
    });
  }
  P.hooks.afterRender.push(() => setTimeout(check, 0));
  check();
})();
