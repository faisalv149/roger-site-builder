import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import sharp from 'sharp';
import { GENERATED_GROUND_CSS, KIT6_CSS, KIT6_JS, kitCss } from '../src/splash/kit.js';
import { assessGroundReadability, chooseScrim, lineContrast, scrimCss, SCRIM_STEPS } from '../src/splash/generated-check.js';
import { launchBrowser, screenshotsAvailable } from '../src/render/og.js';
import { compileSplash } from '../src/splash/build.js';
import { splashFixtures } from './splash-fixtures.js';

test('kit 6 only: older kits render exactly as before; kit 6 adds the polish and the generated layer with its scrim', () => {
  assert.ok(!kitCss(5).includes(KIT6_CSS) && !kitCss(5).includes(GENERATED_GROUND_CSS), 'kit 5 pages are unchanged');
  assert.ok(kitCss(6).includes(KIT6_CSS) && kitCss(6).includes(GENERATED_GROUND_CSS));
  assert.match(GENERATED_GROUND_CSS, /linear-gradient\(var\(--rk-generated-scrim,transparent\),var\(--rk-generated-scrim,transparent\)\),var\(--rk-generated,none\)/, 'a scrim over the image, both empty until set');
  assert.equal(scrimCss(null), 'transparent');
  assert.equal(scrimCss({ rgb: [31.4, 30, 28], alpha: 0.4 }), 'rgba(31,30,28,0.4)');
});

test('compile, kit 6: the hero main action is marked, a page without a full hero gets a frosted header, the wordmark knows its length', async () => {
  const fx = await splashFixtures();
  const code = fx.answer();
  const html = code.html.replace(/<header[^>]*>/, '<header data-rk-nav="over">');
  const page = (kitVersion: number) => load(compileSplash({ ...code, html }, fx.plan, fx.input, { id: 'sp_0000000000000001', mode: 'preview', kit: true, kitVersion }));
  const six = page(6), five = page(5);
  assert.equal(six('#hero a[data-rk-main]').length, 1, 'one main action in the hero');
  assert.equal(six('#hero a[data-rk-main]').attr('data-action'), 'call', 'the dock\'s main action (a plumber: call)');
  assert.equal(six('header').attr('data-rk-nav'), six('#hero[data-rk-hero="full"]').length ? 'over' : 'glass', 'over only on a full-photo hero');
  assert.match(six('.rk-footer__wordmark').attr('style') ?? '', /^--rk-wm-n:\d+$/);
  assert.ok(six('script').toArray().some((s) => six(s).html()?.includes('rk-footer__wordmark')), 'the kit 6 script is on the page');
  // kit 5: none of it (the page renders as it did)
  assert.equal(five('#hero a[data-rk-main]').length, 0);
  assert.equal(five('header').attr('data-rk-nav'), 'over');
  assert.equal(five('.rk-footer__wordmark').attr('style'), undefined);
  assert.ok(!five('script').toArray().some((s) => five(s).html()?.includes('rk-footer__wordmark')));
});

test('readability over a generated image: the measure and the choice', () => {
  // white text over pixels that are all near-black passes; over a light sky it does not
  const px = (v: number, n = 100) => Buffer.from(Array.from({ length: n * 3 }, () => v));
  assert.ok(lineContrast(px(25), 3, [255, 255, 255]) > 15);
  assert.ok(lineContrast(px(200), 3, [255, 255, 255]) < 2);
  assert.equal(chooseScrim([{ alpha: 0, pass: false, weakest: null }, { alpha: 0.25, pass: false, weakest: null }, { alpha: 0.4, pass: true, weakest: null }]), 0.4, 'the lightest strength that passes');
  assert.equal(chooseScrim([{ alpha: 0, pass: false, weakest: null }]), null, 'none passes: off');
  assert.deepEqual([...SCRIM_STEPS], [0, 0.25, 0.4, 0.55, 0.7]);
});

const png = async (r: number, g: number, b: number) => `data:image/png;base64,${(await sharp({ create: { width: 64, height: 32, channels: 3, background: { r, g, b } } }).png().toBuffer()).toString('base64')}`;
const sectionPage = (image: string, ground = 'linear-gradient(135deg,#1f1e1c,#3a2c1c)', text = '#fff') => `<!doctype html><html><head><style>${GENERATED_GROUND_CSS}body{margin:0;font-family:Arial,sans-serif}section{padding:60px 40px;min-height:300px;background:${ground};color:${text}}h2{font-size:48px;margin:0 0 16px}p{font-size:20px}section#cta{--rk-generated:url("${image}")}</style></head><body><section id="cta" data-rk-generated="hf1"><h2>Your next cut</h2><p>Call the shop to ask about a time.</p></section></body></html>`;

test('rendered: a light image gets the lightest scrim that makes the text read; a dark one none; an impossible one is off', { skip: !screenshotsAvailable() }, async () => {
  const browser = await launchBrowser();
  try {
    const light = await assessGroundReadability(sectionPage(await png(236, 214, 190)), 'cta', { browser });
    assert.equal(light.checked, true);
    assert.equal(light.off, false, light.reason);
    assert.ok(light.scrim!.alpha > 0, 'a light image needs a scrim under white text');
    assert.equal(light.tried[0].pass, false, 'without the scrim it fails');
    assert.ok(light.scrim!.rgb[0] < 80, 'the scrim is the section\'s own dark ground colour');
    const dark = await assessGroundReadability(sectionPage(await png(28, 26, 24)), 'cta', { browser });
    assert.deepEqual([dark.off, dark.scrim?.alpha], [false, 0], 'a dark image reads as it is');
    // grey text on a grey ground: no scrim in the ground's colour can rescue it, so the image is off
    const grey = await assessGroundReadability(sectionPage(await png(236, 214, 190), '#8a8a8a', '#bdbdbd'), 'cta', { browser });
    assert.equal(grey.off, true);
    assert.match(grey.reason, /not readable even with a 0\.7 scrim/);
    const missing = await assessGroundReadability(sectionPage(await png(1, 1, 1)), 'nope', { browser });
    assert.deepEqual([missing.checked, missing.off], [false, true]);
  } finally { await browser.close(); }
});

test('rendered: a hero photo that cannot load leaves the designed ground, not a broken image; the footer name fits its line', { skip: !screenshotsAvailable() }, async () => {
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.setContent(`<!doctype html><html><head><style>:root{--rk-accent:#c0392b;--rk-primary:#1f3a5f;--rk-display:Arial}${KIT6_CSS}.rk-footer__wordmark{white-space:nowrap;overflow:hidden;font-family:Arial;font-weight:800}#hero{position:relative;height:400px}.rk-frame{position:absolute;inset:0}</style></head><body>
      <section id="hero" data-rk-hero="full"><div class="rk-hero__media"><div class="rk-frame"><img src="http://127.0.0.1:9/missing.jpg" alt=""><span class="gcredit">Photo: X</span></div></div><h1>Words</h1></section>
      <footer class="rk-footer"><div class="rk-container"><p class="rk-footer__wordmark" style="--rk-wm-n:30">A Very Long Business Name Shop Ltd</p></div></footer>
      <script>${KIT6_JS}</script></body></html>`, { waitUntil: 'load' });
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => {
      const hero = document.getElementById('hero')!, frame = hero.querySelector('.rk-frame') as HTMLElement, w = document.querySelector('.rk-footer__wordmark') as HTMLElement;
      return { photo: hero.getAttribute('data-rk-photo'), marked: frame.hasAttribute('data-rk-missing'), imgs: hero.querySelectorAll('img').length, ground: getComputedStyle(frame).backgroundImage, credit: getComputedStyle(frame.querySelector('.gcredit')!).display, fits: w.scrollWidth <= w.clientWidth + 1 };
    });
    assert.deepEqual([r.photo, r.marked, r.imgs, r.credit, r.fits], ['missing', true, 0, 'none', true]);
    assert.match(r.ground, /radial-gradient/, 'colour, gradients and rings, not an empty box');
    await ctx.close();
  } finally { await browser.close(); }
});
