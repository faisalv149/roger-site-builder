/**
 * Readable text over a generated (decorative) image. A generated layer sits under its section's text; whether that text
 * still reads depends on the image, so Roger measures it, rendered, at 1440 and 390 (reduced motion, so nothing is mid-
 * animation): every line of text against the real pixels behind it. The image is shown only with the lightest scrim,
 * in the section's own fallback ground colour, that keeps all text readable at both widths; when even a strong scrim
 * does not, the image is turned off and the section keeps its CSS ground. No AI.
 */
import sharp from 'sharp';
import { launchBrowser, screenshotsAvailable } from '../render/og.js';

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
/** the scrim strengths tried, lightest first; above the last the image would hardly show, so it is turned off instead */
export const SCRIM_STEPS = [0, 0.25, 0.4, 0.55, 0.7] as const;

export interface GroundReadability {
  checked: boolean; at: string;
  /** shown with this scrim (alpha 0: no scrim), or off */
  off: boolean; scrim: { rgb: [number, number, number]; alpha: number } | null; reason: string;
  /** each strength tried: the weakest line of text across both widths */
  tried: { alpha: number; pass: boolean; weakest: { width: number; text: string; ratio: number; need: number } | null }[];
}

const lum = (r: number, g: number, b: number) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrast = (a: number, b: number) => Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
const rgbOf = (c: string): [number, number, number] => { const m = (c.match(/[\d.]+/g) ?? []).map(Number); return /^color\(srgb/i.test(c) ? [m[0] * 255, m[1] * 255, m[2] * 255] : [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0]; };
export const scrimCss = (s: GroundReadability['scrim']) => (s && s.alpha > 0 ? `rgba(${s.rgb.map(Math.round).join(',')},${s.alpha})` : 'transparent');

/** a line of text against the pixels behind it (the text hidden): the background at its 90th percentile against the text */
export function lineContrast(pixels: Buffer, channels: number, text: [number, number, number]): number {
  const L: number[] = [];
  for (let k = 0; k < pixels.length; k += channels) L.push(lum(pixels[k], pixels[k + 1], pixels[k + 2]));
  if (!L.length) return 21;
  L.sort((a, b) => a - b);
  const T = lum(...text), mid = L[Math.floor(L.length / 2)];
  return contrast(T, T > mid ? L[Math.floor(L.length * 0.9)] : L[Math.floor(L.length * 0.1)]);
}
/** the strength to use: the lightest that passes at every width, or none (off) */
export function chooseScrim(tried: GroundReadability['tried']): number | null {
  return tried.find((t) => t.pass)?.alpha ?? null;
}

/**
 * Measures one generated section. `html` is the page with the image switched on and no scrim; `fetch` serves Roger's own
 * files (the generated image, fonts) so the check does not depend on a running server.
 */
export async function assessGroundReadability(html: string, screen: string, opts: { browser?: Browser; serve?: (url: string) => Promise<{ body: Buffer; type: string } | undefined> } = {}): Promise<GroundReadability> {
  const at = new Date().toISOString();
  const none = (reason: string): GroundReadability => ({ checked: false, at, off: true, scrim: null, reason, tried: [] });
  if (!opts.browser && !screenshotsAvailable()) return none('screenshots are not available here: the image stays off until it is checked');
  const browser = opts.browser ?? await launchBrowser();
  const sel = `section#${screen.replace(/[^a-z0-9_-]/gi, '')}`;
  // per strength and width: did every line pass, and the weakest line
  const results = new Map<number, { pass: boolean; weakest: GroundReadability['tried'][number]['weakest'] }[]>();
  let ground: [number, number, number] = [0, 0, 0];
  try {
    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      try {
        await ctx.addInitScript('window.__name = (f) => f');
        const page = await ctx.newPage();
        if (opts.serve) await page.route('**/api/splash/**', async (r) => { const f = await opts.serve!(r.request().url()).catch(() => undefined); return f ? r.fulfill({ status: 200, body: f.body, contentType: f.type }) : r.continue(); });
        await page.setContent(html, { waitUntil: 'load', timeout: 45000 }).catch(() => undefined);
        await page.evaluate('document.fonts && document.fonts.ready').catch(() => undefined);
        await page.waitForTimeout(400);
        const box = await page.evaluate((s) => { const e = document.querySelector(s) as HTMLElement | null; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; }, sel);
        if (!box || box.w < 10 || box.h < 10) { await ctx.close(); return none(`the page has no visible ${sel}`); }
        const clip = { x: 0, y: box.y, width: Math.round(box.w), height: Math.round(box.h) };
        // the section's own ground (its fallback): sampled with the image switched off
        await page.evaluate((s) => (document.querySelector(s) as HTMLElement).style.setProperty('--rk-generated', 'none'), sel);
        { const { data, info } = await sharp(await page.screenshot({ clip, fullPage: true })).raw().toBuffer({ resolveWithObject: true });
          let r = 0, g = 0, b = 0, n = 0; for (let k = 0; k < data.length; k += info.channels) { r += data[k]; g += data[k + 1]; b += data[k + 2]; n++; }
          if (width === 1440) ground = [r / n, g / n, b / n]; }
        await page.evaluate((s) => (document.querySelector(s) as HTMLElement).style.removeProperty('--rk-generated'), sel);
        // every line of text in the section: its colour, size and the box of the text itself (each laid-out line of its own
        // text, not the element's box: a pill button's rounded corners show the image but no text sits there)
        const lines = await page.evaluate((s) => [...document.querySelectorAll(`${s} *`)].flatMap((e) => {
          const cs = getComputedStyle(e);
          const base = { text: (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40), color: cs.color, px: parseFloat(cs.fontSize), bold: +cs.fontWeight >= 700 };
          return [...e.childNodes].filter((c) => c.nodeType === 3 && (c.textContent ?? '').trim()).flatMap((c) => {
            const range = document.createRange(); range.selectNodeContents(c);
            return [...range.getClientRects()].map((r) => ({ ...base, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }));
          });
        }).filter((l) => l.w > 3 && l.h > 3 && l.text), sel);
        for (const alpha of SCRIM_STEPS) {
          const scrim = alpha > 0 ? `rgba(${ground.map(Math.round).join(',')},${alpha})` : 'transparent';
          await page.evaluate(([s, v]) => (document.querySelector(s) as HTMLElement).style.setProperty('--rk-generated-scrim', v), [sel, scrim]);
          const hide = await page.addStyleTag({ content: `${sel} *{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}` });
          const { data, info } = await sharp(await page.screenshot({ clip, fullPage: true })).raw().toBuffer({ resolveWithObject: true });
          await hide.evaluate((e) => (e as Element).remove());
          let pass = true, weakest: GroundReadability['tried'][number]['weakest'] = null, margin = Infinity;
          for (const l of lines) {
            const x0 = Math.max(0, Math.round(l.x)), y0 = Math.max(0, Math.round(l.y - box.y)), x1 = Math.min(info.width, Math.round(l.x + l.w)), y1 = Math.min(info.height, Math.round(l.y - box.y + l.h));
            if (x1 - x0 < 2 || y1 - y0 < 2) continue;
            const px: number[] = [];
            for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k = (y * info.width + x) * info.channels; px.push(data[k], data[k + 1], data[k + 2]); }
            const ratio = lineContrast(Buffer.from(px), 3, rgbOf(l.color));
            const need = l.px >= 24 || (l.px >= 18.66 && l.bold) ? 3 : 4.5;
            if (ratio < need) pass = false;
            if (ratio / need < margin) { margin = ratio / need; weakest = { width, text: l.text, ratio, need }; }
          }
          results.set(alpha, [...(results.get(alpha) ?? []), { pass, weakest }]);
        }
      } finally { await ctx.close().catch(() => undefined); }
    }
  } finally { if (!opts.browser) await browser.close().catch(() => undefined); }
  const tried = SCRIM_STEPS.map((alpha) => {
    const r = results.get(alpha) ?? [];
    const weakest = r.map((x) => x.weakest).filter(Boolean).sort((a, b) => a!.ratio / a!.need - b!.ratio / b!.need)[0] ?? null;
    return { alpha, pass: r.length === 2 && r.every((x) => x.pass), weakest };
  });
  const alpha = chooseScrim(tried);
  if (alpha === null) return { checked: true, at, off: true, scrim: null, reason: `text over the image is not readable even with a ${SCRIM_STEPS.at(-1)} scrim: the image is off and the section keeps its own ground`, tried };
  return { checked: true, at, off: false, scrim: { rgb: ground, alpha }, reason: alpha === 0 ? 'all text reads over the image as it is' : `all text reads over the image with a ${alpha} scrim in the section's own ground colour`, tried };
}
