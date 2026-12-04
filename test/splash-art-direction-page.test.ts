import test from 'node:test';
import assert from 'node:assert/strict';
import { previewPlan, photoClearance, clearedInput, artDirectionNote, artDirectionPageProblems, withGeneratedGrounds, navAttr } from '../src/splash/art-direction-page.js';
import { kitCss, GENERATED_GROUND_CSS } from '../src/splash/kit.js';
import type { ArtDirection, ArtDirectorContext } from '../src/splash/art-director.js';

// a Google-only barber: a large interior, a portrait sign, a haircut (a person), and a second interior with an open rights review
const photo = (id: string, width: number, height: number, alt: string) => ({ id, url: `https://example.test/${id}.jpg`, width, height, orientation: 'landscape' as const, uses: ['card', 'gallery'], alt, services: [] });
const PHOTOS = [photo('interior', 4080, 3072, 'Barbershop interior with barber chairs and stations'), photo('sign', 3024, 4032, 'Shop sign above glass entrance'), photo('cut', 734, 1549, 'Side view of short haircut, trimmed beard'), photo('room2', 2000, 1300, 'Barbershop interior with mirrors')];
function ctx(reviews: ArtDirectorContext['reviews'] = [], photos = PHOTOS): ArtDirectorContext {
  return {
    plan: { trade: { row: 'barber', confidence: 0.95 }, fact_sheet: [], screen_plan: { screens: ['hero', 'expect', 'where', 'cta'].map((screen) => ({ screen, label: screen, content: '' })), merged: [], dropped: [] } } as never,
    input: { business: { name: "Joe's", category: 'Barber shop', website: null }, colours: [], facts: { name: "Joe's" }, actions: [{ id: 'call', label: 'Call now', kind: 'call' }], photos, ownLines: [], services: [], items: [], story: null, notes: [] } as never,
    heroPlan: null, reviews, pages: [{ slug: 'visit', label: 'Visit', purpose: '' }],
  };
}
function plan(): ArtDirection {
  return {
    customer_action: { primary: 'call', secondary: [], why: '', sources: ['action:call'] },
    concept: { name: 'Early chair', idea: '', sources: ['fact:name'] },
    headline: { text: "Joe's Barber Shop on S CM Allen Pkwy", sources: ['fact:name'], desktop_px: 64, phone_px: 34, max_lines_desktop: 2, max_lines_phone: 3 },
    hero: { layout: 'full', photo: 'interior', photo_role: 'Shows the interior.', desktop: { composition: '', photo_share: 1, frame_ratio: '16:10' }, phone: { composition: '', photo_position: 'first', frame_ratio: '4:3' }, sources: ['photo:interior'] },
    assets: [
      { id: 'a1', kind: 'evidence-photo', use: 'hero', photo: 'interior', brief: 'Barbershop interior', decorative: false },
      { id: 'a2', kind: 'evidence-photo', use: 'where', photo: 'sign', brief: 'Shop sign above glass entrance', decorative: false },
      { id: 'a3', kind: 'evidence-photo', use: 'expect, small inset', photo: 'cut', brief: 'Side view of short haircut', decorative: false },
      { id: 'a4', kind: 'abstract-css', use: 'expect ground', photo: null, brief: 'Warm off-white with hairlines', decorative: true },
    ],
    type: { display: 'Archivo', text: 'Source Sans 3', scale: '', why: '', sources: ['fact:name'] },
    navigation: { header: 'over', items: [{ label: 'What to expect', target: '#expect' }, { label: 'Visit', target: 'page:visit' }, { label: 'Call', target: 'action:call' }], persistent_action: 'call', phone: 'dock', why: '', sources: ['action:call'] },
    sections: [{ screen: 'hero', ground: 'photo', weight: 'lead', why: '', sources: ['photo:interior'] }, { screen: 'expect', ground: 'tint', weight: 'compact', why: '', sources: [] }, { screen: 'where', ground: 'plain', weight: 'full', why: '', sources: [] }, { screen: 'cta', ground: 'generated', weight: 'compact', why: '', sources: [] }],
    motion: { hero: 'subtle', section: null, reduced_motion: 'none', why: '' },
    higgsfield: { screen: 'cta', use: 'closing ground', prompt: 'Abstract amber light on charcoal.', aspect_ratio: '21:9', why: '', sources: ['fact:hours'] },
    fallback: { hero: 'A type hero on a charcoal field.', assets: 'A CSS gradient from charcoal to amber.', live_google: 'Weekly hours.' },
    // a risk that names the person photo: it must NOT clear it
    risks: [{ risk: 'The haircut photo shows a person; staff have looked and it is fine.', mitigation: 'Use it small.', sources: ['photo:cut'] }],
  };
}

test('clearance: open rights or people reviews and person subjects withhold a photo; a risk sentence never clears one', () => {
  assert.deepEqual(photoClearance(PHOTOS[0], ctx()), { cleared: true, reasons: [] });
  const person = photoClearance(PHOTOS[2], ctx());
  assert.equal(person.cleared, false);
  assert.match(person.reasons[0], /identifiable person/);
  const rights = photoClearance(PHOTOS[0], ctx([{ id: 'interior', reason: 'Usage rights unconfirmed: the business must confirm Roger may use it.' }]));
  assert.equal(rights.cleared, false);
  assert.match(rights.reasons[0], /open staff review \(usage rights\)/);
  const people = photoClearance(PHOTOS[0], ctx([{ id: 'interior', reason: 'People: shows several people in the lounge; staff to confirm.' }]));
  assert.match(people.reasons[0], /open staff review \(an identifiable person\)/);
  // the plan's risk says the haircut photo is "fine": the preview still withholds it and drops its asset
  const pp = previewPlan(plan(), ctx());
  assert.equal(pp.photos.find((p) => p.id === 'cut')!.cleared, false);
  assert.deepEqual(pp.photos.find((p) => p.id === 'cut')!.planned, ['asset a3 (expect, small inset)']);
  assert.ok(!pp.plan.assets.some((a) => a.photo === 'cut'));
  assert.ok(pp.changes.some((c) => /asset a3 \(cut, expect, small inset\) dropped: identifiable person/.test(c)));
  assert.deepEqual(clearedInput(ctx().input, pp).photos.map((p) => p.id), ['interior', 'sign', 'room2'], 'a withheld photo never reaches the generator');
  assert.equal(pp.hero.how, 'as-planned');
});

test('a withheld hero: a cleared alternative that can carry the same hero, else the plan\'s fallback', () => {
  // the interior has an open rights review: the second interior (cleared, landscape, 2000px) carries the full hero
  const alt = previewPlan(plan(), ctx([{ id: 'interior', reason: 'Usage rights unconfirmed.' }]));
  assert.deepEqual([alt.hero.how, alt.hero.planned, alt.hero.used, alt.hero.layout], ['cleared-alternative', 'interior', 'room2', 'full']);
  assert.equal(alt.plan.assets.find((a) => a.id === 'a1')!.photo, 'room2');
  assert.equal(alt.plan.hero.photo_role, 'Shows Barbershop interior with mirrors.', 'the role says only what the alternative\'s evidence says');
  // no cleared photo can carry a full hero (the sign is portrait, the person photo is withheld): the plan's type fallback
  const fb = previewPlan(plan(), ctx([{ id: 'interior', reason: 'Usage rights unconfirmed.' }], PHOTOS.slice(0, 3)));
  assert.deepEqual([fb.hero.how, fb.hero.used, fb.hero.layout], ['plan-fallback', null, 'type']);
  assert.match(fb.hero.why, /the plan's fallback, "A type hero on a charcoal field\."/);
  assert.equal(fb.plan.navigation.header, 'solid', 'a header over the photo needs a full-bleed photo');
  assert.equal(fb.plan.sections[0].ground, 'plain');
  assert.deepEqual([fb.plan.hero.desktop.photo_share, fb.plan.hero.desktop.frame_ratio, fb.plan.hero.phone.photo_position], [0, null, 'none']);
  // a planned photo that is not in the page's input (its check could not be matched) is not cleared: the fallback
  const missing = previewPlan(plan(), ctx([], [PHOTOS[1], PHOTOS[2]]));
  assert.deepEqual([missing.hero.how, missing.hero.layout], ['plan-fallback', 'type']);
  assert.match(missing.photos.find((p) => p.id === 'interior')!.reasons[0], /not in this page's input/);
  // every planned photo under review (as at Kickstart): the hero falls back too
  const all = previewPlan(plan(), ctx(PHOTOS.map((p) => ({ id: p.id, reason: 'Usage rights unconfirmed.' }))));
  assert.equal(all.hero.how, 'plan-fallback');
  assert.deepEqual(all.cleared, []);
});

const PAGE = `<header data-rk-nav="over"><a href="#expect">What to expect</a><a data-page="visit">Visit</a><a data-action="call">Call</a></header><main>
<section id="hero" data-screen="hero" data-rk-hero="full" data-rk-ground="photo"><div class="rk-frame"><img data-photo="interior"></div><h1>Joe's Barber Shop on S CM Allen Pkwy</h1></section>
<section id="expect" data-screen="expect" data-rk-ground="tint"></section><section id="where" data-screen="where" data-rk-ground="plain"><img data-photo="sign"></section>
<section id="cta" data-screen="cta" data-rk-ground="generated" data-rk-generated="hf1"></section></main>`;
const slot = { asset: 'hf1', screen: 'cta' };

test('the page follows the plan: h1, hero, header links, section order and grounds, withheld photos, the generated slot', () => {
  const pp = previewPlan(plan(), ctx());
  assert.deepEqual(artDirectionPageProblems({ html: PAGE }, pp, ['cut'], slot), []);
  // the name bound as a fact (Roger fills it) reads as the planned headline; unfilled, it does not
  const bound = PAGE.replace("<h1>Joe's Barber Shop on S CM Allen Pkwy</h1>", '<h1><span data-fact="name"></span> on S CM Allen Pkwy</h1>');
  assert.deepEqual(artDirectionPageProblems({ html: bound }, pp, ['cut'], slot, { name: "Joe's Barber Shop" }), []);
  assert.ok(artDirectionPageProblems({ html: bound }, pp, ['cut'], slot, {}).some((x) => /h1 must be exactly/.test(x)));
  const bad = PAGE.replace("Joe's Barber Shop on S CM Allen Pkwy", 'Fresh fades daily').replace('data-rk-hero="full"', 'data-rk-hero="split"').replace('<a data-page="visit">Visit</a>', '')
    .replace('data-rk-ground="tint"', 'data-rk-ground="brand"').replace('<img data-photo="sign">', '<img data-photo="sign"><img data-photo="cut">').replace(' data-rk-generated="hf1"', '');
  const e = artDirectionPageProblems({ html: bad }, pp, ['cut'], slot);
  for (const re of [/h1 must be exactly the plan's headline/, /data-rk-hero="full" \(found "split"\)/, /link "Visit" \(page:visit\)/, /section#expect needs data-rk-ground="tint"/, /Photo cut is withheld/, /section#cta needs data-rk-generated="hf1"/]) assert.ok(e.some((x) => re.test(x)), `${re}\n${e.join('\n')}`);
});

test('the generator is told the plan, the cleared photos only, and that the generated image is a decorative layer', () => {
  const pp = previewPlan(plan(), ctx());
  const note = JSON.parse(artDirectionNote(pp, [{ slug: 'visit', label: 'Visit', purpose: '' }], slot));
  assert.equal(note.h1.text_exactly, "Joe's Barber Shop on S CM Allen Pkwy");
  assert.equal(note.header['data-rk-nav'], 'over');
  assert.match(note.header.links_in_order[0], /data-page="home"/, 'a site with pages links Home first (the kit requires it on every page)');
  assert.equal(JSON.parse(artDirectionNote(pp, [], slot)).header.links_in_order.some((l: string) => /data-page="home"/.test(l)), false, 'a one-page site has no Home link to add');
  assert.deepEqual(note.photos_you_may_use, ['interior', 'sign', 'room2']);
  assert.match(note.generated_ground.rule, /never an <img>, has no caption or alt text, and the copy never mentions it/);
  assert.equal(navAttr('solid'), 'glass');
});

test('the generated ground: a CSS layer switched on only when the image exists; never an <img>; the CSS ground shows without it', () => {
  const html = `<html><head></head><body>${PAGE}</body></html>`;
  assert.equal(withGeneratedGrounds(html, []), html, 'no image: nothing added, the section keeps its own CSS ground');
  const on = withGeneratedGrounds(html, [{ asset: 'hf1', screen: 'cta', url: 'http://x/api/splash/sp_1/generated/hf1.webp' }]);
  assert.match(on, /<style data-rk-generated-grounds>section#cta\[data-rk-generated="hf1"\]\{--rk-generated:url\("http:\/\/x\/api\/splash\/sp_1\/generated\/hf1\.webp"\)\}<\/style><\/head>/);
  assert.ok(!/<img[^>]*generated/.test(on));
  assert.ok(kitCss(6).includes(GENERATED_GROUND_CSS) && !kitCss(5).includes(GENERATED_GROUND_CSS));
  assert.match(GENERATED_GROUND_CSS, /var\(--rk-generated,none\) center\/cover/, 'without the variable the layer is empty');
  // a checked image carries its scrim
  assert.match(withGeneratedGrounds(html, [{ asset: 'hf1', screen: 'cta', url: 'http://x/g.webp', scrim: 'rgba(31,30,28,0.4)' }]), /--rk-generated:url\("http:\/\/x\/g\.webp"\);--rk-generated-scrim:rgba\(31,30,28,0\.4\)\}/);
});

test('the kit check accepts what the plan asks for (data-rk-ground, data-rk-generated) and still refuses unknown values', async () => {
  const { kitProblems } = await import('../src/splash/build.js');
  const input = ctx().input;
  const ok = kitProblems({ html: PAGE, css: '', fonts: [] } as never, input);
  assert.ok(!ok.some((e) => /data-rk-ground|data-rk-generated/.test(e)), ok.join('\n'));
  const bad = kitProblems({ html: PAGE.replace('data-rk-ground="tint"', 'data-rk-ground="neon"'), css: '', fonts: [] } as never, input);
  assert.ok(bad.some((e) => /data-rk-ground="neon" must be one of/.test(e)), bad.join('\n'));
});
