/**
 * The rendered check of a hero composition (kit 7), at 1440x900 and 390x844: readable text over the background the
 * page actually renders (pixels behind each text line), a visible main action on the first screen (clear of the bottom
 * bar), a sensible image-to-text balance for the plan's visual source, working navigation (links or the menu, which on a
 * phone must open), no overlap between the words, the actions, the header and the photos, no sideways scroll, no motion
 * under reduced motion, and the missing-asset behaviour (images and art blocked: the designed fallback, no broken image,
 * text still readable). No AI.
 */
import sharp from 'sharp';
import { launchBrowser, screenshotsAvailable } from '../render/og.js';
import { lineContrast } from './generated-check.js';
import type { HeroCompositionPlan } from './hero-composition.js';

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
type Page = Awaited<ReturnType<Awaited<ReturnType<Browser['newContext']>>['newPage']>>;
export const HERO_CHECK_MODES = ['normal', 'reduced-motion', 'asset-missing'] as const;
export type HeroCheckMode = typeof HERO_CHECK_MODES[number];
export interface HeroRenderRun {
  width: number; height: number; mode: HeroCheckMode; problems: string[];
  metrics: {
    weakest_text: { text: string; ratio: number; need: number } | null; text_lines: number;
    cta: { visible: boolean; top: number; bottom: number; height: number; clear_of_bar: boolean } | null;
    photo_share_of_first_screen: number; header: { nav: string | null; position: string } | null;
    nav: { links_visible: number; header_links: number; menu: boolean; menu_opens: boolean | null; bottom_bar_main: boolean | null };
    overlaps: string[]; headline_centre_offset: number | null; orphan_captions: number;
    /** the main action's fill against the solid ground around it (null: the ground is an image or gradient) */
    cta_against_ground: number | null; horizontal_scroll: boolean; animations_running: number; faded_text: number; broken_images: number;
  };
}
export interface HeroRenderReport { ran: boolean; at: string; problems: string[]; runs: HeroRenderRun[] }

const MEASURE = `(() => {
  const vw = innerWidth, vh = innerHeight, hero = document.querySelector('#hero');
  const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return r.width && r.height ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; };
  const bar = [...document.querySelectorAll('.rg-dock__bar, .rg-dock__rail')].find((e) => e.getBoundingClientRect().height > 0);
  const db = bar && bar.getBoundingClientRect();
  const barTop = db && db.top > vh * 0.5 && db.top < vh ? db.top : vh;
  const header = document.querySelector('header[data-rk-nav]') || document.querySelector('header');
  const main = hero && (hero.querySelector('a[data-rk-main]') || hero.querySelector('.rk-hero__actions a[data-action]'));
  const mb = box(main);
  const onTop = (e) => { const b = box(e); if (!b || b.b < 0 || b.t > vh) return false; const t = document.elementFromPoint(Math.min(vw - 1, b.l + b.w / 2), Math.min(vh - 1, Math.max(0, b.t + b.h / 2))); return !!t && (t === e || e.contains(t)); };
  // photos in the hero, visible on the first screen (loaded), as a share of the first screen
  let photoArea = 0;
  for (const im of hero ? hero.querySelectorAll('img') : []) { if (!im.complete || !im.naturalWidth) continue; const b = box(im); if (!b) continue; const w = Math.max(0, Math.min(b.r, vw) - Math.max(b.l, 0)), h = Math.max(0, Math.min(b.b, vh) - Math.max(b.t, 0)); photoArea += w * h; }
  const links = header ? [...header.querySelectorAll('a[href]:not([data-action])')].filter((a) => !a.querySelector('[data-fact="name"], [data-logo]') && !a.closest('.rk-menu')) : [];
  const visibleLinks = links.filter((a) => { const b = box(a); return b && getComputedStyle(a).visibility !== 'hidden'; });
  const menu = header && header.querySelector('.rk-menu > summary');
  const words = hero ? [...hero.querySelectorAll('h1, .rk-lead, .rk-hero__actions')].map(box).filter(Boolean) : [];
  const imgs = hero ? [...hero.querySelectorAll('img')].map(box).filter(Boolean) : [];
  const hb = box(header), h1 = box(hero && hero.querySelector('h1')), acts = box(hero && hero.querySelector('.rk-hero__actions'));
  const cross = (a, b) => a && b && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 2 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 2;
  const comp = hero && hero.getAttribute('data-rk-comp');
  const overlaps = [];
  if (cross(h1, acts)) overlaps.push('the headline and the actions');
  if (hb && h1 && cross(hb, h1) && hb.t < 5) overlaps.push('the header and the headline');
  if (comp === 'editorial-collage' || comp === 'split') for (const w of words) for (const i of imgs) if (cross(w, i)) { overlaps.push('the words and a photo'); break; }
  const dockMain = document.querySelector('.rg-main');
  // the headline's text (not its box) against the screen's middle: a centred composition must look centred
  const h1el = hero && hero.querySelector('h1');
  let centre = null;
  if (h1el) { const rg = document.createRange(); rg.selectNodeContents(h1el); const t = rg.getBoundingClientRect(); if (t.width) centre = Math.round(Math.abs((t.left + t.right) / 2 - vw / 2)); }
  // a caption left beside a photo that is not shown (it would name something the visitor cannot see)
  const orphanCaptions = hero ? [...hero.querySelectorAll('figure figcaption')].filter((c) => { const f = c.closest('figure'); const im = f && f.querySelector('img'); return box(c) && getComputedStyle(c).visibility !== 'hidden' && !(im && im.complete && im.naturalWidth); }).length : 0;
  // the main action's button against what is around it (a white button on a white ground reads as no button)
  const lum = (c) => { const m = (c.match(/[\\d.]+/g) || []).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return m.length >= 3 && (m[3] === undefined || m[3] > 0.5) ? 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]) : null; };
  let around = null;
  for (let e = main && main.parentElement; e; e = e.parentElement) { const l = lum(getComputedStyle(e).backgroundColor); if (l !== null) { around = l; break; } }
  const btn = main ? lum(getComputedStyle(main).backgroundColor) : null;
  return {
    headline_centre_offset: centre, orphan_captions: orphanCaptions,
    cta_against_ground: btn !== null && around !== null ? Math.round((Math.max(btn, around) + 0.05) / (Math.min(btn, around) + 0.05) * 100) / 100 : null,
    cta: mb ? { visible: onTop(main), top: Math.round(mb.t), bottom: Math.round(mb.b), height: Math.round(mb.h), clear_of_bar: mb.b <= barTop } : null,
    photo_share_of_first_screen: Math.round(photoArea / (vw * vh) * 100) / 100,
    header: header ? { nav: header.getAttribute('data-rk-nav'), position: getComputedStyle(header).position } : null,
    nav: { links_visible: visibleLinks.length, header_links: links.length, menu: !!menu && !!box(menu), bottom_bar_main: dockMain ? !!box(dockMain) : null },
    overlaps: [...new Set(overlaps)],
    horizontal_scroll: document.documentElement.scrollWidth > vw + 1,
    animations_running: document.getAnimations().filter((a) => a.playState === 'running').length,
    faded_text: hero ? [...hero.querySelectorAll('*')].filter((e) => { const b = box(e); return b && b.t < vh && +getComputedStyle(e).opacity < 0.99 && [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()); }).length : 0,
    broken_images: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.getAttribute('src') && i.getBoundingClientRect().width > 0 && getComputedStyle(i).visibility !== 'hidden').length,
  };
})()`;

/** every text line in the hero on the first screen, against the pixels behind it (the text hidden) */
async function heroText(page: Page): Promise<{ text: string; ratio: number; need: number }[]> {
  const lines = await page.evaluate(() => {
    const hero = document.querySelector('#hero'); if (!hero) return [];
    return [...hero.querySelectorAll('*')].flatMap((e: Element) => {
      const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || +cs.opacity < 0.1) return [];
      const base = { text: (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40), color: cs.color, px: parseFloat(cs.fontSize), bold: +cs.fontWeight >= 700 };
      return [...e.childNodes].filter((c) => c.nodeType === 3 && (c.textContent ?? '').trim()).flatMap((c) => { const r = document.createRange(); r.selectNodeContents(c); return [...r.getClientRects()].map((b) => ({ ...base, x: b.left, y: b.top, w: b.width, h: b.height })); });
    }).filter((l: { x: number; y: number; w: number; h: number }) => l.w > 3 && l.h > 3 && l.y >= 0 && l.y + l.h <= innerHeight && l.x >= 0 && l.x + l.w <= innerWidth);
  });
  if (!lines.length) return [];
  const hide = await page.addStyleTag({ content: '#hero *{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}' });
  const shot = await page.screenshot();
  await hide.evaluate((e) => (e as Element).remove());
  const { data, info } = await sharp(shot).raw().toBuffer({ resolveWithObject: true });
  const rgb = (c: string): [number, number, number] => { const m = (c.match(/[\d.]+/g) ?? []).map(Number); return /^color\(srgb/i.test(c) ? [m[0] * 255, m[1] * 255, m[2] * 255] : [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0]; };
  return lines.map((l) => {
    const px: number[] = [];
    for (let y = Math.round(l.y); y < Math.min(info.height, Math.round(l.y + l.h)); y++) for (let x = Math.round(l.x); x < Math.min(info.width, Math.round(l.x + l.w)); x++) { const k = (y * info.width + x) * info.channels; px.push(data[k], data[k + 1], data[k + 2]); }
    return { text: l.text, ratio: lineContrast(Buffer.from(px), 3, rgb(l.color)), need: l.px >= 24 || (l.px >= 18.66 && l.bold) ? 3 : 4.5 };
  });
}

export async function assessHeroComposition(html: string, plan: HeroCompositionPlan, opts: { browser?: Browser; modes?: readonly HeroCheckMode[]; screenshot?: (name: string, png: Buffer) => unknown } = {}): Promise<HeroRenderReport> {
  const at = new Date().toISOString();
  if (!opts.browser && !screenshotsAvailable()) return { ran: false, at, problems: [], runs: [] };
  const browser = opts.browser ?? await launchBrowser();
  const runs: HeroRenderRun[] = [];
  try {
    for (const [width, height] of [[1440, 900], [390, 844]] as const) for (const mode of opts.modes ?? HERO_CHECK_MODES) {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: mode === 'reduced-motion' ? 'reduce' : 'no-preference' });
      try {
        await ctx.addInitScript('window.__name = (f) => f');
        const page = await ctx.newPage();
        if (mode === 'asset-missing') await page.route('**/*', (r) => (r.request().resourceType() === 'image' ? r.abort() : r.continue()));
        await page.setContent(html, { waitUntil: 'load', timeout: 60000 }).catch(() => undefined);
        if (mode === 'asset-missing') await page.addStyleTag({ content: '[data-rk-generated]{--rk-generated:none!important}' });
        await page.evaluate('document.fonts && document.fonts.ready').catch(() => undefined);
        await page.waitForTimeout(mode === 'reduced-motion' ? 500 : 1600);
        if (opts.screenshot) await opts.screenshot(`${width}-${mode}`, await page.screenshot());
        const m = await page.evaluate(MEASURE) as Omit<HeroRenderRun['metrics'], 'weakest_text' | 'text_lines' | 'nav'> & { nav: Omit<HeroRenderRun['metrics']['nav'], 'menu_opens'> };
        const text = await heroText(page);
        // the phone menu: it opens, its links are on top, and Escape closes it
        let menuOpens: boolean | null = null;
        if (m.nav.menu && (width < 960 || !m.nav.links_visible)) {
          await page.click('header .rk-menu > summary').catch(() => undefined);
          await page.waitForTimeout(150);
          menuOpens = await page.evaluate(() => { const links = [...document.querySelectorAll('header .rk-menu__panel a')]; return links.length > 0 && links.every((a) => { const b = a.getBoundingClientRect(); if (!b.width || !b.height) return false; const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!t && (t === a || a.contains(t)); }); });
          await page.keyboard.press('Escape').catch(() => undefined);
        }
        const p: string[] = [];
        const tag = `At ${width}px (${mode})`;
        const weak = [...text].sort((a, b) => a.ratio / a.need - b.ratio / b.need)[0] ?? null;
        for (const t of text.filter((x) => x.ratio < x.need)) p.push(`${tag} "${t.text}" reads ${t.ratio}:1 on what is behind it (needs ${t.need}).`);
        if (!m.cta) p.push(`${tag} the hero has no main action.`);
        else {
          if (!m.cta.visible) p.push(`${tag} the main action is covered or off the first screen.`);
          if (m.cta.bottom > height || !m.cta.clear_of_bar) p.push(`${tag} the main action is not on the first screen clear of the bottom bar (bottom at ${m.cta.bottom}px).`);
          if (m.cta.height < 44) p.push(`${tag} the main action is ${m.cta.height}px tall (44px or more).`);
        }
        if (mode !== 'asset-missing' && plan.image.source === 'business-photo') {
          const min = plan.composition === 'full-image' ? (width >= 960 ? 0.6 : 0.2) : width >= 960 ? 0.12 : 0.06;
          if (m.photo_share_of_first_screen < min) p.push(`${tag} the hero's photo shows on only ${Math.round(m.photo_share_of_first_screen * 100)}% of the first screen (the plan expects at least ${Math.round(min * 100)}%).`);
        }
        if (plan.image.source !== 'business-photo' && m.photo_share_of_first_screen > 0) p.push(`${tag} a hero planned without a photo shows one.`);
        if (width >= 960 && m.nav.header_links && !m.nav.links_visible && !m.nav.menu) p.push(`${tag} the header's page links cannot be reached (none shown, no menu).`);
        if (width < 960 && m.nav.header_links && !m.nav.menu && m.nav.links_visible < m.nav.header_links) p.push(`${tag} not every page link is reachable on a phone (no menu).`);
        if (menuOpens === false) p.push(`${tag} the menu does not open with its links on top.`);
        if (m.orphan_captions) p.push(`${tag} ${m.orphan_captions} caption(s) name a photo that is not shown.`);
        // (on a page-ground composition only: over a photo or art the ground behind the button is not a colour)
        if (['split', 'editorial-collage', 'type-led'].includes(plan.composition) && m.cta_against_ground !== null && m.cta_against_ground < 1.4) p.push(`${tag} the main action barely stands out from the ground around it (${m.cta_against_ground}:1).`);
        if (width < 960 && m.nav.bottom_bar_main === false) p.push(`${tag} the bottom bar's main action is not shown.`);
        for (const o of m.overlaps) p.push(`${tag} ${o} overlap.`);
        if ((plan.composition === 'centered-graphics' || plan.composition === 'editorial-collage') && m.headline_centre_offset != null && m.headline_centre_offset > Math.max(12, width * 0.03)) p.push(`${tag} the centred headline sits ${m.headline_centre_offset}px off the middle of the screen.`);
        if (m.horizontal_scroll) p.push(`${tag} the page scrolls sideways.`);
        if (mode === 'reduced-motion' && (m.animations_running || m.faded_text)) p.push(`${tag} with reduced motion, ${m.animations_running} animation(s) run and ${m.faded_text} text element(s) are faded.`);
        if (m.broken_images) p.push(`${tag} ${m.broken_images} broken image(s) show.`);
        runs.push({ width, height, mode, problems: p, metrics: { ...m, weakest_text: weak, text_lines: text.length, nav: { ...m.nav, menu_opens: menuOpens } } });
      } finally { await ctx.close().catch(() => undefined); }
    }
  } finally { if (!opts.browser) await browser.close().catch(() => undefined); }
  return { ran: runs.length > 0, at, problems: runs.flatMap((r) => r.problems), runs };
}
