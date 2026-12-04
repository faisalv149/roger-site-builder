// V2 Phase 2: the iMessage-simulator journey with a DESIGNED page. Customer text → exact business confirmation → saved
// brief → one capped Claude design call (a stand-in transport here) → sanitized, filled page at a private link → one
// missing fact asked by text → the answer updates the preview with no second AI call. Plus the brief's fields, the
// design checks (supported paraphrase and selective facts pass; unsupported claims, uncleared photos and a missing main
// action block), the sanitizer, the one-repair limit, the $2 cap, the worker hand-off, and no outbound request.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-v2-'));
Object.assign(process.env, { MOCK: '1', CLAUDE_CLI: '0', ANTHROPIC_API_KEY: '', GOOGLE_MAPS_API_KEY: '', DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out'), ROGER_NO_LISTEN: '1', ROGER_V2: '1', STUDIO_PASSWORD: '', ROGER_BETA: '', ROGER_V2_CAP_USD: '5' });
delete process.env.ROGER_WORKER;

// every request leaving this process is recorded and refused
const outbound: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) { outbound.push(url); throw new Error(`blocked outbound request in test: ${url}`); }
  return realFetch(input, init);
}) as typeof fetch;

const { studioDocs } = await import('../src/store.js');
const { default: app } = await import('../src/server.js');
const V = await import('../src/v2/builds.js');
const { buildV2Brief, ownerFact } = await import('../src/v2/brief.js');
const { designProblems } = await import('../src/v2/design-check.js');
const { sanitizeDesign, compileDesign, googleNeeds, setV2TestHeadFault } = await import('../src/v2/compile.js');
const D = await import('../src/v2/design.js');
const { readAnswer } = await import('../src/v2/conversation.js');
const L = await import('../src/v2/logo.js');
L.setV2LogoFetcher(async () => null); // no logo download leaves the test (a test below supplies the image itself)
const PL = await import('../src/v2/photo-labels.js');
PL.v2PhotoLookDeps.look = async () => { throw new Error('no photo look in tests'); }; // no download or vision call (a test below supplies a look)
const { getBrief } = await import('../src/studio/jobs.js');
type Code = import('../src/v2/types.js').V2Code;

const src = (sourceType: string, url: string) => ({ url, sourceType, locator: 'saved' });
const fact = <T,>(value: T | null, status = 'verified', sources = [src('google', 'google:PLACEridge')]) => ({ value, status, confidence: 0.9, sources: value === null ? [] : sources });
const addr = (street: string, city: string) => ({ street, city, state: 'TX', zip: '78704', formatted: `${street}, ${city}, TX 78704` });
function briefOf(key: string, name: string, o: { locations?: unknown; logo?: string; website?: string | null; story?: string; order?: string } = {}) {
  return {
    schema: 'roger.business-brief', version: 1, businessKey: key, revision: 1, snapshotId: 's', capturedAt: '2026-11-20T00:00:00Z', route: o.website ? 'website' : 'google', briefHash: 'h',
    identity: { status: 'probable', evidence: [], name: fact(name), alternateNames: [], category: fact('Plumber'), website: o.website ? fact(o.website, 'verified', [src('owner', 'owner')]) : fact(null, 'unknown'), listing: { placeId: key.slice(6), mapsUrl: 'https://maps.google.com/?cid=1' } },
    contact: { phone: fact('(512) 555-0147'), otherPhones: [], email: fact(null, 'unknown'), address: fact(addr('1 Main St', 'Austin')) },
    locations: o.locations ?? { status: 'single', items: [{ id: 'loc-1', address: addr('1 Main St', 'Austin'), sources: [], listing: true }], primaryId: 'loc-1' },
    serviceArea: fact(null, 'unknown'), hours: { listing: fact(['Monday: 8:00 AM – 5:00 PM', 'Sunday: Closed']), website: fact(null, 'unknown') },
    availability: { emergency: fact(null, 'unknown'), note: '' }, services: { status: 'unknown', items: [], proposals: [] }, offers: [],
    callsToAction: { primary: o.order ? { label: 'Order online', href: o.order, kind: 'anchor', locator: 'home page hero' } : null, secondary: null, booking: null, held: [] },
    offerings: { status: 'unknown', documents: [], items: [] }, claims: [], testimonials: [],
    reviews: fact(null, 'unknown'), story: o.story ? fact({ heading: '', text: o.story }, 'verified', [src('website', 'https://ridge.example/about')]) : fact(null, 'unknown'),
    brand: { status: 'unknown', confidence: 'none', colors: [], fonts: [], headingCase: null, logo: o.logo ? fact({ url: o.logo, colors: [] }, 'needs_review', [src('website', 'https://ridge.example/')]) : fact(null, 'unknown') },
    assets: { website: { usable: 0, total: 0, ids: [] }, google: { count: 3, ids: ['gph_p1', 'gph_p2', 'gph_p3'], restriction: 'preview only' } },
    conflicts: [], unknowns: [], ownerQuestions: [], summary: { status: 'unavailable', text: null, inputHash: 'x' },
  };
}
const photo = (id: string, n: number, seen: string) => ({ id, url: `google-listing:PLACEridge#${n}`, width: 1600, height: 1200, orientation: 'landscape', uses: ['hero'], alt: 'Photo from Google Maps', seen, seenKind: 'place', services: [], fp: `fp${n}` });
await (async () => {
  for (const [key, b] of [['place-PLACEridge', briefOf('place-PLACEridge', 'Ridge Line Plumbing', { logo: 'https://ridge.example/logo.png', website: 'https://ridge.example/', story: 'We repair leaks and drains for homes across Austin.' })],
    ['place-PLACEmaple', briefOf('place-PLACEmaple', 'Maple Street Plumbing', { story: 'We repair leaks and drains for homes across Austin.' })],
    ['place-PLACEcopper', briefOf('place-PLACEcopper', 'Copper Kettle Bakery', { order: 'https://order.copper.example/', locations: { status: 'multiple', items: [{ id: 'a', address: addr('1 Main St', 'Austin'), sources: [], listing: true }, { id: 'b', address: addr('9 Elm St', 'Austin'), sources: [], listing: false }], primaryId: null } })]] as const) {
    await studioDocs.put('studio-index', key, { businessKey: key, latest: 1, revisions: [] });
    await studioDocs.put('studio-briefs', `${key}--r1`, b);
  }
  await studioDocs.put('splash-jobs', 'sp_00000000000000aa', { id: 'sp_00000000000000aa', createdAt: '2026-11-21T00:00:00Z', plan: { businessKey: 'place-PLACEridge' }, withheld: [],
    input: { business: { name: 'Ridge Line Plumbing', category: 'Plumber', website: null, summary: null }, colours: [], facts: { name: 'Ridge Line Plumbing' }, actions: [], ownLines: [], services: [], items: [], story: null, notes: [],
      photos: [photo('gph_p1', 1, 'Service van parked outside the shop'), photo('gph_p2', 2, 'A man smiling at the counter')] } });
})();

// a designed page as Claude would return it (bindings only; Roger fills every fact, action and photo)
const CSS = 'body{margin:0;font:17px/1.5 system-ui,sans-serif;color:#111;background:#fff}header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;padding:12px 20px}nav a{margin-left:12px;color:#0b3d91}.hero{padding:40px 20px}h1{font-size:40px;line-height:1.1;margin:0 0 12px}.btn{display:inline-block;padding:14px 22px;margin:6px 6px 0 0;background:#0b3d91;color:#fff;border-radius:999px;text-decoration:none}.alt{background:#fff;color:#0b3d91;border:2px solid #0b3d91}section{padding:24px 20px}img{max-width:100%;height:auto}';
const page = (o: { h1?: string; cite?: string; primary?: string; extra?: string } = {}): Code => ({ idea: 'A plain, direct page.', fonts: [], css: CSS,
  html: `<header><a href="#top" data-fact="name">x</a><nav><a href="#visit">Visit</a></nav></header><main id="top"><section class="hero"><p data-fact="category">x</p><h1 data-claim="${o.cite ?? 'e1'}">${o.h1 ?? 'Leak and drain repairs across Austin'}</h1>`
    + `<a class="btn" data-action="${o.primary ?? 'call'}" data-primary>Call now</a><a class="btn alt" data-action="directions">Get directions</a><img data-photo="gph_p1" alt="">${o.extra ?? ''}</section>`
    + '<section id="services" data-if="services"><h2>Services</h2><ul data-fact-list="services"></ul></section><section id="visit"><h2>Visit</h2><p data-fact="address">x</p><ul data-fact-list="hours"></ul></section><div data-google="reviews"></div></main><footer><p>Preview</p></footer>' });
function fakeTransport(answers: Code[]) {
  const calls: string[] = [];
  return { calls, transport: { via: 'fake' as const, model: 'claude-opus-5-5', async call(req: { prompt: string; stage?: string }) {
    calls.push(req.prompt);
    return { data: answers[Math.min(calls.length - 1, answers.length - 1)], usage: { via: 'fake' as const, model: 'claude-opus-5-5', inputTokens: 3000, outputTokens: 6000, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.132, costBasis: 'reported' as const } };
  } } };
}

const server = app.listen(0);
const BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
process.env.ROGER_PUBLIC_ORIGIN = BASE;
test.after(() => { server.close(); globalThis.fetch = realFetch; D.setV2Transport(undefined); });
const say = async (from: string, text: string) => (await realFetch(`${BASE}/api/v2/inbound`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ from, text }) })).json() as Promise<{ replies: { text?: string; url?: string }[]; pending: boolean }>;
/** a preview link message (not a business card, which links to the listing) */
const isPreview = (m: { url?: string }) => /\/v2\/p\/[a-f0-9]{32}$/.test(m.url ?? '');
const convo = async (from: string) => (await realFetch(`${BASE}/api/v2/conversations/${from}`)).json() as Promise<{ runId: string; messages: { dir: string; text?: string; url?: string }[] }>;
/** the rest of an owner question round answered with this text (Skip), until Roger starts the rebuild or the round ends */
async function answerRound(from: string, text: string) { let r = await say(from, text); for (let i = 0; i < 6 && !/Updating your preview|stays as it is/.test(r.replies[0]?.text ?? ''); i++) r = await say(from, text); return r; }
async function until<T>(fn: () => Promise<T | undefined>, ms = 120_000): Promise<T> { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 300)); } }
const ridge = async () => buildV2Brief((await getBrief('place-PLACEridge')).brief as never);

test('the brief: branch, website evidence, logo candidate (a wordmark until confirmed), cleared imagery, facts with sources, missing details, desired action', async () => {
  const b = await ridge();
  assert.deepEqual([b.websiteUrl.value, b.branchScope.status, b.logoCandidate.status, b.logoCandidate.usable], ['https://ridge.example/', 'single', 'candidate', false]);
  assert.deepEqual(b.evidence.map((e) => [e.id, e.text, e.source.ref]), [['e1', 'We repair leaks and drains for homes across Austin.', 'https://ridge.example/about']]);
  assert.deepEqual(b.desiredAction.id, 'call');
  assert.deepEqual(b.missing.map((m) => m.field), ['services', 'email', 'serviceArea']);
  const p = Object.fromEntries(b.photos.map((x) => [x.id, x]));
  assert.deepEqual([p.gph_p1.cleared, p.gph_p1.shown, p.gph_p1.fp], [true, true, 'fp1'], 'a cleared Google photo may be shown through the listing-photo path');
  assert.deepEqual([p.gph_p2.cleared, p.gph_p3.cleared], [false, false], 'a person, and a photo with no saved label, are not cleared');
  const copper = await buildV2Brief((await getBrief('place-PLACEcopper')).brief as never);
  assert.deepEqual([copper.desiredAction.id, copper.facts.orderUrl.value, copper.branchScope.status], ['order', 'https://order.copper.example/', 'unresolved']);
  const db = D.designBrief(b) as Record<string, any>;
  assert.deepEqual(db.photos.map((x: any) => x.id), ['gph_p1'], 'Claude sees cleared photos only');
  assert.equal(db.logo.image, null);
  assert.equal(db.logo.draw_a_mark, true, 'with no checked logo, Claude is asked to draw a mark');
  assert.ok(!JSON.stringify(db).includes('PLACEridge'), 'no place id in the design brief');
});

test('the design checks: supported paraphrase and selective facts pass; unsupported claims, uncleared photos and a missing main action block', async () => {
  const b = await ridge();
  const ok = designProblems(page(), b);
  assert.deepEqual(ok.blocking, []);
  assert.deepEqual(ok.claims, [{ text: 'Leak and drain repairs across Austin', cites: ['e1'], supported: true }]);
  assert.ok(ok.notes.some((n) => /facts not shown \(a design choice\): phone/.test(n)), 'an unused fact is a note, never a block');
  assert.ok(ok.notes.some((n) => /missing services.*a place for it/.test(n)));
  const bad = (o: Parameters<typeof page>[0]) => designProblems(page(o), b).blocking.join(' | ');
  assert.match(bad({ h1: 'Family-owned since 1998' }), /Unsupported claim.*the number "1998".*"family owned"|Unsupported claim/);
  assert.match(bad({ h1: 'Family-owned since 1998' }), /1998/);
  assert.match(bad({ cite: 'e9' }), /cites only unknown ids/);
  assert.match(bad({ extra: '<p>The best plumbers in town</p>' }), /claims no evidence supports: "best"/);
  assert.match(bad({ extra: '<p>Call 555-0100</p>' }), /numbers no evidence holds/);
  assert.match(bad({ extra: '<img data-photo="gph_p2" alt="">' }), /not cleared/);
  assert.match(bad({ primary: 'email' }), /no <a data-action="call">/);
});

test('the sanitizer removes unsafe code and reports it; Roger fills facts, actions and the Google photo path', async () => {
  const b = await ridge();
  const dirty = page({ extra: '<script>alert(1)</script><a href="https://elsewhere.example/" onclick="x()">More</a><img src="https://stock.example/a.jpg"><form><input></form>' });
  dirty.css += '.x{background:url(https://evil.example/a.png)}@import url(x.css);@font-face{font-family:Z;src:url(z.woff)}';
  const s = sanitizeDesign(dirty);
  for (const bad of ['<script', 'onclick', 'elsewhere.example', 'stock.example', '<form', 'evil.example', '@import', '@font-face']) assert.ok(!(s.html + s.css).includes(bad), bad);
  assert.ok(s.removed.some((r) => /<script>/.test(r)) && s.removed.some((r) => /not an action or an anchor/.test(r)) && s.removed.some((r) => /url\(\)/.test(r)));
  const c = await compileDesign(page(), b, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, /<a class="btn" data-action="call" data-primary="" href="tel:\+15125550147">Call now<\/a>/);
  assert.match(c.html, /data-gphoto="PLACEridge#1"[^>]*data-gfp="fp1"/);
  assert.match(c.html, /class="gcredit" data-gcredit="PLACEridge#1"/, 'the Google photo keeps its credit slot');
  assert.doesNotMatch(c.html, /id="services"/, 'a missing fact\'s data-if block is removed until it arrives');
  assert.match(c.html, /<li>Monday: 8:00 AM – 5:00 PM<\/li>/);
});

test('fonts: the preload is a <link> in the head, never text in the page (it made both live pages scroll sideways)', async () => {
  const b = await ridge();
  const c = await compileDesign({ ...page(), fonts: ['Barlow'] }, b, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [{ family: 'Barlow', style: 'normal', weight: '400', subset: 'latin', key: 'a'.repeat(24) }], missing: [] }) });
  assert.match(c.html, /<head>.*<link rel="preload" href="[^"]+\/api\/splash\/fonts\/a{24}\.woff2" as="font" type="font\/woff2" crossorigin>.*<\/head>/s);
  assert.doesNotMatch(c.html.split('<body>')[1], /\/api\/splash\/fonts\//);
});

test('reading the answer to the one question', () => {
  assert.deepEqual(readAnswer('services', 'We do drain cleaning, water heaters and leak repair.'), ['Drain cleaning', 'Water heaters', 'Leak repair']);
  assert.deepEqual(readAnswer('email', 'sure, it is hello@ridge.example thanks'), 'hello@ridge.example');
});

test('the cap: a business\'s design never gets more than $2, whatever the environment says', () => {
  assert.equal(process.env.ROGER_V2_CAP_USD, '5');
  assert.equal(D.v2CapUsd(), 2);
});

test('the journey: text → confirmation → designed preview at a private link → one question → the answer updates it with no second AI call', { timeout: 240_000 }, async () => {
  const fake = fakeTransport([page({ h1: 'Family-owned since 1998' }), page()]);
  D.setV2Transport(fake.transport as never);
  const from = 'imsg-test01';
  assert.match((await say(from, 'Hi Roger')).replies[0].text!, /name of your business/);
  const confirm = (await say(from, 'Ridge Line Plumbing, Austin TX')).replies as { text?: string; title?: string; choice?: string }[];
  assert.equal(confirm[0].text, 'Is this your business?');
  assert.ok(confirm.some((r) => /Ridge Line Plumbing/.test(r.title ?? r.text ?? '')), 'the business is shown (as a card when it has a listing link)');
  assert.equal((await say(from, "Yes, that's us")).pending, true);
  // no usable logo in the research: the round asks for it first
  const first = await until(async () => { const m = (await convo(from)).messages; return m.some(isPreview) && /1\/\d: I couldn't get your logo/.test(m.at(-1)?.text ?? '') ? m : undefined; });
  const link = first.find(isPreview)!.url!;
  assert.match(link, /\/v2\/p\/[a-f0-9]{32}$/);
  const res = await realFetch(link);
  assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-store'); assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  let html = await res.text();
  assert.match(html, /Leak and drain repairs across Austin/); assert.match(html, /tel:\+15125550147/); assert.match(html, /version 1/);
  assert.doesNotMatch(html, /<img[^>]*data-gphoto/, 'the Google photo is omitted when the live path is not available (no key here)');
  assert.match(html, /photo PLACEridge#1 omitted/);
  assert.doesNotMatch(html, /<div[^>]*data-google="reviews"/, 'reviews are omitted when the live path is not available');
  assert.equal(fake.calls.length, 2, 'one answer and one repair (its first answer made an unsupported claim)');
  const runId = (await convo(from)).runId;
  let r = (await V.getRun(runId))!;
  assert.deepEqual([r.versions[0].design!.attempts, r.versions[0].design!.costUsd, r.costs.aiUsd], [2, 0.264, 0.264]);
  assert.deepEqual(r.versions[0].check!.blocking, []);
  assert.equal(r.versions[0].check!.render.ran, true);

  // the owner round: the logo skipped, the services answer kept and the next question follows; the rest skipped; then one rebuild
  assert.match((await say(from, 'Skip')).replies[0].text!, /^No problem\. 2\/\d: What services/);
  const second = await say(from, 'Drain cleaning, water heaters and leak repair');
  assert.match(second.replies[0].text!, /^Got it\. 3\/\d: /);
  assert.match((await answerRound(from, 'Skip')).replies[0].text!, /Updating your preview with your services now/);
  await until(async () => ((await convo(from)).messages.filter(isPreview).length >= 2 ? true : undefined));
  html = await (await realFetch(link)).text();
  assert.match(html, /<span class="v2-card__name">Drain cleaning<\/span>/, 'the services as icon cards'); assert.match(html, /version 2/);
  assert.equal(fake.calls.length, 2, 'the owner\'s answer reuses the design: no second design call');
  r = (await V.getRun(runId))!;
  assert.deepEqual([r.versions[1].design!.reusedFrom, r.versions[1].design!.costUsd, r.costs.aiUsd], [1, 0, 0.264]);
  // states: approval of one version; publication refused; a later update still reaches the customer
  const post = (p: string, body: unknown = {}) => realFetch(`${BASE}/api/v2/runs/${runId}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post('/versions/2/approve', { reviewer: 'staff-test' })).status, 200);
  assert.match((await (await post('/versions/2/publish')).json()).error, /not part of V2/);
  let n = 0;
  await V.updateRun(runId, (x) => { x.ownerFacts.email = ownerFact('email', 'hello@ridge.example', 'now'); n = V.queueVersion(x, 'staff test: a later change').n; });
  await V.buildVersion(runId, n);
  assert.deepEqual((await V.getRun(runId))!.versions.map((v) => v.state), ['customer-review', 'staff-approved', 'customer-review']);
  assert.match(await (await realFetch(link)).text(), /version 3/);
  // Google's live endpoints were attempted (and refused here); nothing else left the process
  assert.deepEqual(outbound.filter((u) => !/places\.googleapis\.com|googleusercontent|maps\.googleapis|fonts\.(googleapis|gstatic)\.com/.test(u)), [], 'only Google (Places, photos, and the free font files the self-test page loads) was attempted');
});

test('staff recheck: a held version is checked again from its saved design with no AI call; if it passes, the customer gets it', { timeout: 180_000 }, async () => {
  const fake = fakeTransport([page()]);
  D.setV2Transport(fake.transport as never);
  const from = 'imsg-recheck1';
  await say(from, 'Ridge Line Plumbing, Austin TX');
  await say(from, 'yes');
  await until(async () => ((await convo(from)).messages.some(isPreview) ? true : undefined));
  const runId = (await convo(from)).runId;
  // as if a Roger-side fault had held it: a draft, the conversation waiting for a person
  await V.updateRun(runId, (r) => { r.versions[0].state = 'draft'; delete r.versions[0].sharedAt; r.stage = 'held'; delete r.asked; delete r.round; });
  D.setV2Transport(null);
  const calls = fake.calls.length, cost = (await V.getRun(runId))!.costs.aiUsd;
  const res = await realFetch(`${BASE}/api/v2/runs/${runId}/versions/1/recheck`, { method: 'POST' });
  assert.equal(res.status, 200);
  const r = (await V.getRun(runId))!;
  assert.deepEqual([r.versions[0].state, r.stage, fake.calls.length], ['customer-review', 'asking', calls], 'shared again with no design call');
  assert.equal(r.costs.aiUsd, cost, 'the recheck adds no cost');
  assert.equal((await realFetch(`${BASE}/api/v2/runs/${runId}/versions/1/recheck`, { method: 'POST' })).status, 409, 'only a held draft is checked again');
});

test('at most one repair: a design that keeps failing is held for a person, after two calls', { timeout: 180_000 }, async () => {
  const fake = fakeTransport([page({ primary: 'call', h1: 'Voted the best since 1990' })]);
  D.setV2Transport(fake.transport as never);
  const run = await V.newRun('imsg-held1');
  await V.updateRun(run.id, (r) => { r.candidate = { placeId: 'PLACEcopper', businessKey: 'place-PLACEcopper', name: 'Copper Kettle Bakery' }; r.confirmedAt = 'now'; V.queueVersion(r, 'test'); });
  const v = await V.buildVersion(run.id, 1);
  assert.equal(fake.calls.length, 2);
  assert.equal(v.state, 'draft');
  assert.ok(v.check!.blocking.length);
  assert.equal((await V.getRun(run.id))!.stage, 'held');
  // a staff recheck that still fails does not text the customer a second time
  const heldTexts = async () => ((await V.getV2Conversation('imsg-held1'))?.messages ?? []).filter((m) => /person at Roger will check/.test(m.text ?? '')).length;
  const before = await heldTexts();
  await V.buildVersion(run.id, 1, { recheck: true });
  assert.equal(await heldTexts(), before);
});

test('the worker hand-off: a queued build is claimed once and built', { timeout: 180_000 }, async () => {
  D.setV2Transport(fakeTransport([page()]).transport as never);
  const run = await V.newRun('imsg-worker1');
  await V.updateRun(run.id, (r) => { r.candidate = { placeId: 'PLACEridge', businessKey: 'place-PLACEridge', name: 'Ridge Line Plumbing' }; r.confirmedAt = 'now'; });
  process.env.ROGER_WORKER = 'daemon';
  try {
    await V.updateRun(run.id, (r) => { V.queueVersion(r, 'test'); });
    assert.equal(V.launchBuild(run.id, 1), undefined, 'the web process hands it off');
    assert.deepEqual(await V.runQueuedV2Builds('w1'), [`${run.id}-1`]);
    assert.deepEqual(await V.runQueuedV2Builds('w2'), [], 'claimed once');
  } finally { delete process.env.ROGER_WORKER; }
  await until(async () => ((await V.getRun(run.id))!.versions[0].build === 'done' ? true : undefined));
});

test('a business not in the saved research is not guessed; unrelated businesses are never offered', async () => {
  const r = await say('imsg-test02', 'Acme Roofing Denver');
  assert.match(r.replies[0].text!, /couldn't find that one/);
});

// ── quality and cost pass ──
test('action labels match their destinations: "See the menu" never reaches a home page; a real menu link is used when the research read one', async () => {
  const b = await ridge();
  const menuLink = page({ extra: '<a class="btn" data-action="website">See the menu</a><a class="btn" data-action="website">Visit the website</a>' });
  let c = await compileDesign(menuLink, b, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.doesNotMatch(c.html, />See the menu</, 'no verified menu: the link is removed');
  assert.match(c.html, /data-action="website"[^>]*>Visit the website</, 'a label that names its destination stays');
  assert.ok(c.removed.some((r) => /"See the menu" pointed to website, but the business has no verified menu link/.test(r)));
  const withMenu = { ...b, facts: { ...b.facts, menuUrl: { field: 'menuUrl', value: 'https://ridge.example/menu', status: 'verified' as const, sources: [{ type: 'website' as const, ref: 'https://ridge.example/menu' }], usable: true, label: 'menu' } } };
  c = await compileDesign(menuLink, withMenu, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, /data-action="menu"[^>]*href="https:\/\/ridge\.example\/menu"[^>]*>See the menu</, 're-pointed to the menu the research read');
  // the main action's label must name its destination (a block, with the repair told why)
  const wrongPrimary = page({ extra: '' }); wrongPrimary.html = wrongPrimary.html.replace('data-primary>Call now', 'data-primary>Order online');
  assert.match(designProblems(wrongPrimary, b).blocking.join(' '), /main action "Order online" links to call but its label names order/);
});

test('the Google reviews get a centred measure when the design leaves them unconstrained (zero specificity: the design still wins)', async () => {
  const c = await compileDesign(page(), await ridge(), { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, /:where\(main,body,section,article,footer\)>:where\(\[data-google="reviews"\]\)\{[^}]*max-width:1160px;margin-inline:auto/);
});

test('Google requests: Roger\'s own CSS selectors are never mistaken for slots (a page with no reviews element asks for no review fields)', async () => {
  const noReviews = page(); noReviews.html = noReviews.html.replace('<div data-google="reviews"></div>', '');
  const c = await compileDesign(noReviews, await ridge(), { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, /\[data-google="reviews"\]/, 'the reviews CSS is in the page');
  assert.deepEqual(googleNeeds(c.html).fields, []);
});

test('Google requests: only the fields the page shows (photos alone stay on the free tier; reviews only where a reviews slot is)', () => {
  assert.deepEqual(googleNeeds('<img data-gphoto="p#1">'), { photos: true, fields: [] });
  assert.deepEqual(googleNeeds('<div data-google="reviews"></div>').fields.sort(), ['googleMapsUri', 'rating', 'reviews', 'userRatingCount']);
  assert.ok(!googleNeeds('<span data-google="rating"></span>').fields.includes('reviews'), 'a rating alone is not billed at the reviews tier');
  assert.deepEqual(googleNeeds('<p>no Google content</p>'), { photos: false, fields: [] });
});

test('Roger\'s own pipeline broken: a known-good page fails too, so no repair is sent; after the fix a staff recheck delivers it free', { timeout: 240_000 }, async () => {
  const noPhoto = page(); noPhoto.html = noPhoto.html.replace('<img data-photo="gph_p1" alt="">', ''); // this business has no cleared photos
  const fake = fakeTransport([noPhoto]);
  D.setV2Transport(fake.transport as never);
  setV2TestHeadFault(`http://localhost/${'x'.repeat(600)}`); // what the font-preload bug did: unbreakable text in the page
  const run = await V.newRun('imsg-fault1');
  await V.updateRun(run.id, (r) => { r.candidate = { placeId: 'PLACEmaple', businessKey: 'place-PLACEmaple', name: 'Maple Street Plumbing' }; r.confirmedAt = 'now'; V.queueVersion(r, 'test'); });
  let v = await V.buildVersion(run.id, 1);
  assert.equal(fake.calls.length, 1, 'the design call only: no repair spent on Roger\'s fault');
  assert.ok(v.check!.pipelineFault, 'reported as a Roger pipeline fault');
  assert.match(v.check!.blocking[0], /Roger pipeline fault/);
  assert.ok(v.design!.repairs.some((r) => /repair held/.test(r)));
  setV2TestHeadFault('');
  D.setV2Transport(null);
  assert.equal((await realFetch(`${BASE}/api/v2/runs/${run.id}/versions/1/recheck`, { method: 'POST' })).status, 200);
  v = (await V.getRun(run.id))!.versions[0];
  assert.deepEqual([v.state, v.check!.blocking, fake.calls.length], ['customer-review', [], 1], 'delivered after the fix with no further call');
});

test('a staff look at a photo that finds a person the label missed withholds it; until someone looks, each photo is noted as cleared on its label only', async () => {
  const before = await ridge();
  assert.equal(before.photos.find((p) => p.id === 'gph_p1')!.inspection, 'saved label only');
  assert.ok(designProblems(page(), before).notes.some((n) => /photo gph_p1 .* cleared on its saved label only/.test(n)));
  const run = await V.newRun('imsg-photo1');
  await V.updateRun(run.id, (r) => { r.candidate = { placeId: 'PLACEridge', businessKey: 'place-PLACEridge', name: 'Ridge Line Plumbing' }; });
  const res = await realFetch(`${BASE}/api/v2/photo-reviews`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ runId: run.id, photoId: 'gph_p1', finding: 'person', note: 'a person is visible at the lower left; the saved label does not mention one', reviewer: 'staff-test' }) });
  assert.equal(res.status, 201);
  const after = await ridge();
  const p = after.photos.find((x) => x.id === 'gph_p1')!;
  assert.deepEqual([p.cleared, p.inspection], [false, 'staff inspected: withheld']);
  assert.match(p.reasons.join(' '), /staff photo review \(staff-test, .*\): a person is visible/);
  await studioDocs.del('v2-photo-reviews', 'place-PLACEridge--gph_p1');
});

test('a reviews slot placed on a section with its own container and heading: the reviews go inside the container, the design stays', async () => {
  const p = page(); p.html = p.html.replace('<div data-google="reviews"></div>', '<section class="rv" data-google="reviews"><div class="wrap"><h2>Reviews</h2></div></section>');
  const c = await compileDesign(p, await ridge(), { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, /<section class="rv"[^>]*><div class="wrap"><h2>Reviews<\/h2><div data-google="reviews"><\/div><\/div><\/section>/);
  assert.ok(c.removed.some((r) => /reviews go inside its container/.test(r)));
});

test('a reused design whose photo staff withheld since: Roger removes the photo and notes it (no block); a new design using it is blocked', async () => {
  const b = await ridge();
  const withheld = { ...b, photos: b.photos.map((x) => (x.id === 'gph_p1' ? { ...x, cleared: false, reasons: [...x.reasons, 'staff photo review: a person is visible'] } : x)) };
  assert.deepEqual(designProblems(page(), withheld, { reused: true }).blocking, []);
  assert.ok(designProblems(page(), withheld, { reused: true }).notes.some((n) => /photo gph_p1 is no longer cleared \(staff photo review: a person is visible\): Roger removed it/.test(n)));
  assert.match(designProblems(page(), withheld).blocking.join(' '), /gph_p1" is not cleared/);
});

test('labels with an "s" are read whole ("See the specials", "Call us", "Visit the shop" are not misread)', async () => {
  const b = await ridge();
  const p = page({ extra: '<a class="btn" data-action="call">Call us</a><a class="btn" data-action="directions">Visit the shop</a>' });
  const c = await compileDesign(p, b, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, />Call us</); assert.match(c.html, />Visit the shop</);
  assert.ok(!c.removed.some((r) => /Call us|Visit the shop/.test(r)));
});

test('a saved label that describes people at work ("Roofers installing shingles") is not clearance until staff look; an "ok" review clears it', async () => {
  const { brief } = await getBrief('place-PLACEridge');
  const labels = { photos: [photo('gph_r1', 1, 'Roofers installing asphalt shingles on a residential roof')], input: null, from: ['test labels'], reviews: [] } as never;
  const held = await buildV2Brief(brief as never, { labels, photoReviews: [] });
  const p = held.photos.find((x) => x.id === 'gph_r1')!;
  assert.deepEqual([p.cleared, p.inspection], [false, 'saved label only']);
  assert.match(p.reasons.join(' '), /describes people \("Roofers"\): staff must look/);
  const ok = await buildV2Brief(brief as never, { labels, photoReviews: [{ businessKey: 'place-PLACEridge', photoId: 'gph_r1', finding: 'ok', note: 'roof only, no faces', reviewer: 'staff-test', at: 'now' }] });
  assert.deepEqual([ok.photos.find((x) => x.id === 'gph_r1')!.cleared, ok.photos.find((x) => x.id === 'gph_r1')!.inspection], [true, 'staff inspected: no problem']);
});

test('the version\'s brief is saved before the design is checked (Roger\'s image route only serves photos cleared in a saved brief)', { timeout: 180_000 }, async () => {
  await studioDocs.put('studio-index', 'place-PLACEbirch', { businessKey: 'place-PLACEbirch', latest: 1, revisions: [] });
  await studioDocs.put('studio-briefs', 'place-PLACEbirch--r1', briefOf('place-PLACEbirch', 'Birch Lane Plumbing', { story: 'We repair leaks and drains for homes across Austin.' }));
  const run = await V.newRun('imsg-briefsaved1');
  let briefSeenAtDesign = false;
  D.setV2Transport({ via: 'fake', model: 'claude-opus-5-5', async call() {
    briefSeenAtDesign = !!(await V.getRun(run.id))!.versions[0].brief;
    return { data: page(), usage: { via: 'fake', model: 'claude-opus-5-5', inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.001, costBasis: 'reported' } };
  } } as never);
  await V.updateRun(run.id, (r) => { r.candidate = { placeId: 'PLACEbirch', businessKey: 'place-PLACEbirch', name: 'Birch Lane Plumbing' }; r.confirmedAt = 'later'; V.queueVersion(r, 'test'); });
  await V.buildVersion(run.id, 1, { render: false });
  assert.equal(briefSeenAtDesign, true);
});

test('the self-test page carries one cleared photo, so Roger\'s photo path is tested before any repair', async () => {
  const kg = V.knownGoodPage(await ridge());
  assert.match(kg.html, /<img data-photo="gph_p1" alt="">/);
});

test('staff repair: the one genuine repair a held version never got (its first attempt failed in transit) is sent once, under the same cap', { timeout: 180_000 }, async () => {
  const good = page({ h1: 'Leak and drain repairs across Austin' }); good.html = good.html.replace('<img data-photo="gph_p1" alt="">', ''); // this business has no cleared photos
  const fake = fakeTransport([good]);
  D.setV2Transport(fake.transport as never);
  const run = await V.newRun('imsg-repair1');
  const held = page({ h1: 'Voted the best since 1990' }); // an unsupported claim: a genuine design fault
  await V.updateRun(run.id, (r) => {
    r.candidate = { placeId: 'PLACEbirch', businessKey: 'place-PLACEbirch', name: 'Birch Lane Plumbing' }; r.confirmedAt = 'now'; r.stage = 'held';
    r.versions.push({ n: 1, at: 'now', trigger: 'test', state: 'draft', build: 'done', code: held,
      design: { model: 'claude-opus-5-5', via: 'fake', attempts: 2, repairs: [], costUsd: 0.1, ms: 1000, calls: [{ stage: 'v2:design', attempt: 1, inputTokens: 100, outputTokens: 900, costUsd: 0.1, cacheHit: false }, { stage: 'v2:design-repair', attempt: 1, inputTokens: 0, outputTokens: 0, costUsd: 0, cacheHit: false }] } });
  });
  const res = await realFetch(`${BASE}/api/v2/runs/${run.id}/versions/1/repair`, { method: 'POST' });
  assert.equal(res.status, 200);
  const v = (await V.getRun(run.id))!.versions[0];
  assert.deepEqual([fake.calls.length, v.state, v.design!.calls.length, v.design!.costUsd], [1, 'customer-review', 3, 0.232]);
  await V.updateRun(run.id, (r) => { r.versions[0].state = 'draft'; });
  const again = await realFetch(`${BASE}/api/v2/runs/${run.id}/versions/1/repair`, { method: 'POST' });
  assert.equal(again.status, 409);
  assert.match((await again.json()).error, /already had its one design repair/);
  assert.equal(fake.calls.length, 1, 'never a second repair');
});

test('a photo that is not shown takes its figure and caption with it (no caption describing a missing photo)', async () => {
  const b = await ridge();
  const withheld = { ...b, photos: b.photos.map((x) => (x.id === 'gph_p1' ? { ...x, cleared: false } : x)) };
  const p = page(); p.html = p.html.replace('<img data-photo="gph_p1" alt="">', '<figure class="f"><img data-photo="gph_p1" alt=""><figcaption>Our service van outside the shop</figcaption></figure>');
  const c = await compileDesign(p, withheld, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.doesNotMatch(c.html, /Our service van outside the shop/);
  assert.ok(c.removed.some((r) => /figure and caption were removed/.test(r)));
});

test('a reviews section that also holds its own inner reviews slot gets exactly one reviews block', async () => {
  const p = page(); p.html = p.html.replace('<div data-google="reviews"></div>', '<section class="rv" data-google="reviews"><div class="wrap"><h2>Reviews</h2><div data-google="reviews"></div></div></section>');
  const c = await compileDesign(p, await ridge(), { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.equal((c.html.match(/<div data-google="reviews"><\/div>/g) ?? []).length, 1);
  assert.doesNotMatch(c.html, /<section class="rv" data-google/);
});

// ── finishing pass ──
test('Google ratings are never bare numbers: one labelled, attributed line; none beside a reviews block; none when Google has no rating', async () => {
  const b = await ridge();
  const bare = page(); bare.html = bare.html.replace('<div data-google="reviews"></div>', '').replace('</h1>', '</h1><p class="r"><span data-google="rating"></span> <span data-google="review_count"></span></p>');
  let c = await compileDesign(bare, b, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, /<p class="r"><span class="g-rating"><span data-google="rating"><\/span> out of 5 · <span data-google="review_count"><\/span> Google reviews · <a class="g-attr" href="https:\/\/maps\.google\.com\/\?cid=1"[^>]*>Google Maps<\/a><\/span><\/p>/);
  const filled = (await import('../src/splash/slots.js')).fillGoogleSlots(c.html, { rating: 4.9, userRatingCount: 49, reviews: [], mapsUri: 'https://maps.google.com/?cid=1' } as never, { hideEmpty: true });
  assert.match(filled, /4\.9<\/span> out of 5 · <span data-google="review_count">49<\/span> Google reviews · <a class="g-attr"/);
  const { serveDesign } = await import('../src/v2/compile.js');
  assert.doesNotMatch(await serveDesign(c.html, b), /out of 5/, 'with no live rating the whole line goes (no "out of 5" without its number)');
  const beside = page(); beside.html = beside.html.replace('<div data-google="reviews"></div>', '<section class="rv"><p class="r"><span data-google="rating"></span> <span data-google="review_count"></span></p><div data-google="reviews"></div></section>');
  c = await compileDesign(beside, b, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.doesNotMatch(c.html, /class="r"/, 'the reviews block already states the rating with its attribution');
});

test('a withheld photo takes the words describing it; a two-column block left with one runs as one; like cards stay consistent', async () => {
  const b = await ridge();
  const p = page();
  p.html = p.html.replace('<img data-photo="gph_p1" alt="">', '')
    .replace('<section id="visit">', '<section class="inside"><div class="grid"><figure class="ph"><img data-photo="gph_p1" alt=""></figure><div class="txt"><h2>Take a look</h2><p>The service van parked outside the shop.</p><p>Same-day visits across the city.</p></div></div></section><section id="visit">');
  const withheld = { ...b, photos: b.photos.map((x) => (x.id === 'gph_p1' ? { ...x, cleared: false } : x)) };
  const c = await compileDesign(p, withheld, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.doesNotMatch(c.html, /service van parked outside/, 'the line describing the withheld photo is removed');
  assert.match(c.html, /Same-day visits across the city/, 'other words stay');
  assert.match(c.html, /<div class="grid" data-v2-solo="">/);
  assert.ok(c.removed.some((r) => /described photo gph_p1/.test(r)));
  // three like cards; two lose their photos: the third drops its photo too
  const cards = page(); cards.html = cards.html.replace('<img data-photo="gph_p1" alt="">', '').replace('<section id="visit">', '<section class="cards"><article class="card"><figure><img data-photo="gph_p2" alt=""></figure><h3>One</h3></article><article class="card"><figure><img data-photo="gph_p3" alt=""></figure><h3>Two</h3></article><article class="card"><figure><img data-photo="gph_p1" alt=""></figure><h3>Three</h3></article></section><section id="visit">');
  const c2 = await compileDesign(cards, b, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.equal((c2.html.match(/<article class="card">/g) ?? []).length, 3);
  assert.doesNotMatch(c2.html.slice(c2.html.indexOf('class="cards"')), /data-gphoto|<figure/, 'no card keeps a photo the others lost');
  assert.ok(c2.removed.some((r) => /removed for balance/.test(r)));
});

test('staff changes reach the link at once but the customer gets one text after the series; a customer reply still texts at once', { timeout: 240_000 }, async () => {
  const fake = fakeTransport([page()]);
  D.setV2Transport(fake.transport as never);
  const from = 'imsg-batch1';
  await say(from, 'Ridge Line Plumbing, Austin TX'); await say(from, 'yes');
  await until(async () => ((await convo(from)).messages.some(isPreview) ? true : undefined));
  const runId = (await convo(from)).runId;
  const texts = async () => (await convo(from)).messages.filter((m) => m.dir === 'out').length;
  const before = await texts();
  for (const why of ['staff: one', 'staff: two']) { let n = 0; await V.updateRun(runId, (r) => { n = V.queueVersion(r, why).n; }); await V.buildVersion(runId, n); }
  let r = (await V.getRun(runId))!;
  assert.equal(r.versions.at(-1)!.state, 'customer-review', 'the link shows the newest version at once');
  assert.equal(await texts(), before, 'no text per staff version');
  assert.equal(r.staffNotice?.n, r.versions.length);
  assert.deepEqual(await V.flushStaffNotices({ runId }), [], 'not before the series settles');
  assert.equal((await realFetch(`${BASE}/api/v2/runs/${runId}/notify`, { method: 'POST' })).status, 200);
  const msgs = (await convo(from)).messages;
  assert.equal(await texts(), before + 1, 'one text for the whole series');
  assert.match(msgs.at(-1)!.text!, /improvements/);
  assert.equal((await realFetch(`${BASE}/api/v2/runs/${runId}/notify`, { method: 'POST' })).status, 409, 'nothing left to tell');
  // a staff change, then the customer replies before the notice is due: their update texts at once and covers it
  let n = 0; await V.updateRun(runId, (x) => { n = V.queueVersion(x, 'staff: three').n; }); await V.buildVersion(runId, n);
  await say(from, 'Skip'); // the logo question first
  await say(from, 'Drain cleaning, water heaters'); await answerRound(from, 'Skip');
  await until(async () => ((await convo(from)).messages.at(-1)?.text?.includes('Updated with your services') ? true : undefined));
  r = (await V.getRun(runId))!;
  assert.equal(r.staffNotice, undefined);
});

test('the design prompt asks for a hero composition chosen from the business\'s content, photos and main action, a concise headline and a reason, and never for variety', async () => {
  assert.match(D.V2_DESIGN_PROMPT, /decide its composition from this business's own content, its photos/);
  assert.match(D.V2_DESIGN_PROMPT, /at most eight words/);
  assert.match(D.V2_DESIGN_PROMPT, /composition is \{hero, reason\}/);
  // the range of compositions is tied to the material, the easy default must be chosen deliberately, and the reason
  // names the strongest alternative; navigation and the phone's first screen are decisions too (no layout is forced)
  assert.match(D.V2_DESIGN_PROMPT, /choose it only when this business's photos call for it/);
  assert.match(D.V2_DESIGN_PROMPT, /naming the strongest other composition you considered/);
  assert.match(D.V2_DESIGN_PROMPT, /Navigation is a decision too/);
  assert.match(D.V2_DESIGN_PROMPT, /Decide the phone's first screen/);
  assert.doesNotMatch(D.V2_DESIGN_PROMPT, /\b(must|always) (use|be) (a )?(full-bleed|split|collage|grid)/i);
  assert.doesNotMatch(D.V2_DESIGN_PROMPT, /different from|previous (page|design)|last (page|design)s?|vary|variety/i);
  assert.deepEqual((D.V2_DESIGN_SCHEMA as { required: string[] }).required, ['idea', 'headline', 'composition', 'html', 'css', 'fonts', 'heroShots']);
  const withComp = { ...page(), headline: 'Leak and drain repairs across Austin', composition: { hero: 'words beside one photo', reason: 'one strong van photo and a phone-first action' } };
  assert.ok(designProblems(withComp, await ridge()).notes.some((x) => /hero composition: words beside one photo/.test(x)));
});

test('a row of bare photos is not a set of cards: withholding one never removes its cleared neighbour for "balance"', async () => {
  const b = await ridge();
  const p = page(); p.html = p.html.replace('<img data-photo="gph_p1" alt="">', '').replace('<section id="visit">', '<section class="roof"><div class="media"><figure class="frame"><img data-photo="gph_p1" alt=""><figcaption>Our van</figcaption></figure><figure class="frame"><img data-photo="gph_p2" alt=""><figcaption>The counter</figcaption></figure></div></section><section id="visit">');
  const mixed = { ...b, photos: b.photos.map((x) => (x.id === 'gph_p1' ? { ...x, cleared: true, shown: true } : x.id === 'gph_p2' ? { ...x, cleared: false } : x)) };
  const c = await compileDesign(p, mixed, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, /data-gphoto="PLACEridge#1"/, 'the cleared photo stays');
  assert.ok(!c.removed.some((r) => /for balance/.test(r)));
});

test('sections are never cards: two sections sharing a class do not make Roger remove a cleared photo for "balance"', async () => {
  const b = await ridge();
  const p = page(); p.html = p.html.replace('<img data-photo="gph_p1" alt="">', '').replace('<section id="visit">', '<section class="band"><div class="wrap"><h2>Roofs</h2><figure class="a"><img data-photo="gph_p1" alt=""></figure><figure class="b"><img data-photo="gph_p2" alt=""><figcaption>Deck</figcaption></figure></div></section><section class="band"><div class="wrap"><h2>Why us</h2><p>Words only.</p></div></section><section id="visit">');
  const mixed = { ...b, photos: b.photos.map((x) => (x.id === 'gph_p1' ? { ...x, cleared: true, shown: true } : x.id === 'gph_p2' ? { ...x, cleared: false } : x)) };
  const c = await compileDesign(p, mixed, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, /data-gphoto="PLACEridge#1"/);
  assert.ok(!c.removed.some((r) => /for balance/.test(r)));
});

test('a decorative mark around words in a heading gets room, so it does not cross the neighbouring words (zero specificity)', async () => {
  const c = await compileDesign(page(), await ridge(), { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, /:where\(h1,h2,h3\) :where\(span\):has\(> svg\[aria-hidden="true"\]\)\{margin-inline:\.3em;padding-inline:\.18em\}/);
});

test('the logo is mandatory: a checked website logo goes into the header (the typed name kept for screen readers), a dark logo can sit on a plate, a photo is refused, and with no logo a drawn mark stands beside the name', async () => {
  const sharp = (await import('sharp')).default;
  const compile = (code: Code, b: Awaited<ReturnType<typeof ridge>>, logoPlate?: 'light' | 'dark') => compileDesign(code, b, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }), logoPlate });
  // a wide, dark logo on a clear ground, as a website header holds it
  const bar = await sharp({ create: { width: 160, height: 60, channels: 4, background: { r: 20, g: 24, b: 30, alpha: 1 } } }).png().toBuffer();
  // two dark shapes with clear space between them (a logo's letters and mark), on a transparent ground
  const logoPng = await sharp({ create: { width: 400, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: bar, left: 20, top: 20 }, { input: bar, left: 220, top: 20 }]).png().toBuffer();
  L.setV2LogoFetcher(async () => logoPng);
  const b = await ridge();
  const ok = await L.resolveLogo({ ...b.logoCandidate, url: 'https://ridge.example/logo-wide.png' });
  assert.equal(ok.usable, true);
  assert.deepEqual([ok.image?.shape, ok.image?.transparent, ok.image?.tone], ['wide', true, '#14181e']);
  assert.match(ok.image!.dataUri, /^data:image\/png;base64,/);
  const withLogo = { ...b, logoCandidate: ok };
  // the design made no place for a logo: Roger puts it in the header's brand element and keeps the typed name for screen readers
  let c = await compile(page(), withLogo);
  const brand = c.html.match(/<a [^>]*data-fact="name"[^>]*>.*?<\/a>/)![0];
  assert.match(brand, /data-v2-brand/);
  assert.match(brand, /<img data-logo(="")? src="data:image\/png;base64,[^"]+" alt="Ridge Line Plumbing"[^>]*data-logo-shape="wide" data-tone="#14181e">/);
  assert.match(brand, /<span class="v2-sr">Ridge Line Plumbing<\/span>/);
  assert.ok(c.removed.some((x) => /business logo was placed in the header/.test(x)));
  // the build's plate (when the rendered check finds the logo hard to see): on the image, not on the design
  c = await compile(page(), withLogo, 'light');
  assert.match(c.html, /data-logo-plate="light"/);
  // a photo is not a logo
  const noise = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma: 70 } } }).png().toBuffer();
  L.setV2LogoFetcher(async () => noise);
  const photo = await L.resolveLogo({ ...b.logoCandidate, url: 'https://ridge.example/team-photo.png' });
  assert.equal(photo.usable, false);
  assert.match(photo.rejected!, /photo/);
  // no logo image: Roger's monogram stands beside the name
  c = await compile(page(), { ...b, logoCandidate: photo });
  assert.match(c.html, /<span class="v2-mark" data-logo="drawn" aria-hidden="true">RL<\/span>Ridge Line Plumbing/);
  // the design's own drawn mark stands when there is no logo image (named for screen readers); a real logo replaces it
  const drawn = { ...page(), html: page().html.replace('<a href="#top" data-fact="name">x</a>', '<a href="#top"><svg data-logo viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4"/></svg><span data-fact="name">x</span></a>') };
  c = await compile(drawn, { ...b, logoCandidate: photo });
  assert.match(c.html, /<svg data-logo=""[^>]*role="img" aria-label="Ridge Line Plumbing"/);
  assert.doesNotMatch(c.html, /class="v2-mark"/);
  c = await compile(drawn, withLogo);
  assert.doesNotMatch(c.html, /<svg[^>]*data-logo/);
  assert.match(c.html, /<img data-logo(="")? src="data:image\/png/);
  // the prompt asks for the logo on every page, and the brief tells Claude which one it has
  assert.match(D.V2_DESIGN_PROMPT, /Every page shows the business's logo at the top/);
  const db = D.designBrief(withLogo) as Record<string, any>;
  assert.deepEqual([db.logo.image.shape, db.logo.draw_a_mark], ['wide', false]);
  assert.ok(!JSON.stringify(db).includes('base64'), 'the logo bytes are not sent to Claude');
  L.setV2LogoFetcher(async () => null);
});

test('an owner who mistypes the name still finds their business: one-letter typos, swapped letters and plurals are matched (a vague word is not)', async () => {
  const { nameMatch } = await import('../src/v2/saved-search.js');
  assert.ok(nameMatch('Vogue Towers Lahore', 'vouge tower') >= 0.5, 'swapped letters and a plural');
  assert.ok(nameMatch("Joe's Barber Shop", 'Joes barber san marcos') >= 0.5);
  assert.ok(nameMatch('Caliber Restoration', 'Calibr Restoration') >= 0.5, 'a dropped letter');
  assert.ok(nameMatch('Vogue Towers Lahore', 'tower') < 0.5, 'one common word is not enough');
  const from = `imsg-typo${Date.now().toString(36)}`;
  await say(from, 'Hi Roger');
  const r = await say(from, 'Rdige Lines Plumbing');
  const text = r.replies.map((x: { text?: string; title?: string }) => `${x.text ?? ''} ${x.title ?? ''}`).join(' ');
  assert.match(text, /Is this your business\?|Which one is yours/);
  assert.match(text, /Ridge Line Plumbing/);
  // the town is never part of the name match: a business named like the owner's town is not offered as theirs
  const from2 = `imsg-town${Date.now().toString(36)}`;
  await say(from2, 'Hi Roger');
  const r2 = await say(from2, 'Copperleaf Plumbing & Air, Ridge Line TX');
  assert.doesNotMatch(r2.replies.map((x: { text?: string; title?: string }) => `${x.text ?? ''} ${x.title ?? ''}`).join(' '), /Ridge Line Plumbing/);
});

test('motion: a design with no marks gets the subtle default; its own marks are kept where they fit; the main action is never animated; Roger serves its runtime (never the design script)', async () => {
  const M = await import('../src/v2/motion.js');
  const b = await ridge();
  const opts = { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) };
  // no marks: the hero enters, later sections rise, the runtime is loaded from Roger's own path
  let c = await compileDesign(page(), b, opts);
  assert.match(c.html, /<section class="hero" data-motion="hero">/);
  assert.match(c.html, /<section id="visit" data-motion="reveal">/);
  assert.ok(c.html.includes(`<script src="${BASE}${M.motionPath}" defer></script>`));
  assert.ok(c.removed.some((x) => /subtle default/.test(x)));
  // the design's own marks: kept when they fit; an unknown one is removed; the main action's is removed
  const marked = page();
  marked.html = marked.html.replace('<section class="hero">', '<section class="hero" data-motion="hero">').replace('<section id="visit">', '<section id="visit" data-motion="wobble">')
    .replace('data-primary>Call now', 'data-primary data-motion="reveal">Call now');
  c = await compileDesign(marked, b, opts);
  assert.match(c.html, /<section class="hero" data-motion="hero">/);
  assert.doesNotMatch(c.html, /wobble/);
  assert.match(c.html, /<a class="btn"[^>]*data-primary=""[^>]*>Call now/);
  assert.doesNotMatch(c.html, /data-primary=""[^>]*data-motion/);
  assert.ok(c.removed.some((x) => /"wobble" is not one Roger plays/.test(x)));
  // Roger's runtime: served from its hashed path with a long cache; any other hash is refused
  const js = await realFetch(`${BASE}${M.motionPath}`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type') ?? '', /javascript/);
  assert.match(await js.text(), /ScrollTrigger|scrollTrigger/);
  // a page built with an earlier runtime still gets one (the current), on a short cache; a malformed name is refused
  const older = await realFetch(`${BASE}/v2/motion-0000000000.js`);
  assert.deepEqual([older.status, older.headers.get('cache-control')], [200, 'public, max-age=300']);
  assert.equal((await realFetch(`${BASE}/v2/motion-nothex.js`)).status, 404);
});

test('a business no earlier job labelled: its listing photos are looked at once (the builder photo step), the labels are kept, and the photo gate can clear them', async () => {
  const { savedPhotoLabels } = await import('../src/v2/brief.js');
  const key = 'place-PLACEmaple';
  assert.equal((await savedPhotoLabels(key)).photos.length, 0, 'no labels before the look');
  let looks = 0;
  const realLook = PL.v2PhotoLookDeps.look;
  PL.v2PhotoLookDeps.look = async () => { looks++; return { business: { name: 'Maple Street Plumbing', category: 'Plumber', website: null, summary: null }, colours: [], facts: { name: 'Maple Street Plumbing' }, actions: [], ownLines: [], services: [], items: [], story: null, notes: [],
    photos: [{ id: 'gph_m1', url: 'google-listing:PLACEmaple#1', width: 1600, height: 1200, orientation: 'landscape', uses: ['hero'], alt: 'Photo from Google Maps', seen: 'A plumber fixing a sink under a kitchen counter', seenKind: 'work', fp: 'fpm1' }] } as never; };
  try {
    const look = await PL.ensurePhotoLook(key, 1);
    assert.ok(look);
    await PL.ensurePhotoLook(key, 1);
    assert.equal(looks, 1, 'looked at once, then kept');
    const labels = await savedPhotoLabels(key);
    assert.deepEqual(labels.photos.map((p) => (p as { seen?: string }).seen), ['A plumber fixing a sink under a kitchen counter']);
    assert.ok(labels.from.some((f) => /V2 photo look/.test(f)));
  } finally { PL.v2PhotoLookDeps.look = realLook; }
});

test('a hero slideshow: the AI images replace the hero photo (no Google credit), the business motion is named, a pause button is there, the frame no longer drifts, and a light frame painted by the model is trimmed', async () => {
  const b = await ridge();
  const opts = { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) };
  const p = page();
  p.html = p.html.replace('<img data-photo="gph_p1" alt="">', '<div class="frame" data-motion="parallax"><img data-photo="gph_p1" alt=""></div>');
  const c = await compileDesign(p, b, { ...opts, heroShow: { ids: ['gen_aaaaaaaaaaaa', 'gen_bbbbbbbbbbbb', 'gen_cccccccccccc'], kind: 'wipe', seconds: 5, alt: 'Illustrations of plumber (AI-generated)' } });
  assert.match(c.html, /<div class="v2-heroshow" data-heroshow="wipe" data-seconds="5" role="group" aria-roledescription="slideshow"/);
  assert.equal((c.html.match(/class="v2-slide"/g) ?? []).length, 3);
  assert.match(c.html, /class="v2-heroshow__pause" aria-label="Pause the slideshow" aria-pressed="false"/);
  assert.doesNotMatch(c.html, /data-gphoto="PLACEridge#1"/, 'the Google photo is gone from the hero');
  assert.doesNotMatch(c.html, /class="frame" data-motion="parallax"/, 'the frame no longer drifts under a slideshow');
  assert.match(c.html, /\.v2-heroshow\{isolation:isolate\}/, 'the slides stay under the design text');
  assert.ok(c.removed.some((x) => /slideshow of 3 AI-generated illustrations \("wipe" motion/.test(x)));
  // a hero with no photo: the frame Claude made for the AI photos takes the slideshow; a photo further down is never used;
  // with no slides yet, the frame is removed (never shown empty)
  const typeLed = page();
  typeLed.html = typeLed.html.replace('<img data-photo="gph_p1" alt="">', '').replace('</main>', '<section><h2>Work</h2><img data-photo="gph_p1" alt=""></section></main>');
  const show = { ids: ['gen_aaaaaaaaaaaa', 'gen_bbbbbbbbbbbb'], kind: 'kenburns', seconds: 5, alt: 'x (AI-generated)' };
  const none = await compileDesign(typeLed, b, { ...opts, heroShow: show });
  assert.doesNotMatch(none.html, /class="v2-heroshow"/, 'no hero frame: no slideshow over a photo further down');
  assert.match(none.html, /data-gphoto="PLACEridge#1"/);
  const framedHero = { ...typeLed, html: typeLed.html.replace(/<h1/, '<img data-hero-slides alt=""><h1') };
  const filled = await compileDesign(framedHero, b, { ...opts, heroShow: show });
  assert.match(filled.html, /data-heroshow="kenburns"/);
  assert.doesNotMatch(filled.html, /data-hero-slides/);
  const empty = await compileDesign(framedHero, b, opts);
  assert.doesNotMatch(empty.html, /data-hero-slides|class="v2-heroshow"/);
  assert.ok(empty.removed.some((x) => /frame for AI hero photos was removed/.test(x)));
  // a real photo's caption goes with it when AI images take its place
  const captioned = page();
  captioned.html = captioned.html.replace('<img data-photo="gph_p1" alt="">', '<figure><div class="arch"><img data-photo="gph_p1" alt=""></div><figcaption>Two water heaters in a cupboard</figcaption></figure>');
  const cap = await compileDesign(captioned, b, { ...opts, heroShow: show });
  assert.match(cap.html, /data-heroshow="kenburns"/);
  assert.doesNotMatch(cap.html, /Two water heaters in a cupboard/);
  // CSS-made text: none on what Roger fills, no words or numbers anywhere; symbols and counters stay
  const css = sanitizeDesign({ ...page(), css: '.m [data-google="rating"]::before{content:"\\2605  ";color:red}.m [data-google="review_count"]::after{content:" Google reviews"}.x::after{content:"Since 1999"}.y::before{content:"\\2014";margin:0}.n::before{content:counter(s, decimal-leading-zero)}.e::after{content:""}.f{justify-content:space-between}' }).css;
  assert.doesNotMatch(css, /Google reviews|Since 1999|2605/);
  assert.match(css, /\.m \[data-google="rating"\]::before\{\s*;?color:red\}/);
  assert.match(css, /content:"\\2014"/);
  assert.match(css, /content:counter\(s, decimal-leading-zero\)/);
  assert.match(css, /content:""/);
  assert.match(css, /justify-content:space-between/);
  // a model-painted white frame is trimmed; a dark plain edge is left alone
  const sharp = (await import('sharp')).default;
  const { trimLightFrame } = await import('../src/v2/hero-image.js');
  const inner = await sharp({ create: { width: 320, height: 180, channels: 3, background: { r: 120, g: 60, b: 20 } } }).png().toBuffer();
  const framed = await sharp({ create: { width: 400, height: 225, channels: 3, background: { r: 255, g: 255, b: 255 } } }).composite([{ input: inner, left: 40, top: 22 }]).png().toBuffer();
  const t = await trimLightFrame(framed);
  assert.equal(t.trimmed, true);
  const m = await sharp(t.buffer).metadata();
  assert.ok(Math.abs(m.width! / m.height! - 16 / 9) < 0.02, 'back to 16:9');
  const dark = await sharp({ create: { width: 400, height: 225, channels: 3, background: { r: 8, g: 8, b: 8 } } }).png().toBuffer();
  assert.equal((await trimLightFrame(dark)).trimmed, false);
});

test('opening hours, designed by Roger in the page style (card, ledger or board): every day alike told once, varied days grouped; the week is data for the open-now script, never squeezed chips; anything not in Google day-by-day shape stays a plain list', async () => {
  const H = await import('../src/v2/hours.js');
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const same = H.hoursHtml(days.map((d) => `${d}: 11:00 AM – 5:00 AM`))!;
  assert.match(same, /<span class="v2-hours__label">Open every day<\/span><span class="v2-hours__time">11 AM – 5 AM<\/span><span class="v2-hours__note">Late night<\/span>/);
  assert.equal((same.match(/<li data-day=/g) ?? []).length, 7);
  assert.match(same, /<li data-day="0" data-open="660" data-close="300">/, 'each day carries its hours for the open-now badge');
  assert.match(same, /<ul class="v2-hours__week" hidden>/, 'the week is data, not drawn');
  // around the clock: said once (no "All day and night" beside "Open 24 hours")
  const allDay = H.hoursHtml(days.map((d) => `${d}: Open 24 hours`))!;
  assert.doesNotMatch(allDay, /All day and night/);
  // the other styles: every day alike is one row; ledger and board name themselves for their CSS
  for (const style of ['ledger', 'board'] as const) {
    const x = H.hoursHtml(days.map((d) => `${d}: Open 24 hours`), style)!;
    assert.match(x, new RegExp(`class="v2-hours v2-hours--${style}"`));
    assert.match(x, /data-days="0,1,2,3,4,5,6"><span class="v2-hours__icon">[^]*?<span class="v2-hours__d">Every day<\/span><span class="v2-hours__t">Open 24 hours<\/span>/);
  }
  assert.match(H.HOURS_CSS, /\.v2-hours__row\{display:flex;flex-wrap:wrap/, 'rows wrap in a narrow column instead of squeezing');
  assert.doesNotMatch(H.HOURS_CSS, /content:"Today"/);
  const varied = H.hoursHtml(['Monday: 9:00 AM – 6:00 PM', 'Tuesday: 9:00 AM – 6:00 PM', 'Wednesday: 9:00 AM – 6:00 PM', 'Thursday: 9:00 AM – 8:00 PM', 'Friday: 7:00 AM – 11:00 PM', 'Saturday: 10:00 AM – 4:00 PM', 'Sunday: Closed'])!;
  assert.match(varied, /data-days="0,1,2"><span class="v2-hours__icon"><svg[^]*?<\/svg><\/span><span class="v2-hours__d">Mon – Wed<\/span><span class="v2-hours__t">9 AM – 6 PM<\/span>/);
  assert.match(varied, /class="v2-hours__row is-closed" data-days="6">[^]*?<span class="v2-hours__d">Sun<\/span><span class="v2-hours__t">Closed<\/span>/);
  assert.match(varied, /<span class="v2-hours__d">Fri<\/span><span class="v2-hours__t">7 AM – 11 PM<\/span><span class="v2-hours__note">Late night<\/span>/);
  assert.equal(H.hoursHtml(['Mon–Fri 9 to 5']), undefined, 'an unknown shape is left as the plain list');
  // in a page with a full week: the design's bound list is replaced (a partial week stays the plain list)
  const b = await ridge();
  const partial = await compileDesign(page(), b, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(partial.html, /<ul data-fact-list="hours"><li>Monday: 8:00 AM – 5:00 PM<\/li>/);
  const week = { ...b, facts: { ...b.facts, hours: { ...b.facts.hours, value: days.map((d) => `${d}: 8:00 AM – 5:00 PM`) } } };
  const c = await compileDesign(page(), week, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, /<div class="v2-hours v2-hours--card" data-hours="">/);
  const led = await compileDesign(page(), week, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }), parts: { hours: 'ledger', cards: 'plain' } });
  assert.match(led.html, /<div class="v2-hours v2-hours--ledger" data-hours="">/);
  assert.doesNotMatch(c.html, /<ul data-fact-list="hours">/);
});

test('each page gets one design direction (a whole look, chosen per business and kept), never a shared list of techniques; food and trade get content notes only', async () => {
  const b = await ridge();
  assert.equal(D.isFood(b), false, 'a plumber is not food');
  assert.equal(D.isTrade(b), true, 'a plumber is a trade');
  const kind = (value: string, name = 'Ridge Co') => ({ ...b, identity: { ...b.identity, name: { ...b.identity.name, value: name }, category: { ...b.identity.category, value } } });
  const bbq = kind('Barbecue Restaurant'), roofer = kind('Roofing contractor'), clinic = kind('Dental clinic', 'Smile Dental');
  assert.equal(D.isFood(bbq), true);
  assert.equal(D.isTrade(roofer), true);
  assert.equal(D.isTrade(clinic), false);
  assert.match(D.FOOD_NOTES, /never invent a dish, an ingredient claim or a price/);
  assert.match(D.TRADE_NOTES, /Never invent a licence, insurance, guarantee/);
  // the notes are content only: no look (no section edges, bands, ornaments or type) shared by every business of a kind
  for (const notes of [D.FOOD_NOTES, D.TRADE_NOTES]) assert.doesNotMatch(notes, /angled|diagonal|closing band|full-bleed band|ornament|display face|palette/i);
  const Dir = await import('../src/v2/directions.js');
  assert.ok(Dir.DIRECTIONS.length >= 10);
  assert.equal(new Set(Dir.DIRECTIONS.map((d) => d.id)).size, Dir.DIRECTIONS.length);
  // most directions keep straight section edges: an angled or curved cut is one direction's idea, not every page's
  const cuts = Dir.DIRECTIONS.filter((d) => /angled cut|wave|curved \(wave\)|wavy SVG/i.test(d.brief));
  assert.ok(cuts.length <= 3, `${cuts.length} directions use shaped section edges`);
  for (const d of Dir.DIRECTIONS) assert.doesNotMatch(d.brief, /different from|previous (page|design)|vary|variety/i, `${d.id} asks for variety`);
  // a direction suits the kind of business, and the pool for each kind has several looks
  for (const [food, trade] of [[true, false], [false, true], [false, false]] as const) {
    const seenIds = new Set(Array.from({ length: 200 }, () => Dir.pickDirection(food, trade).id));
    assert.ok(seenIds.size >= 6, `only ${seenIds.size} directions for ${food ? 'food' : trade ? 'trade' : 'other'}`);
  }
  assert.ok(!Array.from({ length: 200 }, () => Dir.pickDirection(true, false).id).includes('blueprint'), 'a food business never gets the trade blueprint');
  const seen: string[] = [];
  const fake = { via: 'fake' as const, model: 'claude-opus-5-5', async call(req: { prompt: string }) { seen.push(req.prompt); throw new Error('stop'); } };
  const { CostLedger } = await import('../src/studio/concepts/ai.js');
  const swiss = Dir.directionById('swiss')!;
  for (const x of [bbq, b, clinic]) await D.designPage(x as never, { transport: fake as never, ledger: new CostLedger(2, 'test'), validate: () => [], retries: 0, direction: swiss }).catch(() => undefined);
  assert.match(seen[0], /NOTES for a food business/);
  assert.match(seen[1], /NOTES for a trade or home-service business/);
  assert.doesNotMatch(seen[2], /NOTES for/);
  for (const p of seen) assert.match(p, /DESIGN DIRECTION for this page: Swiss grid/);
  // the design returns its own hero shot ideas (required, possibly empty), with the rules for them in the system prompt
  assert.ok((D.V2_DESIGN_SCHEMA.required as string[]).includes('heroShots'));
  assert.match(D.V2_DESIGN_PROMPT, /heroShots: five ideas for photographs Roger generates with AI/);
  assert.match(D.V2_DESIGN_PROMPT, /Never people, faces or hands; never text, lettering, signs/);
});

test("the business's own brand comes first: its logo is looked at once, the direction is chosen among those that carry it; no brutalist look; an owner is asked for a logo Roger could not get", async () => {
  const Dir = await import('../src/v2/directions.js');
  const BL = await import('../src/v2/brand-look.js');
  assert.equal(Dir.directionById('brutalist'), undefined, 'brutalist is gone');
  // with a brand look, only the directions that fit it (that also suit the kind of business)
  const picks = new Set(Array.from({ length: 120 }, () => Dir.pickDirection(false, true, ['editorial', 'corporate', 'luxury']).id));
  assert.deepEqual([...picks].sort(), ['corporate', 'editorial'], 'luxury does not suit a trade, so only the two that do');
  assert.ok(new Set(Array.from({ length: 120 }, () => Dir.pickDirection(false, true, ['luxury']).id)).size > 2, 'no fit that suits the kind: any that suits it');
  // the look itself: off in tests, and with no usable logo there is nothing to look at
  const b = await ridge();
  assert.equal(BL.brandLookDeps.enabled(), false);
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 200, height: 60, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } } }).png().toBuffer();
  const withLogo = { ...b, logoCandidate: { ...b.logoCandidate, usable: true, image: { dataUri: `data:image/png;base64,${png.toString('base64')}`, width: 200, height: 60, shape: 'wide', tone: '#ffffff' } } } as never;
  const was = { ...BL.brandLookDeps };
  let asked = '';
  BL.brandLookDeps.enabled = () => true;
  BL.brandLookDeps.vision = (async (o: { prompt: string }) => { asked = o.prompt; return { data: { character: 'A flowing white script wordmark: classic and personal.', established: true, fits: ['editorial', 'luxury', 'corporate'] }, ms: 1 }; }) as never;
  try {
    assert.equal(await BL.brandLook(b, { food: false, trade: true }), undefined, 'no usable logo: no look');
    const look = (await BL.brandLook(withLogo, { food: false, trade: true }))!;
    assert.deepEqual(look.fits, ['editorial', 'corporate'], 'only directions that suit a trade are kept');
    assert.match(asked, /- blueprint: Technical blueprint/);
    assert.doesNotMatch(asked, /luxury/, 'directions that do not suit the kind are not offered');
    assert.match(BL.brandText(look), /THE BUSINESS'S OWN BRAND \(keep it\): A flowing white script wordmark/);
  } finally { Object.assign(BL.brandLookDeps, was); }
  // Wix's original file is tried before its resized copy
  const { logoUrls } = await import('../src/v2/logo.js');
  assert.deepEqual(logoUrls('https://static.wixstatic.com/media/ab_1~mv2.png/v1/fill/w_216,h_71/Logo.png'), ['https://static.wixstatic.com/media/ab_1~mv2.png', 'https://static.wixstatic.com/media/ab_1~mv2.png/v1/fill/w_216,h_71/Logo.png']);
  // no usable logo: the owner is asked for it first; their link becomes the logo (confirmed), never a fact shown as text
  const Q = await import('../src/v2/questions.js');
  assert.equal(Q.questionsFor(b)[0].field, 'logo');
  assert.ok(!Q.questionsFor(withLogo).some((q) => q.field === 'logo'));
  const owned = await buildV2Brief((await getBrief('place-PLACEridge')).brief as never, { ownerFacts: { logo: ownerFact('logo', 'https://ridge.example/logo.png', '2026-11-29T00:00:00Z') } });
  assert.deepEqual([owned.logoCandidate.url, owned.logoCandidate.status, owned.logoCandidate.note], ['https://ridge.example/logo.png', 'confirmed', 'sent by the owner']);
  assert.equal((owned.facts as Record<string, unknown>).logo, undefined);
});

test('the hero slideshow is made by itself only after a first preview, for a hero with a photo frame, never in tests', async () => {
  assert.equal(V.autoHeroDeps.enabled(), false, 'off under the test runner (no image spend in tests)');
  const code = { idea: 'x', fonts: [], css: '', html: '<main><section data-motion="hero"><h1>x</h1><img data-photo="p1" alt=""></section></main>', heroShots: ['a', 'b', 'c'] };
  assert.equal(await V.autoHeroSlides('v2_none', code), undefined, 'switched off: nothing made');
  const was = V.autoHeroDeps.enabled;
  V.autoHeroDeps.enabled = () => true;
  try {
    // no photo frame in the hero, or fewer than two ideas: nothing is made (and no run is even read)
    assert.equal(await V.autoHeroSlides('v2_none', { ...code, html: '<main><section><h1>x</h1></section><section><img data-photo="p1" alt=""></section></main>' }), undefined);
    assert.equal(await V.autoHeroSlides('v2_none', { ...code, heroShots: ['only one'] }), undefined);
    assert.equal(await V.autoHeroSlides('v2_none', code), undefined, 'no such run');
  } finally { V.autoHeroDeps.enabled = was; }
});

test('a reviews section with no review that passes selection is removed whole at view time (never an empty heading); with reviews it stays', async () => {
  const { dropEmptyRatings } = await import('../src/v2/compile.js');
  const page = (inner: string) => `<main><section data-v2-reviews=""><h2>From the guests</h2>${inner}</section><section><h2>Hours</h2></section></main>`;
  const empty = dropEmptyRatings(page('<div class="g-reviews"></div>'));
  assert.doesNotMatch(empty, /From the guests/);
  assert.match(empty, /Hours/);
  const full = dropEmptyRatings(page('<ul class="g-reviews__list"><li class="g-review">Great kebabs, worth the late drive.</li></ul>'));
  assert.match(full, /From the guests/);
  assert.doesNotMatch(full, /data-v2-reviews/);
});

test("a business's checked hero images are kept for its later pages (oldest first); an unchecked one is never reused", async () => {
  const { businessHeroSet } = await import('../src/v2/hero-image.js');
  const { studioDocs } = await import('../src/store.js');
  const base = { prompt: 'p', model: 'm', endpoint: 'e', usd: 0.19, width: 2048, height: 1152, runId: 'v2_00000000000000aa', businessKey: 'place-PLACEreuse', data: '' };
  await studioDocs.put('v2-generated', 'gen_000000000002', { ...base, id: 'gen_000000000002', at: '2026-11-28T10:02:00Z', check: { ok: true, describes: 'second', by: 'test' } });
  await studioDocs.put('v2-generated', 'gen_000000000001', { ...base, id: 'gen_000000000001', at: '2026-11-28T10:01:00Z', check: { ok: true, describes: 'first', by: 'test' } });
  await studioDocs.put('v2-generated', 'gen_000000000000', { ...base, id: 'gen_000000000000', at: '2026-11-28T10:00:00Z' });
  const set = await businessHeroSet('place-PLACEreuse');
  assert.deepEqual(set?.images.map((x) => x.id), ['gen_000000000001', 'gen_000000000002']);
  assert.ok(set?.images.every((x) => !('data' in x)), 'the image bytes are not carried on the run');
  assert.equal(await businessHeroSet('place-PLACEnone'), undefined);
});

test("reviews: the business's own name and town are never a person's name; with no quote that passes, the section shows Google's rating card instead of standing empty", async () => {
  const { selectReviews } = await import('../src/splash/reviews.js');
  const rv = (text: string) => ({ rating: 5, text, author: 'A guest' }) as never;
  const reviews = [rv('The tikka at Karachi was the best we have had in years, worth the late drive across town.'), rv('Our waiter Jordan was great and made the evening, thank you so much for everything.')];
  const without = selectReviews(reviews, {});
  assert.equal(without.selected.length, 0);
  const withPlaces = selectReviews(reviews, { places: ['Karachi Bar.B.Q DHA', 'Lahore'] });
  assert.equal(withPlaces.selected.length, 1, 'the business name is not a person; a real staff name still is');
  const { ratingFallback, dropEmptyRatings } = await import('../src/v2/compile.js');
  const html = '<main><section data-v2-reviews=""><div class="head"><h2>From the guests</h2></div></section></main>';
  const card = dropEmptyRatings(ratingFallback(html, { rating: 4, userRatingCount: 940, mapsUri: 'https://maps.google.com/?cid=1' }));
  assert.match(card, /<div class="head"><h2>From the guests<\/h2><\/div><div class="v2-rating-card"><span class="v2-rating-card__stars" aria-hidden="true">★★★★☆<\/span><span class="v2-rating-card__score">4\.0 <small>out of 5<\/small><\/span><span class="v2-rating-card__count">940 Google reviews<\/span><a class="v2-rating-card__link" href="https:\/\/maps\.google\.com\/\?cid=1"/);
  assert.doesNotMatch(dropEmptyRatings(ratingFallback(html, null)), /From the guests/, 'no rating either: the section goes');
});

test('the owner question round: food businesses are asked for dishes first; answers are read and kept, skips remembered, one rebuild at the end; a detail the saved design has no place for gets one design update', { timeout: 240_000 }, async () => {
  const Q = await import('../src/v2/questions.js');
  assert.deepEqual(Q.readList('Chicken tikka, karahi and naan'), ['Chicken tikka', 'Karahi', 'Naan']);
  assert.equal(Q.readLink('order on foodpanda.pk/restaurant/abc please'), 'https://foodpanda.pk/restaurant/abc');
  assert.equal(Q.readLink('no thanks'), null);
  const copperBrief = await buildV2Brief((await getBrief('place-PLACEcopper')).brief as never);
  assert.deepEqual(Q.questionsFor(copperBrief).slice(0, 2).map((q) => q.field), ['logo', 'dishes'], 'a bakery with no usable logo is asked for it, then for its signature dishes');
  assert.ok(!Q.questionsFor(await ridge()).some((q) => q.field === 'dishes'), 'a plumber is not asked for dishes');
  // the round in a conversation (the plumber): a skip, an order link the saved design has no place for, the rest skipped
  const fake = fakeTransport([page()]);
  D.setV2Transport(fake.transport as never);
  const from = 'imsg-round1';
  await say(from, 'Ridge Line Plumbing, Austin TX'); await say(from, 'yes');
  await until(async () => { const m = (await convo(from)).messages; return m.some(isPreview) && /1\/\d: I couldn't get your logo/.test(m.at(-1)?.text ?? '') ? true : undefined; });
  const calls = fake.calls.length;
  const runId = (await convo(from)).runId;
  assert.match((await say(from, 'Skip')).replies[0].text!, /^No problem\. 2\/\d: What services/);
  assert.match((await say(from, 'Skip')).replies[0].text!, /^No problem\. 3\/\d: Can customers book or order online/);
  assert.match((await say(from, 'https://ridge.example/book')).replies[0].text!, /^Got it\. 4\/\d: /);
  assert.match((await answerRound(from, 'Skip')).replies[0].text!, /Updating your preview with an order button now/);
  await until(async () => ((await convo(from)).messages.at(-1)?.text?.includes('Updated with an order button') ? true : undefined));
  const r = (await V.getRun(runId))!;
  assert.deepEqual([r.ownerFacts.orderUrl.value, r.ownerFacts.orderUrl.label], ['https://ridge.example/book', 'order online']);
  assert.deepEqual(r.round?.answered, ['orderUrl']);
  assert.ok(r.round!.skipped.includes('services'));
  assert.equal(r.versions.at(-1)!.brief!.desiredAction.id, 'call', 'an owner order link adds an action; the main action stays');
  assert.equal(fake.calls.length, calls + 1, 'one design update: the saved design had no place for an order link');
  assert.match(fake.calls.at(-1)!, /The owner of this business has sent new details for their page: orderUrl/);
  D.setV2Transport(null);
});

test('dishes and services as icon cards: each item gets the icon that stands for it (3D for food, line for trades, or as the design chose); Roger serves the 3D icons', async () => {
  const { iconFor } = await import('../src/v2/icon-map.js');
  assert.equal(iconFor('Chicken karahi', 'dish').d3, '1f958');
  assert.equal(iconFor('Fresh naan', 'dish').d3, '1fad3');
  assert.equal(iconFor('Home delivery', 'service').d3, '1f6f5');
  assert.equal(iconFor('Drain cleaning', 'service').line, 'droplet');
  // trades: each kind of job its own icon
  assert.equal(iconFor('Emergency plumbing', 'service').line, 'urgent');
  assert.equal(iconFor('Water heater repair', 'service').line, 'flame');
  assert.equal(iconFor('Leak detection', 'service').line, 'ripple');
  assert.equal(iconFor('Roof replacement', 'service').line, 'home');
  assert.equal(iconFor('Gutter installation', 'service').line, 'cloud-rain');
  assert.equal(iconFor('Storm damage repair', 'service').line, 'cloud-storm');
  assert.equal(iconFor('Free roof inspection', 'service').line, 'search');
  assert.equal(iconFor('Something unusual', 'dish').d3, '1f37d-fe0f', 'a plate when nothing matches');
  const b = await ridge();
  const withServices = { ...b, facts: { ...b.facts, services: { ...b.facts.services, value: ['Drain cleaning', 'Water heaters'], usable: true, status: 'verified' as const } } };
  const c = await compileDesign(page(), withServices as never, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(c.html, /<ul class="v2-cards v2-cards--service v2-cards--line v2-cards--feature v2-cards--s-soft" data-motion-cards="" aria-label="Services"><li class="v2-card"><span class="v2-card__icon"><svg[^>]*>[^]*?<\/svg><\/span><span class="v2-card__name">Drain cleaning<\/span><\/li>/);
  const food = { ...withServices, identity: { ...b.identity, category: { ...b.identity.category, value: 'Bakery' } }, facts: { ...withServices.facts, dishes: { field: 'dishes', value: ['Sourdough', 'Lemon tart'], status: 'verified' as const, sources: [], usable: true } } };
  const p = page(); p.html = p.html.replace('</main>', '<section><h2>Baked daily</h2><ul data-fact-list="dishes"></ul></section></main>');
  const f = await compileDesign(p, food as never, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }) });
  assert.match(f.html, /<ul class="v2-cards v2-cards--dish v2-cards--3d v2-cards--s-soft"[^>]*><li class="v2-card" data-motion-hover=""><span class="v2-card__icon"><img src="[^"]+\/v2\/icon3d\/1f950\.webp"/);
  // the design's own icon choice survives the sanitizer; the direction's card style is applied
  const chose = page(); chose.html = chose.html.replace('<ul data-fact-list="services">', '<ul data-fact-list="services" data-icons="3d">');
  const own = await compileDesign(chose, withServices as never, { base: BASE, runId: 'v2_0000000000000001', fonts: async () => ({ faces: [], missing: [] }), parts: { hours: 'board', cards: 'outline' } });
  assert.match(own.html, /<ul class="v2-cards v2-cards--service v2-cards--3d v2-cards--feature v2-cards--s-outline"/);
  const icon = await realFetch(`${BASE}/v2/icon3d/1f950.webp`);
  assert.deepEqual([icon.status, icon.headers.get('content-type')], [200, 'image/webp']);
  assert.equal((await realFetch(`${BASE}/v2/icon3d/zzzz.webp`)).status, 404);
});
