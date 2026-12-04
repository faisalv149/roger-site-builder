import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import { mapRules, typeHeroCss } from '../src/splash/hero-css.js';
import { KIT_CSS } from '../src/splash/kit.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// a scratch data folder, set before any module that reads settings loads (the job test below saves a record)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-hero-css-'));
Object.assign(process.env, { MOCK: '1', CLAUDE_CLI: '0', ANTHROPIC_API_KEY: '', DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out') });

const hero = (inner: string, layout = 'type') => `<main><section id="hero" data-rk-hero="${layout}">${inner}</section><section id="cta"><h2>Call</h2></section></main>`;
const copy = '<div class="rk-hero__copy"><h1 class="rk-display" data-copy="headline">Plumbing repairs across Austin</h1><p class="rk-lead" data-copy="subline">Leaks fixed.</p></div>';
const beside = hero(`<div class="hero__grid">${copy}<div class="rk-hero__media"><div class="rk-frame hero__frame"><img data-photo="w1"></div></div></div>`);

test('the page\'s own headline sizes are capped by the type hero\'s safety limit (in @media too); other sizes are not', () => {
  const css = '#hero .rk-display{font-size:clamp(2.6rem,6vw,5.75rem);max-width:14ch}@media (min-width:900px){.hero__grid h1{font-size:13rem!important}}.rk-lead{font-size:1.2rem}h2{font-size:3rem}#hero h1{font-size:inherit}';
  const r = typeHeroCss(css, beside);
  assert.equal(r.capped, 2);
  assert.match(r.css, /#hero \.rk-display\{font-size:min\(clamp\(2\.6rem,6vw,5\.75rem\), var\(--rk-type-cap\)\);max-width:14ch\}/);
  assert.match(r.css, /@media \(min-width:900px\)\{\.hero__grid h1\{font-size:min\(13rem, var\(--rk-type-cap\)\) !important\}\}/);
  assert.match(r.css, /\.rk-lead\{font-size:1\.2rem\}h2\{font-size:3rem\}/, 'the subline and other headings keep their sizes');
  assert.match(r.css, /#hero h1\{font-size:inherit\}/, 'a keyword is left alone');
  assert.equal(typeHeroCss(r.css, beside).capped, 0, 'capping twice changes nothing');
});

test('a page that lays out its type hero itself is composed; one that leaves it to the kit is not; other layouts are untouched', () => {
  assert.equal(typeHeroCss('.hero__grid{display:grid;grid-template-columns:1.4fr 1fr}', beside).composed, true);
  assert.equal(typeHeroCss('.hero__frame{aspect-ratio:4/5}', beside).composed, true);
  assert.equal(typeHeroCss('.hero__frame{border:2px solid}', beside).composed, false, 'decoration is not composition');
  assert.equal(typeHeroCss('body{margin:0}', hero(copy)).composed, false, 'a type hero with no photo');
  const split = typeHeroCss('#hero h1{font-size:9rem}', hero(copy, 'split'));
  assert.deepEqual([split.capped, split.composed, split.css], [0, false, '#hero h1{font-size:9rem}'], 'the split hero keeps its own limit (the kit\'s)');
});

test('the kit: type defaults yield to the page (low specificity), stacked layout only when the page did not compose; the cap stays', () => {
  assert.match(KIT_CSS, /#hero\[data-rk-hero="type"\]\{--rk-type-cap:min\(12vw,10\.5vh,9\.5rem\)/);
  assert.match(KIT_CSS, /:where\(#hero\[data-rk-hero="type"\]\) \.rk-display,:where\(#hero\[data-rk-hero="type"\]\) h1\{font-size:var\(--rk-type-cap\)/);
  assert.match(KIT_CSS, /:where\(#hero\[data-rk-hero="type"\]:not\(\[data-rk-composed\]\)\) \.rk-hero__media\{width:min\(520px,78%\)/);
  assert.doesNotMatch(KIT_CSS, /#hero\[data-rk-hero="type"\] \.rk-display,#hero\[data-rk-hero="type"\] h1\{font-size:clamp/, 'the old rule that overrode the page is gone');
  assert.match(KIT_CSS, /#hero\[data-rk-hero\]:not\(\[data-rk-hero="type"\]\) h1\{font-size:clamp\(2\.3rem,min\(7\.4vw,8\.6vh\),6rem\)!important\}/, 'the other heroes\' limit is unchanged');
});

test('mapRules leaves @font-face and @keyframes alone and keeps the CSS otherwise byte-for-byte', () => {
  const css = '@font-face{font-family:X;src:url(x.woff2)}@keyframes k{from{opacity:0}to{opacity:1}}a{color:red}';
  assert.equal(mapRules(css, (_s, b) => b), css);
  assert.equal(mapRules(css, (s, b) => (s === 'a' ? 'color:blue' : b)), css.replace('color:red', 'color:blue'));
  assert.ok(load(`<div>${mapRules('x{y:z}', (_s, b) => b)}</div>`).root().text().includes('x{y:z}'));
});

test('versioned: a page made with kits 1-3 renders with the original type hero; kit 4 pages (new jobs) get the fix', async () => {
  const { kitCss, KIT_VERSION, TYPE_HERO_CSS, TYPE_HERO_CSS_V1 } = await import('../src/splash/kit.js');
  const { compileSplash } = await import('../src/splash/build.js');
  const { splashFixtures } = await import('./splash-fixtures.js');
  assert.equal(KIT_VERSION, 7);
  for (const v of [1, 2, 3]) { assert.ok(kitCss(v).includes(TYPE_HERO_CSS_V1)); assert.ok(!kitCss(v).includes(TYPE_HERO_CSS)); }
  assert.match(TYPE_HERO_CSS_V1, /#hero\[data-rk-hero="type"\] \.rk-display,#hero\[data-rk-hero="type"\] h1\{font-size:clamp\(3rem,min\(12\.5vw,17vh\),11\.5rem\)/, 'the original rule, unchanged');
  assert.equal(kitCss(), kitCss(7)); assert.ok(kitCss(7).startsWith(kitCss(6)), 'kit 7 only adds to kit 6'); assert.ok(kitCss(4).includes(TYPE_HERO_CSS)); assert.ok(kitCss(5).startsWith(kitCss(4)), 'kit 5 adds to kit 4');
  assert.ok(kitCss(6).startsWith(kitCss(5)) && !kitCss(5).includes('data-rk-generated'), 'kit 6 only adds the generated-ground layer; kit 5 pages are unchanged');
  const fx = await splashFixtures();
  const code = fx.answer();
  const html = code.html.replace(/<section id="hero"[^>]*>[\s\S]*?<\/section>/, `<section id="hero" data-screen="hero" data-rk-hero="type"><div class="hero__grid"><h1 class="rk-display" data-copy="headline">Plumbing repairs across Austin</h1><p data-copy="subline">Leaks fixed.</p><a data-action="call">Call</a><div class="rk-hero__media"><div class="rk-frame"><img data-photo="g1"></div></div></div></section>`);
  const css = '.hero__grid{display:grid;grid-template-columns:1.4fr 1fr}#hero .rk-display{font-size:13rem}';
  const page = (kitVersion?: number) => load(compileSplash({ ...code, html, css }, fx.plan, fx.input, { id: 'sp_0000000000000001', mode: 'preview', kit: true, ...(kitVersion ? { kitVersion } : {}) }));
  const old = page(3), now = page(4), latest = page();
  assert.equal(old('#hero').attr('data-rk-composed'), undefined, 'a kit 3 page is not marked');
  assert.ok(old('style').text().includes('#hero .rk-display{font-size:13rem}'), 'a kit 3 page keeps its own CSS as made');
  assert.ok(old('#rk-kit').text().includes(TYPE_HERO_CSS_V1));
  for (const $ of [now, latest]) {
    assert.equal($('#hero').attr('data-rk-composed'), '');
    assert.ok($('style').text().includes('#hero .rk-display{font-size:min(13rem, var(--rk-type-cap))}'));
    assert.ok($('#rk-kit').text().includes(TYPE_HERO_CSS));
  }
});

test('a new splash job is made with the latest kit (7)', async () => {
  const { runSplashJob } = await import('../src/splash/jobs.js');
  const { splashFixtures } = await import('./splash-fixtures.js');
  const fx = await splashFixtures();
  const at = new Date().toISOString();
  const j = await runSplashJob({ id: 'sp_00000000000000k4', createdAt: at, updatedAt: at, placeId: 'PLACEtest', status: 'collecting', costUsd: 0, attempts: 0 },
    { transport: fx.fakeTransport().transport, review: false, images: false, direction: false, collect: async () => fx.plan, prepare: async () => fx.base });
  assert.equal(j.status, 'ready');
  assert.equal(j.kit, 7);
});
