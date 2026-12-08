export function attachGlassNav(nav, navigate) {
  const links = [...nav.querySelectorAll('a')];
  let selected = -1, gesture = null, suppressClick = false;
  nav.addEventListener('dragstart', e => e.preventDefault());
  const indexAt = x => {
    const rect = nav.getBoundingClientRect();
    return Math.max(0, Math.min(links.length - 1, Math.floor((x - rect.left - 6) / ((rect.width - 12) / links.length))));
  };
  const reset = () => {
    gesture = null; nav.classList.remove('is-dragging', 'is-pressed');
    nav.style.removeProperty('--drag-x');
  };
  nav.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    suppressClick = false;
    gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    nav.classList.add('is-pressed'); nav.setPointerCapture(e.pointerId);
  });
  nav.addEventListener('pointermove', e => {
    if (!gesture || gesture.id !== e.pointerId) return;
    if (Math.abs(e.clientY - gesture.y) > 30 && !gesture.moved) { reset(); return; }
    if (Math.abs(e.clientX - gesture.x) < 5 && !gesture.moved) return;
    gesture.moved = true;
    const rect = nav.getBoundingClientRect(), width = (rect.width - 12) / links.length;
    nav.classList.add('is-dragging');
    nav.style.setProperty('--drag-x', `${Math.max(0, Math.min(rect.width - 12 - width, e.clientX - rect.left - 6 - width / 2))}px`);
  });
  nav.addEventListener('pointerup', e => {
    if (!gesture || gesture.id !== e.pointerId) return;
    const rect = nav.getBoundingClientRect();
    const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
    suppressClick = true; reset();
    if (inside) navigate(links[indexAt(e.clientX)].dataset.tab);
  });
  nav.addEventListener('pointercancel', () => { suppressClick = true; reset(); });
  nav.addEventListener('lostpointercapture', reset);
  nav.addEventListener('click', e => {
    const link = e.target.closest('a');
    e.preventDefault();
    if (link && (e.detail === 0 || !suppressClick)) navigate(link.dataset.tab);
    suppressClick = false;
  });
  nav.addEventListener('keydown', e => {
    const current = links.indexOf(document.activeElement);
    if (current < 0) return;
    let next;
    if (e.key === 'ArrowRight') next = (current + 1) % links.length;
    if (e.key === 'ArrowLeft') next = (current + links.length - 1) % links.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = links.length - 1;
    if (next !== undefined) { e.preventDefault(); links[next].focus(); navigate(links[next].dataset.tab); }
  });
  return route => {
    const next = Math.max(0, links.findIndex(a => a.dataset.tab === (route === 'painel' ? 'conta' : route)));
    if (next === selected) return;
    selected = next;
    nav.style.setProperty('--tab-index', selected);
    for (const [i, link] of links.entries()) {
      if (i === selected) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    }
    reset();
  };
}
