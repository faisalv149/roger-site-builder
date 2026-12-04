import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// a scratch data folder, set before any module that reads settings loads
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-hero-comp-'));
Object.assign(process.env, { MOCK: '1', CLAUDE_CLI: '0', ANTHROPIC_API_KEY: '', DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out') });

const hc = await import('../src/splash/hero-composition.js');
type Ev = Parameters<typeof hc.planHeroComposition>[0];
type Ph = Ev['photos'][number];

const photo = (id: string, width: number, height: number, seen: string, extra: Partial<Ph> = {}): Ph =>
  ({ id, url: `google-listing:PLACE#${id}`, width, height, orientation: width >= height ? 'landscape' : 'portrait', uses: ['hero', 'card'], alt: 'Photo from Google Maps', seen, seenKind: 'place', services: [], fp: `fp-${id}`, ...extra }) as Ph;
const ev = (over: Partial<Ev> = {}): Ev => ({
  name: 'Test Business', category: null, city: null, trade: { row: 'general', family: 'service', calm: false },
  actions: [{ id: 'call', label: 'Call' }, { id: 'directions', label: 'Directions' }], primary: 'call',
  photos: [], colours: ['#1F6F5C'], headline: 'A good headline for a local business', preferred: null, ...over,
});

// three businesses like the saved ones (sanitized): a barber with a big interior photo, a bakery with three named cakes,
// a coworking space whose only photo is under staff review
const barber = ev({ name: 'Corner Barber', category: 'Barber shop', trade: { row: 'barber', family: 'grooming', calm: false }, actions: [{ id: 'call', label: 'Call' }, { id: 'text', label: 'Send a text' }, { id: 'directions', label: 'Directions' }],
  photos: [photo('p1', 4080, 3072, 'Barbershop interior with three barber chairs and mirrors'), photo('p2', 1200, 1600, 'A barber cutting a client\'s hair')],
  preferred: { layout: 'full', photo: 'p1', source: 'art-director:hero' } });
const bakery = ev({ name: 'Sweet Cakes', category: 'Bakery', trade: { row: 'bakery', family: 'food', calm: false }, actions: [{ id: 'order', label: 'Order' }, { id: 'call', label: 'Call' }], primary: 'order',
  photos: [photo('c1', 1200, 1500, 'A three-tier white wedding cake with roses'), photo('c2', 1200, 1200, 'Chocolate drip birthday cake'), photo('c3', 1080, 1350, 'Box of pastel cupcakes')],
  preferred: { layout: 'collage', photo: 'c1', source: 'art-director:hero' } });
const cowork = ev({ name: 'Launch Space', category: 'Coworking space', trade: { row: 'coworking', family: 'workspace', calm: false }, colours: [], actions: [{ id: 'book', label: 'Book a tour' }, { id: 'call', label: 'Call' }], primary: 'book',
  photos: [photo('l1', 2000, 1300, 'Lounge with sofas', { notForHero: 'not for the hero (staff)' })], preferred: { layout: 'full', photo: 'l1', source: 'art-director:hero' } });

test('the plan follows the evidence: a large cleared photo of the place fills the screen; three named photos make a collage; no photo gives a graphic field', () => {
  const a = hc.planHeroComposition(barber), b = hc.planHeroComposition(bakery), c = hc.planHeroComposition(cowork);
  assert.deepEqual([a.composition, a.kit, a.nav.treatment, a.image.source, a.image.photos.map((p) => p.id)], ['full-image', { hero: 'full', nav: 'over' }, 'overlay', 'business-photo', ['p1']]);
  assert.deepEqual([b.composition, b.kit, b.nav.treatment, b.image.photos.length], ['editorial-collage', { hero: 'collage', nav: 'minimal' }, 'minimal-menu', 3]);
  assert.ok(b.image.photos.every((p) => p.caption), 'each collage photo is captioned with its verified subject');
  assert.deepEqual([c.composition, c.kit, c.nav.treatment, c.image.source, c.image.photos], ['centered-graphics', { hero: 'type', nav: 'float' }, 'floating-group', 'generated-art', []]);
  assert.equal(c.tone, 'technical');
  assert.match(c.why.join(' '), /l1 is not cleared/, 'it says why the Art Director\'s photo is not used');
  for (const [p, e] of [[a, barber], [b, bakery], [c, cowork]] as const) {
    assert.deepEqual(hc.heroPlanProblems(p, e), [], p.composition);
    assert.equal(p.cta.primary, e.primary);
    assert.ok(p.why.length >= 2 && p.headline.max_lines.desktop <= 3 && p.headline.max_lines.phone <= 4);
    assert.ok(p.css_fallback.description && p.css_fallback.colours.length, 'every plan has a designed fallback');
  }
  assert.equal(a.cta.secondary, 'directions');
});

test('a calm business with no photo is type-led (no generated art); one usable photo is a split; the choice never depends on other jobs', () => {
  const calm = hc.planHeroComposition(ev({ trade: { row: 'counselling', family: 'care', calm: true } }));
  assert.deepEqual([calm.composition, calm.image.source, calm.art, calm.kit.nav], ['type-led', 'css-fallback', null, 'solid']);
  const one = hc.planHeroComposition(ev({ photos: [photo('s1', 1200, 900, 'Freshly fitted kitchen tap')] }));
  assert.deepEqual([one.composition, one.image.photos.map((p) => p.id), one.image.frame_ratio], ['split', ['s1'], '4:3']);
  assert.deepEqual(hc.planHeroComposition(barber), hc.planHeroComposition(barber), 'the same evidence gives the same plan');
});

test('photos that cannot lead are never planned: people, notForHero, no known subject, too small', () => {
  const p = hc.planHeroComposition(ev({ photos: [
    photo('x1', 2400, 1600, 'Two staff members smiling at the counter'), photo('x2', 2400, 1600, 'Shop interior', { notForHero: 'not for the hero (staff)' }),
    photo('x3', 2400, 1600, ''), photo('x4', 500, 400, 'Shop interior'),
  ] }));
  assert.deepEqual(p.image.photos, []);
  assert.notEqual(p.image.source, 'business-photo');
});

test('the plan\'s checks: uncleared photos, art that depicts the business or text, art that was sent, a missing fallback', () => {
  const c = hc.planHeroComposition(cowork);
  const bad = structuredClone(c);
  bad.art!.prompt = 'A bright coworking lounge with people at laptops and the words LAUNCH SPACE';
  bad.art!.sent = true as false;
  bad.css_fallback.description = '';
  const e = hc.heroPlanProblems(bad, cowork).join(' | ');
  assert.match(e, /abstract or illustrative only/);
  assert.match(e, /asks for text/);
  assert.match(e, /planned only/);
  assert.match(e, /CSS fallback/);
  const b = structuredClone(hc.planHeroComposition(barber));
  b.image.photos = [{ id: 'p2', caption: null }];
  assert.match(hc.heroPlanProblems(b, barber).join(' '), /p2 is not a cleared photo/);
  // a negated "no people" in the art prompt is not a request for people
  assert.match(c.art!.prompt, /abstract/i);
  assert.match(c.art!.negative, /No people/);
  assert.equal(c.art!.estimated_usd, 0.015);
  assert.deepEqual([c.art!.generation_calls, c.art!.sent, c.art!.status], [0, false, 'planned']);
});

test('the generator is told the plan as markup, and the page is checked against it', () => {
  const b = hc.planHeroComposition(bakery);
  const note = JSON.parse(hc.heroCompositionNote(b));
  assert.equal(note.hero['data-rk-comp'], 'editorial-collage');
  assert.equal(note.header['data-rk-nav'], 'minimal');
  assert.match(note.markup, /data-rk-side="a"/);
  const good = `<header data-rk-nav="minimal"></header><main><section id="hero" data-rk-hero="collage" data-rk-comp="editorial-collage"><div class="rk-side" data-rk-side="a"><img data-photo="c1"><img data-photo="c2"></div><div class="rk-hero__copy"><h1>x</h1><a data-action="order">Order</a></div><div class="rk-side" data-rk-side="b"><img data-photo="c3"></div></section></main>`;
  assert.deepEqual(hc.heroCodeProblems({ html: good }, b), []);
  const wrong = good.replace('data-rk-nav="minimal"', 'data-rk-nav="solid"').replace('<img data-photo="c3">', '').replace('data-action="order"', 'data-action="call"');
  const e = hc.heroCodeProblems({ html: wrong }, b).join(' | ');
  assert.match(e, /data-rk-nav="minimal"/); assert.match(e, /photo c3/); assert.match(e, /main action/);
  const c = hc.planHeroComposition(cowork);
  const art = hc.heroCodeProblems({ html: '<header data-rk-nav="float"></header><section id="hero" data-rk-hero="type" data-rk-comp="centered-graphics"><h1>x</h1><a data-action="book">Book</a><img data-photo="l1"></section>' }, c).join(' | ');
  assert.match(art, /no <img>/); assert.match(art, /data-rk-generated="hero-art"/);
});

test('kit 7 adds the composition CSS for new pages only; kit 6 and older pages are unchanged; the plan\'s measures are injected only at kit 7', async () => {
  const { kitCss, KIT7_CSS, HERO_COMP_KIT } = await import('../src/splash/kit.js');
  const { compileSplash } = await import('../src/splash/build.js');
  const { splashFixtures, followHeroPlan } = await import('./splash-fixtures.js');
  assert.equal(HERO_COMP_KIT, 7);
  assert.ok(kitCss(7).endsWith(KIT7_CSS) && kitCss(7).startsWith(kitCss(6)));
  for (const v of [1, 4, 5, 6]) assert.doesNotMatch(kitCss(v), /data-rk-comp[]=]/, `kit ${v}`);
  const fx = await splashFixtures();
  const plan = hc.planHeroComposition({ ...cowork, actions: [{ id: 'call', label: 'Call' }], primary: 'call' });
  const code = followHeroPlan(fx.answer(), `HERO COMPOSITION (follow it exactly): ${hc.heroCompositionNote(plan)}\n`);
  const page = (kitVersion: number) => load(compileSplash(code, fx.plan, fx.input, { id: 'sp_0000000000000007', mode: 'preview', kit: true, kitVersion, heroComposition: plan }));
  const now = page(7), old = page(6);
  assert.match(now('style[data-rk-hero-plan]').text(), /--rk-h1-d:\d+px;--rk-h1-p:\d+px;--rk-h-ch:20ch/);
  assert.match(now('style[data-rk-hero-plan]').text(), /--rk-art-a:#6D5DFC/, 'a business with no colours gets the tone\'s');
  assert.equal(old('style[data-rk-hero-plan]').length, 0, 'a kit 6 page gets no plan measures');
  assert.doesNotMatch(old('#rk-kit').text(), /data-rk-comp[]=]/);
  assert.equal(now('#hero').attr('data-rk-comp'), 'centered-graphics');
});

test('the rendered check runs at 1440 and 390 in each mode and reports against the plan', { timeout: 180_000 }, async (t) => {
  const { screenshotsAvailable } = await import('../src/render/og.js');
  if (!screenshotsAvailable()) return t.skip('no browser here');
  const { assessHeroComposition, HERO_CHECK_MODES } = await import('../src/splash/hero-check.js');
  const { compileSplash } = await import('../src/splash/build.js');
  const { splashFixtures, followHeroPlan } = await import('./splash-fixtures.js');
  const fx = await splashFixtures();
  const plan = hc.planHeroComposition({ ...cowork, actions: [{ id: 'call', label: 'Call' }], primary: 'call' });
  const code = followHeroPlan(fx.answer(), `HERO COMPOSITION (follow it exactly): ${hc.heroCompositionNote(plan)}\n`);
  const html = compileSplash(code, fx.plan, fx.input, { id: 'sp_0000000000000007', mode: 'preview', kit: true, kitVersion: 7, heroComposition: plan });
  const r = await assessHeroComposition(html, plan);
  assert.equal(r.ran, true);
  assert.deepEqual(r.runs.map((x) => `${x.width}-${x.mode}`), [1440, 390].flatMap((w) => HERO_CHECK_MODES.map((m) => `${w}-${m}`)));
  for (const run of r.runs) {
    assert.equal(run.metrics.horizontal_scroll, false, `${run.width} ${run.mode}`);
    assert.equal(run.metrics.photo_share_of_first_screen, 0, 'no photo in a hero planned without one');
    assert.equal(run.metrics.header?.nav, 'float');
    assert.ok(run.metrics.text_lines > 0);
  }
  // a planned photo the page leaves out is reported (the balance the plan expects is checked on what renders)
  const barberPlan = hc.planHeroComposition(barber);
  const miss = await assessHeroComposition(html, barberPlan, { modes: ['normal'] });
  assert.match(miss.problems.join(' '), /the hero's photo shows on only 0%/);
});
