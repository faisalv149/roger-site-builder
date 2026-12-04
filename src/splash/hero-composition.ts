/**
 * The hero composition plan (kit 7, new jobs only): one structured, explained decision about the first screen, made
 * from the business's evidence (its cleared photos and their known subjects), its customers' main action, its tone and
 * the Art Director's hero, never to make consecutive pages look different. No AI: rules over evidence, each choice with
 * its reason.
 *
 * Compositions (a visual vocabulary, not templates): a full image with words over it; a split giving an object and the
 * words comparable weight; centred type on a graphic field (abstract generated art, or its designed CSS field); an
 * editorial collage of bold type with the business's own photos placed around it; type-led (the words alone on a
 * designed colour ground). Navigation follows the composition: a solid bar, an overlay, a floating group or a minimal
 * menu; on phones every treatment keeps every link (the menu) and the main action (the menu bar and the bottom bar).
 *
 * Generated hero art (Higgsfield) is planned only, and only as illustrative or abstract art (colour, light, shapes,
 * texture, a graphic motif): never the business, its premises, staff, products or work. Headline and buttons stay in
 * HTML, outside the image. Each plan carries a polished CSS fallback for when the art is absent or unreadable.
 */
import type { FrontendInput } from '../studio/frontend/page.js';
import { load } from 'cheerio';
import { DEPICTS_PATTERN, personSubject, photoSubject, withoutNegations } from './art-director.js';

export const COMPOSITIONS = ['full-image', 'split', 'centered-graphics', 'editorial-collage', 'type-led'] as const;
export const NAV_TREATMENTS = ['solid-bar', 'overlay', 'floating-group', 'minimal-menu'] as const;
export const VISUAL_SOURCES = ['business-photo', 'generated-art', 'css-fallback'] as const;
export type Composition = typeof COMPOSITIONS[number];
export type NavTreatment = typeof NAV_TREATMENTS[number];
export type VisualSource = typeof VISUAL_SOURCES[number];
type Box = { x: number; y: number; w: number; h: number };

export interface HeroCompositionPlan {
  version: 1;
  composition: Composition;
  /** the kit's hero layout and navigation values the page uses */
  kit: { hero: 'full' | 'split' | 'collage' | 'type'; nav: 'over' | 'solid' | 'float' | 'minimal' };
  tone: 'warm' | 'bold' | 'calm' | 'technical';
  /** why this composition, in plain words, each resting on evidence */
  why: string[];
  sources: string[];
  headline: { text: string; max_ch: number; max_lines: { desktop: number; phone: number }; px: { desktop: number; phone: number } };
  image: {
    source: VisualSource;
    /** photos (cleared for a customer preview) the hero shows, with the frame shape when it is one photo */
    photos: { id: string; caption: string | null }[]; frame_ratio: string | null;
    /** the image's share of the hero's width at 1440 and of the first screen's height at 390 */
    share: { desktop: number; phone: number };
    placement: string;
  };
  /** where the words may sit (percent of the hero box): no photo detail, no art focal point inside it */
  text_safe_area: { desktop: Box; phone: Box };
  cta: { primary: string; secondary: string | null; desktop: string; phone: string };
  phone: { order: string[]; note: string };
  nav: { treatment: NavTreatment; why: string; phone: string };
  /** the planned Higgsfield artwork (generated-art only): planned, priced, never sent from here */
  art: null | { provider: 'higgsfield'; status: 'planned'; generation_calls: 0; sent: false; model: string; endpoint: string; prompt: string; negative: string; aspect_ratio: string; phone_crop: string; resolution: string; estimated_usd: number; estimate_source: string };
  /** the designed ground shown when there is no art, or the art is not readable: colour, gradients and shapes */
  css_fallback: { colours: string[]; description: string };
}

export interface HeroEvidenceInput {
  name: string; category: string | null; city: string | null;
  trade: { row: string; family: string; calm: boolean };
  /** the business's actions and its main one (the bottom bar's main action) */
  actions: { id: string; label: string }[]; primary: string;
  /** photos already cleared for a customer preview (see art-direction-page.ts) */
  photos: FrontendInput['photos'];
  colours: string[];
  headline: string;
  /** the Art Director's hero, when there is a plan */
  preferred?: { layout: string; photo: string | null; source?: string } | null;
}

/** the recorded Higgsfield price for one Z-Image Turbo 2k still (its own estimate endpoint, 2026-11-26); planning only */
export const HERO_ART_ESTIMATE = { usd: 0.015, model: 'Z-Image Turbo', endpoint: 'z-image/turbo', source: 'recorded from Higgsfield POST /estimate/z-image/turbo on 2026-11-26 (a price lookup; this plan makes no call)' };
export const HERO_ART_NEGATIVE = 'Abstract or illustrative art only. No people, faces or hands. No buildings, rooms, furniture or storefronts. No food, products or finished work. No text, letters, numbers, logos or signage. No photograph of anything real.';

const PLACE = /\b(interior|room|shop|salon|studio|lounge|space|storefront|entrance|bar|dining|kitchen|counter|chairs?|stations?|office|clinic|gym|garage|workshop)\b/i;
const TECHNICAL = /\b(cowork\w*|software|tech\w*|it (?:services|support|solutions)|digital|agenc(?:y|ies)|consult\w*|marketing|design\w*|startups?|saas|data|web|apps?|crypto|fintech|accounting|engineer\w*)\b/i;
const BOLD = /\b(bars?|club\w*|tattoo\w*|gym|fitness|barber\w*|records|music|streetwear|skate\w*|brewer(?:y|ies)|nightlife)\b/i;

/** a listing's stock description says nothing about what a photo shows */
const GENERIC = /^photo (?:of .* )?from google maps\.?$/i;
const knownSubject = (p: FrontendInput['photos'][number]) => { const s = photoSubject(p); return s && !GENERIC.test(s.trim()) ? s : null; };
const usableOf = (ps: FrontendInput['photos']) => ps.filter((p) => knownSubject(p) && !personSubject(p) && !p.notForHero && p.width >= 640);
const ratio = (p: FrontendInput['photos'][number]) => { const g = (a: number, b: number): number => (b ? g(b, a % b) : a); const d = g(p.width, p.height); return `${p.width / d}:${p.height / d}`; };
const linesFor = (text: string, ch: number) => { let lines = 1, len = 0; for (const w of text.trim().split(/\s+/)) { if (len && len + 1 + w.length > ch) { lines++; len = w.length; } else len += (len ? 1 : 0) + w.length; } return lines; };

/** the plan: a composition chosen from the evidence, then sized, placed and given its navigation */
export function planHeroComposition(ev: HeroEvidenceInput): HeroCompositionPlan {
  const usable = usableOf(ev.photos);
  const wide = usable.filter((p) => p.width >= 1400 && p.width >= p.height * 1.25 && PLACE.test(photoSubject(p)!)).sort((a, b) => b.width * b.height - a.width * a.height);
  const words = `${ev.category ?? ''} ${ev.name} ${ev.trade.row}`;
  const tone: HeroCompositionPlan['tone'] = ev.trade.calm ? 'calm' : TECHNICAL.test(words) ? 'technical' : BOLD.test(words) ? 'bold' : 'warm';
  const why: string[] = [], sources: string[] = [];
  let composition: Composition | undefined, photos: FrontendInput['photos'] = [];
  // 1. the Art Director's hero, when the cleared photos can carry it (its reasons are already the business's evidence)
  const pref = ev.preferred, prefPhoto = pref?.photo ? usable.find((p) => p.id === pref.photo) : undefined;
  if (pref?.layout === 'full' && prefPhoto && wide.includes(prefPhoto)) { composition = 'full-image'; photos = [prefPhoto]; why.push(`The Art Director led with ${prefPhoto.id} full-bleed, and it is a cleared, large landscape photo of the place ("${photoSubject(prefPhoto)}"): it can fill the screen.`); }
  else if (pref?.layout === 'collage' && usable.length >= 3) { composition = 'editorial-collage'; photos = usable.slice(0, 3); why.push(`The Art Director planned a collage, and ${usable.length} cleared photos have known subjects to place around the words.`); }
  else if (pref?.layout === 'split' && prefPhoto) { composition = 'split'; photos = [prefPhoto]; why.push(`The Art Director split the hero with ${prefPhoto.id} ("${photoSubject(prefPhoto)}"), which is cleared: the photo and the words share the first screen.`); }
  else if (pref?.photo && !prefPhoto) why.push(`The Art Director's hero photo ${pref.photo} is not cleared for a customer preview (an open staff review or no known subject), so the hero is planned from what is cleared.`);
  // 2. otherwise the evidence itself
  if (!composition) {
    if (usable.length >= 3) { composition = 'editorial-collage'; photos = usable.slice(0, 3); why.push(`${usable.length} cleared photos have known subjects (${usable.slice(0, 3).map((p) => `"${photoSubject(p)}"`).join(', ')}): bold type with the business's own work placed around it.`); }
    else if (wide.length) { composition = 'full-image'; photos = [wide[0]]; why.push(`${wide[0].id} is a cleared, large landscape photo of the place ("${photoSubject(wide[0])}"): it can fill the screen with the words over it.`); }
    else if (usable.length) { composition = 'split'; photos = [usable[0]]; why.push(`One cleared photo ("${photoSubject(usable[0])}") is good enough to sit beside the words at comparable weight, not to fill the screen.`); }
    else if (tone === 'calm') { composition = 'type-led'; why.push('No photo is cleared for a customer preview, and the tone is calm: the words alone on a quiet designed ground, no generated art.'); }
    else { composition = 'centered-graphics'; why.push(`No photo is cleared for a customer preview. A ${tone} business: centred type on a graphic field (abstract art, or its designed CSS field), never an invented picture of the place.`); }
  }
  sources.push(...photos.map((p) => `photo:${p.id}`), `action:${ev.primary}`);
  if (ev.colours.length) sources.push('brand:colours');
  if (pref?.source) sources.push(pref.source);
  why.push(`The main action is "${ev.actions.find((a) => a.id === ev.primary)?.label ?? ev.primary}": it leads the hero's buttons and stays in the phone's bottom bar.`);

  // the headline: a measure the composition allows, and a size that keeps it within its lines
  const MEASURE: Record<Composition, { ch: number; d: number; p: number }> = { 'full-image': { ch: 18, d: 76, p: 40 }, split: { ch: 15, d: 60, p: 38 }, 'centered-graphics': { ch: 20, d: 80, p: 40 }, 'editorial-collage': { ch: 14, d: 68, p: 40 }, 'type-led': { ch: 16, d: 88, p: 44 } };
  const m = MEASURE[composition];
  const text = ev.headline.trim();
  const dl = Math.min(3, Math.max(1, linesFor(text, m.ch))), pl = Math.min(4, Math.max(2, linesFor(text, 15)));
  const scale = dl >= 3 ? 0.82 : 1;
  const headline = { text, max_ch: m.ch, max_lines: { desktop: dl, phone: pl }, px: { desktop: Math.round(m.d * scale), phone: pl >= 4 ? m.p - 4 : m.p } };

  const one = photos[0];
  const IMAGE: Record<Composition, { source: VisualSource; share: { desktop: number; phone: number }; placement: string }> = {
    'full-image': { source: 'business-photo', share: { desktop: 1, phone: 0.85 }, placement: 'The photo fills the hero behind a left-weighted scrim; the words sit in the lower left. On a phone it stays behind the words under a solid bar, darkened toward the bottom where they sit.' },
    split: { source: 'business-photo', share: { desktop: 0.5, phone: 0.3 }, placement: 'The photo takes the right half at its own shape; the words and actions the left.' },
    'editorial-collage': { source: 'business-photo', share: { desktop: 0.56, phone: 0.24 }, placement: 'Three framed photos, each captioned with its verified subject, placed in the side columns around a centred headline (none behind the words).' },
    'centered-graphics': { source: 'generated-art', share: { desktop: 1, phone: 1 }, placement: 'An abstract field behind centred words: light and shape at the edges, a calm dark centre for the text.' },
    'type-led': { source: 'css-fallback', share: { desktop: 0, phone: 0 }, placement: 'No image: a designed colour ground with one soft shape away from the words.' },
  };
  const img = IMAGE[composition];
  const SAFE: Record<Composition, { desktop: Box; phone: Box }> = {
    'full-image': { desktop: { x: 6, y: 34, w: 52, h: 58 }, phone: { x: 6, y: 40, w: 88, h: 56 } },
    split: { desktop: { x: 6, y: 14, w: 42, h: 72 }, phone: { x: 6, y: 8, w: 88, h: 60 } },
    'editorial-collage': { desktop: { x: 30, y: 18, w: 40, h: 64 }, phone: { x: 6, y: 8, w: 88, h: 62 } },
    'centered-graphics': { desktop: { x: 18, y: 24, w: 64, h: 56 }, phone: { x: 6, y: 18, w: 88, h: 64 } },
    'type-led': { desktop: { x: 6, y: 18, w: 72, h: 64 }, phone: { x: 6, y: 10, w: 88, h: 70 } },
  };
  const secondary = ev.actions.find((a) => a.id !== ev.primary && (a.id === 'directions' || a.id === 'book' || a.id === 'order'))?.id ?? null;
  const centred = composition === 'centered-graphics' || composition === 'editorial-collage';
  const cta = { primary: ev.primary, secondary, desktop: centred ? 'centred under the line below the headline' : 'under the line below the headline, aligned left with it', phone: 'a full-width pair under the line, on the first screen above the bottom bar; the main action is also the bottom bar\'s main button' };
  const ORDER: Record<Composition, string[]> = {
    'full-image': ['header bar (solid)', 'photo behind the words, darker toward the bottom', 'headline', 'line', 'actions'],
    split: ['header bar', 'headline', 'line', 'actions', 'photo', "today's hours"],
    'editorial-collage': ['header bar', 'headline', 'line', 'actions', 'photo strip (three, swipe)'],
    'centered-graphics': ['header bar', 'headline (on the field)', 'line', 'actions'],
    'type-led': ['header bar', 'headline', 'line', 'actions', "today's hours"],
  };
  const NAV: Record<Composition, { treatment: NavTreatment; kit: HeroCompositionPlan['kit']['nav']; why: string }> = {
    'full-image': { treatment: 'overlay', kit: 'over', why: 'The photo fills the first screen: the bar lies over it (light words on the scrim) and turns solid once the page scrolls.' },
    split: { treatment: 'solid-bar', kit: 'solid', why: 'The words sit on the page ground beside the photo: a plain solid bar keeps the page calm and legible.' },
    'editorial-collage': { treatment: 'minimal-menu', kit: 'minimal', why: 'Bold type and placed photos carry the screen: just the name, the main action and a menu, so nothing competes with them.' },
    'centered-graphics': { treatment: 'floating-group', kit: 'float', why: 'Centred type on a graphic field: the links float as one group over the field, leaving it whole.' },
    'type-led': { treatment: 'solid-bar', kit: 'solid', why: 'The words are the hero: a plain solid bar above them.' },
  };
  const nav = NAV[composition];
  const KIT_HERO: Record<Composition, HeroCompositionPlan['kit']['hero']> = { 'full-image': 'full', split: 'split', 'editorial-collage': 'collage', 'centered-graphics': 'type', 'type-led': 'type' };
  const colours = ev.colours.length ? ev.colours.slice(0, 2) : tone === 'technical' ? ['#6D5DFC', '#22D3EE'] : tone === 'calm' ? ['#4B7F86', '#D8C9A8'] : ['#C2652B', '#3B2F2A'];
  const art = composition === 'centered-graphics' ? {
    provider: 'higgsfield' as const, status: 'planned' as const, generation_calls: 0 as const, sent: false as const, model: HERO_ART_ESTIMATE.model, endpoint: HERO_ART_ESTIMATE.endpoint,
    prompt: `Abstract wide composition for a website hero: deep near-black field, soft beams of light and translucent angled planes in ${colours.join(' and ')} entering from both edges, a faint fine dot texture, a calm dark centre left open, subtle glow, cinematic and minimal.`,
    negative: HERO_ART_NEGATIVE, aspect_ratio: '16:9', resolution: '2k', phone_crop: 'the centre of the image, cropped to the phone screen: keep the light at the edges so the middle stays dark behind the words',
    estimated_usd: HERO_ART_ESTIMATE.usd, estimate_source: HERO_ART_ESTIMATE.source,
  } : null;
  const fallback = composition === 'centered-graphics'
    ? `A near-black field with two soft glows in ${colours.join(' and ')} at the edges, angled light planes left and right, and a fine dot texture: the art's composition in CSS, dark at the centre behind the words.`
    : composition === 'type-led' ? `The page ground with one large soft shape in ${colours[0]} away from the words and a fine rule texture.`
      : 'Under the photo, the page ground; if the photo is missing, a designed field of glows and rings in the page\'s colours (the photo\'s frame goes).';
  return {
    version: 1, composition, kit: { hero: KIT_HERO[composition], nav: nav.kit }, tone, why, sources, headline,
    image: { source: img.source, photos: photos.map((p) => ({ id: p.id, caption: composition === 'editorial-collage' ? photoSubject(p) : null })), frame_ratio: one && composition !== 'editorial-collage' ? ratio(one) : null, share: img.share, placement: img.placement },
    text_safe_area: SAFE[composition], cta,
    phone: { order: ORDER[composition], note: 'Every header link is in the menu; the main action is on the first screen and in the bottom bar; nothing scrolls sideways.' },
    nav: { treatment: nav.treatment, why: nav.why, phone: 'the name, the menu (every page link) and the main action in a solid bar; the bottom bar keeps the main action' },
    art, css_fallback: { colours, description: fallback },
  };
}

/** what is wrong with a plan (empty: it can be used): evidence, art and phone usability, not taste */
export function heroPlanProblems(plan: HeroCompositionPlan, ev: HeroEvidenceInput): string[] {
  const e: string[] = [];
  const usable = new Set(usableOf(ev.photos).map((p) => p.id));
  for (const p of plan.image.photos) if (!usable.has(p.id)) e.push(`photo ${p.id} is not a cleared photo with a known subject: it cannot be in the hero.`);
  if (plan.composition === 'full-image' && plan.image.photos.length !== 1) e.push('a full-image hero has exactly one photo.');
  if (plan.composition === 'editorial-collage' && plan.image.photos.length < 3) e.push('an editorial collage needs three cleared photos.');
  if (plan.image.source === 'business-photo' && !plan.image.photos.length) e.push('a business-photo hero needs a cleared photo.');
  if (plan.image.source !== 'business-photo' && plan.image.photos.length) e.push('a hero without a business photo lists none.');
  if (plan.image.source === 'generated-art' && !plan.art) e.push('generated art needs its planned request.');
  if (plan.art) {
    const said = withoutNegations(plan.art.prompt).match(DEPICTS_PATTERN);
    if (said) e.push(`the hero art prompt asks for "${said[0]}": hero art is abstract or illustrative only, never the business, its place, people or products.`);
    if (/\b(text|letters?|words?|headline|title|logo|typograph\w*)\b/i.test(withoutNegations(plan.art.prompt))) e.push('the hero art prompt asks for text: headline and buttons stay in HTML.');
    if (plan.art.generation_calls !== 0 || plan.art.sent !== false) e.push('the hero art is planned only in this phase.');
  }
  if (!plan.css_fallback.description.trim() || !plan.css_fallback.colours.length) e.push('every plan carries a designed CSS fallback.');
  if (!ev.actions.some((a) => a.id === plan.cta.primary)) e.push(`the main action "${plan.cta.primary}" is not one the business offers.`);
  for (const k of ['desktop', 'phone'] as const) { const b = plan.text_safe_area[k]; if (b.x < 0 || b.y < 0 || b.x + b.w > 100 || b.y + b.h > 100) e.push(`the ${k} text safe area runs outside the hero.`); }
  if (!/menu/.test(plan.nav.phone) || !/main action/.test(plan.nav.phone)) e.push('on phones the navigation keeps every link (a menu) and the main action.');
  if (plan.headline.max_lines.desktop > 3 || plan.headline.max_lines.phone > 4) e.push('the headline must stay within 3 lines on desktop and 4 on a phone.');
  return e;
}

/** what the page designer is told: the composition as markup and rules to follow */
export function heroCompositionNote(plan: HeroCompositionPlan): string {
  return JSON.stringify({
    from: 'Roger hero composition plan (kit 7). Follow it exactly.',
    hero: { 'data-rk-hero': plan.kit.hero, 'data-rk-comp': plan.composition, ...(plan.art ? { 'data-rk-generated': 'hero-art (Roger lays the abstract art, when it exists, over the hero\'s own designed ground; never an <img>)' } : {}) },
    photos_in_hero: plan.image.photos.map((p) => `<img data-photo="${p.id}">${p.caption ? ` captioned "${p.caption}"` : ''}`),
    markup: plan.composition === 'editorial-collage'
      ? '<div class="rk-container rk-hero__inner"><div class="rk-hero__media rk-side" data-rk-side="a">two framed photos, each <figure class="rk-pin"><div class="rk-frame"><img data-photo></div><figcaption>subject</figcaption></figure></div><div class="rk-hero__copy">…</div><div class="rk-hero__media rk-side" data-rk-side="b">one framed photo</div></div>'
      : plan.composition === 'split' ? '<div class="rk-container rk-hero__inner"><div class="rk-hero__copy">…</div><div class="rk-hero__media"><div class="rk-frame"><img data-photo></div></div></div>'
        : plan.composition === 'full-image' ? '<div class="rk-hero__media"><div class="rk-frame"><img data-photo></div></div><div class="rk-container rk-hero__copy">…</div>'
          : '<div class="rk-container rk-hero__copy">…</div>',
    copy: '.rk-hero__copy holds: h1.rk-display (the headline), p.rk-lead, .rk-hero__actions (the main action first, as <a data-action> class rk-btn; the secondary action after it with data-rk-style="outline"), .rk-hero__meta. Roger sizes the headline from the plan: do not set its size or width.',
    header: { 'data-rk-nav': plan.kit.nav, structure: '<header data-rk-nav><div class="rk-container rk-nav"><a class="rk-brand" href="#hero">name</a><nav class="rk-nav__links">#anchor and page links, then the main action as <a data-action class="rk-btn"></a></nav></div></header>' },
    headline: plan.headline, cta: plan.cta, phone: plan.phone,
  });
}

/** where the generated page does not follow the plan (empty: it does) */
export function heroCodeProblems(code: { html: string }, plan: HeroCompositionPlan): string[] {
  const $ = load(code.html);
  const e: string[] = [], hero = $('#hero');
  if (hero.attr('data-rk-hero') !== plan.kit.hero) e.push(`The plan's hero is data-rk-hero="${plan.kit.hero}" (found "${hero.attr('data-rk-hero') ?? 'none'}").`);
  if (hero.attr('data-rk-comp') !== plan.composition) e.push(`The hero needs data-rk-comp="${plan.composition}".`);
  if ($('header').first().attr('data-rk-nav') !== plan.kit.nav) e.push(`The header needs data-rk-nav="${plan.kit.nav}".`);
  if (!hero.find('h1').length) e.push('The hero needs its h1.');
  if (!hero.find(`a[data-action="${plan.cta.primary}"]`).length) e.push(`The hero needs the main action <a data-action="${plan.cta.primary}">.`);
  for (const p of plan.image.photos) if (!hero.find(`img[data-photo="${p.id}"]`).length) e.push(`The hero needs photo ${p.id}.`);
  if (plan.image.source !== 'business-photo' && hero.find('img').length) e.push('This hero has no photo: no <img> in it (art and fallback are the hero\'s ground).');
  if (plan.art && hero.attr('data-rk-generated') !== 'hero-art') e.push('The hero needs data-rk-generated="hero-art" (the planned art, laid by Roger).');
  if (plan.composition === 'editorial-collage' && $('#hero .rk-side').length < 2) e.push('An editorial collage places its photos in two .rk-side columns around the words.');
  return e;
}

/** the plan's measures for the page (kit 7): the headline's size and measure, the split's columns, the safe area */
export function heroCompositionCss(plan: HeroCompositionPlan): string {
  const share = plan.image.share.desktop;
  const cols = plan.composition === 'split' ? `${(1 - share).toFixed(2)}fr ${share.toFixed(2)}fr` : '1fr';
  const s = plan.text_safe_area.desktop;
  return `#hero{--rk-h1-d:${plan.headline.px.desktop}px;--rk-h1-p:${plan.headline.px.phone}px;--rk-h-ch:${plan.headline.max_ch}ch;--rk-hero-cols:${cols};--rk-safe-x:${s.x}%;--rk-safe-w:${s.w}%;--rk-art-a:${plan.css_fallback.colours[0]};--rk-art-b:${plan.css_fallback.colours[1] ?? plan.css_fallback.colours[0]}}`;
}
