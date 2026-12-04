/**
 * The type hero's safety limit, applied to the page's own CSS. The kit's type defaults yield to the page (low
 * specificity), so Roger keeps the limit by rewriting the page's own headline sizes: every font-size a rule gives the
 * hero's headline becomes min(that size, var(--rk-type-cap)). A page that lays its hero out itself (it styles the hero
 * photo's box, its frame or the grid around them) is marked composed, and the kit's stacked layout then stays away.
 * Reads the page's CSS and markup only; nothing else changes.
 */
import { load, type CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';

/** apply fn to every style rule's body, inside @media, @supports, @container and @layer blocks too */
export function mapRules(css: string, fn: (selector: string, body: string) => string): string {
  let out = '', i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) { out += css.slice(i); break; }
    let depth = 1, j = open + 1;
    while (j < css.length && depth) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
    const head = css.slice(i, open), body = css.slice(open + 1, depth ? j : j - 1), h = head.trim();
    if (/^@(media|supports|container|layer)\b/i.test(h)) out += `${head}{${mapRules(body, fn)}}`;
    else if (h.startsWith('@')) out += `${head}{${body}}`;
    else out += `${head}{${fn(h, body)}}`;
    i = j;
  }
  return out;
}

/** the elements a selector list matches (states and pseudo-elements set aside: "a:hover" is about the same box) */
function matching($: CheerioAPI, selector: string): Set<AnyNode> {
  const out = new Set<AnyNode>();
  for (const raw of selector.split(',')) {
    const sel = raw.replace(/::?(before|after|hover|focus|focus-visible|focus-within|active|visited|first-line|first-letter|placeholder|selection|marker)\b(\([^)]*\))?/gi, '').trim();
    if (!sel) continue;
    try { for (const el of $(sel).toArray()) out.add(el); } catch { /* a selector cheerio cannot read */ }
  }
  return out;
}

const SIZE = /(^|[;{\s])font-size\s*:\s*([^;!}]+?)\s*(!important)?\s*(?=;|$)/gi;
const LAYOUT = /(^|[;\s])(width|max-width|min-width|flex|flex-basis|grid-column|grid-area|aspect-ratio)\s*:|(^|[;\s])display\s*:\s*(grid|flex)|grid-template-(columns|areas)\s*:/i;

/** the page's CSS with the type hero's safety limit applied, and whether the page composes its hero itself */
export function typeHeroCss(css: string, html: string): { css: string; composed: boolean; capped: number } {
  const $ = load(html, {}, false);
  const hero = $('#hero[data-rk-hero="type"]').first();
  if (!hero.length) return { css, composed: false, capped: 0 };
  const headline = new Set<AnyNode>([...hero.find('[data-copy="headline"]').toArray(), ...hero.find('h1').toArray()]);
  const media = hero.find('.rk-hero__media').first();
  const parent = media.parent();
  const boxes = new Set<AnyNode>([...media.toArray(), ...media.find('.rk-frame').toArray(), ...(parent.length && !parent.is('#hero') ? parent.toArray() : [])]);
  let composed = false, capped = 0;
  const out = mapRules(css, (selector, body) => {
    const hits = matching($, selector);
    if (boxes.size && [...hits].some((el) => boxes.has(el)) && LAYOUT.test(body)) composed = true;
    if (![...hits].some((el) => headline.has(el))) return body;
    return body.replace(SIZE, (m, pre: string, value: string, imp?: string) => {
      if (/var\(--rk-type-cap\)|^(inherit|initial|unset|revert|revert-layer)$/i.test(value.trim())) return m;
      capped++;
      return `${pre}font-size:min(${value.trim()}, var(--rk-type-cap))${imp ? ' !important' : ''}`;
    });
  });
  return { css: out, composed, capped };
}
