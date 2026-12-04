/**
 * The Art Director's accepted plan, connected to the splash page generator.
 *
 * 1. Photo clearance. A PLANNED photo is not a photo CLEARED for a customer preview. A photo is withheld from the
 *    preview while it has an open staff review (usage rights, an identifiable person, where it is from) or while its
 *    subject is a person that no staff note has confirmed. The plan's risks are never read here: a risk sentence that
 *    names a photo does not clear it. A withheld hero photo is replaced by a cleared alternative that can carry the same
 *    hero, or else the plan's own fallback (a type hero); withheld photos are removed from the generator's input
 *    altogether, so the page cannot show them anywhere.
 * 2. The note the generator follows (artDirectionNote) and Roger's check that the page follows it
 *    (artDirectionPageProblems), on top of every existing splash check.
 * 3. A plan-to-page trace: each plan decision, where it shows in the page, and whether it was kept.
 * 4. A generated (Higgsfield) image is decorative: a CSS layer over the section's own ground (data-rk-generated), never
 *    an <img>, caption or alt text. Without it the section shows its CSS ground: the plan's fallback.
 */
import { load } from 'cheerio';
import type { FrontendInput } from '../studio/frontend/page.js';
import { heroBar, normalizeArtDirection, photoSubject, personSubject, type ArtDirection, type ArtDirectorContext } from './art-director.js';
import type { SitePage } from './direction.js';

type Photo = FrontendInput['photos'][number];

export interface PhotoClearance { id: string; planned: string[]; cleared: boolean; reasons: string[] }
export interface PreviewPlan {
  /** the plan as the page follows it: withheld photos replaced (hero) or dropped (other assets) */
  plan: ArtDirection;
  /** every photo of the input, planned or not, cleared or not, with why */
  photos: PhotoClearance[];
  cleared: string[];
  hero: { planned: string | null; used: string | null; layout: string; how: 'as-planned' | 'cleared-alternative' | 'plan-fallback'; why: string };
  /** what changed from the accepted plan, and why */
  changes: string[];
}

const RIGHTS = /usage rights|rights unconfirmed|may use it|licen[cs]e|permission/i;
const PEOPLE = /\b(people|person|man|woman|men|women|group|team|face|identifiable|consent)\b/i;

/** whether a photo may appear in a customer preview, and why not (the plan's risks are deliberately not an input) */
export function photoClearance(p: Photo, ctx: Pick<ArtDirectorContext, 'reviews'>): { cleared: boolean; reasons: string[] } {
  const reasons: string[] = [];
  for (const r of ctx.reviews.filter((x) => x.id === p.id)) {
    const kinds = [RIGHTS.test(r.reason) ? 'usage rights' : '', PEOPLE.test(r.reason) ? 'an identifiable person' : ''].filter(Boolean);
    reasons.push(`open staff review (${kinds.length ? kinds.join(' and ') : 'not yet resolved'}): ${r.reason.replace(/\s+/g, ' ').slice(0, 220)}`);
  }
  if (personSubject(p)) reasons.push(`identifiable person: its description is of a person ("${photoSubject(p)}") and no staff note confirms it may be used`);
  return { cleared: !reasons.length, reasons };
}

const bare = (id: string | null | undefined) => (id ?? '').replace(/^photo:/, '');
const ratioText = (p: Photo) => { const g = (a: number, b: number): number => (b ? g(b, a % b) : a); const d = g(p.width, p.height); return `${p.width / d}:${p.height / d}`; };
const crops = (frame: string | null, p: Photo) => { const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(frame ?? ''); return !m || Math.abs(Math.log(Number(m[1]) / Number(m[2]) / (p.width / p.height))) > Math.log(1.5); };

/** the accepted plan made safe for a customer preview */
export function previewPlan(raw: ArtDirection, ctx: ArtDirectorContext): PreviewPlan {
  const ad = normalizeArtDirection(structuredClone(raw));
  const { input } = ctx;
  const planned = new Map<string, string[]>();
  const mark = (id: string | null | undefined, what: string) => { if (id) planned.set(bare(id), [...(planned.get(bare(id)) ?? []), what]); };
  mark(ad.hero.photo, 'hero');
  for (const a of ad.assets) if (a.kind === 'evidence-photo') mark(a.photo, `asset ${a.id} (${a.use})`);
  const photos: PhotoClearance[] = input.photos.map((p) => ({ id: p.id, planned: planned.get(p.id) ?? [], ...photoClearance(p, ctx) }));
  // a planned photo that is not in this page's input (not among its checked photos) is not cleared either
  for (const [id, what] of planned) if (!input.photos.some((p) => p.id === id)) photos.push({ id, planned: what, cleared: false, reasons: ['not in this page\'s input (not among its checked photos)'] });
  const ok = new Set(photos.filter((p) => p.cleared).map((p) => p.id));
  const changes: string[] = [];

  // the hero: as planned, a cleared alternative that can carry the same layout, or the plan's fallback
  const plannedHero = ad.hero.photo ? bare(ad.hero.photo) : null;
  let how: PreviewPlan['hero']['how'] = 'as-planned', why = plannedHero ? `${plannedHero} is cleared` : 'the plan has no hero photo';
  if (plannedHero && !ok.has(plannedHero)) {
    const can = (p: Photo) => ok.has(p.id) && !heroBar(p) && !!photoSubject(p) && (ad.hero.layout !== 'full' || (p.width >= 1400 && p.width > p.height * 1.15));
    const alt = input.photos.filter(can).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const reason = photos.find((p) => p.id === plannedHero)!.reasons.join('; ');
    if (alt && ad.hero.layout !== 'collage') {
      how = 'cleared-alternative'; why = `${plannedHero} is withheld (${reason}); ${alt.id} is cleared, has a known subject ("${photoSubject(alt)}") and can carry a ${ad.hero.layout} hero`;
      ad.hero.photo = alt.id;
      ad.hero.photo_role = `Shows ${photoSubject(alt)}.`;
      if (crops(ad.hero.desktop.frame_ratio, alt)) ad.hero.desktop.frame_ratio = ratioText(alt);
      if (crops(ad.hero.phone.frame_ratio, alt)) ad.hero.phone.frame_ratio = ratioText(alt);
      ad.assets = ad.assets.map((a) => (a.kind === 'evidence-photo' && bare(a.photo) === plannedHero ? { ...a, photo: alt.id, brief: photoSubject(alt)! } : a));
      changes.push(`hero photo ${plannedHero} → ${alt.id}: ${why}`);
    } else {
      how = 'plan-fallback'; why = `${plannedHero} is withheld (${reason}) and no cleared photo can carry the ${ad.hero.layout} hero: the plan's fallback, "${ad.fallback.hero}"`;
      ad.hero = { ...ad.hero, layout: 'type', photo: null, photo_role: 'No photo is cleared to lead: the words and the main action lead.', desktop: { ...ad.hero.desktop, photo_share: 0, frame_ratio: null }, phone: { ...ad.hero.phone, photo_position: 'none', frame_ratio: null } };
      if (ad.navigation.header === 'over') ad.navigation = { ...ad.navigation, header: 'solid' };
      ad.sections = ad.sections.map((s) => (s.screen === 'hero' && s.ground === 'photo' ? { ...s, ground: 'plain' } : s));
      changes.push(`hero → type: ${why}`);
    }
  }
  // other planned photos that are not cleared are dropped (their screens go without them)
  const keep = ad.assets.filter((a) => a.kind !== 'evidence-photo' || ok.has(bare(a.photo)));
  for (const a of ad.assets.filter((x) => !keep.includes(x))) changes.push(`asset ${a.id} (${bare(a.photo)}, ${a.use}) dropped: ${photos.find((p) => p.id === bare(a.photo))?.reasons.join('; ')}`);
  ad.assets = keep;
  return { plan: ad, photos, cleared: [...ok], hero: { planned: plannedHero, used: ad.hero.photo ? bare(ad.hero.photo) : null, layout: ad.hero.layout, how, why }, changes };
}

/** the generator's input with only cleared photos: a withheld photo cannot appear anywhere on the page */
export const clearedInput = (input: FrontendInput, pp: PreviewPlan): FrontendInput => ({ ...input, photos: input.photos.filter((p) => pp.cleared.includes(p.id)) });

/** the kit's header value for the plan's header style (the kit has a frosted bar and a header over a full hero) */
export const navAttr = (header: string) => (header === 'over' ? 'over' : 'glass');

/** the Art Director's plan as the page designer is told it: decisions to follow, not suggestions */
export function artDirectionNote(pp: PreviewPlan, pages: SitePage[], generated: { asset: string; screen: string } | null): string {
  const ad = pp.plan;
  const link = (t: string) => (t.startsWith('#') ? `<a href="${t}">` : t.startsWith('page:') ? `<a data-page="${t.slice(5)}">` : `<a data-action="${t.slice(7)}">`);
  return JSON.stringify({
    from: 'Roger Art Director (accepted, source-linked plan). Follow every decision below.',
    concept: ad.concept,
    customer_action: { primary: ad.customer_action.primary, secondary: ad.customer_action.secondary },
    h1: { text_exactly: ad.headline.text, note: ad.hero.layout === 'full' ? 'Roger sizes a full hero\'s headline: do not set its size.' : `about ${ad.headline.desktop_px}px at 1440 and ${ad.headline.phone_px}px at 390, at most ${ad.headline.max_lines_desktop} lines on desktop` },
    hero: { 'data-rk-hero': ad.hero.layout, photo: ad.hero.photo ? `<img data-photo="${ad.hero.photo}">` : 'none (a typographic hero)', photo_role: ad.hero.photo_role, desktop: ad.hero.desktop, phone: ad.hero.phone },
    header: { 'data-rk-nav': navAttr(ad.navigation.header), links_in_order: [...(pages.length ? ['<a data-page="home"> (the business name, linking Home on every page)</a>'] : []), ...ad.navigation.items.map((i) => `${link(i.target)}${i.label}</a>`)], persistent_action: ad.navigation.persistent_action },
    type: { display: ad.type.display, text: ad.type.text, scale: ad.type.scale },
    sections_in_order: ad.sections.map((s) => ({ screen: s.screen, 'data-rk-ground': s.ground, weight: s.weight, why: s.why })),
    motion: ad.motion,
    abstract_css: ad.assets.filter((a) => a.kind === 'abstract-css').map((a) => ({ use: a.use, css_only: a.brief })),
    photos_you_may_use: pp.cleared,
    ...(generated ? { generated_ground: { screen: generated.screen, rule: `Give <section id="${generated.screen}"> data-rk-generated="${generated.asset}" and its own CSS ground (a gradient or colour field, per this brief: ${ad.fallback.assets}). Roger may lay a decorative abstract image over that ground; it is never an <img>, has no caption or alt text, and the copy never mentions it. Text in that section must read on the CSS ground alone.` } } : {}),
    pages: pages.map((p) => p.slug),
    fallback: ad.fallback,
    every_section: 'Give each <section> data-rk-ground with its ground from sections_in_order.',
    places: 'Name a place only as the address writes it (for example "TX", never a spelled-out state the address does not contain).',
  });
}

/** where the page does not follow the plan (empty: it does) */
export function artDirectionPageProblems(code: { html: string }, pp: PreviewPlan, withheld: string[], generated: { asset: string; screen: string } | null, facts: Record<string, string> = {}): string[] {
  const $ = load(code.html);
  const ad = pp.plan, e: string[] = [];
  // the h1 as served: a fact bound with data-fact (Roger fills it from the fact sheet) reads as that fact
  const heading = $('#hero h1').first().clone();
  heading.find('[data-fact]').each((_, el) => { const k = $(el).attr('data-fact') ?? ''; if (facts[k] !== undefined) $(el).text(facts[k]); });
  const h1 = heading.text().replace(/\s+/g, ' ').trim();
  if (h1.toLowerCase() !== ad.headline.text.toLowerCase()) e.push(`The hero h1 must be exactly the plan's headline "${ad.headline.text}" (found "${h1}").`);
  const layout = $('#hero').attr('data-rk-hero');
  if (layout !== ad.hero.layout) e.push(`The plan's hero is data-rk-hero="${ad.hero.layout}" (found "${layout ?? 'none'}").`);
  if (ad.hero.photo && !$(`#hero img[data-photo="${ad.hero.photo}"]`).length) e.push(`The plan's hero photo is ${ad.hero.photo}: put <img data-photo="${ad.hero.photo}"> in #hero.`);
  const nav = $('header').first().attr('data-rk-nav');
  if (nav !== navAttr(ad.navigation.header)) e.push(`The plan's header is data-rk-nav="${navAttr(ad.navigation.header)}" (found "${nav ?? 'none'}").`);
  for (const it of ad.navigation.items) {
    const sel = it.target.startsWith('#') ? `header a[href="${it.target}"]` : it.target.startsWith('page:') ? `header a[data-page="${it.target.slice(5)}"]` : `header a[data-action="${it.target.slice(7)}"]`;
    if (!$(sel).length) e.push(`The header needs the plan's link "${it.label}" (${it.target}).`);
  }
  const got = $('main section[data-screen]').toArray().map((s) => $(s).attr('data-screen'));
  const want = ad.sections.map((s) => s.screen);
  if (got.join() !== want.join()) e.push(`The sections must follow the plan's order: ${want.join(', ')} (found ${got.join(', ')}).`);
  for (const s of ad.sections) { const g = $(`section#${s.screen}`).attr('data-rk-ground'); if (g !== s.ground) e.push(`section#${s.screen} needs data-rk-ground="${s.ground}" (found "${g ?? 'none'}").`); }
  for (const id of withheld) if ($(`img[data-photo="${id}"]`).length) e.push(`Photo ${id} is withheld from the preview: remove it.`);
  if (generated) {
    const sec = $(`section#${generated.screen}`);
    if (sec.attr('data-rk-generated') !== generated.asset) e.push(`section#${generated.screen} needs data-rk-generated="${generated.asset}" (its decorative generated ground).`);
    if ($(`[data-rk-generated]`).not(sec).length) e.push('Only the planned screen carries data-rk-generated.');
  }
  return e;
}

/** the page with its generated images switched on (only images that exist; none: the CSS grounds stay) */
export function withGeneratedGrounds(html: string, assets: { asset: string; screen: string; url: string; scrim?: string }[]): string {
  if (!assets.length) return html;
  const css = assets.map((a) => `section#${a.screen.replace(/[^a-z0-9_-]/gi, '')}[data-rk-generated="${a.asset.replace(/[^a-z0-9_-]/gi, '')}"]{--rk-generated:url("${a.url.replace(/["\\]/g, '')}")${a.scrim ? `;--rk-generated-scrim:${a.scrim.replace(/[^a-z0-9(),.\s]/gi, '')}` : ''}}`).join('');
  // each section whose image is on is marked, for the kit's opaque buttons over imagery
  let out = html;
  for (const a of assets) { const id = a.asset.replace(/[^a-z0-9_-]/gi, ''); out = out.replace(new RegExp(`(<section\\b[^>]*\\bdata-rk-generated="${id}")`, 'g'), '$1 data-rk-generated-on'); }
  return out.replace('</head>', `<style data-rk-generated-grounds>${css}</style></head>`);
}
