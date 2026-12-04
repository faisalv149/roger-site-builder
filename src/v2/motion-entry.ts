// Roger's motion layer for V2 pages: GSAP + ScrollTrigger (scroll choreography) and Motion's gestures (hover and press
// springs), bundled by scripts/build-v2-motion.ts into src/v2/vendor/motion-runtime.ts and inlined by the compiler. The
// design never carries script: it only marks elements with data-motion (and data-motion-hover), and this code decides
// how each mark moves. Professional and subtle by default.
//
// Safeguards: nothing runs for visitors who ask for reduced motion; content is visible without this script (it hides
// nothing until it runs); the main action is never held back; everything still hidden is shown if anything fails; only
// transform and opacity are animated (no layout jumps).
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { hover, press } from 'motion';
import { animate } from 'motion/mini';
/** a gentle overshoot, the feel of a soft spring (Motion's small animation engine has no spring physics) */
const SPRING = [0.34, 1.56, 0.64, 1] as const;

type El = HTMLElement;
const EASE = 'power2.out';
/** the subtle default: distances, durations and the gap between items of a group */
const RISE = 22, DUR = 0.8, GAP = 0.08;

function run() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  gsap.registerPlugin(ScrollTrigger);
  const root = document.documentElement;
  root.classList.add('rm-on');
  const all = <T extends Element = El>(sel: string, scope: ParentNode = document) => Array.from(scope.querySelectorAll<T>(sel) as NodeListOf<T>);
  const primary = (el: Element) => el.matches('[data-primary]') || !!el.querySelector('[data-primary]');
  // an entrance from an explicit start to an explicit end (in place, fully shown): the design's own CSS transitions are
  // paused while it plays (they would make it settle short of its place), and when it ends every style it set is removed,
  // so the element is exactly as the design wrote it (its own hover transitions work again)
  const CLEAR = 'transform,translate,rotate,scale,opacity,visibility,transition';
  const enter = (t: El[], from: { y?: number; scale?: number }, o: { duration?: number; stagger?: number; delay?: number; trigger?: El } = {}) => {
    if (!t.length) return;
    gsap.set(t, { transition: 'none' });
    gsap.fromTo(t, { autoAlpha: 0, y: from.y ?? 0, scale: from.scale ?? 1 }, {
      autoAlpha: 1, y: 0, scale: 1, duration: o.duration ?? DUR, ease: EASE, stagger: o.stagger ?? 0, delay: o.delay ?? 0, clearProps: CLEAR,
      ...(o.trigger ? { scrollTrigger: { trigger: o.trigger, start: 'top 88%', once: true } } : {}),
    });
  };
  // a scroll reveal: from below and transparent, once, when the element nears the viewport
  const reveal = (targets: El[], o: { y?: number; scale?: number; stagger?: number } = {}) => {
    const t = targets.filter((x) => !primary(x));
    enter(t, { y: o.y ?? RISE, scale: o.scale ?? 1 }, { stagger: o.stagger, trigger: t[0] });
  };

  // hero: its parts enter in sequence on load (the main action shows at once, never waiting)
  for (const hero of all('[data-motion="hero"]')) {
    const parts = all(':scope > *, :scope > * > *', hero).filter((x) => /^(H1|H2|P|UL|OL|DIV|FIGURE|IMG|A|SPAN)$/.test(x.tagName) && !primary(x) && x.getBoundingClientRect().height > 0);
    const words = parts.filter((x) => !x.matches('figure, img, picture') && !x.querySelector('img'));
    const media = parts.filter((x) => x.matches('figure, img, picture') || !!x.querySelector('img'));
    // one entrance per element: a part inside another part that already enters is left to its parent
    const own = (list: El[]) => list.filter((x) => !list.some((y) => y !== x && y.contains(x)));
    enter(own(words).slice(0, 6), { y: RISE }, { stagger: 0.09 });
    enter(own(media).slice(0, 3), { scale: 1.04 }, { duration: 1.1, stagger: 0.12, delay: 0.1 });
  }
  // a section or block that rises into view
  for (const el of all('[data-motion="reveal"]')) reveal([el]);
  // a group whose items rise one after another (cards, services, reviews, photos)
  for (const g of all('[data-motion="stagger"]')) reveal(Array.from(g.children) as El[], { stagger: GAP });
  // a photo that settles in from slightly larger
  for (const el of all('[data-motion="scale-in"]')) reveal([el], { y: 0, scale: 1.06 });
  // a photo that drifts gently against the scroll (inside its own frame, so nothing moves out of place)
  for (const el of all('[data-motion="parallax"]')) {
    const img = el.matches('img') ? el : el.querySelector('img');
    if (!img) continue;
    gsap.set(img, { scale: 1.12 });
    gsap.fromTo(img, { yPercent: -5 }, { yPercent: 5, ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: 0.6 } });
  }
  // a number that counts up to its own value (the text ends exactly as written)
  for (const el of all('[data-motion="count"]')) {
    const text = el.textContent ?? '';
    const m = text.match(/\d[\d,]*(\.\d+)?/);
    if (!m) continue;
    const target = Number(m[0].replace(/,/g, '')), decimals = m[1] ? m[1].length - 1 : 0, commas = m[0].includes(',');
    const fmt = (v: number) => { const s = v.toFixed(decimals); return commas ? Number(s).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : s; };
    const box = { v: 0 };
    gsap.to(box, { v: target, duration: 1.4, ease: 'power1.out', scrollTrigger: { trigger: el, start: 'top 90%', once: true },
      onUpdate: () => { el.textContent = text.replace(m[0], fmt(box.v)); }, onComplete: () => { el.textContent = text; } });
  }

  // the hero slideshow: each business moves its own way (data-heroshow), one image every few seconds; it rests while
  // off screen or in a hidden tab, and its button pauses it (moving content a visitor can stop)
  for (const show of all('[data-heroshow]')) {
    const slides = all<HTMLImageElement>(':scope > img.v2-slide', show);
    if (slides.length < 2) continue;
    const kind = show.dataset.heroshow ?? 'kenburns';
    const hold = Math.max(3, Number(show.dataset.seconds) || 5);
    const btn = show.querySelector<HTMLButtonElement>('.v2-heroshow__pause');
    gsap.set(slides, { position: 'absolute', inset: 0, zIndex: 1 });
    gsap.set(slides[0], { position: 'relative', autoAlpha: 1, zIndex: 2 });
    gsap.set(slides.slice(1), { autoAlpha: 0 });
    let i = 0, timer: gsap.core.Tween | null = null, paused = false, inView = true, drift: gsap.core.Tween | null = null;
    // Ken Burns: the image on screen drifts slowly in, all the time it is shown
    const kenburns = (el: El) => { drift?.kill(); drift = gsap.fromTo(el, { scale: 1.08 }, { scale: 1, duration: hold + 1.4, ease: 'none' }); };
    if (kind === 'kenburns') kenburns(slides[0]);
    const go = () => {
      const cur = slides[i], nxt = slides[(i + 1) % slides.length];
      i = (i + 1) % slides.length;
      gsap.set(nxt, { zIndex: 3 });
      const done = () => { gsap.set(cur, { autoAlpha: 0, zIndex: 1, clearProps: 'transform,clipPath,xPercent,yPercent' }); gsap.set(nxt, { zIndex: 2 }); schedule(); };
      if (kind === 'slide') {
        gsap.set(nxt, { autoAlpha: 1, xPercent: 100 });
        gsap.to(cur, { xPercent: -30, duration: 1.1, ease: 'power3.inOut' });
        gsap.to(nxt, { xPercent: 0, duration: 1.1, ease: 'power3.inOut', onComplete: done });
      } else if (kind === 'wipe') {
        gsap.set(nxt, { autoAlpha: 1, clipPath: 'inset(0% 0% 0% 100%)' });
        gsap.to(nxt, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.2, ease: 'power2.inOut', onComplete: done });
      } else if (kind === 'rise') {
        gsap.set(nxt, { autoAlpha: 0, yPercent: 8, scale: 1.04 });
        gsap.to(nxt, { autoAlpha: 1, yPercent: 0, scale: 1, duration: 1.2, ease: 'power3.out', onComplete: done });
      } else if (kind === 'zoom') {
        gsap.set(nxt, { autoAlpha: 0, scale: 1.25 });
        gsap.to(nxt, { autoAlpha: 1, scale: 1, duration: 1.4, ease: 'power2.out', onComplete: done });
      } else {
        gsap.set(nxt, { autoAlpha: 0 });
        kenburns(nxt);
        gsap.to(nxt, { autoAlpha: 1, duration: 1.3, ease: 'power1.inOut', onComplete: done });
      }
    };
    const schedule = () => { timer?.kill(); timer = paused || !inView || document.hidden ? null : gsap.delayedCall(hold, go); };
    ScrollTrigger.create({ trigger: show, start: 'top bottom', end: 'bottom top', onToggle: (st) => { inView = st.isActive; if (inView && !timer) schedule(); else if (!inView) { timer?.kill(); timer = null; } } });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { timer?.kill(); timer = null; } else schedule(); });
    btn?.addEventListener('click', () => {
      paused = !paused;
      btn.setAttribute('aria-pressed', String(paused));
      btn.setAttribute('aria-label', paused ? 'Play the slideshow' : 'Pause the slideshow');
      if (paused) { timer?.kill(); timer = null; drift?.pause(); } else { drift?.resume(); schedule(); }
    });
    schedule();
  }

  // dish and service cards (src/v2/cards.ts): the cards rise one after another; a 3D icon pops in and then floats gently,
  // each on its own rhythm; a line icon draws itself stroke by stroke
  for (const grid of all('[data-motion-cards]')) {
    const cards = all(':scope > .v2-card', grid);
    if (!cards.length) continue;
    enter(cards, { y: RISE, scale: 0.96 }, { stagger: 0.07, trigger: grid });
    const icons = cards.map((c) => c.querySelector<El>('.v2-card__icon')).filter((x): x is El => !!x);
    const threeD = icons.filter((x) => x.querySelector('img'));
    const lines = icons.filter((x) => x.querySelector('svg'));
    const strokes = lines.flatMap((x) => Array.from(x.querySelectorAll<SVGGeometryElement>('path, circle, line, polyline, polygon, rect, ellipse')));
    for (const s of strokes) { try { const len = s.getTotalLength(); s.style.strokeDasharray = String(len); s.style.strokeDashoffset = String(len); } catch { /* not measurable: drawn as it is */ } }
    if (threeD.length) gsap.set(threeD, { scale: 0.55, rotate: -10, transformOrigin: '50% 70%' });
    ScrollTrigger.create({ trigger: grid, start: 'top 85%', once: true, onEnter: () => {
      if (threeD.length) gsap.to(threeD, { scale: 1, rotate: 0, duration: 0.75, ease: 'back.out(2.4)', stagger: 0.07, delay: 0.15,
        onComplete: () => threeD.forEach((x, k) => gsap.to(x, { y: -6, duration: 1.7 + (k % 3) * 0.35, ease: 'sine.inOut', yoyo: true, repeat: -1, delay: k * 0.18 })) });
      if (strokes.length) gsap.to(strokes, { strokeDashoffset: 0, duration: 1.1, ease: 'power2.out', stagger: 0.04, delay: 0.2, onComplete: () => strokes.forEach((s) => { s.style.strokeDasharray = ''; s.style.strokeDashoffset = ''; }) });
    } });
  }

  // gestures (Motion): buttons and marked cards lift and spring back; a press gives a little
  const lift = all('a[data-action], [data-primary], [data-motion-hover]');
  for (const el of lift) {
    hover(el, () => { animate(el, { transform: 'translateY(-2px)' }, { duration: 0.25, ease: SPRING }); return () => animate(el, { transform: 'translateY(0)' }, { duration: 0.3, ease: SPRING }); });
    press(el, () => { animate(el, { transform: 'scale(0.97)' }, { duration: 0.12 }); return () => animate(el, { transform: 'scale(1)' }, { duration: 0.3, ease: SPRING }); });
  }
  // photos in marked cards zoom a touch on hover, inside their frame
  for (const card of all('[data-motion-hover]')) {
    const img = card.querySelector('img');
    if (img) hover(card, () => { animate(img, { transform: 'scale(1.04)' }, { duration: 0.5 }); return () => animate(img, { transform: 'scale(1)' }, { duration: 0.5 }); });
  }

  // fonts and photos change heights: positions are measured again once they settle
  addEventListener('load', () => ScrollTrigger.refresh());
  document.fonts?.ready.then(() => ScrollTrigger.refresh()).catch(() => undefined);
}

/** opening hours (src/v2/hours.ts): the visitor's today marked, and "open now" or "closed now" (information, not motion:
 *  it runs for everyone); judged by the visitor's clock, so a visitor far from the business sees their own day */
function hoursNow() {
  const SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const fmt = (m: number) => { const h = Math.floor(m / 60) % 24, mm = m % 60; return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${h >= 12 ? 'PM' : 'AM'}`; };
  for (const box of Array.from(document.querySelectorAll<HTMLElement>('[data-hours]'))) {
    const d = new Date(), today = (d.getDay() + 6) % 7, mins = d.getHours() * 60 + d.getMinutes();
    const day = (i: number) => box.querySelector<HTMLElement>(`.v2-hours__week li[data-day="${(i + 7) % 7}"]`);
    day(today)?.classList.add('is-today');
    for (const row of Array.from(box.querySelectorAll<HTMLElement>('.v2-hours__row'))) if ((row.dataset.days ?? '').split(',').includes(String(today))) row.classList.add('is-today');
    const span = (el: HTMLElement | null) => (el && el.dataset.open !== undefined && el.dataset.close !== undefined ? { o: Number(el.dataset.open), c: Number(el.dataset.close) } : null);
    const t = day(today), ts = span(t), ys = span(day(today - 1));
    let text = '';
    if (t?.hasAttribute('data-allday')) text = 'Open now'; // the hours already say around the clock
    else if (ys && ys.c <= ys.o && mins < ys.c) text = `Open now · until ${fmt(ys.c)}`;
    else if (ts && (ts.c > ts.o ? mins >= ts.o && mins < ts.c : mins >= ts.o)) text = `Open now · until ${fmt(ts.c)}`;
    else if (ts && mins < ts.o) text = `Closed now · opens ${fmt(ts.o)}`;
    else for (let k = 1; k <= 7 && !text; k++) { const n = span(day(today + k)); if (n) text = `Closed now · opens ${SHORT[(today + k) % 7]} ${fmt(n.o)}`; }
    const p = box.querySelector<HTMLElement>('.v2-hours__now');
    if (!p || !text || !t) continue;
    p.textContent = text;
    p.classList.toggle('is-closed', text.startsWith('Closed'));
    p.hidden = false;
  }
}
try { hoursNow(); } catch (e) { console.warn('[roger hours] off:', e); }

try { run(); } catch (e) {
  // never leave anything hidden: show everything as written
  document.documentElement.classList.remove('rm-on');
  try { gsap.set('[data-motion], [data-motion] *', { clearProps: 'all' }); } catch { /* nothing more to undo */ }
  console.warn('[roger motion] off:', e);
}
