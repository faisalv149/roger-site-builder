/**
 * Dishes and services as icon cards, on every page that lists them (the design binds data-fact-list="dishes" or
 * "services"; Roger draws the cards). Each item gets the icon that stands for it (src/v2/icon-map.ts): a 3D icon (warm,
 * playful: food, bakeries, families) or a line icon (crisp, professional: trades, clinics, offices). The design may choose
 * with data-icons="3d" or "line" on the list; otherwise food businesses get 3D and others line. Roger's page script
 * brings them in one after another, pops and floats the 3D icons and draws the line ones; the colours are the section's.
 */
import type { CheerioAPI } from 'cheerio';
import type { V2Brief } from './types.js';
import { iconFor } from './icon-map.js';
import { ICONS_3D, LINE_ICONS } from './vendor/icons.js';
import { isFood } from './design.js';
import type { CardStyle } from './directions.js';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const LISTS: { field: string; kind: 'dish' | 'service' }[] = [{ field: 'dishes', kind: 'dish' }, { field: 'services', kind: 'service' }];

/** one card's icon: a 3D image served by Roger, or a line drawing in the section's colour */
export function iconHtml(item: string, kind: 'dish' | 'service', style: '3d' | 'line', base: string, used?: Set<string>): string {
  const ic = iconFor(item, kind, used);
  if (style === '3d' && ICONS_3D[ic.d3]) return `<img src="${base}/v2/icon3d/${ic.d3}.webp" alt="" width="72" height="72" loading="lazy" decoding="async">`;
  return `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LINE_ICONS[ic.line] ?? LINE_ICONS.star ?? ''}</svg>`;
}

/** every dishes or services list the design bound, as icon cards (returns what changed) */
export function placeCards($: CheerioAPI, b: V2Brief, base: string, look: CardStyle = 'soft'): string[] {
  const fixes: string[] = [];
  for (const { field, kind } of LISTS) {
    const f = b.facts[field];
    if (!f?.usable || !Array.isArray(f.value) || !f.value.length) continue;
    const items = (f.value as string[]).slice(0, 12);
    $(`[data-fact-list="${field}"]`).each((_, el) => {
      const asked = $(el).attr('data-icons');
      const style: '3d' | 'line' = asked === '3d' || asked === 'line' ? asked : isFood(b) ? '3d' : 'line';
      const used = new Set<string>();
      const cards = items.map((it) => `<li class="v2-card"${style === '3d' ? ' data-motion-hover=""' : ''}><span class="v2-card__icon">${iconHtml(it, kind, style, base, used)}</span><span class="v2-card__name">${esc(it)}</span></li>`).join('');
      // a few services (four at most) are features: big cards in one row; more stay compact
      const feature = kind === 'service' && items.length <= 4 ? ' v2-cards--feature' : '';
      $(el).replaceWith(`<ul class="v2-cards v2-cards--${kind} v2-cards--${style}${feature} v2-cards--s-${look}" data-motion-cards="" aria-label="${kind === 'dish' ? 'Dishes' : 'Services'}">${cards}</ul>`);
      fixes.push(`${field}: Roger's icon cards (${style === '3d' ? '3D' : 'line'} icons, ${look} style, ${items.length} item(s))`);
    });
  }
  return fixes;
}

/** the cards' look: weighted, roomy, in the colours of the section they sit in */
export const CARDS_CSS = '.v2-cards{list-style:none;margin:22px auto;padding:0;display:flex;flex-wrap:wrap;justify-content:center;gap:14px;max-width:1000px}'
  + '.v2-card{flex:0 1 172px;min-width:0;display:grid;justify-items:center;align-content:start;gap:12px;padding:24px 14px 20px;border-radius:22px;text-align:center;background:color-mix(in srgb,currentColor 5%,transparent);border:1px solid color-mix(in srgb,currentColor 14%,transparent);box-shadow:0 10px 24px -18px color-mix(in srgb,currentColor 60%,transparent)}'
  + '.v2-card__icon{display:grid;place-items:center;width:84px;height:84px}'
  + '.v2-cards--3d .v2-card__icon img{display:block;width:76px;height:76px;filter:drop-shadow(0 10px 12px rgba(0,0,0,.22))}'
  + '.v2-cards--line .v2-card__icon{width:60px;height:60px;border-radius:50%;background:color-mix(in srgb,currentColor 9%,transparent)}'
  + '.v2-cards--line .v2-card__icon svg{width:28px;height:28px}'
  + '.v2-card__name{font-weight:800;font-size:1.05rem;line-height:1.25;letter-spacing:.01em;overflow-wrap:anywhere}'
  + '.v2-cards--service{max-width:900px}.v2-cards--service .v2-card{flex-basis:220px}'
  + '.v2-cards--service .v2-card{grid-template-columns:auto 1fr;justify-items:start;align-items:center;text-align:left;gap:14px;padding:14px 18px;border-radius:18px}'
  + '.v2-cards--service .v2-card__icon{width:54px;height:54px}.v2-cards--service.v2-cards--3d .v2-card__icon img{width:50px;height:50px}'
  + '.v2-cards--service.v2-cards--line .v2-card__icon{width:46px;height:46px}.v2-cards--service .v2-card__icon svg{width:22px;height:22px}'
  // big feature cards: icon on top and large, in one row where they fit
  + '.v2-cards--service.v2-cards--feature .v2-card{flex:1 1 180px;max-width:300px;grid-template-columns:1fr;justify-items:center;text-align:center;gap:16px;padding:34px 20px 30px;border-radius:24px}'
  + '.v2-cards--feature .v2-card__icon{width:104px;height:104px}.v2-cards--feature.v2-cards--3d .v2-card__icon img{width:96px;height:96px}'
  + '.v2-cards--feature.v2-cards--line .v2-card__icon{width:88px;height:88px}.v2-cards--feature .v2-card__icon svg{width:42px;height:42px}'
  + '.v2-cards--feature .v2-card__name{font-size:1.3rem}'
  // the page's design direction picks the cards' style: soft (tinted, rounded), outline (a drawn border, square), plain (no
  // box: a rule above, the icon and the name)
  + '.v2-cards.v2-cards--s-outline .v2-card{background:none;box-shadow:none;border:1.5px solid color-mix(in srgb,currentColor 45%,transparent);border-radius:4px}'
  + '.v2-cards--s-outline.v2-cards--line .v2-card__icon{background:none;border:1.5px solid color-mix(in srgb,currentColor 45%,transparent);border-radius:4px}'
  + '.v2-cards.v2-cards--s-plain .v2-card{background:none;box-shadow:none;border:0;border-top:2px solid currentColor;border-radius:0;padding-top:18px}'
  + '.v2-cards--s-plain.v2-cards--line .v2-card__icon{background:none;width:auto;height:auto}'
  + '@media (max-width:560px){.v2-cards{gap:10px}.v2-card{flex-basis:calc(50% - 5px);padding:18px 10px 16px}.v2-card__icon{width:66px;height:66px}.v2-cards--3d .v2-card__icon img{width:60px;height:60px}.v2-card__name{font-size:.95rem}.v2-cards--service .v2-card{flex-basis:100%}.v2-cards--service.v2-cards--feature .v2-card{max-width:none;padding:28px 18px 24px}}';
