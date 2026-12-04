import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import { fitsSplitHero, heroPlanFor, heroPlanProblems } from '../src/splash/hero-plan.js';
import { actionIcon, amenityIcon } from '../src/splash/icons.js';
import type { HeroEvidence } from '../src/splash/evidence.js';

// a synthetic branch: its page shows four photos; the chain shows one more
const photo = (id: string, width: number, height: number, notForHero?: string) => ({ id, url: `https://deskhub.example/img/${id}.jpg`, width, height, orientation: 'landscape' as const, uses: ['card', 'gallery'], alt: '', services: [], ...(notForHero ? { notForHero } : {}) });
const input = { photos: [photo('lounge', 918, 518), photo('corridor', 1000, 560), photo('portrait', 600, 900), photo('tiny', 480, 270), photo('chainwide', 1600, 900, 'chain-wide')] };
const ev = (branch: string | null): HeroEvidence => ({ branch, why: '', lines: [], limitations: [], excluded: { lines: [], photos: [] },
  photos: [...['lounge', 'corridor', 'portrait', 'tiny'].map((id) => ({ id, pages: [], from: 'branch' as const })), { id: 'chainwide', pages: [], from: 'chain' as const }] });

test('the hero plan: a branch page with a photo fit for a split leads with it; staff\'s choice first', () => {
  assert.equal(fitsSplitHero(photo('a', 918, 518)), true);
  assert.equal(fitsSplitHero(photo('b', 600, 900)), false, 'portrait');
  assert.equal(fitsSplitHero(photo('c', 480, 270)), false, 'too small for the photo column');
  assert.equal(fitsSplitHero(photo('d', 1600, 900, 'chain-wide')), false, 'not for the hero');
  const plan = heroPlanFor(input, ev('https://deskhub.example/spaces/elm/'))!;
  assert.deepEqual([plan.layout, plan.photo, plan.staffChoice, plan.candidates], ['split', 'corridor', false, ['lounge', 'corridor']], 'the largest branch photo that fits; never the chain\'s');
  const chosen = heroPlanFor(input, ev('https://deskhub.example/spaces/elm/'), 'lounge')!;
  assert.deepEqual([chosen.photo, chosen.staffChoice, chosen.ratio], ['lounge', true, '918 / 518']);
  assert.equal(heroPlanFor(input, ev('https://deskhub.example/spaces/elm/'), 'portrait')!.photo, 'corridor', 'a staff choice that does not fit is not used');
  assert.equal(heroPlanFor(input, ev(null)), null, 'a listing whose website is the whole site: no plan');
  assert.equal(heroPlanFor({ photos: [photo('tiny', 480, 270)] }, ev('https://deskhub.example/spaces/elm/')), null, 'no branch photo fits: no plan');
});

test('the plan is followed: a words-only hero, or one without a branch photo, is sent back', () => {
  const plan = heroPlanFor(input, ev('https://deskhub.example/spaces/elm/'), 'lounge')!;
  assert.match(heroPlanProblems('type', [], plan).join(' '), /split hero led by the branch's own photo.*not "type"/);
  assert.match(heroPlanProblems('split', ['corridor'], plan).join(' '), /staff-chosen branch photo lounge/);
  assert.deepEqual(heroPlanProblems('split', ['lounge'], plan), []);
  const free = heroPlanFor(input, ev('https://deskhub.example/spaces/elm/'))!;
  assert.deepEqual(heroPlanProblems('split', ['lounge'], free), [], 'without a staff choice any fitting branch photo may lead');
  assert.match(heroPlanProblems('split', ['chainwide'], free).join(' '), /one of the branch's own photos/);
  assert.deepEqual(heroPlanProblems('type', [], null), [], 'no plan: nothing asked');
});

test('the design direction is checked against the plan', async () => {
  const { directionProblems } = await import('../src/splash/direction.js');
  const plan = heroPlanFor(input, ev('https://deskhub.example/spaces/elm/'), 'lounge')!;
  const d: any = { visitor_goal: 'call', headline: { text: 'Coworking in Riverton', sources: ['address'] }, concept: 'A quiet room.', family: 'swiss',
    hero: { layout: 'type', composition: '', photo: null, photo_role: '' }, typography: { display: 'A', text: 'B', why: '' }, colours: { primary: '#000', accent: '#111', background: '#fff', text: '#000', mood: 'light', why: '' },
    sections: ['hero', 'cta'], pages: [], motion: { hero: 'subtle', section: null, why: '' } };
  const ctx: any = { input: { ...input, facts: { address: '1 Elm St, Riverton', name: 'Deskhub' }, ownLines: [] }, plan: { screen_plan: { screens: [{ screen: 'hero' }, { screen: 'cta' }] } }, layouts: ['split', 'type'], pages: [], recent: [], heroPlan: plan };
  assert.match(directionProblems(d, ctx).join(' '), /hero plan is a split hero/);
  assert.doesNotMatch(directionProblems({ ...d, hero: { ...d.hero, layout: 'split', photo: 'lounge' } }, ctx).join(' '), /hero plan|staff-chosen/);
});

test('kit 5: a split hero led by a landscape photo is marked for the balanced split; pages made with kit 4 are not', async () => {
  const { compileSplash } = await import('../src/splash/build.js');
  const { kitCss, BALANCED_SPLIT_CSS } = await import('../src/splash/kit.js');
  const { splashFixtures } = await import('./splash-fixtures.js');
  const fx = await splashFixtures();
  const code = fx.answer();
  const html = code.html.replace(/<section id="hero"[^>]*>[\s\S]*?<\/section>/, '<section id="hero" data-screen="hero" data-rk-hero="split"><div class="rk-container rk-hero__inner"><div class="rk-hero__copy"><h1 data-copy="headline">Plumbing repairs across Austin</h1><p data-copy="subline">Leaks fixed.</p><a data-action="call">Call</a></div><div class="rk-hero__media"><div class="rk-frame"><img data-photo="g1"></div></div></div></section>');
  const page = (kitVersion?: number) => load(compileSplash({ ...code, html }, fx.plan, fx.input, { id: 'sp_0000000000000001', mode: 'preview', kit: true, ...(kitVersion ? { kitVersion } : {}) }));
  const now = page(), old = page(4);
  assert.equal(now('#hero').attr('data-rk-shape'), 'landscape');
  assert.ok(now('style').text().includes('#hero{--rk-hero-ratio:1600 / 1200}'));
  assert.ok(now('#rk-kit').text().includes(BALANCED_SPLIT_CSS));
  assert.equal(old('#hero').attr('data-rk-shape'), undefined, 'a kit 4 page renders as it was made');
  assert.ok(!old('#rk-kit').text().includes(BALANCED_SPLIT_CSS));
  assert.ok(!kitCss(4).includes(BALANCED_SPLIT_CSS));
});

test('icons (proposal): only for verified actions and stated amenities, never decorative', () => {
  assert.equal(actionIcon('call'), 'phone');
  assert.equal(actionIcon('directions'), 'navigation');
  assert.equal(actionIcon('flyer'), undefined);
  assert.equal(amenityIcon('Meeting Rooms', true), 'presentation');
  assert.equal(amenityIcon('CCTV Covered', true), 'cctv');
  assert.equal(amenityIcon('Unlimited Tea/Coffee', true), 'coffee');
  assert.equal(amenityIcon('Power Backup', true), 'battery-charging');
  assert.equal(amenityIcon('Meeting Rooms', false), undefined, 'an amenity the business has not stated gets no icon');
  assert.equal(amenityIcon('A great community', true), undefined, 'no match: no icon');
});
