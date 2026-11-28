import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { EDITIONS, formatPrice } from '../config/finish.js';
import { enhanceSelect } from '../ui/select.js';

gsap.registerPlugin(ScrollTrigger);

// Everything after the 3D teardown: background glow per section, the fade
// that hands over from the 3D scene to the page, split-text and fade reveals,
// count-ups, the edition picker, the marquee, the horizontal card track
// (pinned on desktop, native swipe on mobile) and the reserve form.
// Returns `isSceneVisible()` so the render loop can skip drawing while the
// page fully covers the canvas.
export function setupStory({ mobile, reducedMotion = false }) {
  // ---- background glows: green for the bike, warm for the helmet ----
  const green = document.querySelector('.glow-green');
  const warm = document.querySelector('.glow-warm');
  ScrollTrigger.create({
    trigger: '[data-section="helmet"]',
    start: 'top 60%',
    end: 'top top',
    scrub: true,
    onUpdate: (st) => {
      gsap.set(green, { opacity: 1 - st.progress });
      gsap.set(warm, { opacity: st.progress });
    },
  });

  // ---- hand over from the fixed 3D layers to the page ----
  let sceneVisible = true;
  gsap.to(['#webgl', '#labels', '#bigword', '#captions', '#glow'], {
    autoAlpha: 0,
    ease: 'none',
    scrollTrigger: {
      trigger: '#after',
      start: 'top 70%',
      end: 'top top',
      scrub: true,
      onUpdate: (st) => (sceneVisible = st.progress < 0.999),
      onLeaveBack: () => (sceneVisible = true),
    },
  });

  // ---- split headings: each word rises out of its own mask ----
  for (const el of document.querySelectorAll('[data-split]')) {
    splitWords(el);
    gsap.from(el.querySelectorAll('.w > span'), {
      yPercent: 110,
      duration: 1.2,
      ease: 'expo.out',
      stagger: 0.06,
      scrollTrigger: { trigger: el, start: 'top 85%', once: true },
    });
  }

  // ---- fade reveals ----
  for (const el of document.querySelectorAll('[data-reveal]')) {
    gsap.from(el, {
      y: 40,
      autoAlpha: 0,
      duration: 1.1,
      ease: 'power3.out',
      scrollTrigger: { trigger: el, start: 'top 88%', once: true },
    });
  }

  // ---- count-up stats ----
  for (const b of document.querySelectorAll('[data-count]')) {
    const to = parseFloat(b.dataset.count);
    const dec = parseInt(b.dataset.decimals || '0', 10);
    const suffix = b.dataset.suffix || '';
    const o = { v: 0 };
    gsap.to(o, {
      v: to,
      duration: 2,
      ease: 'power2.out',
      scrollTrigger: { trigger: b, start: 'top 90%', once: true },
      onUpdate: () => (b.textContent = o.v.toFixed(dec) + suffix),
    });
  }

  // ---- marquee: drifts on its own, scroll speed pushes it ----
  const row = document.querySelector('.marquee-row');
  if (row && !reducedMotion) {
    let x = 0;
    let boost = 0;
    ScrollTrigger.create({
      trigger: '.marquee',
      start: 'top bottom',
      end: 'bottom top',
      onUpdate: (st) => (boost = gsap.utils.clamp(-30, 30, st.getVelocity() / 120)),
    });
    gsap.ticker.add(() => {
      boost *= 0.92;
      x -= 0.6 + Math.abs(boost);
      const half = row.scrollWidth / 2; // the row holds the phrase twice
      if (-x >= half) x += half;
      row.style.transform = `translate3d(${x}px,0,0)`;
    });
  }

  // ---- editions ----
  setupEditions();

  // ---- performance image: slow parallax ----
  const perfImg = document.querySelector('.perf-hero img');
  if (perfImg && !reducedMotion) {
    gsap.fromTo(perfImg, { yPercent: -6 }, {
      yPercent: 6,
      ease: 'none',
      scrollTrigger: { trigger: '.perf-hero', start: 'top bottom', end: 'bottom top', scrub: true },
    });
  }

  // ---- feature cards ----
  const pin = document.querySelector('.cards-pin');
  const track = document.querySelector('.cards-track');
  const bar = document.querySelector('.cards-progress span');
  if (!mobile) {
    const distance = () => Math.max(0, track.scrollWidth - window.innerWidth);
    const move = gsap.to(track, {
      x: () => -distance(),
      ease: 'none',
      scrollTrigger: {
        trigger: pin,
        start: 'center center',
        end: () => '+=' + distance(),
        pin: true,
        scrub: 1,
        invalidateOnRefresh: true,
        onUpdate: (st) => gsap.set(bar, { scaleX: st.progress }),
      },
    });
    // a little parallax inside each card image while the track moves
    for (const img of track.querySelectorAll('.card-media img')) {
      gsap.fromTo(img, { xPercent: 4 }, {
        xPercent: -4,
        ease: 'none',
        scrollTrigger: { trigger: img.closest('.card'), containerAnimation: move, start: 'left right', end: 'right left', scrub: true },
      });
    }
  }

  setupReserveForm();

  const year = document.getElementById('year');
  if (year) year.textContent = new Date().getFullYear();

  return { isSceneVisible: () => sceneVisible };
}

function splitWords(el) {
  // Wraps every word in .w > span, keeping inline elements like <em> and <br>.
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment();
        for (const part of child.textContent.split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) frag.append(' ');
          else {
            const w = document.createElement('span');
            w.className = 'w';
            const inner = document.createElement('span');
            inner.textContent = part;
            w.append(inner);
            frag.append(w);
          }
        }
        child.replaceWith(frag);
      } else if (child.nodeType === Node.ELEMENT_NODE && child.tagName !== 'BR') {
        walk(child);
      }
    }
  };
  walk(el);
  el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
}

function setupEditions() {
  const imgs = [...document.querySelectorAll('.edition-img')];
  const swatches = [...document.querySelectorAll('.swatch')];
  if (!swatches.length) return;
  const name = document.getElementById('ed-name');
  const tag = document.getElementById('ed-tag');
  const price = document.getElementById('ed-price');
  const link = document.getElementById('ed-3d');
  const stage = document.querySelector('.edition-stage');
  const select = document.getElementById('rf-edition');
  if (select) enhanceSelect(select, { decorate: (v) => { const e = EDITIONS.find((x) => x.id === v); return e ? { swatch: e.swatch, meta: formatPrice(e.price) } : {}; } });

  const choose = (id) => {
    const ed = EDITIONS.find((e) => e.id === id);
    if (!ed) return;
    for (const img of imgs) img.classList.toggle('is-active', img.dataset.edition === id);
    for (const s of swatches) {
      const on = s.dataset.edition === id;
      s.classList.toggle('is-active', on);
      s.setAttribute('aria-checked', on);
    }
    gsap.fromTo([name, tag, price], { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.5, stagger: 0.05, ease: 'power2.out' });
    name.textContent = ed.name;
    tag.textContent = ed.tag;
    price.textContent = formatPrice(ed.price);
    link.href = `/showroom.html?edition=${id}`;
    stage.style.setProperty('--ed-accent', ed.accent);
    if (select && select.value !== id) {
      select.value = id;
      select.dispatchEvent(new Event('change'));
    }
  };
  for (const s of swatches) s.addEventListener('click', () => choose(s.dataset.edition));
  // arrow keys move between swatches (radio group behaviour)
  document.querySelector('.swatches').addEventListener('keydown', (e) => {
    const i = swatches.findIndex((s) => s.classList.contains('is-active'));
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = swatches[(i + d + swatches.length) % swatches.length];
    next.focus();
    choose(next.dataset.edition);
  });
}

// Concept showcase: the form only validates and shows a thank-you state.
// Nothing is sent anywhere. To collect real sign-ups, POST the FormData to a
// form backend in the submit handler.
function setupReserveForm() {
  const form = document.getElementById('reserve-form');
  if (!form) return;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    let ok = true;
    for (const input of form.querySelectorAll('input[required]')) {
      const valid = input.checkValidity() && input.value.trim() !== '';
      input.classList.toggle('invalid', !valid);
      if (!valid && ok) input.focus();
      ok = ok && valid;
    }
    if (!ok) return;
    const first = form.elements.name.value.trim().split(/\s+/)[0];
    document.getElementById('rf-who').textContent = first;
    const done = form.querySelector('.reserve-done');
    done.hidden = false;
    gsap.from(done, { autoAlpha: 0, duration: 0.6, ease: 'power2.out' });
    form.reset();
  });
}
