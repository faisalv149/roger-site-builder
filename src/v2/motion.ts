/**
 * Motion on V2 pages. The design marks elements (data-motion="hero" | "reveal" | "stagger" | "scale-in" | "parallax" |
 * "count", and data-motion-hover on cards); Roger's own runtime (GSAP + ScrollTrigger and Motion's gestures, see
 * motion-entry.ts) plays them. A design that marks nothing gets a subtle default, so every page moves; saved designs get
 * it with no AI call. The runtime is one cached file per version (/v2/motion-<hash>.js), never the design's own script.
 */
import crypto from 'node:crypto';
import type { CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';
import { V2_MOTION_JS } from './vendor/motion-runtime.js';

export const MOTION_KINDS = ['hero', 'reveal', 'stagger', 'scale-in', 'parallax', 'count'] as const;
export const motionHash = crypto.createHash('sha256').update(V2_MOTION_JS).digest('hex').slice(0, 10);
export const motionPath = `/v2/motion-${motionHash}.js`;
/** a parallax photo moves inside its own frame */
export const MOTION_CSS = '[data-motion="parallax"]{overflow:hidden}'
  // the hero slideshow: the first image holds the frame's size; the others lie on it, hidden until the runtime plays them
  + ':where(.v2-heroshow){position:relative;display:block;width:100%;height:100%;overflow:hidden}.v2-heroshow{isolation:isolate}'
  + '.v2-heroshow>.v2-slide{display:block;width:100%;height:100%;object-fit:cover}'
  + '.v2-heroshow>.v2-slide~.v2-slide{position:absolute;inset:0;opacity:0;visibility:hidden}'
  + '.v2-heroshow__pause{display:none}'
  + '.rm-on .v2-heroshow__pause{display:grid;place-items:center;position:absolute;right:14px;bottom:14px;z-index:5;width:36px;height:36px;border:0;border-radius:50%;background:rgba(17,17,17,.55);color:#fff;cursor:pointer}'
  + '.v2-heroshow__pause:focus-visible{outline:2px solid #fff;outline-offset:2px}'
  + '.v2-heroshow__pause span{width:10px;height:12px;border-left:3px solid currentColor;border-right:3px solid currentColor}'
  + '.v2-heroshow__pause[aria-pressed="true"] span{width:0;height:0;border-style:solid;border-width:7px 0 7px 11px;border-color:transparent transparent transparent currentColor;margin-left:3px}';

/** what a group's items have in common: their tag and first class */
const kindOf = (el: AnyNode & { tagName?: string; attribs?: Record<string, string> }) => `${el.tagName ?? ''}.${(el.attribs?.class ?? '').trim().split(/\s+/)[0] ?? ''}`;

/** the design's marks kept where they fit; a subtle default where it marked nothing. Returns what Roger changed. */
export function placeMotion($: CheerioAPI): string[] {
  const fixes: string[] = [];
  $('[data-motion]').each((_, el) => {
    const k = $(el).attr('data-motion') ?? '';
    if (!(MOTION_KINDS as readonly string[]).includes(k)) { $(el).removeAttr('data-motion'); fixes.push(`motion "${k}" is not one Roger plays: removed`); }
  });
  // one hero entrance; at most two parallax photos, each with a photo in it; a count needs a number; the main action
  // is never held back by a mark
  $('[data-motion="hero"]').slice(1).attr('data-motion', 'reveal');
  $('[data-motion="parallax"]').each((i, el) => { if (i >= 2 || (!$(el).is('img') && !$(el).find('img').length)) $(el).attr('data-motion', 'reveal'); });
  $('[data-motion="count"]').each((_, el) => { if (!/\d/.test($(el).text())) $(el).removeAttr('data-motion'); });
  $('[data-primary][data-motion]').removeAttr('data-motion');
  if ($('[data-motion]').length) return fixes;

  // the subtle default: the hero enters, each later section rises into view, and a group of like items (cards,
  // services, photos) arrives one after another, its photo cards lifting on hover
  const h1 = $('h1').first();
  const heroSection = h1.closest('section');
  const hero = heroSection.length ? heroSection : h1.parent();
  if (hero.length && !hero.is('body')) hero.attr('data-motion', 'hero');
  const sections = $('main section, body > section').filter((_, s) => s !== hero[0] && !$(s).closest('[data-motion="hero"]').length && !$(s).find('[data-motion="hero"]').length);
  sections.each((_, s) => {
    const group = $(s).find('ul, ol, div').filter((_, g) => {
      const kids = $(g).children().toArray();
      return kids.length >= 3 && new Set(kids.map((k) => kindOf(k as never))).size === 1 && !$(g).find('[data-primary]').length;
    }).first();
    if (group.length) {
      group.attr('data-motion', 'stagger');
      group.children().each((_, c) => { if ($(c).find('img').length) $(c).attr('data-motion-hover', ''); });
      $(s).find('h2').first().attr('data-motion', 'reveal');
    } else if (!$(s).find('[data-primary]').length) {
      $(s).attr('data-motion', 'reveal');
    }
  });
  fixes.push('motion: the design marked none, so Roger added the subtle default (hero entrance, section reveals, groups one after another)');
  return fixes;
}
