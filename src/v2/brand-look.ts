/**
 * The business's own brand, looked at before a design direction is chosen: its logo (the checked copy Roger holds) and
 * the colours measured on its website. Claude looks at the logo once and says what character the brand has (a script
 * wordmark, a bold industrial mark, a playful drawing...) and which of the design directions would carry it well; Roger
 * then picks one of those at random, so a business with a real brand keeps it, and two businesses still differ. A business
 * with no logo image gets no brand look (any direction that suits its kind). The logo itself is never redrawn or replaced.
 */
import sharp from 'sharp';
import { claudeVisionJson } from '../content/claude.js';
import { DIRECTIONS, directionsFor } from './directions.js';
import type { V2Brief } from './types.js';

export interface BrandLook { at: string; character: string; fits: string[]; established: boolean; by: string }

/** tests swap the look (no vision call in a test) */
export const brandLookDeps = { vision: claudeVisionJson, enabled: () => !process.env.NODE_TEST_CONTEXT };

export async function brandLook(b: V2Brief, kind: { food: boolean; trade: boolean }): Promise<BrandLook | undefined> {
  const uri = b.logoCandidate.usable ? b.logoCandidate.image?.dataUri : undefined;
  if (!uri || !brandLookDeps.enabled()) return undefined;
  const raw = Buffer.from(uri.replace(/^data:image\/\w+;base64,/, ''), 'base64');
  // shown on a mid grey, so a white or a black logo on a transparent ground can both be seen
  const img = await sharp(raw).flatten({ background: '#8a8a8a' }).extend({ top: 24, bottom: 24, left: 24, right: 24, background: '#8a8a8a' }).png().toBuffer().catch(() => null);
  if (!img) return undefined;
  const pool = directionsFor(kind.food, kind.trade);
  const r = await brandLookDeps.vision<{ character: string; established: boolean; fits: string[] }>({
    system: 'You are a brand designer judging an existing small-business brand before its website is redesigned. Be concrete and brief.',
    prompt: `This is the logo of ${String(b.identity.name.value ?? 'a local business')} (${String(b.identity.category.value ?? 'a local business')}), shown on a neutral grey. Colours measured on its website: ${(b.brandColours ?? []).join(', ') || 'none'}.
1. character: in one sentence, the brand's character as this logo shows it (its lettering: script, serif, slab, sans, hand-drawn; its mood: classic, personal, bold, playful, technical, premium; its colours).
2. established: true when this looks like a real designed brand identity, false when it is a plain typed name or a generic placeholder.
3. fits: the ids of two to four of these website design directions that would carry this brand well (the logo stays as it is; the direction sets the layout, type and ornament around it). Leave out any direction whose look would clash with the logo.
${pool.map((d) => `- ${d.id}: ${d.name}`).join('\n')}`,
    images: [img], toolName: 'brand_look', toolDescription: "The brand's character and the design directions that fit it",
    schema: { type: 'object', additionalProperties: false, required: ['character', 'established', 'fits'],
      properties: { character: { type: 'string', maxLength: 300 }, established: { type: 'boolean' }, fits: { type: 'array', maxItems: 4, items: { type: 'string', enum: DIRECTIONS.map((d) => d.id) } } } },
    timeoutMs: 60_000,
  }).catch(() => null);
  if (!r) return undefined;
  const fits = r.data.fits.filter((id) => pool.some((d) => d.id === id));
  return { at: new Date().toISOString(), character: r.data.character.slice(0, 300), established: !!r.data.established, fits: r.data.established ? fits : [], by: 'Claude vision' };
}

/** the brand as the design call reads it (only for an established brand) */
export const brandText = (l: BrandLook) => `THE BUSINESS'S OWN BRAND (keep it): ${l.character} Its logo is placed by Roger as it is; build the page's type, colours and ornament so they sit well with it, using its colours as the page's own.`;
