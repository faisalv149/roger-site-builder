import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// the AI usage ledger and answer cache go to a throwaway store, never data/
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-art-director-'));
Object.assign(process.env, { MOCK: '1', CLAUDE_CLI: '0', ANTHROPIC_API_KEY: '', DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out') });

const ad = await import('../src/splash/art-director.js');
const { schemaErrors } = await import('../src/studio/concepts/schema-compat.js');
const { CostLedger } = await import('../src/studio/concepts/ai.js');
const { higgsfieldEstimator } = await import('../scripts/higgsfield/client.js');
type ArtDirection = import('../src/splash/art-director.js').ArtDirection;
type Ctx = import('../src/splash/art-director.js').ArtDirectorContext;
type AiTransport = import('../src/studio/concepts/ai.js').AiTransport;

// a synthetic Google-only barber: no booking action, one interior photo, one person photo, one photo with no description
const photo = (id: string, width: number, height: number, alt: string) => ({ id, url: `https://example.test/${id}.jpg`, width, height, orientation: 'landscape' as const, uses: ['card', 'gallery'], alt, services: [] });
const PHOTOS = [photo('chairs', 4000, 3000, 'Barbershop interior with three barber chairs'), photo('cut', 700, 1500, 'Side view of a short haircut and trimmed beard'), photo('mystery', 1600, 1000, 'gallery photo number 3')];
function ctx(over: Partial<Ctx> = {}, photos = PHOTOS): Ctx {
  const input = {
    business: { name: 'Elm Street Barbers', category: 'Barber shop', website: null },
    colours: ['#1F3A5F'], facts: { name: 'Elm Street Barbers', address: '12 Elm St, Springfield, IL 62701', phone: '(217) 555-0100', hours: 'Tuesday: 8 AM – 5 PM' },
    actions: [{ id: 'call', label: 'Call now', kind: 'call' }, { id: 'directions', label: 'Get directions', kind: 'directions' }, { id: 'text', label: 'Send a text', kind: 'site' }],
    photos, ownLines: ['Walk-ins welcome'], services: [], items: [], story: null, notes: [],
  };
  const plan = {
    trade: { row: 'barber', confidence: 0.95 }, fact_sheet: [{ field: 'rating' }, { field: 'hours' }],
    screen_plan: { screens: ['hero', 'expect', 'where', 'cta'].map((screen) => ({ screen, label: screen, content: `the ${screen} screen` })), merged: [], dropped: [] },
  };
  return { plan: plan as never, input: input as never, heroPlan: null, reviews: [], pages: [{ slug: 'visit', label: 'Visit', purpose: 'where and when' }], ...over };
}
function good(): ArtDirection {
  return {
    customer_action: { primary: 'call', secondary: ['directions'], why: 'No booking link is offered; a call is how customers get a chair.', sources: ['action:call', 'line:0', 'fact:hours'] },
    concept: { name: 'Three chairs, open door', idea: 'The page is built around the shop\'s own room of three chairs. It says walk-ins are welcome and puts the call first.', sources: ['photo:chairs', 'line:0'] },
    headline: { text: 'Walk-ins welcome at Elm Street Barbers', sources: ['line:0', 'fact:name'], desktop_px: 64, phone_px: 36, max_lines_desktop: 2, max_lines_phone: 3 },
    hero: {
      layout: 'full', photo: 'chairs', photo_role: 'Shows the shop interior and its barber chairs.',
      desktop: { composition: 'The photo fills the first screen; the words and Call sit lower left on a shade.', photo_share: 1, frame_ratio: '16:9' },
      phone: { composition: 'The photo as a band, then the words and Call.', photo_position: 'first', frame_ratio: '4:3' },
      sources: ['photo:chairs', 'action:call'],
    },
    assets: [
      { id: 'a1', kind: 'evidence-photo', use: 'hero', photo: 'chairs', brief: 'The shop interior with its barber chairs, as photographed.', decorative: false },
      { id: 'a2', kind: 'abstract-css', use: 'thin rules between screens', photo: null, brief: 'A 2px navy rule with a small off-white dot.', decorative: true },
    ],
    type: { display: 'Oswald', text: 'Source Sans 3', scale: 'A tall condensed headline over plain body text.', why: 'The shop\'s short name suits a condensed face.', sources: ['fact:name'] },
    navigation: { header: 'over', items: [{ label: 'Hours', target: '#where' }, { label: 'Visit', target: 'page:visit' }, { label: 'Call', target: 'action:call' }], persistent_action: 'call', phone: 'dock', why: 'Four screens need little navigation; the call stays in reach.', sources: ['action:call', 'screen:where', 'page:visit'] },
    sections: [
      { screen: 'hero', ground: 'photo', weight: 'lead', why: 'The room leads.', sources: ['photo:chairs'] },
      { screen: 'expect', ground: 'plain', weight: 'full', why: 'Walk-ins are explained.', sources: ['line:0'] },
      { screen: 'where', ground: 'generated', weight: 'compact', why: 'The address and hours on a soft ground.', sources: ['fact:address', 'fact:hours'] },
      { screen: 'cta', ground: 'brand', weight: 'compact', why: 'The call again.', sources: ['action:call', 'brand:colours'] },
    ],
    motion: { hero: 'subtle', section: { screen: 'where', treatment: 'subtle' }, reduced_motion: 'Everything is shown at once with no movement.', why: 'A calm shop.' },
    higgsfield: { screen: 'where', use: 'a soft ground behind the hours and address', prompt: 'A soft diagonal wash of deep navy into warm cream, fine paper grain, gentle light falloff from the top left.', aspect_ratio: '21:9', why: 'The brand navy, quiet enough to carry small text.', sources: ['brand:colours'] },
    fallback: { hero: 'A navy ground with the name, hours and the Call button.', assets: 'Until the Higgsfield image exists, the where screen is a flat navy tint.', live_google: 'The hours line is hidden; the call stays.' },
    risks: [
      { risk: 'The only photos are from Google; one is of a person.', mitigation: 'The person photo is never used to lead.', sources: ['photo:cut'] },
      { risk: 'No booking: the trade usually books.', mitigation: 'Call is primary; nothing implies online booking.', sources: ['trade:main_action', 'action:call'] },
    ],
  };
}
const has = (errs: string[], re: RegExp) => assert.ok(errs.some((e) => re.test(e)), `expected a problem matching ${re}; got:\n${errs.join('\n')}`);

test('a plan built from the evidence passes the schema and every check; its source ids all resolve', () => {
  const p = good();
  assert.deepEqual(schemaErrors(ad.ART_DIRECTION_SCHEMA, p), []);
  assert.deepEqual(ad.artDirectionProblems(p, ctx()), []);
  const used = ad.sourcesUsed(p, ctx());
  assert.ok(used.length >= 10 && used.every((u) => u.is), 'each cited id says what it is');
  assert.ok(['photo:chairs', 'action:call', 'line:0', 'brand:colours'].every((id) => used.some((u) => u.id === id)));
});

test('the schema: required fields (headline, proportions, Higgsfield brief), enums and no extra fields', () => {
  const p = good() as unknown as Record<string, unknown>;
  for (const k of ['headline', 'higgsfield', 'risks']) assert.ok(schemaErrors(ad.ART_DIRECTION_SCHEMA, { ...p, [k]: undefined }).length, `${k} is required`);
  assert.ok(schemaErrors(ad.ART_DIRECTION_SCHEMA, { ...p, theme: 'retro' }).length, 'no extra fields (no free "theme")');
  assert.ok(schemaErrors(ad.ART_DIRECTION_SCHEMA, { ...p, higgsfield: { ...good().higgsfield, aspect_ratio: '5:2' } }).length, 'only ratios the model takes');
  assert.ok(schemaErrors(ad.ART_DIRECTION_SCHEMA, { ...p, assets: [{ ...good().assets[0], kind: 'stock-photo' }] }).length, 'no stock photos');
});

test('references may use the brief\'s prefixed ids; the plan is returned in one form', () => {
  const p = good();
  p.customer_action = { ...p.customer_action, primary: 'action:call', secondary: ['action:directions'] };
  p.hero.photo = 'photo:chairs';
  p.navigation = { ...p.navigation, persistent_action: 'action:call', items: [{ label: 'Hours', target: '#screen:where' }, { label: 'Visit', target: 'page:visit' }] };
  p.sections = p.sections.map((s) => ({ ...s, screen: `screen:${s.screen}` }));
  p.higgsfield.screen = 'screen:where';
  assert.deepEqual(ad.artDirectionProblems(p, ctx()), []);
  const n = ad.normalizeArtDirection(p);
  assert.deepEqual([n.customer_action.primary, n.hero.photo, n.navigation.items[0].target, n.sections[0].screen, n.higgsfield.screen], ['call', 'chairs', '#where', 'hero', 'where']);
});

test('evidence grounding: unknown ids, trade-only reasons, an unoffered action and an unsourced headline are refused', () => {
  const p = good();
  p.concept.sources = ['trade:first_screen', 'screen:hero'];
  p.type.sources = ['fact:slogan'];
  p.customer_action = { primary: 'book', secondary: [], why: 'Barbers book.', sources: ['trade:main_action'] };
  p.headline = { ...p.headline, text: 'Fades in Downtown Springfield since 1998', sources: ['fact:address'] };
  const errs = ad.artDirectionProblems(p, ctx());
  has(errs, /concept: cite at least one of the business's own/);
  has(errs, /type\.sources "fact:slogan" are not source ids/);
  has(errs, /customer_action\.primary "book" is not one of this business's actions/);
  has(errs, /The headline names "Downtown", which its sources do not state/);
  has(errs, /The headline has the number\(s\) 1998/);
  // a headline whose words are all in its sources passes ("Springfield" is in the address fact)
  const q = good();
  q.headline = { ...q.headline, text: 'Elm Street Barbers, Springfield', sources: ['fact:name', 'fact:address'] };
  assert.deepEqual(ad.artDirectionProblems(q, ctx()), []);
});

test('unsupported image claims: a photo is described only by its own description or staff notes', () => {
  const p = good();
  p.hero.photo_role = 'Shows a barber giving a haircut to a smiling customer.';
  has(ad.artDirectionProblems(p, ctx()), /hero\.photo_role says chairs shows people \("customer"\), a haircut \("haircut"\)/);
  // a photo with no description supports no claim at all
  const q = good();
  q.assets.push({ id: 'a3', kind: 'evidence-photo', use: 'the expect screen', photo: 'mystery', brief: 'A wedding cake on the counter.', decorative: false });
  q.risks.push({ risk: 'One photo has no description.', mitigation: 'Staff look at it first.', sources: ['photo:mystery'] });
  has(ad.artDirectionProblems(q, ctx()), /asset a3 says mystery shows a counter|asset a3 says mystery shows a cake/);
  has(ad.artDirectionProblems(q, ctx()), /\(its subject is unknown\)/);
  // staff notes are evidence: what they say the photo shows may be said
  const r = good();
  r.assets.push({ id: 'a3', kind: 'evidence-photo', use: 'the expect screen', photo: 'mystery', brief: 'A group in the lounge (per staff notes).', decorative: false });
  r.risks.push({ risk: 'This photo shows people and has an open review.', mitigation: 'Hold it until staff confirm.', sources: ['photo:mystery'] });
  assert.deepEqual(ad.artDirectionProblems(r, ctx({ reviews: [{ id: 'mystery', reason: 'People: shows a group in the lounge; staff to confirm.' }] })), []);
  // what a text rules out is not a claim
  const s = good();
  s.hero.photo_role = 'Shows the shop interior and its chairs, with no people in view.';
  assert.deepEqual(ad.artDirectionProblems(s, ctx()), []);
  // abstract assets and the Higgsfield prompt never depict the business's premises, products or people
  const t = good();
  t.assets[1].brief = 'A soft gradient evoking the shop interior with barber chairs.';
  t.higgsfield.prompt = 'A cosy barbershop interior with leather chairs and a smiling barber.';
  const errs = ad.artDirectionProblems(t, ctx());
  has(errs, /asset a2 \(abstract-css\) says "interior"/);
  has(errs, /higgsfield\.prompt asks for "interior"/);
  const u = good();
  u.higgsfield.prompt = 'Deep navy grain with a warm amber glow. No people, no text, no buildings.';
  assert.deepEqual(ad.artDirectionProblems(u, ctx()), [], 'negatives in a prompt are not requests');
  u.higgsfield.prompt = 'Deep navy grain with a warm amber glow, calm open space on the left for overlaid text.';
  assert.deepEqual(ad.artDirectionProblems(u, ctx()), [], 'room for text is not text in the image');
  u.higgsfield.prompt = 'Deep navy grain with the shop logo in gold lettering.';
  has(ad.artDirectionProblems(u, ctx()), /higgsfield\.prompt asks for "logo"/);
});

test('missing-photo fallbacks: a business with no usable photo gets a type hero; a fallback never uses a bad photo or the generated image', () => {
  // no usable photos (only a person photo): the only layout is type, and a type plan works with no photo at all
  const none = ctx({}, [PHOTOS[1]]);
  assert.deepEqual(ad.layoutsThatFit(none.input), ['type']);
  const typePlan = good();
  typePlan.hero = { layout: 'type', photo: null, photo_role: 'No photo: the name and hours lead.', desktop: { composition: 'Words centred, Call below.', photo_share: 0, frame_ratio: null }, phone: { composition: 'Words, then Call.', photo_position: 'none', frame_ratio: null }, sources: ['fact:name', 'action:call'] };
  typePlan.assets = typePlan.assets.filter((a) => a.kind !== 'evidence-photo');
  typePlan.concept.sources = ['line:0', 'fact:name'];
  typePlan.navigation.header = 'solid';
  typePlan.sections[0] = { screen: 'hero', ground: 'plain', weight: 'lead', why: 'Words lead.', sources: ['fact:name'] };
  assert.deepEqual(ad.artDirectionProblems(typePlan, none), []);
  const split = good();
  split.hero = { ...split.hero, layout: 'split', photo: 'cut', desktop: { ...split.hero.desktop, photo_share: 0.5, frame_ratio: '1:2' } };
  has(ad.artDirectionProblems(split, none), /hero\.layout "split" is not one of hero_layouts_that_fit \(type\)/);
  // the hero fallback: never the person photo, never the failed hero photo, never the generated image
  const f1 = good(); f1.fallback.hero = 'Show cut instead.';
  has(ad.artDirectionProblems(f1, ctx()), /fallback\.hero uses cut, which may not lead the hero: its subject is a person/);
  const f2 = good(); f2.fallback.hero = 'If chairs cannot load, a navy ground carries the name, hours and Call.';
  assert.deepEqual(ad.artDirectionProblems(f2, ctx()), [], 'naming the photo that failed is not using it');
  const f3 = good(); f3.fallback.hero = 'Show the Higgsfield texture behind the name.';
  has(ad.artDirectionProblems(f3, ctx()), /must not rely on the Higgsfield image/);
  const f4 = good(); f4.fallback.hero = 'Show mystery instead.';
  has(ad.artDirectionProblems(f4, ctx()), /photo mystery \(its subject is unknown\) is used with no risk naming it/);
  const f5 = good(); f5.fallback = { ...f5.fallback, hero: '' };
  has(ad.artDirectionProblems(f5, ctx()), /fallback\.hero is empty/);
});

test('proportions: frames near the photo\'s own shape; a headline that fits its lines and the first screen', () => {
  const p = good();
  p.hero.desktop.frame_ratio = '1:2';
  p.headline = { ...p.headline, text: 'Walk-ins welcome every single weekday morning at Elm Street Barbers', desktop_px: 96, max_lines_desktop: 2 };
  const errs = ad.artDirectionProblems(p, ctx());
  has(errs, /hero\.desktop\.frame_ratio 1:2 crops more than a third of chairs/);
  has(errs, /The headline wraps to about \d lines at 96px/);
  // a tall photo in a split, shown so large that much of it is below the first screen
  const withSign = [...PHOTOS, photo('sign', 900, 1600, 'Shop sign above the glass entrance')];
  const q = good();
  q.hero = { ...q.hero, layout: 'split', photo: 'sign', photo_role: 'The shop sign above the entrance.', desktop: { ...q.hero.desktop, photo_share: 0.6, frame_ratio: '9:16' }, phone: { ...q.hero.phone, frame_ratio: '3:4' }, sources: ['photo:sign'] };
  q.assets[0] = { ...q.assets[0], photo: 'sign', brief: 'The shop sign above the glass entrance.' };
  q.navigation.header = 'solid';
  has(ad.artDirectionProblems(q, ctx({}, withSign)), /only about \d+% of the hero photo is on the first screen \(frame 9:16 at 60% width\)/);
  q.hero.desktop = { ...q.hero.desktop, photo_share: 0.42, frame_ratio: '3:4' };
  // on a phone, a tall photo placed first pushes the call below the first screen
  has(ad.artDirectionProblems(q, ctx({}, withSign)), /At 390x844 the photo, headline, line and main action need about \d+px of the 756px first screen/);
  q.hero.phone = { ...q.hero.phone, photo_position: 'after-words' };
  assert.deepEqual(ad.artDirectionProblems(q, ctx({}, withSign)), [], 'smaller on desktop and after the words on phones, the sign fits');
  // Roger's hero plan shows its photo at its own shape
  const heroPlan = { layout: 'split' as const, photo: 'chairs', ratio: '4000 / 3000', staffChoice: true, candidates: ['chairs'], why: 'staff chose it' };
  const r = good();
  r.hero = { ...r.hero, layout: 'split', desktop: { ...r.hero.desktop, photo_share: 0.55, frame_ratio: '16:9' } };
  r.navigation.header = 'solid';
  has(ad.artDirectionProblems(r, ctx({ heroPlan })), /Roger's hero plan shows chairs at its own shape/);
  r.hero.desktop.frame_ratio = '4:3';
  has(ad.artDirectionProblems(r, ctx({ heroPlan })), /The headline wraps to about 3 lines at 64px in the 518px text column/);
  r.headline.desktop_px = 52;
  assert.deepEqual(ad.artDirectionProblems(r, ctx({ heroPlan })), [], 'at its own shape, with a headline sized for the split\'s column');
  // the wrap estimate (an average glyph about half the font size wide) on Kickstart's real headline in a 55% split
  assert.equal(Math.round(ad.desktopColumn('split', 0.55)), 518);
  assert.equal(ad.estimatedLines('A Coworking Space in Gulberg, Lahore', 48, 518), 2);
  assert.equal(ad.estimatedLines('A Coworking Space in Gulberg, Lahore', 56, 518), 3);
});

test('the hero: a person never leads; an unknown subject needs a named risk; Roger\'s hero plan is followed', () => {
  const p = good();
  p.hero = { ...p.hero, layout: 'split', photo: 'cut', photo_role: 'A haircut and a trimmed beard.', desktop: { ...p.hero.desktop, photo_share: 0.5, frame_ratio: '2:3' }, sources: ['photo:cut'] };
  p.assets[0] = { ...p.assets[0], photo: 'cut', brief: 'A haircut and trimmed beard.' };
  has(ad.artDirectionProblems(p, ctx()), /hero\.photo cut may not lead the hero: its subject is a person/);
  const heroPlan = { layout: 'split' as const, photo: 'mystery', ratio: '1600 / 1000', staffChoice: true, candidates: ['mystery', 'chairs'], why: 'staff chose it' };
  const errs = ad.artDirectionProblems(good(), ctx({ heroPlan }));
  has(errs, /use data-rk-hero="split", not "full"/);
  has(errs, /the staff-chosen branch photo mystery/);
});

test('navigation and section rhythm: real targets, "over" only on a full hero, exactly the planned screens', () => {
  const p = good();
  p.navigation.items = [{ label: 'Gallery', target: '#gallery' }, { label: 'Book', target: 'action:book' }, { label: 'Home', target: '#hero' }];
  p.hero = { ...p.hero, layout: 'split', desktop: { ...p.hero.desktop, photo_share: 0.5, frame_ratio: '4:3' } };
  const errs = ad.artDirectionProblems(p, ctx());
  has(errs, /target "#gallery" is not a planned screen/);
  has(errs, /target "action:book"/);
  has(errs, /header "over" lies over a full-bleed photo/);
  const q = good();
  q.sections = [q.sections[1], q.sections[0], q.sections[2], q.sections[3]];
  has(ad.artDirectionProblems(q, ctx()), /sections must be exactly the planned screens/);
  const r = good();
  r.sections[3] = { ...r.sections[3], ground: 'generated' };
  has(ad.artDirectionProblems(r, ctx()), /a "generated" ground is only the Higgsfield brief's screen/);
});

test('no reference imitation, no URLs, no other places; risks may name what they guard against', () => {
  const p = good();
  p.concept.idea = 'A page inspired by Airbnb listings. Calm and open.';
  p.hero.desktop.composition = 'Like www.example-barbers.com, the photo fills the screen.';
  p.sections[1].why = 'Walk-ins welcome in Springfield, Shelbyville and Ogdenville.';
  const errs = ad.artDirectionProblems(p, ctx());
  has(errs, /"inspired by"/);
  has(errs, /no URLs or site names/);
  has(errs, /names Shelbyville, Ogdenville/);
  const q = good();
  q.risks.push({ risk: 'The research mentions branches in Springfield, Shelbyville and Ogdenville.', mitigation: 'Only this address is used.', sources: ['fact:address'] });
  q.sections[1].why = "Walk-ins at the shop in 'Elm St, Springfield', Springfield's own corner.";
  assert.deepEqual(ad.artDirectionProblems(q, ctx()), [], 'risks may name other places; quote marks and possessives do not hide a known place');
});

test('similarity between businesses is reported and reviewed by its evidence, never forced to differ', () => {
  const a = good();
  // the same hero layout, header and photo share, each resting on its own photo: reported, evidence-backed, not a problem
  const b = good();
  Object.assign(b, { customer_action: { ...b.customer_action, primary: 'directions' }, concept: { ...b.concept, name: 'Corner by the park' }, headline: { ...b.headline, text: 'Elm Street Barbers' }, type: { ...b.type, display: 'Fraunces' } });
  const [r] = ad.planSimilarity([{ name: 'A', plan: a }, { name: 'B', plan: b }]);
  assert.ok(r.shared.some((x) => x.decision === 'hero layout' && x.value === 'full' && x.evidence_backed));
  assert.ok(r.differ.includes('customer action') && r.differ.includes('display face'));
  assert.equal(r.similarity, Math.round((r.shared.length / 11) * 100) / 100);
  // shared motion cites no evidence (motion has no sources): reported for a person's review
  assert.equal(r.review, 'review');
  assert.match(r.note, /shared without each business's own evidence: .*section motion/);
  // a shared decision backed only by the trade or screen plan, not the business, is flagged
  const c = good(); c.type.sources = ['trade:first_screen'];
  const [r2] = ad.planSimilarity([{ name: 'A', plan: a }, { name: 'C', plan: c }]);
  assert.equal(r2.shared.find((x) => x.decision === 'display face')!.evidence_backed, false);
  // nothing in common: ok, nothing to review
  const d = good();
  Object.assign(d, {
    customer_action: { ...d.customer_action, primary: 'directions' }, concept: { ...d.concept, name: 'Corner shop by the park' },
    headline: { ...d.headline, text: 'Elm Street Barbers, Springfield' }, type: { ...d.type, display: 'Fraunces' },
    hero: { ...d.hero, layout: 'split', desktop: { ...d.hero.desktop, photo_share: 0.5 } }, navigation: { ...d.navigation, header: 'solid', items: [{ label: 'Visit', target: 'page:visit' }] },
    motion: { ...d.motion, section: { screen: 'expect', treatment: 'unveil' } }, higgsfield: { ...d.higgsfield, aspect_ratio: '16:9' },
    sections: d.sections.map((x, i) => (i === 1 ? { ...x, ground: 'tint' as const } : x)),
  });
  const [r3] = ad.planSimilarity([{ name: 'A', plan: a }, { name: 'D', plan: d }]);
  assert.deepEqual([r3.shared.length, r3.review], [0, 'ok']);
  assert.equal('planDistinctness' in ad, false, 'no forced different-layout rule remains');
});

test('Higgsfield is planning only: the prompt, aspect ratio and estimated cost are recorded; nothing is generated', async () => {
  const asked: { endpoint: string; body: Record<string, unknown> }[] = [];
  const plan = await ad.planHiggsfield(good(), async (endpoint, body) => { asked.push({ endpoint, body }); return 0.015; });
  assert.deepEqual([plan.status, plan.generation_calls, plan.model, plan.endpoint, plan.request.aspect_ratio, plan.request.resolution, plan.estimated_usd], ['planned', 0, 'Z-Image Turbo', 'z-image/turbo', '21:9', '2k', 0.015]);
  assert.ok(plan.request.prompt.startsWith('A soft diagonal wash of deep navy') && plan.request.prompt.endsWith(ad.HIGGSFIELD_NEGATIVE));
  assert.ok(plan.request.prompt.length <= 800);
  assert.deepEqual(asked.map((x) => x.endpoint), ['z-image/turbo']);
  const unpriced = await ad.planHiggsfield(good());
  assert.equal(unpriced.estimated_usd, null);
  assert.match(unpriced.estimate_source, /no Higgsfield key/);
  // the estimator only ever calls POST /estimate/…, and never shows the key
  const ID = 'kid_TESTONLY_1234', SECRET = 'sec_TESTONLY_abcdef987654';
  const urls: string[] = [];
  const fake = (async (u: string | URL | Request, init?: RequestInit) => { urls.push(`${init?.method} ${String(u)}`); return new Response(JSON.stringify({ usd: '0.015' }), { status: 200 }); }) as typeof fetch;
  const est = higgsfieldEstimator({ HIGGSFIELD_API_KEY: `${ID}:${SECRET}` }, fake)!;
  assert.equal(await est('z-image/turbo', plan.request), 0.015);
  assert.deepEqual(urls, ['POST https://api.higgsfield.ai/estimate/z-image/turbo']);
  assert.equal(higgsfieldEstimator({}, fake), null, 'no key: no estimator');
  const echo = (async (_u: string | URL | Request, init?: RequestInit) => new Response(`bad ${(init?.headers as Record<string, string>).Authorization}`, { status: 422 })) as typeof fetch;
  await assert.rejects(higgsfieldEstimator({ HIGGSFIELD_API_KEY: `${ID}:${SECRET}` }, echo)!('z-image/turbo', {}), (err: Error) => !err.message.includes(SECRET) && /\[redacted\]/.test(err.message));
});

test('the worker end to end on a fake model: a rejected answer, then the accepted one; no network of any kind', async () => {
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = (async () => { fetched++; throw new Error('no network in phase 1'); }) as typeof fetch;
  try {
    let calls = 0;
    const prompts: string[] = [];
    const transport: AiTransport = { via: 'fake', model: 'claude-opus-5-5', async call(req) {
      calls++; prompts.push(req.prompt);
      const data = calls === 1 ? { ...good(), customer_action: { ...good().customer_action, primary: 'book' } } : good();
      return { data, usage: { via: 'fake', model: 'claude-opus-5-5', inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.01, costBasis: 'reported' } };
    } };
    const r = await ad.runArtDirector(ctx(), { transport, ledger: new CostLedger(1, 'ad-test') });
    assert.equal(r.attempts, 2);
    assert.match(prompts[1], /customer_action\.primary "book" is not one of this business's actions/, 'the retry is told Roger\'s problems');
    assert.ok(r.direction, r.errors.join('; '));
    assert.deepEqual([r.higgsfield?.status, r.higgsfield?.generation_calls, r.higgsfield?.estimated_usd], ['planned', 0, null]);
    assert.equal(fetched, 0, 'no network request of any kind');
  } finally { globalThis.fetch = realFetch; }
});

test('the brief: citable evidence only; no style catalogue, recent pages or reference sites; photo caveats and staff notes stated', () => {
  const b = ad.artDirectorBrief(ctx({ reviews: [{ id: 'chairs', reason: 'Usage rights not confirmed.' }] }));
  const data = JSON.parse(b.slice(b.indexOf('{'), b.lastIndexOf('}') + 1));
  assert.equal(data.trade.business_offers_that_action, false, 'the brief says the trade\'s usual action is not offered');
  const byId = Object.fromEntries(data.photos.map((p: { id: string }) => [p.id, p]));
  assert.equal(byId['photo:cut'].may_lead_hero, false);
  assert.match(byId['photo:mystery'].subject, /^unknown/);
  assert.equal(byId['photo:chairs'].ratio, '4000:3000');
  assert.deepEqual(byId['photo:chairs'].staff_notes_open_review, ['Usage rights not confirmed.']);
  // the photo facts that decide the composition: the large interior can lead full-bleed; too few known photos for a collage
  assert.deepEqual(data.composition_evidence.full_bleed_candidate, { id: 'photo:chairs', size: '4000x3000', subject: 'Barbershop interior with three barber chairs' });
  assert.equal(data.composition_evidence.collage_possible, false);
  assert.equal(data.composition_evidence.photos_that_may_lead, 2, 'the person photo cannot lead; the unknown one can, but says nothing');
  assert.doesNotMatch(b, /recent|catalog|editorial|swiss|brutal|inspiration|reference_site/i);
});
