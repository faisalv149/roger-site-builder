import test from 'node:test';
import assert from 'node:assert/strict';
import { directionProblems, sitePagesFor, unsupportedPlaces, type DesignDirection, type RecentLook } from '../src/splash/direction.js';
import { heroProblems } from '../src/splash/hero.js';
import { subpageProblems } from '../src/splash/build.js';
import { tradeRow } from '../src/splash/playbook.js';
import type { FrontendInput } from '../src/studio/frontend/page.js';
import type { SplashPlan } from '../src/splash/collect.js';
import type { SplashCode } from '../src/splash/prompt.js';

const input = {
  business: { name: 'Ridgeline Plumbing' }, actions: [{ id: 'call', label: 'Call now', href: 'tel:+12175550100' }], colours: ['#1F4E79'], logo: undefined, services: [], items: [],
  facts: { name: 'Ridgeline Plumbing', address: '12 Oak St, Springfield, IL 62701', phone: '(217) 555-0100', hours: 'Monday: 8 AM – 5 PM', 'service-svc-drains': 'Drains', 'service-svc-heaters': 'Water heaters', 'service-svc-leaks': 'Leak repair' },
  ownLines: ['Fast drain repair in Springfield', 'Family plumbers since forever'],
  photos: [{ id: 'img_a', url: 'https://example.com/a.jpg', width: 1600, height: 1000, seen: 'a plumber at a sink', uses: [] }],
} as unknown as FrontendInput;
const plan = { screen_plan: { screens: [{ screen: 'hero' }, { screen: 'offer' }, { screen: 'where' }, { screen: 'cta' }] } } as unknown as SplashPlan;
const good: DesignDirection = {
  visitor_goal: 'book a plumber', headline: { text: 'Fast drain repair in Springfield', sources: ['line:0'] }, concept: 'Copper pipes and a calm blue.', family: 'swiss',
  hero: { layout: 'full', composition: 'words left over the photo', photo: 'img_a', photo_role: 'the work' },
  typography: { display: 'Archivo', text: 'Inter', why: 'sturdy' }, colours: { primary: '#1F4E79', accent: '#C77D2E', background: '#FFFFFF', text: '#111111', mood: 'light', why: 'brand' },
  sections: ['hero', 'offer', 'where', 'cta'], pages: ['services'], motion: { hero: 'subtle', section: null, why: 'calm' },
};
const pages = sitePagesFor(input, tradeRow('plumber'));
const ctx = { input, plan, layouts: ['full', 'split', 'type'], pages, recent: [] as RecentLook[] };

test('pages offered from the evidence: services (verified offerings) and visit', () => {
  assert.deepEqual(pages.map((p) => p.slug), ['services', 'visit']);
});

test('a sourced, specific direction passes; generic, unsourced, off-plan or repeated ones do not', () => {
  assert.deepEqual(directionProblems(good, ctx), []);
  const p = (d: Partial<DesignDirection>, c = ctx) => directionProblems({ ...good, ...d }, c).join(' ');
  assert.match(p({ headline: { text: 'Welcome to quality service', sources: ['name'] } }), /Generic wording/);
  assert.match(p({ headline: { text: 'Fast drain repair in Chicago', sources: ['line:0'] } }), /"Chicago", which its sources do not state/);
  assert.match(p({ headline: { text: 'Fast drain repair', sources: [] } }), /no sources/);
  assert.match(p({ hero: { ...good.hero, layout: 'collage' } }), /not one of hero_layouts_that_fit/);
  assert.match(p({ sections: ['offer', 'hero', 'where', 'cta'] }), /"hero" first/);
  assert.match(p({ pages: ['photos'] }), /not offered/);
  assert.match(p({}, { ...ctx, recent: [{ family: 'swiss', layout: 'full', display: 'Archivo', mood: 'light' }] }), /closely repeats a recent Roger page/);
});

test('places listed in the page\'s own words must be in the address or service area', () => {
  assert.deepEqual(unsupportedPlaces('Coworking spaces in Springfield, Peoria and Chicago', input), ['Peoria', 'Chicago']);
  assert.deepEqual(unsupportedPlaces('Plumbers in Springfield', input), []);
});

test('the site pages: each listed page is there, links every page and lists every offering', () => {
  const nav = '<header><a data-page="home">Home</a><a data-page="services">Services</a><a data-page="visit">Visit</a></header>';
  const code = { idea: '', design_tokens: {}, meta_description: '', css: '', fonts: [], html: '',
    pages: [{ slug: 'services', title: 'Services', html: `${nav}<main><h1>Services</h1><p data-fact="service-svc-drains"></p><a data-action="call">Call</a></main><footer></footer>` }] } as unknown as SplashCode;
  const e = subpageProblems(code, input, pages).join(' ');
  assert.match(e, /Write the visit page/);
  assert.match(e, /missing: service-svc-heaters, service-svc-leaks/);
});

test('the rendered hero: a giant headline that pushes the action off the first screen, and a thumbnail photo, are reported', () => {
  const kick = { width: 1440, layout: 'type', lines: 6, h1Height: 789, h1Px: 153, subPx: 20.8, actionBottom: 1155, limit: 900, photo: { w: 319, h: 237, pct: 6 } };
  const p = heroProblems(kick).join(' ');
  assert.match(p, /main action ends 255px below the first screen/);
  assert.match(p, /giant block \(6 lines/);
  assert.match(p, /thumbnail-sized/);
  assert.deepEqual(heroProblems({ width: 1440, layout: 'full', lines: 2, h1Height: 158, h1Px: 77, subPx: 21, actionBottom: 739, limit: 900, photo: { w: 1424, h: 900, pct: 95 } }), []);
  assert.match(heroProblems({ width: 1440, layout: 'split', lines: 3, h1Height: 200, h1Px: 77, subPx: 21, actionBottom: 700, limit: 900, photo: { w: 300, h: 200, pct: 5 } }).join(' '), /photo-led \(split\) but its photo shows at 300x200px/);
});
