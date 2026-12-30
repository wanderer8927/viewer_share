'use strict';
// ── 길게 눌러 끌기 (아이패드 홈 화면처럼 손가락을 따라옴) ──
// opt: canDrag() · onHold(el) · onDrop(els, {el, merge, outside}) · canMerge(el, target) · bounds() · scroller
function sortable(box, selector, opt) {
  let item = null, ghost = null, target = null, over = null, timer = 0, wait = 0, scroll = 0, speed = 0;
  let x = 0, y = 0, px = 0, py = 0, dx = 0, dy = 0, moved = false;
  const items = () => [...box.querySelectorAll(selector)];
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const block = e => { if (ghost) e.preventDefault(); };
  // 애니메이션 중에도 흔들리지 않도록 배치 좌표를 사용
  const slot = el => {
    const b = box.getBoundingClientRect();
    const l = b.left + el.offsetLeft - box.scrollLeft, t = b.top + el.offsetTop - box.scrollTop;
    return { left: l, top: t, width: el.offsetWidth, height: el.offsetHeight };
  };
  // 나머지 아이콘이 미끄러지듯 비켜남
  const shift = change => {
    const before = new Map(items().map(el => [el, el.getBoundingClientRect()]));
    change();
    if (calm()) return;
    for (const [el, a] of before) {
      el.getAnimations().forEach(n => n.cancel());
      const b = el.getBoundingClientRect();
      if (el === item || (a.left === b.left && a.top === b.top)) continue;
      el.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: 'none' }],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  };
  const merge = el => {
    if (target === el) return;
    target?.classList.remove('merge');
    target = el;
    target?.classList.add('merge');
  };
  const reorder = el => {
    const list = items();
    const after = list.indexOf(el) > list.indexOf(item);
    shift(() => el.parentNode.insertBefore(item, after ? el.nextSibling : el));
  };
  const forget = () => { clearTimeout(wait); over = null; };
  const hover = () => {
    const hit = items().find(el => {
      if (el === item) return false;
      const r = slot(el);
      return px >= r.left && px < r.left + r.width && py >= r.top && py < r.top + r.height;
    });
    if (!hit) { forget(); return merge(null); }
    if (opt.canMerge?.(item, hit)) { // 아이콘 가운데에 올리면 폴더
      const r = slot(hit);
      if (Math.abs(px - r.left - r.width / 2) < r.width * .28 && Math.abs(py - r.top - r.height * .42) < r.height * .28) {
        forget(); return merge(hit);
      }
    }
    merge(null);
    if (hit === over) return;
    forget(); over = hit;
    wait = setTimeout(() => { over = null; reorder(hit); }, 160); // 잠깐 머물러야 자리를 바꿈
  };
  const place = () => { ghost.style.transform = `translate(${px - dx}px,${py - dy}px) scale(${moved ? 1.12 : .96})`; }; // 누르고만 있을 때는 커지지 않음
  const lift = () => {
    const r = item.getBoundingClientRect();
    dx = px - r.left; dy = py - r.top;
    ghost = item.cloneNode(true);
    ghost.classList.add('ghost');
    ghost.style.width = r.width + 'px';
    ghost.style.height = r.height + 'px';
    document.body.append(ghost);
    item.classList.add('lifted');
    place();
    if (opt.scroller) scroll = setInterval(() => { if (speed) { opt.scroller.scrollTop += speed; hover(); } }, 16);
  };
  const move = e => {
    px = e.clientX; py = e.clientY;
    const far = Math.hypot(px - x, py - y) > 8;
    if (!ghost) { if (far) end(e); return; } // 누르자마자 움직이면 스크롤
    if (far) moved = true;
    if (!moved) return;
    place();
    speed = !opt.scroller ? 0 : py < 90 ? -9 : py > innerHeight - 90 ? 9 : 0;
    hover();
  };
  const end = async e => {
    clearTimeout(timer); clearTimeout(wait); clearInterval(scroll); speed = 0;
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', end);
    document.removeEventListener('touchmove', block);
    if (!ghost) { item = null; return; }
    // 끌기 직후의 클릭은 무시
    const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
    addEventListener('click', stop, true);
    setTimeout(() => removeEventListener('click', stop, true), 50);
    const cancelled = e.type === 'pointercancel';
    if (moved && !cancelled && over) reorder(over);
    over = null;
    const held = item, into = cancelled ? null : target, clone = ghost;
    merge(null);
    const area = opt.bounds?.();
    const outside = !!area && moved && !cancelled &&
      (px < area.left || px > area.right || py < area.top || py > area.bottom);
    if (moved && !outside && !calm()) { // 제자리로 빨려 들어감
      const r = slot(into || held);
      await clone.animate([{ transform: clone.style.transform },
        { transform: `translate(${r.left}px,${r.top}px) scale(${into ? .3 : 1})`, opacity: into ? 0 : 1 }],
        { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }).finished.catch(() => {});
    }
    clone.remove();
    held.classList.remove('lifted');
    ghost = item = null;
    if (cancelled) return opt.onDrop(items(), { el: held, cancelled: true });
    if (!moved) return opt.onHold?.(held);
    await opt.onDrop(items(), { el: held, merge: into, outside });
  };
  box.addEventListener('pointerdown', e => {
    const hit = e.target.closest(selector);
    if (!hit || e.button !== 0 || item || !opt.canDrag()) return;
    item = hit; x = px = e.clientX; y = py = e.clientY; moved = false;
    timer = setTimeout(lift, 350);
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    document.addEventListener('touchmove', block, { passive: false });
  });
  box.addEventListener('contextmenu', e => {
    e.preventDefault();
    const hit = e.target.closest(selector);
    if (hit && !item && e.button === 2) opt.onHold?.(hit); // 마우스 오른쪽 클릭
  });
}
