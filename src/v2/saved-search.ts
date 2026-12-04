/**
 * Business search over Roger's saved research (no Google call): each researched business with a Google listing, as the
 * candidate its saved brief describes. It has the shape of searchCandidates, so the existing resolver (resolveBusiness:
 * name and address matching, "choose" and "confirmed") is reused unchanged.
 */
import type { SearchResult } from '../sources/places.js';
import type { BusinessCandidate } from '../types.js';
import { studioDocs } from '../store.js';
import { getBrief, type BriefIndex } from '../studio/jobs.js';

const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/['’]s\b/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
const STOP = new Set(['the', 'and', 'shop', 'store', 'inc', 'llc', 'company', 'services', 'service', 'hello', 'hi', 'roger']);

/** every saved business with a Google listing, as a resolver candidate (from its latest brief) */
export async function savedCandidates(): Promise<(BusinessCandidate & { businessKey: string })[]> {
  const out: (BusinessCandidate & { businessKey: string })[] = [];
  for (const i of await studioDocs.list<BriefIndex>('studio-index')) {
    if (!i.businessKey.startsWith('place-')) continue;
    const { brief } = await getBrief(i.businessKey);
    const name = brief?.identity.name.value;
    if (!brief || !name || brief.identity.listing?.businessStatus && brief.identity.listing.businessStatus !== 'OPERATIONAL') continue;
    out.push({ businessKey: i.businessKey, placeId: i.businessKey.slice('place-'.length), name, address: brief.contact.address.value?.formatted, primaryTypeLabel: brief.identity.category.value ?? undefined, mapsUrl: brief.identity.listing?.mapsUrl, website: brief.identity.website.value ?? undefined });
  }
  return out;
}

/** one edit (a letter added, dropped, changed, or two neighbours swapped): how owners mistype names ("vouge" for "vogue") */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const diff = [...a].map((ch, i) => (ch === b[i] ? -1 : i)).filter((i) => i >= 0);
    return diff.length === 1 || (diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]]);
  }
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0; i < l.length; i++) if (s === l.slice(0, i) + l.slice(i + 1)) return true;
  return false;
}
/** how well a typed word matches a name word: the same word 1, a plural or one typo away (words of 4+ letters) 0.8 */
function wordMatch(q: string, w: string): number {
  if (q === w) return 1;
  const plural = (a: string, b: string) => a === `${b}s` || a === `${b}es` || b === `${a}s` || b === `${a}es`;
  if (plural(q, w)) return 0.8;
  if (q.length >= 4 && w.length >= 4 && (withinOneEdit(q, w) || withinOneEdit(q.replace(/s$/, ''), w.replace(/s$/, '')))) return 0.8;
  return 0;
}

/** words that say what a business does, not which one it is: sharing only these is no match ("Copperleaf Plumbing" is
 *  not "BlueLine Plumbing") */
const TRADE = new Set(['plumbing', 'plumber', 'plumbers', 'roofing', 'roofer', 'roofers', 'salon', 'saloon', 'spa', 'barber', 'barbers', 'barbershop', 'bakery', 'bakeries', 'bakeshop', 'cafe', 'coffee',
  'restaurant', 'grill', 'kitchen', 'pizza', 'bar', 'repair', 'repairs', 'construction', 'electric', 'electrical', 'electrician', 'heating', 'air', 'hvac', 'cooling', 'cleaning', 'auto', 'dental',
  'dentist', 'clinic', 'fitness', 'gym', 'club', 'studio', 'hair', 'nails', 'beauty', 'market', 'center', 'centre', 'group', 'solutions', 'restoration', 'landscaping', 'lawn', 'pest', 'law',
  'insurance', 'realty', 'chiropractic', 'drain', 'natural', 'all', 'and', 'co']);
/** 0..1: how much of a business's name the owner's text covers, word by word (exact, plural, or one typo away); 0 when
 *  only trade words match */
export function nameMatch(name: string, text: string): number {
  const n = words(name), q = words(text);
  if (!n.length || !q.length) return 0;
  const scores = n.map((w) => Math.max(0, ...q.map((x) => wordMatch(x, w))));
  if (!n.some((w, i) => scores[i] > 0 && !TRADE.has(w))) return 0;
  return scores.reduce((a, b) => a + b, 0) / n.length;
}

/** searchCandidates over saved research: candidates whose name words match the query's (exactly, as a plural, or one typo
 *  away), best match first */
export async function savedBusinessSearch(query: string, opts: { limit?: number } = {}): Promise<SearchResult> {
  const q = words(query);
  const scored = (await savedCandidates()).map((c) => ({ c, score: words(c.name).reduce((n, w) => n + Math.max(0, ...q.map((x) => wordMatch(x, w))), 0) }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 5);
  return { intent: { kind: 'text', query }, candidates: scored.map((x) => x.c), rejected: [] };
}
