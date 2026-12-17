/* tips.js — 마우스를 올리거나(데스크톱) 탭하면(터치) 뜨는 설명 상자. window.Tips
   쓰는 법: 요소에 data-tip="설명" (줄바꿈은 \n). data-pid가 있으면 교과서 링크가 붙는다.
   내용이 길거나 그때그때 달라지면 Tips.set(el, () => html). (회의 #5) */
(function () {
  'use strict';
  let box = null, cur = null, hideT = null, showT = null;
  const reg = new WeakMap();
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  function ensure() {
    if (box) return box;
    box = document.createElement('div'); box.className = 'tipbox'; box.setAttribute('role', 'tooltip'); box.hidden = true;
    document.body.appendChild(box);
    box.addEventListener('mouseenter', () => clearTimeout(hideT));
    box.addEventListener('mouseleave', () => hide(180));
    return box;
  }
  function content(el) {
    const f = reg.get(el);
    if (f) return typeof f === 'function' ? f(el) : f;
    const t = el.dataset.tip; if (!t) return '';
    let h = esc(t).replace(/\n/g, '<br>');
    if (el.dataset.pid) h += `<div class="tip-more"><a href="#" class="tip-link" data-pid="${esc(el.dataset.pid)}">교과서에서 자세히 →</a></div>`;
    return h;
  }
  function place(el) {
    const r = el.getBoundingClientRect(), b = box;
    b.style.maxWidth = Math.min(440, window.innerWidth - 16) + 'px';
    b.style.left = '0px'; b.style.top = '0px';
    const bw = b.offsetWidth, bh = b.offsetHeight;
    let x = r.left + r.width / 2 - bw / 2; x = Math.max(8, Math.min(window.innerWidth - bw - 8, x));
    let y = r.top - bh - 8; if (y < 8) y = r.bottom + 8;
    if (y + bh > window.innerHeight - 8) y = Math.max(8, window.innerHeight - bh - 8);
    b.style.left = (x + window.scrollX) + 'px'; b.style.top = (y + window.scrollY) + 'px';
  }
  function show(el) {
    const h = content(el); if (!h) return;
    const b = ensure(); b.innerHTML = h; b.hidden = false; cur = el; place(el);
  }
  function hide(ms) { clearTimeout(hideT); clearTimeout(showT); hideT = setTimeout(() => { if (box) box.hidden = true; cur = null; }, ms || 0); }
  function refresh() { if (cur && box && !box.hidden) { box.innerHTML = content(cur); place(cur); } }
  let touchy = false;   // 마지막 포인터가 터치·펜이면 마우스 호환 이벤트(mouseover/out)는 무시
  document.addEventListener('pointerdown', e => { touchy = e.pointerType !== 'mouse'; }, true);
  document.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') touchy = false; }, true);
  const find = t => (t && t.closest) ? t.closest('[data-tip],[data-tipfn]') : null;
  document.addEventListener('mouseover', e => {
    if (touchy) return;
    if (e.target.closest && e.target.closest('.tipbox')) return;
    const el = find(e.target); if (!el) return;
    clearTimeout(hideT); if (el === cur) return;
    clearTimeout(showT); showT = setTimeout(() => show(el), 130);
  });
  document.addEventListener('mouseout', e => { if (touchy) return; const el = find(e.target); if (!el) return; clearTimeout(showT); hide(220); });
  document.addEventListener('focusin', e => { const el = find(e.target); if (el) show(el); });
  document.addEventListener('focusout', e => { if (find(e.target)) hide(220); });
  // 터치·클릭: 누르면 바로 열고, 바깥을 누르면 닫는다
  document.addEventListener('click', e => {
    if (e.target.closest && e.target.closest('.tipbox')) return;
    const el = find(e.target);
    if (el) { clearTimeout(hideT); clearTimeout(showT); show(el); }
    else hide(0);
  });
  window.addEventListener('scroll', () => { if (cur) place(cur); }, { passive: true });
  window.Tips = { set(el, f) { if (!el) return; reg.set(el, f); el.setAttribute('data-tipfn', '1'); if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0'); }, hide, refresh, esc };
})();
