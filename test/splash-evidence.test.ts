import test from 'node:test';
import assert from 'node:assert/strict';
import { applyHeroEvidence, foreignPlaces, heroEvidence, knownPlaces, type EvidenceAsset, type EvidencePage } from '../src/splash/evidence.js';
import { heroLayouts } from '../src/splash/jobs.js';
import { heroPhotoProblems } from '../src/splash/build.js';
import { branchKeyOf, pictureRank } from '../src/studio/stages.js';
import type { FrontendInput } from '../src/studio/frontend/page.js';
import type { SplashCode } from '../src/splash/prompt.js';

// a synthetic chain: Deskhub has a home page for the whole chain and a page per branch; the listing is the Elm Street branch
const HOME = 'https://deskhub.example/';
const ELM = 'https://deskhub.example/spaces/elm-street/';
const HARBOR = 'https://deskhub.example/spaces/harbor-point/';
const ADDRESS = '12 Elm St, Riverton, Springfield 62701';
const pages: EvidencePage[] = [
  { url: HOME, depth: 1, title: 'Coworking in Springfield, Shelbyville and Ogdenville | Deskhub', headings: [{ level: 1, text: 'Workspace for growing teams' }, { level: 2, text: 'Coworking in Springfield, Shelbyville and Ogdenville' }, { level: 2, text: 'Find the plan that fits your team' }] },
  { url: ELM, depth: 0, title: 'Deskhub Elm Street, Springfield', headings: [{ level: 2, text: 'Deskhub | Elm Street' }, { level: 1, text: 'A coworking space in Riverton, Springfield' }, { level: 3, text: 'Meeting rooms' }], locations: [{ address: { street: '12 Elm St, Riverton', city: 'Springfield', formatted: ADDRESS } }] },
  { url: HARBOR, depth: 1, title: 'Deskhub Harbor Point, Shelbyville', headings: [{ level: 1, text: 'A coworking space at Harbor Point in Shelbyville' }, { level: 2, text: 'Desks by the water' }], locations: [{ address: { street: '9 Harbor Rd', city: 'Shelbyville', formatted: '9 Harbor Rd, Shelbyville 62565' } }] },
];
const photo = (id: string, pages: string[], alt: string, width = 1600, height = 1000) => ({ id, url: `https://deskhub.example/img/${id}.jpg`, width, height, orientation: 'landscape' as const, uses: ['hero', 'card'], alt, services: [], pages });
const input = {
  business: { name: 'Deskhub', category: 'Coworking space', website: ELM, summary: null }, colours: ['#123456'], actions: [], services: [], items: [], story: null, notes: [],
  facts: { name: 'Deskhub', address: ADDRESS, phone: '(217) 555-0100' },
  ownLines: ['Workspace for growing teams', 'Coworking in Springfield, Shelbyville and Ogdenville', 'Find the plan that fits your team', 'Desks by the water'],
  photos: [
    photo('img_chain_cities', [HOME], 'Deskhub has spaces in Springfield, Shelbyville and Ogdenville', 1800, 1000),
    photo('img_harbor', [HARBOR], 'Desks by the water at Harbor Point'),
    photo('img_elm', [ELM], 'The Elm Street lounge'),
    photo('img_chain_plain', [HOME], 'Members at work', 900, 600),
  ],
} as unknown as FrontendInput;
const assets: EvidenceAsset[] = [
  { id: 'img_elm', pages: [ELM], outcome: 'usable' },
  { id: 'img_elm_2', pages: [ELM], outcome: 'not-probed', reason: 'not measured (over the download budget)' },
  { id: 'img_harbor', pages: [HARBOR], outcome: 'usable' },
];

test('a listing tied to one branch page: that page leads the hero; other places\' lines and photos are not its evidence', () => {
  const ev = heroEvidence({ website: ELM, address: ADDRESS, pages, assets, input });
  assert.equal(ev.branch, ELM);
  // the branch page's main heading first, then its other headings, then the chain's lines that speak only for this place
  assert.deepEqual(ev.lines.map((l) => [l.text, l.page]), [
    ['A coworking space in Riverton, Springfield', ELM], ['Deskhub | Elm Street', ELM], ['Meeting rooms', ELM],
    ['Workspace for growing teams', HOME], ['Find the plan that fits your team', HOME],
  ]);
  assert.deepEqual(ev.excluded.lines.map((l) => [l.text, l.why]), [
    ['Coworking in Springfield, Shelbyville and Ogdenville', 'names Shelbyville, Ogdenville, which is not in this listing\'s address'],
    ['Desks by the water', 'another branch\'s page (9 Harbor Rd, Shelbyville 62565)'],
  ]);
  // the branch has its own photo: only it may lead the hero; the chain's photos stay for the rest of the page
  assert.deepEqual(ev.photos.map((p) => [p.id, p.from]), [['img_elm', 'branch']]);
  assert.deepEqual(ev.excluded.photos.map((p) => p.id), ['img_chain_cities', 'img_harbor', 'img_chain_plain']);
  assert.match(ev.excluded.photos[1].why, /shown only on another branch's page/);
  assert.match(ev.excluded.photos[2].why, /chain-wide \(the branch page has its own photos to lead the hero\)/);
  // a branch picture the saved research never downloaded is reported, not used
  assert.match(ev.limitations.join(' '), /1 picture\(s\) on the branch page were never downloaded .*over the download budget.*img_elm_2/);
});

test('the evidence applied: branch lines first, other places\' photos left out of the page, chain-wide ones kept but never for the hero; facts untouched', () => {
  const ev = heroEvidence({ website: ELM, address: ADDRESS, pages, assets, input });
  const out = applyHeroEvidence(input, ev);
  assert.equal(out.ownLines[0], 'A coworking space in Riverton, Springfield');
  assert.ok(!out.ownLines.includes('Coworking in Springfield, Shelbyville and Ogdenville'));
  assert.deepEqual(out.photos.map((p) => p.id), ['img_elm', 'img_chain_plain'], 'another branch\'s photo and the one naming other cities are left out (never this branch\'s gallery)');
  assert.match(out.photos.find((p) => p.id === 'img_chain_plain')!.notForHero!, /chain-wide/);
  assert.ok(!out.photos.some((p) => p.id === 'img_harbor' || p.id === 'img_chain_cities'));
  const plain = out.photos.find((p) => p.id === 'img_chain_plain')!;
  assert.match(plain.notForHero!, /chain-wide/);
  assert.deepEqual(out.facts, input.facts, 'unrelated facts are preserved');
  // the 1800px chain photo naming other cities no longer makes a full-photo hero possible
  assert.deepEqual(heroLayouts(input), ['full', 'split', 'marquee', 'collage', 'type']);
  // only the branch's photo may lead the hero: no longer enough for a collage
  assert.deepEqual(heroLayouts(out), ['full', 'split', 'marquee', 'type']);
  const hero = (id: string) => ({ html: `<section id="hero"><img data-photo="${id}"></section>` }) as unknown as SplashCode;
  assert.match(heroPhotoProblems(hero('img_chain_plain'), out).join(' '), /Photo img_chain_plain is not this listing's .*chain-wide/);
  assert.deepEqual(heroPhotoProblems(hero('img_elm'), out), []);
  assert.match(heroPhotoProblems(hero('img_chain_plain'), out).join(' '), /chain-wide/);
});

test('a branch with no photo of its own: a plain chain-wide photo may still lead; other places\' photos may not', () => {
  const noBranch = { ...input, photos: input.photos.filter((p) => p.id !== 'img_elm') };
  const ev = heroEvidence({ website: ELM, address: ADDRESS, pages, assets, input: noBranch });
  assert.deepEqual(ev.photos.map((p) => [p.id, p.from]), [['img_chain_plain', 'chain']]);
  assert.deepEqual(ev.excluded.photos.map((p) => p.id), ['img_chain_cities', 'img_harbor']);
  assert.match(ev.limitations.join(' '), /No usable photo comes from the branch page itself/);
});

test('a listing whose website is the whole site (its home page), or has none: nothing changes', () => {
  for (const website of [HOME, undefined]) {
    const ev = heroEvidence({ website, address: ADDRESS, pages, assets, input });
    assert.equal(ev.branch, null);
    assert.equal(applyHeroEvidence(input, ev), input);
  }
});

test('places named in words: lists after "in", checked against the listing\'s address', () => {
  assert.deepEqual(foreignPlaces('Coworking in Springfield, Shelbyville and Ogdenville', ADDRESS), ['Shelbyville', 'Ogdenville']);
  assert.deepEqual(foreignPlaces('A coworking space in Riverton, Springfield', ADDRESS), []);
  // with the places the saved pages know, a capitalised phrase is not a place unless it is one, or is listed beside one
  const known = knownPlaces(pages, ADDRESS);
  assert.deepEqual(foreignPlaces('Start your membership in Three Simple Steps', ADDRESS, known), []);
  assert.deepEqual(foreignPlaces('Desks in Shelbyville', ADDRESS, known), ['Shelbyville']);
  assert.deepEqual(foreignPlaces('Coworking in Springfield, Shelbyville and Ogdenville', ADDRESS, known), ['Shelbyville', 'Ogdenville']);
});

test('the crawl downloads a branch page\'s pictures first, within the same budget', () => {
  assert.equal(branchKeyOf(HOME), undefined, 'a home page is not a branch');
  assert.ok(branchKeyOf(ELM));
  const pics = [
    ...Array.from({ length: 40 }, (_, i) => ({ id: `chain${i}`, rank: pictureRank({ service: false, role: 'hero', onBranch: false }) })),
    { id: 'branch-content', rank: pictureRank({ service: false, role: 'content', onBranch: true }) },
  ];
  const budget = [...pics].sort((a, b) => a.rank - b.rank).slice(0, 40);
  assert.equal(budget[0].id, 'branch-content');
  assert.equal(budget.length, 40, 'the budget is not raised');
});

test('under the page input\'s photo cap, a listing\'s branch page keeps its photos first; a home-page website is not a branch', async () => {
  const { preferFirst } = await import('../src/studio/frontend/jobs.js');
  const { branchPageOf } = await import('../src/splash/jobs.js');
  const many = [...Array.from({ length: 16 }, (_, i) => ({ id: `chain${i}`, pages: [HARBOR] })), { id: 'elm-a', pages: [ELM] }, { id: 'elm-b', pages: ['https://deskhub.example/spaces/elm-street'] }];
  assert.deepEqual(preferFirst(many, ELM).slice(0, 16).map((p) => p.id).slice(0, 3), ['elm-a', 'elm-b', 'chain0'], 'the branch page\'s photos make the cut (with or without the trailing slash)');
  assert.equal(preferFirst(many, undefined), many);
  const plan = (website: string) => ({ fact_sheet: [{ field: 'website', value: website, source: 'google' }] }) as any;
  assert.equal(branchPageOf(plan(ELM)), ELM);
  assert.equal(branchPageOf(plan(HOME)), undefined);
});

test('the crawl\'s 40-picture budget: a branch page\'s pictures are downloaded first and the total never exceeds the cap', async () => {
  const { pickDownloads } = await import('../src/studio/stages.js');
  const chain = Array.from({ length: 50 }, (_, i) => ({ url: `https://deskhub.example/img/chain-${String(i).padStart(2, '0')}.jpg`, rank: pictureRank({ service: i < 5, role: 'hero', onBranch: false }) }));
  const branch = Array.from({ length: 8 }, (_, i) => ({ url: `https://deskhub.example/img/elm-${i}.jpg`, rank: pictureRank({ service: false, role: 'content', onBranch: true }) }));
  const picked = pickDownloads([...chain, ...branch], 40);
  assert.equal(picked.length, 40, 'the cap holds: 58 wanted, 40 downloaded');
  assert.deepEqual(picked.slice(0, 8).map((p) => p.url), branch.map((p) => p.url), 'all eight branch pictures come first');
  assert.equal(picked.filter((p) => p.url.includes('/elm-')).length, 8);
  assert.equal(picked.filter((p) => p.url.includes('/chain-')).length, 32, 'the chain fills only what is left');
  assert.equal(pickDownloads([...chain, ...branch], 6).length, 6);
});
