/**
 * Checks for a DESIGNED V2 page (Phase 2). The page may paraphrase and may use facts selectively; it may not state what
 * the brief and the owner's replies do not support.
 *
 * Blocking (the customer does not see it): an unsupported factual claim (a sentence marked data-claim whose numbers or
 * claim words its cited evidence does not contain; Roger's-own-words text with a number, a contact detail, or a claim
 * word no evidence contains; an inference about what a photo or category cannot show); an uncleared or unknown photo;
 * CSS that would load outside resources; and, rendered at 1440 and 390: a missing, broken, hidden or covered primary
 * action; serious sideways overflow; unreadable essential text (under 3:1 on the pixels behind it).
 * Notes (staff review, never a block): missing facts, unused facts, what the sanitizer removed, heading structure, small
 * text, essential text between 3:1 and 4.5:1, broken non-essential images.
 */
import { load } from 'cheerio';
import sharp from 'sharp';
import { proseProblems, type FrontendInput } from '../studio/frontend/page.js';
import { inferenceProblems } from '../studio/frontend/media-gate.js';
import { launchBrowser, screenshotsAvailable } from '../render/og.js';
import { lineContrast } from '../splash/generated-check.js';
import { factOf, sanitizeDesign } from './compile.js';
import { labelMismatch, pageActions } from './page.js';
import type { V2Brief, V2Check, V2Code } from './types.js';

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
/** words that assert something checkable about a business: a claim may use one only when its evidence does */
export const CLAIM_WORDS = /\b(best|award(?:-winning|ed|s)?|guarantee[ds]?|certified|licensed|insured|bonded|family[- ]owned|locally[- ]owned|owner[- ]operated|since|established|years?|decades?|experience[d]?|voted|top[- ]rated|rated|famous|renowned|legendary|#1|number one|organic|vegan|gluten[- ]free|dairy[- ]free|sugar[- ]free|keto|halal|kosher|hand-?made|home-?made|from scratch|scratch-made|daily|locally[- ]sourced|free|discounts?|cheapest|lowest|fastest|same[- ]day|24\/7|emergency|walk-?ins?|delivery|catering|reservations?)\b/gi;
const words = (s: string) => s.toLowerCase().replace(/[-\s]+/g, ' ');

/** every text the page's facts and evidence hold (a claim word or number is supported when one of these contains it) */
const evidenceText = (b: V2Brief) => [...b.evidence.map((e) => e.text), ...Object.values(b.facts).filter((f) => f.usable).map((f) => (Array.isArray(f.value) ? f.value.join(' ') : String(f.value))), String(b.identity.name.value ?? ''), String(b.identity.category.value ?? '')].join(' \n ');
function citedText(b: V2Brief, ids: string[]): { text: string; unknown: string[] } {
  const unknown: string[] = [], parts: string[] = [];
  for (const id of ids) {
    const e = b.evidence.find((x) => x.id === id);
    if (e) { parts.push(e.text); continue; }
    const f = factOf(b, id);
    if (f?.usable) parts.push(Array.isArray(f.value) ? f.value.join(' ') : String(f.value)); else unknown.push(id);
  }
  return { text: parts.join(' \n '), unknown };
}
const unsupported = (claim: string, source: string) => {
  const src = words(source);
  const nums = (claim.match(/\d[\d.,:]*/g) ?? []).filter((n) => !src.includes(n.replace(/[.,]$/, '')));
  const cw = [...new Set((claim.match(CLAIM_WORDS) ?? []).map((w) => words(w)))].filter((w) => !src.includes(w));
  return [...nums.map((n) => `the number "${n}"`), ...cw.map((w) => `"${w}"`)];
};

/** the static checks on the generated code (before Roger fills it) */
/** o.reused: the design was made earlier and is reused with the facts as they are now (no AI): a photo withheld since then
 *  (a staff photo review) is removed by Roger and noted, never a block, because the designer was never offered it uncleared */
export function designProblems(code: V2Code, b: V2Brief, o: { reused?: boolean } = {}): { blocking: string[]; notes: string[]; claims: V2Check['claims']; removed: string[] } {
  const s = sanitizeDesign(code);
  const $ = load(s.html, {}, false);
  const blocking: string[] = [], notes: string[] = [], claims: V2Check['claims'] = [];
  const all = evidenceText(b);
  // the primary action: the desired one, in the page, as a link Roger can fill
  const actions = pageActions(b);
  const primary = $(`a[data-action="${b.desiredAction.id}"]`);
  if (!actions.some((a) => a.id === b.desiredAction.id)) notes.push(`the desired action "${b.desiredAction.id}" has no verified destination`);
  else if (!primary.length) blocking.push(`The page has no <a data-action="${b.desiredAction.id}"> (the business's main action).`);
  else if (!$('a[data-primary]').length) notes.push('no action is marked data-primary; the first desired action is treated as the main one');
  $('a[data-action]').each((_, el) => {
    const id = $(el).attr('data-action')!, label = $(el).text().replace(/\s+/g, ' ').trim();
    if (!actions.some((a) => a.id === id)) notes.push(`action "${id}" has no verified destination: Roger removes its link`);
    // a label must say where its link goes
    const mm = labelMismatch(b, id, label);
    if (!mm) return;
    if ($(el).attr('data-primary') !== undefined && mm.better !== b.desiredAction.id) blocking.push(`The main action "${label}" links to ${id} but its label names ${mm.wants.join(' or ')}: label the main action for where it goes (${b.desiredAction.id}).`);
    else notes.push(mm.better ? `"${label}" linked to ${id}; Roger re-points it to ${mm.better}, where its label says it goes` : `"${label}" linked to ${id}, but there is no verified ${mm.wants.join(' or ')} link: Roger removes it`);
  });
  // photos: cleared ones only
  $('img[data-photo]').each((_, el) => { const id = $(el).attr('data-photo')!; const p = b.photos.find((x) => x.id === id); if (!p) blocking.push(`Photo "${id}" is not in the brief: use only the listed photos.`); else if ((!p.cleared || !p.shown) && o.reused) notes.push(`photo ${id} is no longer cleared (${(p.reasons.at(-1) ?? 'withheld').slice(0, 160)}): Roger removed it from the page`); else if (!p.cleared || !p.shown) blocking.push(`Photo "${id}" is not cleared for a customer preview.`); });
  if ($('img[data-logo]').length && !b.logoCandidate.usable) notes.push('a logo image was placed, but Roger holds no checked logo for this business: a drawn mark stands beside the name instead');
  // the logo is mandatory: which one the page shows (staff confirm a website logo with the owner)
  notes.push(b.logoCandidate.usable && b.logoCandidate.image ? `logo: the business's own (${b.logoCandidate.note})` : `logo: a drawn mark beside the name (${b.logoCandidate.note})`);
  // bindings to facts the brief does not know are removed by Roger (a missing fact is never a block)
  for (const attr of ['data-fact', 'data-fact-list', 'data-if']) $(`[${attr}]`).each((_, el) => { const id = $(el).attr(attr)!; const f = factOf(b, id); if (!f) notes.push(`${attr}="${id}" names no fact: removed`); });
  // claims: each marked sentence against the evidence it cites
  $('[data-claim]').each((_, el) => {
    const node = $(el).clone();
    node.find('[data-fact],[data-fact-list],[data-google]').remove();
    const text = node.text().replace(/\s+/g, ' ').trim();
    if (!text) return;
    const cites = ($(el).attr('data-claim') ?? '').split(/[\s,]+/).filter(Boolean);
    const { text: source, unknown } = citedText(b, cites);
    const gaps = unsupported(text, source);
    const why = !cites.length ? 'cites nothing' : unknown.length === cites.length ? `cites only unknown ids (${unknown.join(', ')})` : gaps.length ? `its evidence does not say ${gaps.join(', ')}` : '';
    claims.push({ text: text.slice(0, 200), cites, supported: !why, ...(why ? { why } : {}) });
    if (why) blocking.push(`Unsupported claim "${text.slice(0, 120)}": ${why}. Use only what the cited evidence says, or remove it.`);
    const inf = inferenceProblems(text, { business: { name: String(b.identity.name.value ?? ''), category: String(b.identity.category.value ?? ''), summary: source, website: null }, ownLines: [source], services: [], items: [], story: null, facts: {} } as unknown as FrontendInput);
    if (inf.length) blocking.push(...inf);
  });
  // Roger's-own-words text: no facts of its own (numbers, contacts, claim words no evidence holds), nothing inferred
  const own$ = load(s.html, {}, false);
  own$('[data-fact],[data-fact-list],[data-google],[data-claim],svg').remove();
  const ownText = own$.root().find('*').addBack().contents().toArray().filter((n) => n.type === 'text').map((n) => (n as unknown as { data: string }).data.trim()).filter(Boolean);
  const joined = ownText.join(' | ');
  const prose = proseProblems(joined);
  // a claim word the business's own evidence uses is a supported paraphrase, not a new claim
  const strictHits = [...new Set((joined.match(CLAIM_WORDS) ?? []).map((w) => words(w)))].filter((w) => !words(all).includes(w));
  if (strictHits.length) blocking.push(`The page's own words make claims no evidence supports: ${strictHits.map((w) => `"${w}"`).join(', ')}. Put a supported statement in a data-claim element citing its evidence, or remove it.`);
  for (const p of prose) if (/numbers\/contact details/.test(p)) {
    // numbers in Roger's own words are allowed only when the evidence holds the same number
    const nums = (joined.match(/\d[\d.,:]*/g) ?? []).filter((n) => !words(all).includes(n.replace(/[.,]$/, '')));
    const contact = /@|https?:/.test(joined);
    if (nums.length || contact) blocking.push(`The page's own words contain ${nums.length ? `numbers no evidence holds (${[...new Set(nums)].slice(0, 5).join(', ')})` : ''}${nums.length && contact ? ' and ' : ''}${contact ? 'a contact detail or address' : ''}: bind facts with data-fact, or cite evidence with data-claim.`);
  } else blocking.push(p);
  blocking.push(...inferenceProblems(joined, { business: { name: String(b.identity.name.value ?? ''), category: String(b.identity.category.value ?? ''), summary: all, website: null }, ownLines: [all], services: [], items: [], story: null, facts: {} } as unknown as FrontendInput));
  // structure and coverage: notes only
  if ($('h1').length !== 1) notes.push(`the page has ${$('h1').length} h1 elements (one is usual)`);
  if (!$('[data-fact="name"]').length) notes.push('the name is not bound with data-fact="name" (the wordmark)');
  const used = new Set($('[data-fact],[data-fact-list]').toArray().map((el) => ($(el).attr('data-fact') ?? $(el).attr('data-fact-list'))!));
  const unused = Object.entries(b.facts).filter(([k, f]) => f.usable && k !== 'orderUrl' && !used.has(k)).map(([k]) => k);
  if (unused.length) notes.push(`facts not shown (a design choice): ${unused.join(', ')}`);
  // a photo cleared on its saved label alone: no one has looked at the image (a person the label missed is not caught)
  for (const id of new Set($('img[data-photo]').toArray().map((el) => $(el).attr('data-photo')!))) { const p = b.photos.find((x) => x.id === id); if (p?.cleared && p.inspection === 'saved label only') notes.push(`photo ${id} ("${(p.label ?? '').slice(0, 60)}") is cleared on its saved label only: staff should look at the image before publication`); }
  // the composition the designer chose, and why (asked for, never prescribed): notes for staff
  if (code.composition) notes.push(`hero composition: ${code.composition.hero} (${code.composition.reason.slice(0, 200)})`); else if (code.headline !== undefined) notes.push('no hero composition reason was given');
  const headlineWords = code.headline ? code.headline.trim().split(/\s+/).length : 0;
  if (headlineWords > 10) notes.push(`the headline is ${headlineWords} words (a concise one was asked for)`);
  for (const m of b.missing) notes.push(`missing ${m.field}: ${m.why}${$(`[data-if="${m.field}"],[data-fact-list="${m.field}"],[data-fact="${m.field}"]`).length ? ' (the design has a place for it when it arrives)' : ''}`);
  return { blocking: [...new Set(blocking)], notes: [...new Set(notes)], claims, removed: s.removed };
}

const MEASURE = `(() => {
  const vw = innerWidth, vh = innerHeight, box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top + scrollY, w: r.width, h: r.height, top: r.top }; };
  const primary = document.querySelector('a[data-primary][href]') || document.querySelector('a[data-action="__DESIRED__"][href]');
  let p = null;
  if (primary) {
    const b = box(primary), cs = getComputedStyle(primary);
    const hit = b.top >= 0 && b.top < vh ? document.elementFromPoint(Math.min(vw - 1, b.l + b.w / 2), Math.min(vh - 1, b.top + b.h / 2)) : null;
    p = { href: primary.getAttribute('href'), height: Math.round(b.h), top: Math.round(b.top), firstScreen: b.top >= 0 && b.top + b.h <= vh, visible: b.w > 0 && b.h > 0 && cs.visibility !== 'hidden' && +cs.opacity > 0.2, onTop: !!hit && (hit === primary || primary.contains(hit)), label: primary.textContent.trim().slice(0, 40) };
  }
  const heads = [...document.querySelectorAll('h1,h2,h3,h4')].map((h) => +h.tagName[1]);
  let skips = 0; for (let i = 1; i < heads.length; i++) if (heads[i] - heads[i - 1] > 1) skips++;
  const small = [...document.querySelectorAll('body *')].filter((e) => [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12 && e.getBoundingClientRect().width > 0).length;
  return {
    overflowPx: Math.max(0, document.documentElement.scrollWidth - vw), primary: p, h1: document.querySelectorAll('h1').length, headingSkips: skips, smallText: small,
    brokenImages: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.getBoundingClientRect().width > 0).length,
    images: [...document.images].filter((i) => i.naturalWidth > 0 && i.getBoundingClientRect().width > 0).length,
    googlePhotos: document.querySelectorAll('img[data-gphoto]').length, credits: [...document.querySelectorAll('.gcredit')].filter((c) => c.textContent.trim()).length,
    // each Google photo credit must be readable where it sits: all four corners reachable (not clipped by a frame shape
    // such as an oval or arch, not under another element)
    hiddenCredits: (() => {
      const sy = scrollY, out = [];
      for (const c of document.querySelectorAll('.gcredit')) {
        if (!c.textContent.trim()) continue;
        const r0 = c.getBoundingClientRect();
        if (r0.width < 1 || r0.height < 1) { out.push(c.textContent.trim().slice(0, 50)); continue; }
        window.scrollTo(0, Math.max(0, r0.top + scrollY - innerHeight / 2));
        const r = c.getBoundingClientRect();
        const pts = [[r.left + 3, r.top + 3], [r.right - 3, r.top + 3], [r.left + 3, r.bottom - 3], [r.right - 3, r.bottom - 3]];
        if (!pts.every(([x, y]) => { if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false; const h = document.elementFromPoint(x, y); return !!h && (h === c || c.contains(h)); })) out.push(c.textContent.trim().slice(0, 50));
      }
      window.scrollTo(0, sy);
      return out;
    })(),
    reviews: document.querySelectorAll('.g-review').length, pageHeight: document.documentElement.scrollHeight,
    reviewBlocks: document.querySelectorAll('.g-reviews__list').length,
    // the logo (mandatory): shown at the top of the page, and readable on the header behind it (a transparent logo's main
    // colour against the first solid background behind it; a photo or gradient behind it cannot be judged, so it needs a plate)
    logo: (() => {
      const l = [...document.querySelectorAll('[data-logo]')].find((e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden'; });
      if (!l) return null;
      const r = l.getBoundingClientRect(), top = Math.round(r.top + scrollY);
      const tone = l.getAttribute('data-tone'), plate = l.hasAttribute('data-logo-plate');
      if (!tone || plate) return { top, ratio: null, needsPlate: false, plate };
      let bg = null, unknown = false;
      for (let e = l.parentElement; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') { unknown = true; break; }
        const m = (cs.backgroundColor.match(/[0-9.]+/g) || []).map(Number);
        if (m.length >= 3 && (m.length < 4 || m[3] > 0.5)) { bg = m.slice(0, 3); break; }
      }
      if (!bg && !unknown) bg = [255, 255, 255];
      if (unknown) return { top, ratio: null, needsPlate: true, plate };
      const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      const lum = (rgb) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
      const t = [1, 3, 5].map((i) => parseInt(tone.slice(i, i + 2), 16));
      const a = lum(t), b2 = lum(bg), ratio = Math.round(((Math.max(a, b2) + 0.05) / (Math.min(a, b2) + 0.05)) * 100) / 100;
      return { top, ratio, needsPlate: ratio < 2.5, plate };
    })(),
    // a decoration (an aria-hidden SVG mark) in a heading crossing the heading's other words
    decorationOverlaps: [...document.querySelectorAll('h1 svg[aria-hidden="true"], h2 svg[aria-hidden="true"]')].reduce((n, svg) => { const d = svg.getBoundingClientRect(), h = svg.closest('h1,h2'), own = svg.parentElement; const w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT); let hits = 0; for (let t = w.nextNode(); t; t = w.nextNode()) { if (own.contains(t) || !(t.textContent || '').trim()) continue; const r = document.createRange(); r.selectNodeContents(t); const o = own.getBoundingClientRect(); for (const b of r.getClientRects()) { const cy = (b.top + b.bottom) / 2; if (cy < o.top || cy > o.bottom) continue; if (Math.min(b.right, d.right) - Math.max(b.left, d.left) > 2) hits++; } } return n + hits; }, 0),
    reviewsEdge: (() => { const r = document.querySelector('[data-google="reviews"] .g-reviews__list, [data-google="reviews"]'); if (!r) return null; const b = r.getBoundingClientRect(); return b.width ? Math.round(Math.min(b.left, vw - b.right)) : null; })(),
  };
})()`;

/** essential text lines (name, headline, main action, phone, address) against the pixels behind them, whole page */
async function essentialContrast(page: Awaited<ReturnType<Awaited<ReturnType<Browser['newContext']>>['newPage']>>): Promise<{ text: string; ratio: number; need: number }[]> {
  const lines = await page.evaluate(() => {
    const sel = 'h1, a[data-primary], [data-fact="name"], [data-fact="phone"], [data-fact="address"]';
    return [...document.querySelectorAll(sel)].flatMap((e: Element) => {
      // text kept only for screen readers (the typed name behind a logo that shows it) is not on screen to be read
      if (e.closest('.v2-sr')) return [];
      const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || +cs.opacity < 0.1) return [];
      // visually hidden the standard ways (a design keeps the typed name for screen readers beside a logo that shows it):
      // clipped away, or shrunk to a pixel or two, on itself or a parent
      for (let x: Element | null = e; x; x = x.parentElement) {
        const s = getComputedStyle(x), r = x.getBoundingClientRect();
        if ((s.clip && s.clip !== 'auto') || /inset\(50%|circle\(0/.test(s.clipPath) || (r.width <= 2 && r.height <= 2) || ((r.width <= 2 || r.height <= 2) && s.overflow === 'hidden')) return [];
        if (x === document.body) break;
      }
      const base = { text: (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40), color: cs.color, px: parseFloat(cs.fontSize), bold: +cs.fontWeight >= 700 };
      const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      const out: { text: string; color: string; px: number; bold: boolean; x: number; y: number; w: number; h: number }[] = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!(n.textContent ?? '').trim()) continue;
        if (n.parentElement?.closest('.v2-sr')) continue;
        const pe = n.parentElement!; const pcs = getComputedStyle(pe);
        const r = document.createRange(); r.selectNodeContents(n);
        // the text the line itself holds (so a repair knows which words are hard to read), within its element
        const own = (n.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
        for (const b of r.getClientRects()) out.push({ ...base, text: own === base.text.slice(0, own.length) ? base.text : `${own}" in "${base.text}`, color: pcs.color, px: parseFloat(pcs.fontSize), bold: +pcs.fontWeight >= 700, x: b.left, y: b.top + scrollY, w: b.width, h: b.height });
      }
      return out;
    }).filter((l) => l.w > 3 && l.h > 3 && l.x >= 0 && l.x + l.w <= innerWidth);
  });
  if (!lines.length) return [];
  const hide = await page.addStyleTag({ content: '*{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important}' });
  const shot = await page.screenshot({ fullPage: true });
  await hide.evaluate((e) => (e as Element).remove());
  const { data, info } = await sharp(shot).raw().toBuffer({ resolveWithObject: true });
  const rgb = (c: string): [number, number, number] => { const m = (c.match(/[\d.]+/g) ?? []).map(Number); return /^color\(srgb/i.test(c) ? [m[0] * 255, m[1] * 255, m[2] * 255] : [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0]; };
  return lines.filter((l) => l.y + l.h <= info.height).map((l) => {
    const px: number[] = [];
    for (let y = Math.round(l.y); y < Math.min(info.height, Math.round(l.y + l.h)); y++) for (let x = Math.round(l.x); x < Math.min(info.width, Math.round(l.x + l.w)); x++) { const k = (y * info.width + x) * info.channels; px.push(data[k], data[k + 1], data[k + 2]); }
    return { text: l.text, ratio: lineContrast(Buffer.from(px), 3, rgb(l.color)), need: l.px >= 24 || (l.px >= 18.66 && l.bold) ? 3 : 4.5 };
  });
}

/** the page as served, rendered at 1440x900 and 390x844 */
export async function renderCheck(html: string, b: V2Brief, o: { browser?: Browser; screenshot?: (name: string, png: Buffer) => unknown } = {}): Promise<V2Check['render']> {
  if (!o.browser && !screenshotsAvailable()) return { ran: false, widths: [] };
  const browser = o.browser ?? await launchBrowser();
  const widths: V2Check['render']['widths'] = [];
  try {
    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      // measured with motion paused (as a visitor who asks for reduced motion sees it): nothing mid-animation is judged
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      try {
        const page = await ctx.newPage();
        await page.setContent(html, { waitUntil: 'load', timeout: 60_000 }).catch(() => undefined);
        await page.evaluate('document.fonts && document.fonts.ready').catch(() => undefined);
        await page.waitForTimeout(1200);
        // scrolled through once, as a visitor would, so lazy-loaded photos are loaded (and judged) before measuring
        await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.8) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 100)); } scrollTo(0, 0); }).catch(() => undefined);
        await page.waitForTimeout(800);
        if (o.screenshot) { await o.screenshot(`${width}`, await page.screenshot()); await o.screenshot(`${width}-full`, await page.screenshot({ fullPage: true })); }
        const m = await page.evaluate(MEASURE.replace('__DESIRED__', b.desiredAction.id)) as Record<string, any>;
        const text = await essentialContrast(page);
        const problems: string[] = [], notes: string[] = [];
        const at = `at ${width}px`;
        const a = m.primary;
        if (pageActions(b).some((x) => x.id === b.desiredAction.id)) {
          if (!a) problems.push(`${at}: the main action is missing or has no link.`);
          else {
            if (!/^(tel:|mailto:|sms:|https:\/\/)/.test(a.href ?? '')) problems.push(`${at}: the main action's link is broken (${String(a.href).slice(0, 40)}).`);
            if (!a.visible) problems.push(`${at}: the main action is hidden.`);
            else if (!a.firstScreen) problems.push(`${at}: the main action is not on the first screen (top at ${a.top}px).`);
            else if (!a.onTop) problems.push(`${at}: the main action is covered by another element.`);
            if (a.height < 40) notes.push(`${at}: the main action is ${a.height}px tall (44px is easier to tap)`);
          }
        }
        if (m.overflowPx > 4) problems.push(`${at}: the page scrolls sideways by ${m.overflowPx}px.`);
        else if (m.overflowPx > 0) notes.push(`${at}: ${m.overflowPx}px of sideways overflow`);
        for (const t of text) if (t.ratio < 3) problems.push(`${at}: "${t.text}" is unreadable on what is behind it (${t.ratio}:1).`); else if (t.ratio < t.need) notes.push(`${at}: "${t.text}" reads ${t.ratio}:1 (${t.need}:1 recommended)`);
        if (m.h1 !== 1) notes.push(`${at}: ${m.h1} h1 elements`);
        if (m.headingSkips) notes.push(`${at}: ${m.headingSkips} skipped heading level(s)`);
        if (m.smallText) notes.push(`${at}: ${m.smallText} text element(s) under 12px`);
        if (m.brokenImages) notes.push(`${at}: ${m.brokenImages} image(s) did not load`);
        if (m.hiddenCredits?.length) problems.push(`${at}: ${m.hiddenCredits.length} Google photo credit(s) are cut off or covered (${m.hiddenCredits.slice(0, 2).join('; ')}). Every credit must be fully visible: a frame clipped to a shape (an oval, arch, circle or clip-path) cuts the corner where Roger places the credit, so give such photos a frame the credit fits in, or put the shape on a wrapper around the photo and its credit with room for it.`);
        if (m.decorationOverlaps) notes.push(`${at}: a decoration in a heading crosses ${m.decorationOverlaps} line(s) of its other words`);
        if (!m.logo) problems.push(`${at}: the page shows no logo (every page shows the business's logo, or a drawn mark beside the name, in its header).`);
        else if (m.logo.top > Math.max(220, height * 0.3)) problems.push(`${at}: the logo is not at the top of the page (top at ${m.logo.top}px).`);
        else if (m.logo.needsPlate && !m.logo.plate) notes.push(`${at}: the logo is hard to see on the header behind it${m.logo.ratio ? ` (${m.logo.ratio}:1)` : ''}`);
        if (m.logo?.plate) notes.push(`${at}: the logo sits on a plate so it reads on the header`);
        if (m.reviewBlocks > 1) notes.push(`${at}: the Google reviews appear ${m.reviewBlocks} times`);
        if (m.reviewsEdge !== null && m.reviewsEdge < 8) notes.push(`${at}: the Google reviews touch the edge of the window (${m.reviewsEdge}px)`);
        widths.push({ width, height, metrics: { ...m, weakestEssential: [...text].sort((x, y) => x.ratio / x.need - y.ratio / y.need)[0] ?? null }, problems: [...new Set(problems)], notes: [...new Set(notes)] });
      } finally { await ctx.close().catch(() => undefined); }
    }
    // the motion itself, played as a phone visitor sees it: the script runs without errors, and after scrolling through
    // the page every marked element has arrived (motion never leaves content hidden)
    const phone = widths.find((w) => w.width === 390);
    if (phone && /data-motion/.test(html)) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
      try {
        const page = await ctx.newPage();
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
        await page.setContent(html, { waitUntil: 'load', timeout: 60_000 }).catch(() => undefined);
        await page.waitForTimeout(1500);
        await page.evaluate(async () => { for (let y = 0; y <= document.documentElement.scrollHeight; y += innerHeight * 0.5) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 160)); } }).catch(() => undefined);
        await page.waitForTimeout(1600);
        const m = await page.evaluate(() => {
          const marked = [...document.querySelectorAll('[data-motion]')];
          const parts = marked.flatMap((e) => (e.getAttribute('data-motion') === 'stagger' ? [...e.children] : [e]));
          const hidden = parts.filter((e) => { const cs = getComputedStyle(e); return e.getBoundingClientRect().height > 0 && (+cs.opacity < 0.5 || cs.visibility === 'hidden'); }).length;
          return { on: document.documentElement.classList.contains('rm-on'), marked: marked.length, kinds: marked.map((e) => e.getAttribute('data-motion')), hidden };
        }) as { on: boolean; marked: number; kinds: string[]; hidden: number };
        const counts = m.kinds.reduce<Record<string, number>>((a, k) => { a[k] = (a[k] ?? 0) + 1; return a; }, {});
        phone.metrics.motion = { ...m, errors };
        if (errors.length) phone.problems.push(`at 390px: the motion script failed (${errors[0]}).`);
        else if (!m.on) phone.notes.push('at 390px: the motion script did not start');
        if (m.hidden) phone.problems.push(`at 390px: ${m.hidden} animated element(s) stayed hidden after scrolling through the page.`);
        phone.notes.push(`motion: ${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')}`);
      } finally { await ctx.close().catch(() => undefined); }
    }
  } finally { if (!o.browser) await browser.close().catch(() => undefined); }
  return { ran: widths.length === 2, widths };
}

/** the whole check: static (claims, photos, primary action, CSS) and rendered */
export async function checkDesign(code: V2Code, served: string, b: V2Brief, o: { reused?: boolean; render?: false; cssProblems?: string[]; removed?: string[]; screenshot?: (name: string, png: Buffer) => unknown } = {}): Promise<V2Check> {
  const st = designProblems(code, b, { reused: o.reused });
  const render = o.render === false ? { ran: false, widths: [] } : await renderCheck(served, b, { screenshot: o.screenshot });
  const blocking = [...st.blocking, ...(o.cssProblems ?? []).map((p) => `CSS: ${p}`), ...(o.render === false ? [] : render.ran ? render.widths.flatMap((w) => w.problems) : ['the rendered check did not run'])];
  const notes = [...st.notes, ...(o.removed ?? st.removed).map((r) => (r.startsWith('fixed: ') ? r : `removed: ${r}`)), ...render.widths.flatMap((w) => w.notes)];
  return { at: new Date().toISOString(), claims: st.claims, sanitized: o.removed ?? st.removed, render, blocking: [...new Set(blocking)], notes: [...new Set(notes)] };
}

/** what keeps a version from the customer: wrong, unsafe or broken output only (missing facts are notes, never blocks) */
export const v2Blocking = (c: V2Check | undefined): string[] => (c ? c.blocking : ['the version has not been checked']);
