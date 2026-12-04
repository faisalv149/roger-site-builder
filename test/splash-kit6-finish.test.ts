import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import sharp from 'sharp';
import { GENERATED_GROUND_CSS, KIT6_CSS, KIT6_JS } from '../src/splash/kit.js';
import { assessGroundReadability } from '../src/splash/generated-check.js';
import { launchBrowser, screenshotsAvailable } from '../src/render/og.js';
import { compileSplash } from '../src/splash/build.js';
import { splashFixtures } from './splash-fixtures.js';

const png = async (r: number, g: number, b: number) => `data:image/png;base64,${(await sharp({ create: { width: 64, height: 32, channels: 3, background: { r, g, b } } }).png().toBuffer()).toString('base64')}`;

test("compile, kit 6: the header's page links in a phone menu (a disclosure); the originals marked; kit 5 has none", async () => {
  const fx = await splashFixtures();
  const code = fx.answer();
  const [s1, s2] = [...code.html.matchAll(/<section id="([a-z0-9_-]+)"/g)].map((m) => m[1]).filter((x) => x !== 'hero');
  const html = code.html.replace(/<header[^>]*>[\s\S]*?<\/header>/, `<header data-rk-nav="over"><div class="rk-container"><a href="#hero" class="brand"><span data-fact="name"></span></a><nav><a href="#${s1}">First</a><a href="#${s2}">Second</a><a data-action="call">Call</a></nav></div></header>`);
  const page = (kitVersion: number) => load(compileSplash({ ...code, html }, fx.plan, fx.input, { id: 'sp_0000000000000001', mode: 'preview', kit: true, kitVersion }));
  const six = page(6);
  const menu = six('header details.rk-menu');
  assert.equal(menu.length, 1);
  assert.match(menu.find('summary').attr('aria-label') ?? '', /Menu/);
  assert.deepEqual(menu.find('.rk-menu__panel a').toArray().map((a) => [six(a).text(), six(a).attr('href')]), [['First', `#${s1}`], ['Second', `#${s2}`]], 'page links only: not the business name, not the call action');
  assert.equal(six('header a[data-rk-in-menu]').length, 2, 'the originals are marked (hidden on phones)');
  assert.equal(six('header a[data-action="call"][data-rk-in-menu]').length, 0, 'actions stay in the header');
  assert.equal(page(5)('header details.rk-menu').length, 0, 'kit 5 pages are unchanged');
});

test('a section whose generated image is on is marked, for opaque buttons over imagery', async () => {
  const { withGeneratedGrounds } = await import('../src/splash/art-direction-page.js');
  const out = withGeneratedGrounds('<html><head></head><body><section id="cta" data-screen="cta" data-rk-generated="hf1"></section><section id="x"></section></body></html>', [{ asset: 'hf1', screen: 'cta', url: 'http://x/g.webp' }]);
  assert.match(out, /<section id="cta" data-screen="cta" data-rk-generated="hf1" data-rk-generated-on>/);
  assert.match(KIT6_CSS, /\[data-rk-generated-on\] \.rk-btn:is\(\[data-rk-style="glass"\],\[data-rk-style="outline"\]\)\{[^}]*background:#141518!important/);
});

const btnPage = (image: string, on: boolean) => `<!doctype html><html><head><style>${GENERATED_GROUND_CSS}${KIT6_CSS}body{margin:0;font-family:Arial,sans-serif}section{padding:60px 40px;min-height:300px;background:linear-gradient(135deg,#1f1e1c,#3a2c1c);color:#fff}h2{font-size:48px;margin:0 0 16px}.rk-btn{display:inline-flex;min-height:52px;padding:0 1.5em;align-items:center;border-radius:999px;border:1.5px solid var(--b-bd);background:var(--b-bg);color:var(--b-fg);font-weight:600}.rk-btn[data-rk-style="glass"]{--b-bg:rgb(255 255 255/.14);--b-fg:#fff;--b-bd:rgb(255 255 255/.36)}section#cta{--rk-generated:url("${image}")}</style></head><body><section id="cta" data-rk-generated="hf1"${on ? ' data-rk-generated-on' : ''}><h2>Your next cut</h2><a class="rk-btn" data-rk-style="glass">Send a text</a></section></body></html>`;

test('rendered: over a generated image a see-through button needs a scrim (or turns it off); the opaque one does not', { skip: !screenshotsAvailable() }, async () => {
  const browser = await launchBrowser();
  try {
    // a mid-tone image: the big headline reads on it as it is; small white text on a see-through fill does not
    const img = await png(150, 140, 130);
    const glass = await assessGroundReadability(btnPage(img, false), 'cta', { browser });
    const opaque = await assessGroundReadability(btnPage(img, true), 'cta', { browser });
    assert.equal(glass.tried[0].pass, false, 'see-through at no scrim: the button fails');
    assert.equal(glass.tried[0].weakest?.text, 'Send a text');
    assert.equal(opaque.off, false, opaque.reason);
    assert.ok(glass.off || opaque.scrim!.alpha < glass.scrim!.alpha, `the opaque button needs a lighter scrim than the see-through one (opaque ${opaque.scrim!.alpha}, see-through ${glass.off ? 'off' : glass.scrim!.alpha})`);
    assert.notEqual(opaque.tried.find((t) => t.alpha === opaque.scrim!.alpha)?.weakest?.text, 'Send a text', 'with it, the button is no longer the weakest line');
  } finally { await browser.close(); }
});

test('rendered, the hero check: on a full-bleed hero words over the photo do not hide it; an opaque panel does; a split keeps its rule', { skip: !screenshotsAvailable() }, async () => {
  const { SEEN } = await import('../src/splash/hero.js');
  const img = await png(120, 90, 60);
  const page = (layout: string, panel: string) => `<!doctype html><html><body style="margin:0"><section id="hero" data-rk-hero="${layout}" style="position:relative;height:900px;background:#141518"><div class="rk-hero__media" style="position:absolute;inset:0"><div class="rk-frame" style="position:absolute;inset:0"><img data-photo="p1" src="${img}" style="width:100%;height:100%;object-fit:cover"></div></div><div class="rk-container" style="position:absolute;left:0;top:0;width:60%;height:60%;${panel}"><h1 style="color:#fff;font:80px Arial;margin:0">Joe's Barber Shop</h1></div></section></body></html>`;
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    const seen = async (html: string) => { await p.setContent(html, { waitUntil: 'load' }); return (await p.evaluate(SEEN) as { seen: { visiblePct: number; throughPct: number; coveredPct: number } }).seen; };
    const words = await seen(page('full', ''));
    assert.ok(words.visiblePct >= 95 && words.throughPct >= 30, JSON.stringify(words));
    const panel = await seen(page('full', 'background:#fff'));
    assert.ok(panel.coveredPct >= 30 && panel.visiblePct <= 70, `an opaque panel still hides it: ${JSON.stringify(panel)}`);
    const split = await seen(page('split', ''));
    assert.ok(split.coveredPct >= 30, `a split hero keeps its rule: ${JSON.stringify(split)}`);
    await ctx.close();
  } finally { await browser.close(); }
});

test('rendered, the credit check: a credit in a section still fading in is judged once settled; one that stays hidden is reported', { skip: !screenshotsAvailable() }, async () => {
  const { MEASURE } = await import('../src/studio/frontend/review.js');
  const img = await png(90, 120, 150);
  const page = (fig: string) => `<!doctype html><html><head><style>.gcredit{position:absolute;right:8px;bottom:8px;background:rgba(17,17,17,.72);color:#fff;font:12px Arial;padding:3px 8px}@keyframes rise{from{opacity:0}to{opacity:1}}</style></head><body style="margin:0"><div style="height:1400px"></div><figure style="${fig};position:relative;width:400px;height:300px;margin:0"><img data-gphoto="g1" src="${img}" style="width:100%;height:100%"><span class="gcredit">Photo: A · Google Maps</span></figure><div style="height:1400px"></div></body></html>`;
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript('window.__name = (f) => f');
    const p = await ctx.newPage();
    const problems = async (html: string) => { await p.setContent(html, { waitUntil: 'load' }); return ((await p.evaluate(MEASURE)) as { creditProblems: { problem: string }[] }).creditProblems.map((x) => x.problem); };
    assert.deepEqual(await problems(page('animation:rise 1.2s ease-out both')), [], 'mid-reveal is not hidden');
    assert.match((await problems(page('opacity:.3'))).join(' '), /credit is hidden \(by figure\)/, 'still faint at rest: reported');
    assert.match((await problems(page('visibility:hidden'))).join(' '), /credit is hidden/);
    await ctx.close();
  } finally { await browser.close(); }
});

test('rendered, the review: text in a closed disclosure is not "covered by a photo"; visible text that is, still is', { skip: !screenshotsAvailable() }, async () => {
  const { reviewPages } = await import('../src/studio/frontend/review.js');
  const img = await png(90, 120, 150);
  const page = (extra: string) => `<!doctype html><html><head><meta name="viewport" content="width=device-width"><style>body{margin:0;font:16px Arial}.ph{position:absolute;left:0;top:0;width:100%;height:400px;object-fit:cover;z-index:2}</style></head><body><header id="top" style="position:relative;height:60px">Name${extra}</header><main><img data-photo="p1" class="ph" src="${img}" alt="A photo"><section style="height:900px">Words</section></main></body></html>`;
  const closed = '<details style="position:absolute;top:60px"><summary>Menu</summary><ul style="margin:0"><li><a href="#top" style="display:flex;min-height:48px">Hidden link</a></li></ul></details>';
  const visibleUnder = '<p style="position:absolute;top:120px;left:20px;margin:0;z-index:1">Under the photo</p>';
  const problems = async (extra: string) => (await reviewPages([{ slug: 'home', html: page(extra) }], { offline: true, links: ['/'] })).pages.filter((p) => p.width === 390).flatMap((p) => p.problems);
  assert.ok(!(await problems(closed)).some((p) => /Hidden link/.test(p)), 'a closed menu\'s links are not on the page as seen');
  assert.ok((await problems(visibleUnder)).some((p) => /the text "Under the photo" is covered by photo p1/.test(p)), 'text that really is under a photo is still reported');
});

test('the first-screen check asks for an action part only when the business offers that action; the rest stay', async () => {
  const { firstScreenKeys } = await import('../src/splash/qa.js');
  const barber = "Walk-ins or booking, today's hours, and a one-tap booking.";
  assert.deepEqual(firstScreenKeys(barber, ['call', 'directions', 'text']).map(([, , w]) => w), ["today's hours"], "no booking offered: not asked for; today's hours still are");
  assert.deepEqual(firstScreenKeys(barber, ['call', 'book']).map(([, , w]) => w), ["today's hours", 'a booking button'], 'booking offered: still required');
});

test('rendered: a photo below the hero that cannot load takes its figure and caption with it, not a broken image', { skip: !screenshotsAvailable() }, async () => {
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    await p.setContent(`<!doctype html><html><body><main><section id="hero"><h1>Words</h1></section><section id="where"><p>Find the shop</p><figure class="where__figure"><div class="rk-frame"><img src="http://127.0.0.1:9/sign.jpg" alt="The sign"></div><figcaption>Our sign above the glass entrance.</figcaption></figure><p>Address</p></section></main><script>${KIT6_JS}</script></body></html>`, { waitUntil: 'load' });
    await p.waitForTimeout(600);
    const r = await p.evaluate(() => ({ figure: getComputedStyle(document.querySelector('figure')!).display, broken: [...document.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth === 0 && i.getBoundingClientRect().width > 0).length, address: getComputedStyle(document.querySelectorAll('#where p')[1]).display }));
    assert.deepEqual([r.figure, r.broken, r.address], ['none', 0, 'block'], 'the figure goes; the section\'s text stays');
    await ctx.close();
  } finally { await browser.close(); }
});

test('rendered, phones: the menu opens and closes (Escape returns focus), and a missing full-hero photo leaves one seamless ground', { skip: !screenshotsAvailable() }, async () => {
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    await p.setContent(`<!doctype html><html><head><style>:root{--rk-accent:#c0392b;--rk-primary:#1f3a5f;--rk-bg:#fff;--rk-text:#111;--rk-nav-h:64px}${KIT6_CSS}header{position:sticky;top:0}#hero{position:relative;min-height:400px}</style></head><body>
      <header data-rk-nav="glass"><nav><details class="rk-menu"><summary aria-label="Menu: links to this site's pages"><span>Menu</span></summary><ul class="rk-menu__panel"><li><a href="#where">Hours</a></li></ul></details><a href="#where" data-rk-in-menu>Hours</a></nav></header>
      <section id="hero" data-rk-hero="full"><div class="rk-hero__media"><div class="rk-frame"><img src="http://127.0.0.1:9/x.jpg" alt=""></div></div><h1>Words</h1></section><section id="where" style="height:900px">Where</section>
      <script>${KIT6_JS}</script></body></html>`, { waitUntil: 'load' });
    await p.waitForTimeout(600);
    const st = await p.evaluate(() => ({ original: getComputedStyle(document.querySelector('header a[data-rk-in-menu]')!).display, summary: getComputedStyle(document.querySelector('.rk-menu summary')!).display, media: getComputedStyle(document.querySelector('#hero .rk-hero__media')!).display, hero: getComputedStyle(document.querySelector('#hero')!).backgroundImage }));
    assert.equal(st.original, 'none', 'the original link is in the menu instead');
    assert.notEqual(st.summary, 'none');
    assert.equal(st.media, 'none', 'no empty frame, so no seam');
    assert.match(st.hero, /radial-gradient/, 'the hero itself carries the designed ground');
    await p.focus('.rk-menu summary');
    await p.keyboard.press('Enter');
    assert.equal(await p.evaluate(() => (document.querySelector('.rk-menu') as HTMLDetailsElement).open), true, 'opens from the keyboard');
    await p.keyboard.press('Escape');
    assert.deepEqual(await p.evaluate(() => [(document.querySelector('.rk-menu') as HTMLDetailsElement).open, document.activeElement?.tagName]), [false, 'SUMMARY'], 'Escape closes it and returns focus');
    await ctx.close();
  } finally { await browser.close(); }
});
