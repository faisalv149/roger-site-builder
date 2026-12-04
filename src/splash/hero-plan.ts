/**
 * The hero plan for a listing whose website is one branch page of a larger site. When that page has its own photo fit for
 * a split hero, the hero is planned as a split led by a branch photo: the place itself, beside the words, rather than a
 * words-only hero with the branch's photos only further down. A photo staff chose as the hero (saved with the brief's
 * picture notes) is used when it fits; otherwise the largest branch photo that fits. Roger decides this from the evidence;
 * the design direction and the page must follow it.
 *
 * A photo "fits" a split hero when it is landscape or square, at least 640 x 360 (sharp in the photo column of a split at
 * 1440, about 620 css px wide, without enlarging), and is not marked as not for the hero. That is a different test from the
 * photo's 'hero' use, which means a full-width (1200 css px) hero.
 */
import type { FrontendInput } from '../studio/frontend/page.js';
import type { HeroEvidence } from './evidence.js';

export interface HeroPlan {
  layout: 'split';
  /** the photo that leads, its shape (for a frame at the photo's own proportions) and whether staff chose it */
  photo: string; ratio: string; staffChoice: boolean;
  /** every branch photo that fits (any may lead when staff chose none) */
  candidates: string[];
  why: string;
}

type Photo = FrontendInput['photos'][number];
export const fitsSplitHero = (p: Photo) => !p.notForHero && p.width >= 640 && p.height >= 360 && p.width >= p.height;

export function heroPlanFor(input: Pick<FrontendInput, 'photos'>, ev: HeroEvidence | undefined, staffChoice?: string): HeroPlan | null {
  if (!ev?.branch) return null;
  const branch = new Set(ev.photos.filter((p) => p.from === 'branch').map((p) => p.id));
  const fit = input.photos.filter((p) => branch.has(p.id) && fitsSplitHero(p));
  if (!fit.length) return null;
  const chosen = staffChoice ? fit.find((p) => p.id === staffChoice) : undefined;
  const pick = chosen ?? [...fit].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  return {
    layout: 'split', photo: pick.id, ratio: `${pick.width} / ${pick.height}`, staffChoice: !!chosen, candidates: fit.map((p) => p.id),
    why: chosen ? `staff chose ${pick.id} (from the branch page) to lead the hero` : `the branch page has ${fit.length} photo(s) of its own that fit a split hero; the largest leads`,
  };
}

/** what the plan asks, as the designer is told it */
export const heroPlanText = (plan: HeroPlan) =>
  `A split hero (data-rk-hero="split") led by the branch's own photo ${plan.photo}${plan.staffChoice ? ' (chosen by staff: use exactly this one)' : ` (or another of: ${plan.candidates.join(', ')})`}: the words, the main action and today's hours in one column, the photo beside them, shown large at its own shape (${plan.ratio}), not cropped to a tall frame. Balanced: the headline sized to stay within a few lines, the photo clearly visible on the first screen at 1440 and at 390.`;

/** a hero (layout and its lead photo) that does not follow the plan */
export function heroPlanProblems(layout: string | undefined, heroPhotos: string[], plan: HeroPlan | null): string[] {
  if (!plan) return [];
  const e: string[] = [];
  if (layout !== 'split') e.push(`The hero plan is a split hero led by the branch's own photo (the branch page has photos of this place): use data-rk-hero="split", not "${layout ?? 'none'}".`);
  const lead = plan.staffChoice ? [plan.photo] : plan.candidates;
  if (!heroPhotos.some((id) => lead.includes(id))) e.push(`The hero must show ${plan.staffChoice ? `the staff-chosen branch photo ${plan.photo}` : `one of the branch's own photos (${plan.candidates.join(', ')})`}.`);
  return e;
}
