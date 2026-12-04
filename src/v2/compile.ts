/**
 * A designed V2 page, made safe and filled by Roger:
 *  sanitize: only safe markup and CSS survive (no scripts, handlers, forms, embeds, outside links or images, CSS url(),
 *            @import or @font-face); what is removed is reported.
 *  fill:     every data-fact / data-fact-list from the brief's usable facts (a missing fact's element, and any data-if
 *            block for it, is removed); every action's href from its fact; every photo's src, alt and size (website photos
 *            through Roger's image route; Google photos through the existing listing-photo path, with their credit slot);
 *            fonts self-hosted through the existing font route.
 *  serve:    Google photos (fillListingPhotos: live, fingerprint-matched, credited) and Google reviews/rating
 *            (fillGoogleSlots: live, attributed), each removed when its live data is not available.
 */
import { load, type CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';
import { cssProblems, PHOTO_CSS_REV2 } from '../studio/frontend/page.js';
import { fillListingPhotos, LISTING_CSS, parseListing, placeholderSrc } from '../studio/concepts/listing-photos.js';
import { fillGoogleSlots, liveListing, type LiveListing } from '../splash/slots.js';
import type { LivePhoto } from '../sources/places.js';
import { config } from '../config.js';
import { fontFaceCss, selfHostFonts } from '../splash/fonts.js';
import { labelMismatch, pageActions } from './page.js';
import type { V2Brief, V2Code, V2Fact } from './types.js';
import { MOTION_CSS, motionPath, placeMotion } from './motion.js';
import { HOURS_CSS, placeHours } from './hours.js';
import { CARDS_CSS, placeCards } from './cards.js';
import type { CardStyle, HoursStyle } from './directions.js';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const KEEP = new Set('header nav main footer section article aside div span p h1 h2 h3 h4 h5 h6 a ul ol li dl dt dd figure figcaption img strong em b i small br hr address time blockquote cite q mark abbr sup sub s u del ins details summary svg path circle rect line polyline polygon g ellipse title defs lineargradient radialgradient stop'.split(' '));
const DROP = new Set('script style iframe object embed form input button select textarea option label link meta base video audio source track canvas noscript template frame frameset applet math foreignobject use image animate animatemotion animatetransform set picture'.split(' '));
const ATTR = /^(id|class|role|title|lang|dir|aria-[a-z-]+|data-(fact|fact-list|if|claim|action|primary|photo|google|logo|motion|motion-hover|icons|hero-slides)|href|alt|open|viewbox|preserveaspectratio|d|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-dasharray|cx|cy|r|rx|ry|x|y|x1|y1|x2|y2|width|height|points|transform|fill-rule|clip-rule|opacity|offset|stop-color|stop-opacity|gradientunits|xmlns|focusable|datetime)$/i;
export const GOOGLE_SLOTS = ['reviews', 'rating', 'review_count', 'hours_today', 'open_now'];

/** the generated code with everything unsafe removed, and what was removed */
export function sanitizeDesign(code: V2Code): { html: string; css: string; fonts: string[]; removed: string[] } {
  const removed: string[] = [];
  const $ = load(code.html, {}, false);
  const ids = new Set($('[id]').toArray().map((el) => $(el).attr('id')!));
  $('*').each((_, el) => {
    if (!('tagName' in el)) return;
    const tag = el.tagName.toLowerCase(), node = $(el);
    if (DROP.has(tag)) { removed.push(`<${tag}> element`); node.remove(); return; }
    if (!KEEP.has(tag)) { removed.push(`<${tag}> tag (its content kept)`); node.replaceWith(node.contents()); return; }
    for (const a of Object.keys(el.attribs)) if (!ATTR.test(a)) { removed.push(`${a} attribute on <${tag}>`); node.removeAttr(a); }
    if (tag === 'a') {
      const href = node.attr('href');
      if (node.attr('data-action') !== undefined) node.removeAttr('href'); // Roger writes it
      else if (href !== undefined && !(href.startsWith('#') && ids.has(href.slice(1)))) { removed.push(`link "${href.slice(0, 60)}" (not an action or an anchor on the page)`); node.removeAttr('href'); }
    } else if (node.attr('href') !== undefined) node.removeAttr('href');
    if (tag === 'img' && node.attr('data-photo') === undefined && node.attr('data-logo') === undefined && node.attr('data-hero-slides') === undefined) { removed.push('an image that is not one of the cleared photos'); node.remove(); }
  });
  // CSS: no outside loads, no fonts of its own, no escape from its style element
  let css = code.css.replace(/<\/style/gi, '');
  const before = css;
  css = css.replace(/@import[^;]*;?/gi, '').replace(/@font-face\s*\{[^}]*\}/gi, '').replace(/[^;{}]*\b(?:url|image-set|expression)\s*\([^)]*\)[^;{}]*;?/gi, '').replace(/[^;{}]*(?:-moz-binding|(?:^|[\s;{])behavior\s*:)[^;{}]*;?/gi, '');
  if (css !== before) removed.push('CSS that loads outside resources or fonts (url(), @import, @font-face)');
  // CSS-made text: none on what Roger fills (the Google slots, facts and lists already carry their own words and
  // separators), and no words or numbers anywhere (they would sit outside the truth checks); symbols, empty boxes,
  // counters and attr() stay
  const textCss = css;
  css = css.replace(/([^{}]*)\{([^{}]*)\}/g, (rule, sel: string, body: string) => {
    const filled = /\[data-(?:google|fact|fact-list)\b/.test(sel);
    const kept = body.replace(/(^|;)\s*content\s*:\s*([^;]*)(?=;|$)/gi, (decl, lead: string, value: string) => {
      const words = (value.match(/(["'])(?:\\.|(?!\1).)*\1/g) ?? []).some((q) => /[A-Za-z0-9]/.test(q.slice(1, -1).replace(/\\[0-9a-fA-F]{1,6}\s?/g, '')));
      return filled && !/^\s*(?:""|''|none)\s*$/.test(value) || words ? lead : decl;
    });
    return kept === body ? rule : `${sel}{${kept}}`;
  });
  if (css !== textCss) removed.push('CSS-made text (words or numbers in content:, or text added to what Roger fills)');
  const fonts =code.fonts.filter((f) => /^[A-Za-z][A-Za-z0-9 ]{0,59}$/.test(f)).slice(0, 2);
  if (fonts.length !== code.fonts.length) removed.push('a font name that is not a plain family name');
  return { html: $.html(), css, fonts, removed: [...new Set(removed)] };
}

/** a fact by its id (name, category, website, or a key of brief.facts) */
export function factOf(b: V2Brief, id: string): V2Fact | undefined {
  return id === 'name' ? b.identity.name : id === 'category' ? b.identity.category : id === 'website' ? b.websiteUrl : b.facts[id];
}
const asText = (f: V2Fact) => (Array.isArray(f.value) ? f.value.join(', ') : String(f.value ?? ''));

/** facts, conditionals, actions and photos filled into sanitized markup (Google content stays as slots) */
/** returns what Roger changed to keep the page truthful (an action whose label names another destination) */
export function fillDesign($: CheerioAPI, b: V2Brief, o: { imageBase: string; logoPlate?: 'light' | 'dark'; hoursStyle?: HoursStyle }): string[] {
  const fixes: string[] = [];
  $('[data-if]').each((_, el) => { const f = factOf(b, $(el).attr('data-if')!); if (!f?.usable) $(el).remove(); });
  $('[data-fact]').each((_, el) => { const f = factOf(b, $(el).attr('data-fact')!); if (!f?.usable) $(el).remove(); else $(el).text(asText(f)); });
  // opening hours: Roger's designed hours (alike days told once, icons, today and open now) where the design bound them
  { const hf = factOf(b, 'hours'); if (hf?.usable && Array.isArray(hf.value)) fixes.push(...placeHours($, hf.value as string[], o.hoursStyle)); }
  $('[data-fact-list]').each((_, el) => {
    const f = factOf(b, $(el).attr('data-fact-list')!);
    if (!f?.usable) { $(el).remove(); return; }
    const items = Array.isArray(f.value) ? f.value : [String(f.value)];
    $(el).html(items.map((i) => `<li>${esc(i)}</li>`).join(''));
  });
  // a reviews slot placed on a section with the design's own content (its container, a heading): the filler replaces a
  // slot's content, so the slot moves onto an empty element inside the design's container and the design stays intact
  $('[data-google="reviews"]').each((_, el) => {
    const slot = $(el);
    if (!slot.children().length) return;
    let host = slot;
    while (host.children().length === 1 && host.children().first().is('div,section,article')) host = host.children().first();
    slot.removeAttr('data-google');
    // the design may already hold its own empty reviews slot inside: then that one is the slot (never two)
    if (!slot.find('[data-google="reviews"]').length) host.append('<div data-google="reviews"></div>');
    fixes.push('the Google reviews slot was on a section with its own content: the reviews go inside its container instead of replacing it');
  });
  if (!b.placeId) $('[data-google]').remove();
  $('[data-google]').each((_, el) => { if (!GOOGLE_SLOTS.includes($(el).attr('data-google')!)) $(el).remove(); });
  const actions = pageActions(b);
  $('a[data-action]').each((_, el) => {
    // a label says where its link goes: "See the menu" must reach a menu, never a home page that may not hold one
    const label = $(el).text().replace(/\s+/g, ' ').trim(), was = $(el).attr('data-action')!;
    const mm = labelMismatch(b, was, label);
    if (mm?.better) { fixes.push(`"${label}" pointed to ${was}; re-pointed to ${mm.better}, where its label says it goes`); $(el).attr('data-action', mm.better); }
    else if (mm) { fixes.push(`"${label}" pointed to ${was}, but the business has no verified ${mm.wants.join(' or ')} link: the link was removed`); $(el).remove(); return; }
    const a = actions.find((x) => x.id === $(el).attr('data-action'));
    if (!a) { $(el).removeAttr('data-action').removeAttr('data-primary'); return; }
    $(el).attr('href', a.href);
    if (a.external) $(el).attr('target', '_blank').attr('rel', 'noopener noreferrer');
  });
  // the logo is mandatory: the business's own (checked) logo, or a drawn mark beside the name
  fixes.push(...placeLogo($, b, o.logoPlate));
  let first = true;
  const touchedGroups = new Map<AnyNode, string>();
  $('img[data-photo]').each((_, el) => {
    const img = $(el), p = b.photos.find((x) => x.id === img.attr('data-photo'));
    if (!p || !p.cleared || !p.shown) {
      const id = img.attr('data-photo') ?? '';
      const card = cardOf($, img);
      if (card) touchedGroups.set(card.parent()[0], sameKind($, card));
      const scope = card ?? img.closest('section,article,main');
      fixes.push(...removePhoto($, img, `photo ${id} is not shown`));
      // text that describes the photo goes too (a short line sharing its subject's words), never the business's own claims
      if (p?.label) for (const t of describing($, scope, p.label)) { fixes.push(`"${$(t).text().trim().slice(0, 60)}" described photo ${id}, which is not shown: removed`); $(t).remove(); }
      return;
    }
    img.attr('alt', p.label ?? `Photo of ${String(b.identity.name.value ?? 'the business')}`);
    if (p.width && p.height) img.attr('width', String(p.width)).attr('height', String(p.height));
    if (!first) img.attr('loading', 'lazy');
    first = false;
    const listing = p.source === 'google' && p.url ? parseListing(p.url) : undefined;
    if (listing && p.fp) {
      // the existing compliant path: a placeholder the live, fingerprint-matched Google photo replaces when served, and
      // its credit (photographer · Google Maps) beside it; a photo inside a link is moved out (a credit holds links)
      const link = img.closest('a');
      if (link.length) link.before(img);
      img.attr('src', placeholderSrc(p.width ?? 1200, p.height ?? 900)).attr('data-gphoto', `${listing.placeId}#${listing.n}`).attr('data-gsize', `${p.width}x${p.height}`).attr('data-gfp', p.fp);
      const alone = img.siblings().length === 0;
      img.wrap(alone ? '<span class="roger-photo roger-fill"></span>' : '<span class="roger-photo"></span>');
      img.after(`<span class="gcredit" data-gcredit="${listing.placeId}#${listing.n}"></span>`);
    } else {
      const src = (w: number) => `${o.imageBase}/${encodeURIComponent(p.id)}/${w}`;
      img.attr('src', src(1200)).attr('srcset', [800, 1200, 1600].map((w) => `${src(w)} ${w}w`).join(', ')).attr('sizes', '(min-width: 900px) 60vw, 100vw');
    }
  });
  // a set of like cards (siblings sharing a tag and class) where only some kept a photo: the rest drop theirs too, so the
  // section looks intentional (all text cards) rather than one picture among blanks
  for (const [parent, kind] of touchedGroups) {
    const members = $(parent).children(kind).toArray();
    const withPhoto = members.filter((m) => $(m).find('img[data-photo]').length);
    if (withPhoto.length && withPhoto.length < members.length) for (const m of withPhoto) $(m).find('img[data-photo]').each((_, i) => { fixes.push(...removePhoto($, $(i), `photo ${$(i).attr('data-photo')} removed for balance: its sibling cards lost their photos`)); });
  }
  normaliseRatings($, b, fixes);
  return fixes;
}

/** an element's kind among its siblings: its tag and first class */
const sameKind = ($: CheerioAPI, el: ReturnType<CheerioAPI>) => { const tag = (el[0] as { tagName?: string })?.tagName ?? 'div'; const cls = (el.attr('class') ?? '').split(/\s+/).filter(Boolean)[0]; return cls ? `${tag}.${cls.replace(/[^A-Za-z0-9_-]/g, '')}` : tag; };
/** the card a photo sits in: the nearest ancestor that is one of several like siblings (null: not in a set of cards) */
function cardOf($: CheerioAPI, img: ReturnType<CheerioAPI>): ReturnType<CheerioAPI> | null {
  // cards live inside a section: the search stops there (two sections that share a class are not a set of cards)
  for (let a = img.parent(); a.length && !a.is('body,main,section,header,footer'); a = a.parent()) {
    const kind = sameKind($, a);
    if (a.parent().children(kind).length < 2) continue;
    // a card carries words of its own beside its photo (a heading, a line); a row of bare photos is not a set of cards
    const words = (el: AnyNode) => $(el).clone().find('figure,img,figcaption,.gcredit').remove().end().text().trim();
    return a.parent().children(kind).toArray().every((m) => words(m)) ? a : null;
  }
  return null;
}
/** a photo out, with its figure (and caption) or any wrapper left empty; a two-column block left with one column runs as one */
function removePhoto($: CheerioAPI, img: ReturnType<CheerioAPI>, why: string): string[] {
  const out: string[] = [];
  const fig = img.closest('figure');
  let gone = fig.length && fig.find('img').length === 1 ? fig : img;
  if (gone.is('figure')) out.push(`${why}, so its figure and caption were removed too`);
  // wrappers with nothing else in them (a frame, a media box) go with it
  for (let p = gone.parent(); p.length && !p.is('section,article,main,body') && p.children().length === 1 && !p.text().trim(); p = p.parent()) gone = p;
  const host = gone.parent();
  gone.remove();
  if (host.length && host.children().length === 1 && !host.is('section,article,main,body,figure,ul,ol')) { host.attr('data-v2-solo', ''); out.push(`${why}: the block it shared now runs as one column`); }
  return out;
}
const WORD_STOP = new Set(['the', 'and', 'with', 'for', 'our', 'your', 'inside', 'outside', 'from', 'into', 'this', 'that', 'picture', 'photo', 'image']);
const wordsOf = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !WORD_STOP.has(w)).map((w) => w.replace(/(es|s)$/, ''));
/** short lines in a scope that describe a photo (they share at least two words with its label and are mostly about it) */
function describing($: CheerioAPI, scope: ReturnType<CheerioAPI>, label: string): AnyNode[] {
  const lw = new Set(wordsOf(label));
  return scope.find('p,figcaption,small,span.caption,.caption').toArray().filter((t) => {
    const n = $(t);
    if (n.is('[data-fact],[data-claim],[data-action]') || n.find('[data-fact],[data-action],[data-google],img').length) return false;
    const w = wordsOf(n.text());
    const shared = w.filter((x) => lw.has(x)).length;
    return w.length > 0 && w.length <= 14 && shared >= 2 && shared / w.length >= 0.4;
  });
}
/** Google ratings never as bare numbers: one labelled, attributed line ("4.9 out of 5 · 49 Google reviews · Google Maps"),
 *  or nothing where a Google reviews block in the same section already states the rating with its attribution */
function normaliseRatings($: CheerioAPI, b: V2Brief, fixes: string[]) {
  const maps = b.identity.mapsUrl;
  const link = maps ? `<a class="g-attr" href="${esc(maps)}" target="_blank" rel="noopener">Google Maps</a>` : '<span class="g-attr">Google Maps</span>';
  const parents = new Set<AnyNode>();
  $('[data-google="rating"],[data-google="review_count"]').each((_, el) => { parents.add($(el).parent()[0]); });
  for (const p of parents) {
    const host = $(p);
    const section = host.closest('section,article,main');
    if (section.find('[data-google="reviews"]').length) {
      // the reviews block says "4.9★ from 49 Google reviews · Reviews from Google Maps": a second, bare line is noise
      const onlySlots = !host.clone().find('[data-google]').remove().end().text().replace(/[\s·|,–-]/g, '');
      if (onlySlots && !host.is('section,article,main')) host.remove(); else host.find('[data-google="rating"],[data-google="review_count"]').remove();
      fixes.push('the Google rating beside the reviews was removed: the reviews block already states it with its attribution');
      continue;
    }
    host.find('[data-google="rating"],[data-google="review_count"]').remove();
    const rest = host.text().replace(/[\s·|,–-]/g, '');
    const line = `<span class="g-rating"><span data-google="rating"></span> out of 5 · <span data-google="review_count"></span> Google reviews · ${link}</span>`;
    // the design's own words around the bare numbers ("on Google", "reviews") are replaced by the labelled line
    if (!rest || /^(on|google|reviews?|ratings?|stars?|from|of)+$/i.test(rest.replace(/[^a-z]/gi, ''))) host.html(line); else host.append(` ${line}`);
    fixes.push('the Google rating is shown as one labelled line with its attribution ("out of 5 · Google reviews · Google Maps")');
  }
}

/** the minimum styling for Google reviews' attribution to stay visible whatever the design does (zero specificity) */
/** the logo's look: the design's own CSS wins (zero specificity) except the plate and the hidden name */
const LOGO_CSS = ':where([data-v2-brand]){display:inline-flex;align-items:center;gap:.55em;text-decoration:none}'
  + ':where(img[data-logo]){display:block;width:auto;height:clamp(36px,4vw,48px);max-width:min(260px,56vw);object-fit:contain}'
  + ':where(img[data-logo][data-logo-shape="stacked"]){height:clamp(46px,5vw,64px)}'
  + 'img[data-logo][data-logo-plate]{box-sizing:content-box;padding:5px 10px;border-radius:8px;background:#fff}img[data-logo][data-logo-plate="dark"]{background:#141414}'
  + ':where(.v2-mark){display:inline-grid;place-items:center;flex:none;width:2.3em;height:2.3em;border:2px solid currentColor;border-radius:50%;font-weight:800;font-size:.95em;letter-spacing:.02em;line-height:1}'
  + '.v2-sr{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;clip:rect(0 0 0 0)!important;white-space:nowrap!important;margin:-1px!important;padding:0!important;border:0!important}';

const norm = (s: string) => s.toLowerCase().replace(/[‘’']/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();

/** the page's brand element: the name in the header (its data-fact="name", or the smallest element showing the name) */
function brandOf($: CheerioAPI, name: string): ReturnType<CheerioAPI> | null {
  const top = $('header').first().length ? $('header').first() : $('nav').first();
  if (!top.length) return null;
  const tagged = top.find('[data-fact="name"]').first();
  if (tagged.length) return tagged.parent().is('a') && norm(tagged.parent().text()) === norm(tagged.text()) ? tagged.parent() : tagged;
  const want = norm(name);
  const hits = top.find('a,span,div,p,strong,b').filter((_, el) => norm($(el).text()).includes(want)).toArray();
  const smallest = hits.sort((x, y) => $(x).text().length - $(y).text().length)[0];
  return smallest ? $(smallest) : null;
}

/** initials for a drawn monogram: the first letters of the name's main words (at most two) */
const initials = (name: string) => name.replace(/[‘’']s\b/gi, '').split(/[^A-Za-z0-9]+/).filter((w) => w && !/^(the|and|of|&)$/i.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

/** Every page shows a logo. With a checked logo image: the design's <img data-logo> gets it (a drawn mark the design made
 *  gives way to it); if the design placed none, it goes into the header's brand element (a logo that already shows the
 *  name hides the typed name, kept for screen readers). Without one: the design's own drawn mark (an svg with data-logo)
 *  stays; if it drew none, Roger's monogram goes beside the name. */
export function placeLogo($: CheerioAPI, b: V2Brief, plate?: 'light' | 'dark'): string[] {
  const fixes: string[] = [];
  const name = String(b.identity.name.value ?? '');
  const img = b.logoCandidate.usable ? b.logoCandidate.image : undefined;
  const tag = () => `<img data-logo src="${img!.dataUri}" alt="${esc(name)}" width="${img!.width}" height="${img!.height}" data-logo-shape="${img!.shape}"${img!.transparent ? ` data-tone="${img!.tone}"` : ''}${plate ? ` data-logo-plate="${plate}"` : ''}>`;
  if (img) {
    $('svg[data-logo], [data-logo]:not(img)').each((_, el) => { $(el).replaceWith(tag()); });
    $('img[data-logo]').each((_, el) => { $(el).replaceWith(tag()); });
  } else {
    $('img[data-logo]').remove();
    $('svg[data-logo]').attr('role', 'img').attr('aria-label', name).removeAttr('aria-hidden');
  }
  if ($('[data-logo]').length) return fixes;
  const brand = brandOf($, name);
  const host = brand ?? ($('header').first().length ? $('header').first() : null);
  if (img) {
    if (brand && img.shape !== 'square') { brand.wrapInner('<span class="v2-sr"></span>'); brand.prepend(tag()); }
    else if (host) host.prepend(tag());
    else $.root().prepend(`<header class="v2-logo-bar" style="padding:12px 20px">${tag()}</header>`);
    if (brand) brand.attr('data-v2-brand', '');
    fixes.push('the business logo was placed in the header (the design had no place for it)');
  } else {
    const mark = `<span class="v2-mark" data-logo="drawn" aria-hidden="true">${esc(initials(name) || name.slice(0, 1).toUpperCase())}</span>`;
    if (brand) { brand.prepend(mark); brand.attr('data-v2-brand', ''); }
    else if (host) host.prepend(mark);
    else $.root().prepend(`<header class="v2-logo-bar" style="padding:12px 20px">${mark}<span>${esc(name)}</span></header>`);
    fixes.push('no logo image is held for this business: a drawn monogram stands beside the name until the owner sends their logo');
  }
  return fixes;
}

const REVIEW_CSS = '.v2-rating-card{display:grid;justify-items:center;gap:6px;max-width:420px;margin:24px auto 0;padding:26px 24px;border-radius:20px;text-align:center;border:1px solid color-mix(in srgb,currentColor 18%,transparent);background:color-mix(in srgb,currentColor 6%,transparent)}.v2-rating-card__stars{font-size:1.6rem;letter-spacing:.12em;color:#f5a623}.v2-rating-card__score{font-size:clamp(2.4rem,6vw,3.4rem);font-weight:800;line-height:1}.v2-rating-card__score small{font-size:.38em;font-weight:600;opacity:.75}.v2-rating-card__count{font-weight:600;opacity:.85}.v2-rating-card__link{margin-top:6px;font-weight:700;color:inherit;text-decoration:underline;text-underline-offset:3px}:where(h1,h2,h3) :where(span):has(> svg[aria-hidden="true"]){margin-inline:.3em;padding-inline:.18em}[data-v2-solo]{display:block!important}[data-v2-solo]>*{max-width:760px}:where(.g-rating .g-attr){color:inherit;text-decoration:underline}:where(main,body,section,article,footer)>:where([data-google="reviews"]){box-sizing:border-box;width:100%;max-width:1160px;margin-inline:auto;padding-inline:clamp(16px,4vw,40px)}:where(.g-reviews__list){list-style:none;padding:0;margin:0}:where(.g-review){margin:0 0 16px}:where(.g-review__text) p{margin:0}:where(.g-review__by,.g-reviews__how){font-size:14px}:where(.g-review__avatar){border-radius:50%;vertical-align:middle;margin-right:6px}';

/** tests only: text Roger itself writes into the head (to reproduce a fault in Roger's own pipeline, such as the font-preload bug) */
let testHeadFault = '';
export const setV2TestHeadFault = (s: string) => { testHeadFault = s; };

/** the whole document: sanitized, filled, with fonts and the required photo CSS; a ribbon outside the design */
/** a real photo's caption goes with it when AI images take its place (its figure's caption, or a line beside it that
 *  repeats the photo's label): an invented picture never carries a real photo's words */
function dropCaption($: CheerioAPI, b: V2Brief, img: ReturnType<CheerioAPI>): string[] {
  const label = b.photos.find((p) => p.id === img.attr('data-photo'))?.label?.trim();
  const scope = img.closest('figure').length ? img.closest('figure') : img.parent().parent();
  const caps = scope.find('figcaption').add(label ? scope.find('p,span,small,div').filter((_, el) => !$(el).children().length && $(el).text().trim() === label) : []);
  if (!caps.length) return [];
  caps.remove();
  return ['hero: the real photo caption was removed with it (AI images took its place)'];
}

/** where AI hero photos go: the frame the design made for them, or the hero's own photo (never a photo further down) */
export function heroFrame($: CheerioAPI) {
  return [$('img[data-hero-slides]').first(), $('[data-motion="hero"] img[data-photo]').first(), $('section:has(h1) img[data-photo]').first()].find((x) => x.length);
}

export async function compileDesign(code: V2Code, b: V2Brief, o: { base: string; runId: string; ribbon?: string; fonts?: typeof selfHostFonts; logoPlate?: 'light' | 'dark'; heroImage?: { id: string; alt: string; model: string }; heroShow?: { ids: string[]; alt: string; kind: string; seconds: number }; parts?: { hours: HoursStyle; cards: CardStyle } }): Promise<{ html: string; removed: string[]; cssProblems: string[] }> {
  const s = sanitizeDesign(code);
  const $ = load(s.html, {}, false);
  const fixes = fillDesign($, b, { imageBase: `${o.base}/v2/img/${o.runId}`, logoPlate: o.logoPlate, hoursStyle: o.parts?.hours });
  // dishes and services as Roger's icon cards (3D or line icons, chosen by the design or by the kind of business)
  fixes.push(...placeCards($, b, o.base, o.parts?.cards));
  // the section the Google reviews sit in, marked: when no review passes at view time the whole section is removed
  $('[data-google="reviews"]').each((_, el) => { const sec = $(el).closest('section'); if (sec.length && sec.find('h2, h3').length) sec.attr('data-v2-reviews', ''); });
  // motion: the design's marks where they fit, or the subtle default (played by Roger's runtime, never the design's script)
  fixes.push(...placeMotion($));
  // an AI-generated hero image (Roger's own file) takes the hero photo's place; the Google credit goes with the Google photo
  if (o.heroShow && o.heroShow.ids.length >= 2) {
    // a hero slideshow of AI-generated images (Roger's own files) in the hero photo's place; the way it moves is the
    // business's own (data-heroshow), played by Roger's runtime; without it (or with reduced motion) the first image stands
    const hero = heroFrame($);
    if (hero) {
      const show = o.heroShow;
      const g = (id: string, w: number) => `${o.base}/v2/gen/${o.runId}/${id}/${w}`;
      const img = (id: string, i: number) => `<img class="v2-slide" src="${g(id, 1600)}" srcset="${g(id, 800)} 800w, ${g(id, 1600)} 1600w, ${g(id, 2400)} 2400w" sizes="100vw" alt="${i === 0 ? esc(show.alt) : ''}" data-generated="ai"${i ? ' loading="lazy"' : ''}>`;
      hero.siblings('.gcredit').remove();
      fixes.push(...dropCaption($, b, hero));
      hero.closest('[data-motion="parallax"]').removeAttr('data-motion');
      hero.replaceWith(`<div class="v2-heroshow" data-heroshow="${esc(show.kind)}" data-seconds="${show.seconds}" role="group" aria-roledescription="slideshow" aria-label="Photos">${show.ids.map(img).join('')}<button type="button" class="v2-heroshow__pause" aria-label="Pause the slideshow" aria-pressed="false"><span aria-hidden="true"></span></button></div>`);
      fixes.push(`hero: a slideshow of ${show.ids.length} AI-generated illustrations ("${show.kind}" motion, ${show.seconds}s each) replaces the hero photo; they show no real place, person, sign or dish of this business, and staff and the owner approve them before publication`);
    }
  } else if (o.heroImage) {
    const hero = heroFrame($);
    if (hero) {
      const g = (w: number) => `${o.base}/v2/gen/${o.runId}/${o.heroImage!.id}/${w}`;
      hero.siblings('.gcredit').remove();
      fixes.push(...dropCaption($, b, hero));
      for (const a of ['data-gphoto', 'data-gsize', 'data-gfp', 'data-photo', 'data-hero-slides']) hero.removeAttr(a);
      hero.attr('src', g(1600)).attr('srcset', `${g(800)} 800w, ${g(1600)} 1600w, ${g(2400)} 2400w`).attr('sizes', '100vw').attr('alt', o.heroImage.alt).attr('data-generated', 'ai');
      fixes.push(`hero: an AI-generated illustration (${o.heroImage.model}) replaces the hero photo; it shows no real place, person, sign or dish of this business, and staff and the owner approve it before publication`);
    }
  }
  // a frame the design made for AI hero photos that are not there (yet): removed, never shown empty
  if ($('img[data-hero-slides]').length) { $('img[data-hero-slides]').remove(); fixes.push('hero: the frame for AI hero photos was removed (no AI hero photos yet)'); }
  const faces = s.fonts.length ? await (o.fonts ?? selfHostFonts)(s.fonts).catch(() => ({ faces: [], missing: s.fonts })) : { faces: [], missing: [] };
  const fontCss = fontFaceCss(faces.faces, o.base);
  const ribbon = o.ribbon ? `<div class="v2-ribbon" style="position:relative;z-index:2147483001;background:#1d2433;color:#fff;font:600 13px/1.3 system-ui,sans-serif;text-align:center;padding:8px 12px">${esc(o.ribbon)}</div>` : '';
  const title = `${esc(String(b.identity.name.value ?? 'Preview'))} · preview`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title}</title>${testHeadFault}${fontCss.preload ? `<link rel="preload" href="${esc(fontCss.preload)}" as="font" type="font/woff2" crossorigin>` : ''}<style>${fontCss.css}${PHOTO_CSS_REV2}${LISTING_CSS}${REVIEW_CSS}${LOGO_CSS}${MOTION_CSS}${HOURS_CSS}${CARDS_CSS}</style><style>${s.css}</style></head><body>${ribbon}${$.html()}<script src="${esc(o.base)}${motionPath}" defer></script></body></html>`;
  return { html, removed: [...s.removed, ...fixes.map((x) => `fixed: ${x}`), ...faces.missing.map((f) => `font "${f}" (not available: the page's fallback font is used)`)], cssProblems: cssProblems(s.css) };
}

/** Roger's ribbon (who is looking, which version, its state) above the design, outside it */
export const withRibbon = (html: string, text: string) => html.replace('<body>', `<body><div class="v2-ribbon" style="position:relative;z-index:2147483001;background:#1d2433;color:#fff;font:600 13px/1.3 system-ui,sans-serif;text-align:center;padding:8px 12px">${esc(text)}</div>`);

/** which Google content a page shows: its listing photos, and the Places fields its slots need (no more) */
const slotIn = (html: string, names: string) => new RegExp(`<[a-z][^>]*\\sdata-google="(?:${names})"`, 'i').test(html);
export const hasSlots = (html: string) => slotIn(html, '[a-z_]+');
export function googleNeeds(html: string): { photos: boolean; fields: string[] } {
  const f = new Set<string>();
  if (slotIn(html, 'reviews')) for (const x of ['reviews', 'rating', 'userRatingCount', 'googleMapsUri']) f.add(x);
  if (slotIn(html, 'rating|review_count')) for (const x of ['rating', 'userRatingCount', 'googleMapsUri']) f.add(x);
  if (slotIn(html, 'hours_today|open_now')) for (const x of ['currentOpeningHours', 'regularOpeningHours', 'utcOffsetMinutes']) f.add(x);
  return { photos: /<img[^>]*\sdata-gphoto="/i.test(html), fields: [...f] };
}
/** one Place Details request with exactly the fields this view needs (photos and slot fields together), shaped for both
 *  existing fillers; nothing is kept after the response is sent */
async function placeForView(placeId: string, fields: string[]): Promise<{ photos: LivePhoto[]; live: LiveListing }> {
  const r = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, { headers: { 'X-Goog-Api-Key': config.googleKey, 'X-Goog-FieldMask': fields.join(',') } });
  if (!r.ok) throw new Error(`Google Places ${r.status}`);
  const p = await r.json() as Record<string, any>;
  return {
    photos: (p.photos || []).map((ph: any) => ({ name: ph.name, width: ph.widthPx, height: ph.heightPx, authors: (ph.authorAttributions || []).map((a: any) => ({ name: a.displayName, uri: a.uri })), mapsUri: ph.googleMapsUri })),
    live: {
      rating: p.rating, userRatingCount: p.userRatingCount, mapsUri: p.googleMapsUri, utcOffsetMinutes: p.utcOffsetMinutes,
      openNow: p.currentOpeningHours?.openNow, weekday: p.currentOpeningHours?.weekdayDescriptions ?? p.regularOpeningHours?.weekdayDescriptions,
      reviews: (p.reviews ?? []).map((v: any) => ({ author: v.authorAttribution?.displayName || 'Google user', authorUri: v.authorAttribution?.uri, avatar: v.authorAttribution?.photoUri, text: v.text?.text || v.originalText?.text || '', rating: v.rating, when: v.relativePublishTimeDescription, mapsUri: v.googleMapsUri })),
    } as LiveListing,
  };
}

/** the page as served: Google photos and reviews filled live through the existing compliant path (credits and
 *  attribution kept), or removed. One Place Details request per view at most, with only the fields the page shows: a
 *  page with photos only asks for photos (the free tier); reviews are asked for only where a reviews slot is placed. */
export async function serveDesign(html: string, b: V2Brief, o: { page?: string } = {}): Promise<string> {
  const page = o.page ?? 'a V2 preview';
  const need = googleNeeds(html);
  if (!b.placeId || config.mock) {
    let out = need.photos ? await fillListingPhotos(html, { page }).catch(() => html) : html;
    const live = b.placeId ? await liveListing(b.placeId).catch(() => null) : null;
    if (hasSlots(out)) out = fillGoogleSlots(out, live, { hideEmpty: true, places: placesOf(b) });
    return dropEmptyRatings(ratingFallback(out, live));
  }
  const view = need.fields.length ? await placeForView(b.placeId, [...(need.photos ? ['photos'] : []), ...need.fields]).catch(() => null) : null;
  let out = !need.photos ? html : await fillListingPhotos(html, { page, ...(need.fields.length ? { photos: async () => { if (!view) throw new Error('the listing could not be read'); return view.photos; } } : {}) }).catch(() => html);
  if (hasSlots(out)) out = fillGoogleSlots(out, view?.live ?? null, { hideEmpty: true, places: placesOf(b) });
  return dropEmptyRatings(ratingFallback(out, view?.live ?? null));
}
/** the business's own name and town: words a review may use that are never a person's name */
const placesOf = (b: V2Brief) => [String(b.identity.name.value ?? ''), String(factOf(b, 'city')?.value ?? '')].filter(Boolean);
/**
 * A reviews section with no quote that passes selection now still says what guests think: Google's rating and count,
 * labelled and linked to the reviews on Google Maps (never an empty heading, never a quote that did not pass).
 */
export function ratingFallback(html: string, live: { rating?: number; userRatingCount?: number; mapsUri?: string } | null): string {
  if (!html.includes('data-v2-reviews') || !live?.rating || !live.userRatingCount) return html;
  const $ = load(html);
  $('[data-v2-reviews]').each((_, el) => {
    const sec = $(el);
    if (sec.find('.g-review, .v2-rating-card').length) return;
    const r = live.rating!, full = Math.round(r);
    const stars = `${'★'.repeat(full)}${'☆'.repeat(5 - full)}`;
    const link = live.mapsUri ? `<a class="v2-rating-card__link" href="${esc(live.mapsUri)}" target="_blank" rel="noopener">Read them on Google Maps</a>` : '<span class="v2-rating-card__link">On Google Maps</span>';
    const card = `<div class="v2-rating-card"><span class="v2-rating-card__stars" aria-hidden="true">${stars}</span><span class="v2-rating-card__score">${r.toFixed(1)} <small>out of 5</small></span><span class="v2-rating-card__count">${live.userRatingCount!.toLocaleString('en-US')} Google reviews</span>${link}</div>`;
    const head = sec.find('h2, h3').first();
    const holder = head.parent().is(sec) ? head : head.parent();
    holder.after(card);
  });
  return $.html();
}
/** a rating line whose live rating is unavailable goes whole (never "out of 5" without its number) */
export function dropEmptyRatings(html: string): string {
  if (!html.includes('g-rating') && !html.includes('data-v2-reviews')) return html;
  const $ = load(html);
  $('.g-rating').each((_, el) => { if (!$(el).find('[data-google="rating"]').text().trim()) $(el).remove(); });
  // a section made for the Google reviews, with none to show now (none passed selection, or none came): the section goes,
  // heading and all, rather than stand empty; it comes back by itself when reviews that pass are there
  $('[data-v2-reviews]').each((_, el) => { if (!$(el).find('.g-review, .v2-rating-card').length) $(el).remove(); else $(el).removeAttr('data-v2-reviews'); });
  return $.html();
}
