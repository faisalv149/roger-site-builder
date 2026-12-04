/**
 * Design directions: each a whole, distinct way a page can look, after recognised schools of web and print design (Swiss
 * grid, editorial, retro signage, bento, minimal luxury, cinematic, organic, poster, blueprint, illustrated).
 * Roger gives each business ONE direction, chosen at random among those that suit its kind and kept for that page, so
 * two plumbers or two cafés get different-looking sites. A direction decides the look only (layout grammar, type,
 * colour, edges between sections, ornament, how photos sit); the facts and the rules stay the brief's and the prompt's.
 * Roger's own parts (the hours, the dish and service cards) take their style from the direction too.
 */
import crypto from 'node:crypto';

export type HoursStyle = 'card' | 'ledger' | 'board';
export type CardStyle = 'soft' | 'outline' | 'plain';
type Kind = 'food' | 'trade' | 'other';
export interface V2Direction { id: string; name: string; suits: Kind[]; hours: HoursStyle; cards: CardStyle; brief: string }

const STRAIGHT = 'Sections meet on straight horizontal edges (no angled, diagonal, wavy or curved section cuts).';

export const DIRECTIONS: V2Direction[] = [
  { id: 'swiss', name: 'Swiss grid', suits: ['food', 'trade', 'other'], hours: 'ledger', cards: 'plain',
    brief: `Swiss / International Typographic Style. A strict visible column grid, everything flush left and ragged right, asymmetric balance. One neo-grotesk family (for example Inter Tight, Archivo or Manrope) in a few sharply contrasted sizes: a very large headline, small body, small uppercase labels. White or very light ground, black type, ONE strong accent colour (from the brand if it has one) used sparingly. Thin hairline rules divide content; no shadows, no rounded corners, no gradients, no decorative icons beside headings. Photos are cropped to clean rectangles that align to the grid columns. Section headings sit in a narrow left column with content in the wider right columns on desktop. ${STRAIGHT}` },
  { id: 'editorial', name: 'Editorial magazine', suits: ['food', 'trade', 'other'], hours: 'ledger', cards: 'outline',
    brief: `A print magazine feature. A high-contrast serif display face (for example Fraunces, Playfair Display or DM Serif Display) with a quiet sans for text; italic for emphasis. Warm off-white paper ground, ink-black type, one deep accent. Layout like a spread: a large headline with a standfirst (short intro paragraph), body in a readable measure, a drop cap on the first paragraph, a pull-quote set large from the business's own words in the brief (bound or cited like any claim), photos with small captions beneath. Hairline rules and small-caps kickers (section labels) instead of icons. Generous margins. ${STRAIGHT}` },
  { id: 'retro', name: 'Retro signage', suits: ['food', 'trade'], hours: 'board', cards: 'outline',
    brief: `Mid-century shop signage and printed ephemera. A round or shield-shaped badge drawn in inline SVG carrying the business's name (real text, not an image), a characterful slab or condensed display face with a script or italic accent for small words, a limited two- or three-ink palette on cream (for example tomato red, teal or mustard with dark brown ink). Ticket-stub and coupon shapes, dashed and double rules, starburst or sunburst motifs used once. Photos in thick cream frames. Straight section edges with a bold double rule between some sections; no diagonal cuts.` },
  { id: 'bento', name: 'Bento grid', suits: ['food', 'trade', 'other'], hours: 'card', cards: 'soft',
    brief: `A bento-box layout: the page is a grid of rounded tiles (radius about 20 to 28px) of different sizes on a neutral ground, each tile one idea: the headline and action tile, a large photo tile, a rating tile, an hours tile, a location tile, a services tile. One or two tiles in the brand colour, the rest light or white with a subtle border. A clean modern sans (for example Plus Jakarta Sans, Outfit or Sora). Tiles re-flow into one column on a phone. No full-bleed bands; the tiles themselves make the rhythm. ${STRAIGHT}` },
  { id: 'luxury', name: 'Minimal luxury', suits: ['food', 'other'], hours: 'ledger', cards: 'plain',
    brief: `Quiet luxury. Lots of empty space, a refined light serif or a thin wide sans for headings with generous letter-spacing on small uppercase labels, a calm monochrome palette (bone, stone, charcoal, or deep green or black) with one muted metallic or earthy tone. Large calm photographs with small captions, few elements per screen, thin rules, no icons beside headings, no badges, nothing loud; buttons are slim outlined or underlined text. Motion very slow and spare. ${STRAIGHT}` },
  { id: 'cinematic', name: 'Dark cinematic', suits: ['food', 'other'], hours: 'ledger', cards: 'outline',
    brief: `Dark and cinematic. A near-black or deep-coloured ground, photographs large and moody with soft vignettes, light elegant type (a sharp serif or a light sans) in warm white, one glowing accent colour for the action and small highlights. Sections separated by space and soft gradient fades into the dark rather than hard bands. Thin lines, subtle glow on the main button. ${STRAIGHT}` },
  { id: 'organic', name: 'Organic and natural', suits: ['food', 'trade', 'other'], hours: 'card', cards: 'soft',
    brief: `Organic and natural. Earthy palette (sage, clay, sand, moss, terracotta, or the brand's colours softened), a friendly humanist serif or rounded sans, soft irregular blob shapes and leaf or stone forms drawn in SVG behind photos, photos in rounded or arched frames, and gently curved (wave) edges between some sections drawn with SVG. Paper-like texture from a subtle CSS noise or grain. Calm, warm and tactile.` },
  { id: 'poster', name: 'Poster type', suits: ['food', 'trade', 'other'], hours: 'board', cards: 'plain',
    brief: `Typographic poster. The headline is the image: an oversized display face (condensed or extended) filling the width of the first screen, two colours only plus black or white, colour blocks that fill whole sections edge to edge, photos as cut-out rectangles placed boldly across the type. Very few words per section, each section a single strong statement with its content beneath. Big contrasts of scale. ${STRAIGHT}` },
  { id: 'blueprint', name: 'Technical blueprint', suits: ['trade'], hours: 'board', cards: 'outline',
    brief: `Technical drawing. A deep blue or slate ground with a faint measured grid, a condensed industrial sans in uppercase for headings, monospace for small labels, thin white or cyan construction lines, corner tick marks around photo frames, dimension-line ornaments. Light sections alternate with the blueprint ground, and an angled cut may join two sections once. Precise, engineered and calm.` },
  { id: 'illustrated', name: 'Warm illustrated', suits: ['food', 'other'], hours: 'card', cards: 'soft',
    brief: `Warm and illustrated. Hand-drawn feeling line illustrations made in inline SVG (simple doodles of what the business does: steam, leaves, sparkles, stars), a rounded friendly display face (for example Fredoka, Baloo 2 or Nunito) with a readable body face, a cheerful palette of two soft colours and one strong one, rounded cards, wavy SVG dividers between a few sections, playful stickers or tilted labels. Lively motion.` },
  { id: 'corporate', name: 'Clean professional', suits: ['trade', 'other'], hours: 'card', cards: 'outline',
    brief: `Clean and professional, like a well-run firm's site. A crisp sans (for example IBM Plex Sans, Source Sans 3 or Public Sans), a trustworthy palette (white, cool greys, one confident brand colour), a clear two-column layout with a strong content hierarchy, a slim top bar, subtle 1px borders and small radius (6 to 8px), a trust strip with the rating and the area served, and a contact band. No ornament for its own sake. ${STRAIGHT}` },
];

const kindOf = (food: boolean, trade: boolean): Kind => (food ? 'food' : trade ? 'trade' : 'other');
/** the directions that suit a business of this kind */
export const directionsFor = (food: boolean, trade: boolean) => DIRECTIONS.filter((d) => d.suits.includes(kindOf(food, trade)));
/** one direction for a business of this kind, at random among those that suit it; with a brand look, only among the
 *  ones that fit the business's own brand (when none of those suits its kind, among all that suit it) */
export function pickDirection(food: boolean, trade: boolean, fits?: string[]): V2Direction {
  const pool = directionsFor(food, trade);
  const branded = fits?.length ? pool.filter((d) => fits.includes(d.id)) : [];
  const from = branded.length ? branded : pool;
  return from[crypto.randomInt(from.length)];
}
export const directionById = (id?: string) => DIRECTIONS.find((d) => d.id === id);

/** the direction as Claude reads it */
export const directionText = (d: V2Direction) => `DESIGN DIRECTION for this page: ${d.name}. Roger chose it for this business; follow it closely, since it decides the look (layout, type, colour, ornament, the edges between sections, how photos sit). It decides nothing about the facts.
${d.brief}`;
