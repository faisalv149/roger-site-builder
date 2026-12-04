/**
 * The hero as a visitor sees it, at 1440 x 900 and 390 x 844 (motion settled): the headline, the line under it, the
 * hero photo and the main action must form a sensible first screen. Each problem is concrete enough for one repair.
 *   - the main action is on the first screen (above the phone dock);
 *   - the headline is not a giant block (at most five lines and half the screen at 1440; 45% of the screen at 390);
 *   - the headline is clearly larger than the line under it;
 *   - a photo-led hero shows its photo large (not thumbnail-sized); a type hero's photo, if any, is not a postage stamp;
 *   - a photo-led hero's photo is actually seen on the first screen: sampled point by point, a point counts only when the
 *     photo is what is on top there (not the floating dock, a sticky header or anything else), so a rectangle that merely
 *     overlaps the screen is not "visible";
 *   - the header's branding (the logo, or the business name) is visible and readable against what is behind it.
 */
import { launchBrowser, screenshotsAvailable } from '../render/og.js';

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
export interface PhotoSeen { w: number; h: number; visiblePct: number; /** a full-bleed hero: points where only words or see-through boxes lie over the photo (it shows through them) */ throughPct?: number; coveredPct: number; belowPct: number; coveredBy: Record<string, number> }
export interface BrandSeen { kind: 'logo' | 'text' | 'none'; text: string; visible: boolean; ratio: number | null; need: number; over: 'colour' | 'image' | 'unknown' }
export interface HeroWidth { width: number; layout: string; lines: number; h1Height: number; h1Px: number; subPx: number; actionBottom: number | null; limit: number; photo: { w: number; h: number; pct: number } | null; seen?: PhotoSeen | null; brand?: BrandSeen | null }
export interface HeroAssessment { ran: boolean; problems: string[]; widths: HeroWidth[] }

export const MEASURE = `(() => {
  const hero = document.querySelector('#hero'); if (!hero) return null;
  const h1 = hero.querySelector('[data-copy="headline"]') || hero.querySelector('h1');
  const sub = hero.querySelector('[data-copy="subline"]');
  const dock = document.querySelector('.rg-dock'); const db = dock ? dock.getBoundingClientRect() : null;
  // the dock covers the bottom of a phone screen; on a desktop it is a rail at the side
  const limit = db && db.width > innerWidth * 0.5 ? db.top : innerHeight;
  const acts = [...hero.querySelectorAll('a[data-action]')].filter((a) => a.getBoundingClientRect().height > 0);
  const hb = h1 ? h1.getBoundingClientRect() : null, cs = h1 ? getComputedStyle(h1) : null;
  const lh = cs ? (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.15) : 1;
  const imgs = [...hero.querySelectorAll('img[data-photo], img[data-gphoto]')].map((i) => i.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0);
  // the photo as seen: the part of it on the first screen
  const vis = (b) => Math.max(0, Math.min(b.right, innerWidth) - Math.max(b.left, 0)) * Math.max(0, Math.min(b.bottom, innerHeight) - Math.max(b.top, 0));
  const big = imgs.sort((a, b) => b.width * b.height - a.width * a.height)[0];
  return {
    layout: hero.getAttribute('data-rk-hero') || '',
    lines: hb ? Math.round(hb.height / lh) : 0, h1Height: hb ? Math.round(hb.height) : 0, h1Px: cs ? parseFloat(cs.fontSize) : 0,
    subPx: sub ? parseFloat(getComputedStyle(sub).fontSize) : 0,
    actionBottom: acts.length ? Math.round(Math.min(...acts.map((a) => a.getBoundingClientRect().bottom))) : null,
    limit: Math.round(limit),
    // a collage is seen as a set: its photos together
    photo: big ? { w: Math.round(big.width), h: Math.round(big.height), pct: Math.round((hero.getAttribute('data-rk-hero') === 'collage' ? imgs.reduce((s, b) => s + vis(b), 0) : vis(big)) / (innerWidth * innerHeight) * 100) } : null,
  };
})()`;

/**
 * What is actually on screen: the hero photo, point by point (a 16 x 10 grid over the whole photo; a point counts as seen
 * only when the photo or its own frame is the topmost thing there), and the header's branding (visible, and its contrast
 * against the colour actually behind it, found by looking through the elements at its centre).
 */
export const SEEN = "(() => {\n  const vw = innerWidth, vh = innerHeight, hero = document.querySelector('#hero');\n  const name = (e) => !e ? 'nothing' : e.closest('.rg-dock') ? 'the floating dock' : e.closest('.rg-ribbon') ? 'the preview ribbon' : e.closest('header,[data-rk-nav]') ? 'the header' : e.closest('.rg-sheet') ? 'the quote sheet' : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\\s+/)[0] : '');\n  let seen = null;\n  const imgs = hero ? [...hero.querySelectorAll('img[data-photo], img[data-gphoto]')].map((i) => [i, i.getBoundingClientRect()]).filter(([, b]) => b.width > 0 && b.height > 0) : [];\n  const top = imgs.sort((a, b) => b[1].width * b[1].height - a[1].width * a[1].height)[0];\n  if (top) {\n    const [img, b] = top, frame = img.closest('.rk-frame') || img.parentElement;\n    const N = 16, M = 10, by = {}; let ok = 0, covered = 0, below = 0, through = 0;\n    const full = hero.getAttribute('data-rk-hero') === 'full';\n    // what paints over the photo at a point: an element (up to the hero, or the page for a header over it) with an opaque fill or an image\n    const paints = (e) => { for (let x = e; x && x !== hero && x !== document.body && x !== document.documentElement; x = x.parentElement) { const st = getComputedStyle(x); const m = (st.backgroundColor.match(/[\\d.]+/g) || []).map(Number); const a = m.length > 3 ? m[3] : (m.length ? 1 : 0); if (a >= 0.5 || /url\\(/.test(st.backgroundImage) || x.tagName === 'IMG' || x.tagName === 'VIDEO') return true; } return false; };\n    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {\n      const x = b.left + (i + 0.5) * b.width / N, y = b.top + (j + 0.5) * b.height / M;\n      if (x < 0 || y < 0 || x >= vw || y >= vh) { below++; continue; }\n      const t = document.elementFromPoint(x, y);\n      if (t && (t === img || frame.contains(t))) ok++; else if (full && t && !paints(t)) { ok++; through++; } else { covered++; const k = name(t); by[k] = (by[k] || 0) + 1; }\n    }\n    const T = N * M, pct = (n) => Math.round(n / T * 100);\n    seen = { w: Math.round(b.width), h: Math.round(b.height), visiblePct: pct(ok), throughPct: pct(through), coveredPct: pct(covered), belowPct: pct(below), coveredBy: Object.fromEntries(Object.entries(by).map(([k, n]) => [k, pct(n)])) };\n  }\n  let brand = null;\n  const header = document.querySelector('header[data-rk-nav]') || document.querySelector('body header');\n  if (header) {\n    const logo = header.querySelector('img[data-logo]');\n    const text = header.querySelector('[data-fact=\"name\"]') || [...header.querySelectorAll('a, span, strong, b, p, div')].find((e) => !e.children.length && e.textContent.trim().length > 1 && !e.closest('nav'));\n    const el = logo || text;\n    if (!el) brand = { kind: 'none', text: '', visible: false, ratio: null, need: 4.5, over: 'unknown' };\n    else {\n      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);\n      let op = 1; for (let e = el; e; e = e.parentElement) op *= +getComputedStyle(e).opacity;\n      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;\n      const atTop = r.width > 0 && r.height > 0 && cy >= 0 && cy < vh ? document.elementFromPoint(cx, cy) : null;\n      const visible = r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && op > 0.5 && !!atTop && (atTop === el || el.contains(atTop) || atTop.contains(el));\n      const rgb = (c) => { const m = (c.match(/[\\d.]+/g) || []).map(Number); if (!m.length) return [0, 0, 0, 0]; if (/^color\\(srgb/i.test(c)) return [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1]; return m; };\n      const lum = (c) => { const [R, G, B] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * R + 0.7152 * G + 0.0722 * B; };\n      const ratioOf = (bg) => { const a = lum(rgb(cs.color)), c = lum(bg); return Math.round((Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05) * 100) / 100; };\n      let ratio = null, over = 'unknown';\n      if (!logo) {\n        // what is behind the words: the first element under them with a solid colour, or a photo\n        for (const e of document.elementsFromPoint(cx, cy).filter((e) => e !== el && !el.contains(e))) {\n          const st = getComputedStyle(e);\n          if (e.tagName === 'IMG' || (st.backgroundImage && st.backgroundImage !== 'none' && !/gradient/.test(st.backgroundImage))) { over = 'image'; break; }\n          const bg = rgb(st.backgroundColor); if ((bg[3] ?? 1) >= 0.5) { over = 'colour'; ratio = ratioOf(bg); break; }\n        }\n        if (over === 'unknown') { const bg = rgb(getComputedStyle(document.body).backgroundColor); if ((bg[3] ?? 1) >= 0.5) { over = 'colour'; ratio = ratioOf(bg); } }\n      }\n      const px = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700;\n      brand = { kind: logo ? 'logo' : 'text', text: logo ? (logo.getAttribute('alt') || 'logo') : el.textContent.trim().slice(0, 60), visible, ratio, need: px >= 24 || (px >= 18.66 && bold) ? 3 : 4.5, over };\n    }\n  }\n  return { seen, brand };\n})()";

/**
 * The hero photo actually seen: a photo-led hero shows at least 60% of its photo, uncovered, on the first screen, and no
 * overlay (the floating dock, a sticky header) sits over 20% or more of it.
 */
export function photoSeenProblems(m: HeroWidth): string[] {
  const s = m.seen;
  if (!s || !['full', 'split', 'collage', 'marquee'].includes(m.layout)) return [];
  const overlay = Object.entries(s.coveredBy).filter(([k, n]) => k.startsWith('the ') && n >= 20);
  if (s.visiblePct >= 60 && !overlay.length) return [];
  const why = [...Object.entries(s.coveredBy).map(([k, n]) => `${n}% covered by ${k}`), ...(s.belowPct ? [`${s.belowPct}% off the first screen`] : [])].join(', ');
  return [`At ${m.width}px only ${s.visiblePct}% of the hero photo (${s.w}x${s.h}px) is actually seen on the first screen (${why}): move it up or make room so most of it shows clear of the dock and header.`];
}

/** the header's branding: shown, visible and readable */
export function brandProblems(m: HeroWidth): string[] {
  const b = m.brand;
  if (b === undefined) return [];
  if (!b || b.kind === 'none') return [`At ${m.width}px the header shows no business name or logo.`];
  if (!b.visible) return [`At ${m.width}px the header's ${b.kind === 'logo' ? 'logo' : `name "${b.text}"`} is not visible (hidden, transparent or covered).`];
  if (b.ratio !== null && b.ratio < b.need) return [`At ${m.width}px the header's name "${b.text}" has ${b.ratio}:1 contrast against what is behind it (needs ${b.need}:1): give it a colour that reads on the header.`];
  return [];
}

export function heroProblems(m: HeroWidth): string[] {
  const p: string[] = [];
  const at = `At ${m.width}px`;
  const photoLed = ['full', 'split', 'collage', 'marquee'].includes(m.layout);
  if (m.actionBottom === null) p.push(`${at} the hero has no visible main action.`);
  else if (m.actionBottom > m.limit) p.push(`${at} the hero's main action ends ${m.actionBottom - m.limit}px below the first screen${m.width < 600 ? ' (above the phone dock)' : ''}: make the headline smaller or its column wider so the action is on the first screen.`);
  if (m.width >= 1000 && (m.lines > 5 || m.h1Height > 0.5 * m.limit)) p.push(`${at} the headline is a giant block (${m.lines} lines, ${m.h1Height}px tall at ${Math.round(m.h1Px)}px type): keep it to five short lines at most and under half the screen; widen its column or reduce its size.`);
  if (m.width < 600 && m.h1Height > 0.45 * m.limit) p.push(`${at} the headline fills ${Math.round(m.h1Height / m.limit * 100)}% of the screen (${m.lines} lines): reduce its size so the line under it and the action fit.`);
  if (m.subPx && m.h1Px && m.h1Px < m.subPx * 1.5) p.push(`${at} the headline (${Math.round(m.h1Px)}px) is barely larger than the line under it (${Math.round(m.subPx)}px): give the headline clear priority.`);
  if (m.width >= 1000 && photoLed && (!m.photo || m.photo.pct < (m.layout === 'full' ? 45 : 14))) p.push(`${at} the hero is photo-led (${m.layout}) but its photo ${m.photo ? `shows at ${m.photo.w}x${m.photo.h}px, ${m.photo.pct}% of the first screen` : 'is not on the first screen'}: show it large (or make the hero type-led).`);
  if (m.width >= 1000 && m.layout === 'type' && m.photo && m.photo.pct > 0 && m.photo.pct < 8) p.push(`${at} the type hero's photo is thumbnail-sized (${m.photo.w}x${m.photo.h}px): make it substantial or leave it out.`);
  p.push(...photoSeenProblems(m), ...brandProblems(m));
  return p;
}

/** render the page's hero at both widths (JavaScript on, motion reduced so every element is in its final place) */
export async function assessHero(html: string, opts: { browser?: Browser } = {}): Promise<HeroAssessment> {
  if (!opts.browser && !screenshotsAvailable()) return { ran: false, problems: [], widths: [] };
  const browser = opts.browser ?? await launchBrowser();
  const widths: HeroWidth[] = [];
  try {
    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
      try {
        await ctx.addInitScript('window.__name = (f) => f');
        const page = await ctx.newPage();
        await page.setContent(html, { waitUntil: 'load', timeout: 45000 }).catch(() => undefined);
        await page.evaluate('document.fonts && document.fonts.ready').catch(() => undefined);
        await page.waitForTimeout(400);
        const m = await page.evaluate(MEASURE) as Omit<HeroWidth, 'width'> | null;
        const seen = await page.evaluate(SEEN).catch(() => null) as { seen: PhotoSeen | null; brand: BrandSeen | null } | null;
        if (m) widths.push({ width, ...m, seen: seen?.seen ?? null, brand: seen?.brand ?? null });
      } finally { await ctx.close().catch(() => undefined); }
    }
  } finally { if (!opts.browser) await browser.close().catch(() => undefined); }
  return { ran: widths.length > 0, problems: widths.flatMap(heroProblems), widths };
}
