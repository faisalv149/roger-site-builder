import test from 'node:test';
import assert from 'node:assert/strict';
import { brandProblems, photoSeenProblems, SEEN, type HeroWidth } from '../src/splash/hero.js';
import { launchBrowser, screenshotsAvailable } from '../src/render/og.js';

const base: HeroWidth = { width: 390, layout: 'split', lines: 3, h1Height: 100, h1Px: 37, subPx: 17, actionBottom: 520, limit: 768, photo: { w: 334, h: 188, pct: 19 } };
const seen = (visiblePct: number, coveredBy: Record<string, number> = {}, belowPct = 0) => ({ w: 334, h: 188, visiblePct, coveredPct: Object.values(coveredBy).reduce((a, b) => a + b, 0), belowPct, coveredBy });

test('photo visibility: a photo-led hero shows most of its photo, clear of the dock and header', () => {
  assert.deepEqual(photoSeenProblems({ ...base, seen: seen(100) }), []);
  assert.match(photoSeenProblems({ ...base, seen: seen(70, { 'the floating dock': 30 }) }).join(' '), /only 70% of the hero photo .*30% covered by the floating dock/, 'an overlay over 20% or more is reported even when most of the photo shows');
  assert.match(photoSeenProblems({ ...base, seen: seen(45, {}, 55) }).join(' '), /only 45% .*55% off the first screen/, 'a photo that only begins on the first screen is not "visible"');
  assert.deepEqual(photoSeenProblems({ ...base, layout: 'type', seen: seen(10, {}, 90) }), [], 'a type hero\'s photo is supporting: not required on the first screen');
  assert.deepEqual(photoSeenProblems({ ...base }), [], 'not measured: no finding');
});

test('header branding: a business name or logo that is visible and reads against what is behind it', () => {
  const brand = (b: Partial<NonNullable<HeroWidth['brand']>>) => ({ ...base, brand: { kind: 'text' as const, text: 'Kickstart', visible: true, ratio: 12, need: 3, over: 'colour' as const, ...b } });
  assert.deepEqual(brandProblems(brand({})), []);
  assert.match(brandProblems(brand({ ratio: 1.01 })).join(' '), /"Kickstart" has 1\.01:1 contrast .*needs 3:1/);
  assert.match(brandProblems(brand({ visible: false })).join(' '), /is not visible/);
  assert.match(brandProblems({ ...base, brand: null }).join(' '), /no business name or logo/);
  assert.deepEqual(brandProblems(brand({ kind: 'logo', ratio: null })), [], 'a visible logo has no text contrast to judge');
});

test('rendered: points under a fixed bar or off the screen do not count; the header name\'s contrast is measured against its real background', { skip: !screenshotsAvailable() }, async () => {
  const svg = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#c84"/></svg>');
  const page = (photoTop: number, nameColour: string) => `<!doctype html><html><body style="margin:0;background:#0a0a1a">
    <header style="background:#0a0a1a;height:60px"><span data-fact="name" style="color:${nameColour};font:16px sans-serif">Deskhub</span></header>
    <section id="hero" data-rk-hero="split"><div class="rk-frame" style="position:absolute;top:${photoTop}px;left:0"><img data-photo="p" width="400" height="200" style="display:block" src="data:image/svg+xml,${svg}"></div></section>
    <nav class="rg-dock" style="position:fixed;left:0;right:0;bottom:0;height:150px;background:#fff"></nav></body></html>`;
  const b = await launchBrowser();
  try {
    const ctx = await b.newContext({ viewport: { width: 400, height: 500 } });
    const p = await ctx.newPage();
    // the photo from 250 to 450; the dock covers 350 to 500: half the photo is under it
    await p.setContent(page(250, '#0b0b1c'));
    const a = await p.evaluate(SEEN) as { seen: { visiblePct: number; coveredBy: Record<string, number> }; brand: { ratio: number; visible: boolean } };
    assert.equal(a.seen.visiblePct, 50);
    assert.equal(a.seen.coveredBy['the floating dock'], 50);
    assert.ok(a.brand.visible && a.brand.ratio < 1.2, `dark on dark: ${a.brand.ratio}`);
    // the photo from 400: its rectangle meets the screen, but only its top shows above the dock and the rest is off screen
    await p.setContent(page(400, '#ffffff'));
    const c = await p.evaluate(SEEN) as { seen: { visiblePct: number; belowPct: number }; brand: { ratio: number } };
    assert.equal(c.seen.visiblePct, 0);
    assert.equal(c.seen.belowPct, 50);
    assert.ok(c.brand.ratio > 15, `white on near-black: ${c.brand.ratio}`);
    // a header background written as color(srgb r g b / a) (channels 0 to 1): dark words on a cream glass header read well
    await p.setContent(page(250, '#1b2130').replace('<header style="background:#0a0a1a;height:60px">', '<header style="background:color(srgb 0.98 0.97 0.95 / 0.72);height:60px">'));
    const g = await p.evaluate(SEEN) as { brand: { ratio: number } };
    assert.ok(g.brand.ratio > 10, `dark on cream (color(srgb)): ${g.brand.ratio}`);
    await ctx.close();
  } finally { await b.close(); }
});
