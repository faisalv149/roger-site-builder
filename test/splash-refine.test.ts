import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load } from 'cheerio';

// a scratch data folder, set before any module that reads settings loads (the recheck test saves records)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-refine-'));
Object.assign(process.env, { MOCK: '1', CLAUDE_CLI: '0', ANTHROPIC_API_KEY: '', DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out') });
const { classifyTrade } = await import('../src/splash/classify.js');
const { fillGoogleSlots } = await import('../src/splash/slots.js');

test('trade: a specific Google category no row covers is not second-guessed from a few website words; a strong match still counts', () => {
  const cowork = classifyTrade({ category: 'Coworking Space', name: 'Deskhub', websiteText: 'Book a meeting room. Car parking on site. Our service team.' });
  assert.deepEqual([cowork.row.id, cowork.askOwner, cowork.guess, cowork.via], ['generic', false, undefined, 'category'], 'no "Is your business an auto repair?"');
  const generic = classifyTrade({ name: 'Deskhub', websiteText: 'oil change' });
  assert.equal(generic.askOwner, true, 'no category at all: the weak guess is still asked about');
});

test('the owner question uses "an" before a vowel', async () => {
  const src = fs.readFileSync(new URL('../src/splash/collect.ts', import.meta.url), 'utf8');
  assert.match(src, /\/\^\[aeiou\]\/i\.test\(choice\.guess\.label\) \? 'an' : 'a'/);
});

test('an empty live slot leaves no bare label behind (kit 5 on): "Today" with no hours goes; a value keeps its label', () => {
  const html = '<main><p class="rk-hero__meta">Today <span data-google="hours_today"></span> <span data-google="open_now"></span> <span class="g-src">· <a class="g-attr" href="https://maps.google.com/">Google Maps</a></span></p><p class="x">Visit us <span data-fact="address">1 Elm St</span></p></main>';
  const none = load(fillGoogleSlots(html, null, { hideEmpty: true }));
  assert.equal(none('.rk-hero__meta').length, 0, 'the bare "Today" line goes');
  assert.equal(none('.x').length, 1, 'other lines stay');
  assert.match(load(fillGoogleSlots(html, null, {}))('.rk-hero__meta').text(), /Today/, 'pages made before kit 5 render as they did');
  const live = load(fillGoogleSlots(html, { weekday: ['Monday: 9:00 AM – 6:00 PM', 'Tuesday: 9:00 AM – 6:00 PM', 'Wednesday: 9:00 AM – 6:00 PM', 'Thursday: 9:00 AM – 6:00 PM', 'Friday: 9:00 AM – 6:00 PM', 'Saturday: 9:00 AM – 6:00 PM', 'Sunday: 9:00 AM – 6:00 PM'], openNow: true, utcOffsetMinutes: 0 } as never, { hideEmpty: true }));
  assert.match(live('.rk-hero__meta').text(), /Today\s+9:00 AM – 6:00 PM/);
});

test('a recheck lists the added pictures\' open questions from the revision\'s current notes', async () => {
  const { runSplashJob, recheckSplash } = await import('../src/splash/jobs.js');
  const { studioDocs } = await import('../src/store.js');
  const { splashFixtures } = await import('./splash-fixtures.js');
  const fx = await splashFixtures();
  const at = new Date().toISOString();
  const j = await runSplashJob({ id: 'sp_00000000000000r1', createdAt: at, updatedAt: at, placeId: 'PLACEtest', status: 'collecting', costUsd: 0, attempts: 0 },
    { transport: fx.fakeTransport().transport, review: false, images: false, direction: false, collect: async () => fx.plan, prepare: async () => fx.base });
  assert.equal((j.withheld ?? []).filter((d) => d.rule === 'added-picture').length, 0);
  // notes restored on the revision after the page was made
  await studioDocs.put('studio-picture-notes', `${fx.plan.businessKey}--r${fx.plan.revision}`, { businessKey: fx.plan.businessKey, revision: fx.plan.revision, fromRevision: 1, at,
    pictures: [{ id: 'g1', url: 'x', page: 'p', width: 1, height: 1, outcome: 'usable', note: 'Shown on the branch page.', review: ['People: staff to confirm.'], confirmed: false, identity: {} }] });
  const again = await recheckSplash(j, { review: false });
  assert.deepEqual(again.withheld!.filter((d) => d.rule === 'added-picture').map((d) => [d.id, d.action]), [['g1', 'review']]);
  assert.match(again.withheld!.find((d) => d.id === 'g1')!.reason, /People: staff to confirm/);
});

test('an address with a phrase repeated side by side is kept as verified and put to the owner as a question', async () => {
  const { repeatedPhrase, ownerQuestions } = await import('../src/splash/facts.js');
  assert.equal(repeatedPhrase('58-A2 Tipu Rd, Block A-2 Block A 2 Gulberg III, Lahore, 54000, Pakistan'), 'Block A-2');
  assert.equal(repeatedPhrase('12 Main St, Suite 4 Suite 4, Austin'), 'Suite 4');
  for (const ok of ['1 Test Rd, Austin, TX 78701, USA', 'Walla Walla, WA 99362', '100 100th St, New York']) assert.equal(repeatedPhrase(ok), undefined, ok);
  const address = '12 Elm St, Unit 4B Unit 4B, Springfield';
  const qs = ownerQuestions({ facts: [{ field: 'address', value: address, source: 'google', source_ref: 'places:formattedAddress', retrieved_at: 'x' }], conflicts: [] } as never);
  assert.deepEqual(qs.map((q) => q.field), ['address']);
  assert.match(qs[0].text, /"12 Elm St, Unit 4B Unit 4B, Springfield", with "Unit 4B" twice\. Is that how it should read\?/);
});
