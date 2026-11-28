import { gsap } from 'gsap';
import { el } from './el.js';

// Replaces a native <select>'s popup (styled by the OS, so it can't match the
// site) with an accessible listbox. The <select> stays in the form, hidden,
// and remains the source of truth: set its value and dispatch 'change' to
// update the custom control.
//   enhanceSelect(select, { decorate: (value) => ({ swatch, meta }) })
export function enhanceSelect(select, { decorate = () => ({}) } = {}) {
  const id = select.id;
  const label = document.querySelector(`label[for="${id}"]`);
  const options = [...select.options].map((o) => ({ value: o.value, text: o.textContent, ...decorate(o.value) }));

  const sw = el('span', { class: 'uselect-sw' });
  const val = el('span', { class: 'uselect-val' });
  const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  chev.setAttribute('viewBox', '0 0 12 8');
  chev.setAttribute('class', 'uselect-chev');
  chev.setAttribute('aria-hidden', 'true');
  chev.innerHTML = '<path d="M1 1.5 6 6.5l5-5" />'; // static markup, no data
  const btn = el('button', { type: 'button', class: 'uselect-btn', id: `${id}-btn`, 'aria-haspopup': 'listbox', 'aria-expanded': 'false' }, sw, val, chev);
  const list = el('ul', { class: 'uselect-list', role: 'listbox', id: `${id}-list`, tabindex: '-1' });
  btn.setAttribute('aria-controls', list.id);
  if (label) {
    label.id ||= `${id}-label`;
    label.htmlFor = btn.id;
    list.setAttribute('aria-labelledby', label.id);
  }
  const items = options.map((o, i) => {
    const li = el('li', { role: 'option', id: `${id}-opt-${i}`, 'data-value': o.value, 'aria-selected': 'false' },
      el('span', { class: 'uselect-sw' }), el('span', { class: 'uselect-name' }, o.text), o.meta ? el('span', { class: 'uselect-meta' }, o.meta) : '');
    if (o.swatch) li.firstChild.style.setProperty('--sw', o.swatch);
    li.addEventListener('click', () => { choose(i); close(true); });
    li.addEventListener('pointermove', () => setActive(i));
    return li;
  });
  list.append(...items);
  list.hidden = true;
  const wrap = el('div', { class: 'uselect' }, btn, list);
  select.after(wrap);
  select.classList.add('uselect-native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  let active = 0;
  let isOpen = false;
  const current = () => Math.max(0, options.findIndex((o) => o.value === select.value));

  function render() {
    const i = current();
    val.textContent = options[i].text;
    if (options[i].swatch) sw.style.setProperty('--sw', options[i].swatch);
    items.forEach((li, k) => li.setAttribute('aria-selected', k === i));
  }
  function setActive(i) {
    active = (i + items.length) % items.length;
    items.forEach((li, k) => li.classList.toggle('is-active', k === active));
    list.setAttribute('aria-activedescendant', items[active].id);
    items[active].scrollIntoView({ block: 'nearest' });
  }
  function choose(i) {
    if (select.value === options[i].value) return;
    select.value = options[i].value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function open() {
    if (isOpen) return;
    isOpen = true;
    list.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    wrap.classList.add('is-open');
    setActive(current());
    list.focus({ preventScroll: true });
    gsap.fromTo(list, { autoAlpha: 0, y: -6, scale: 0.98 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.28, ease: 'power3.out' });
    gsap.fromTo(items, { autoAlpha: 0, y: -4 }, { autoAlpha: 1, y: 0, duration: 0.3, stagger: 0.03, ease: 'power2.out', delay: 0.04 });
  }
  function close(focusBtn) {
    if (!isOpen) return;
    isOpen = false;
    btn.setAttribute('aria-expanded', 'false');
    wrap.classList.remove('is-open');
    gsap.to(list, { autoAlpha: 0, y: -4, duration: 0.18, ease: 'power2.in', onComplete: () => { if (!isOpen) list.hidden = true; } });
    if (focusBtn) btn.focus({ preventScroll: true });
  }

  btn.addEventListener('click', () => (isOpen ? close(true) : open()));
  btn.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); open(); }
  });
  let typed = '', typedAt = 0;
  list.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') setActive(active + 1);
    else if (e.key === 'ArrowUp') setActive(active - 1);
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(items.length - 1);
    else if (e.key === 'Enter' || e.key === ' ') { choose(active); close(true); }
    else if (e.key === 'Escape') close(true);
    else if (e.key === 'Tab') { close(false); return; }
    else if (e.key.length === 1) {
      // type-ahead: jump to the first option starting with the typed letters
      typed = (performance.now() - typedAt > 700 ? '' : typed) + e.key.toLowerCase();
      typedAt = performance.now();
      const k = options.findIndex((o) => o.text.toLowerCase().startsWith(typed));
      if (k >= 0) setActive(k);
    } else return;
    e.preventDefault();
  });
  document.addEventListener('pointerdown', (e) => { if (isOpen && !wrap.contains(e.target)) close(false); });
  select.addEventListener('change', render);
  render();
}
