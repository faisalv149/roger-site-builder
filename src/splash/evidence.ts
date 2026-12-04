/**
 * Hero evidence for a listing whose website is one branch page of a larger (chain) site. The confirmed branch page leads:
 * its headings are the first headline candidates and its photos the first hero photos. Chain-wide pages still give
 * background (their lines and photos, after the branch's), but a line or photo that speaks for another place (another
 * branch's page, or words naming a city the listing is not in) is not this listing's hero evidence.
 * Reads saved research only. A listing whose website is a whole site (its home page) is left as it is.
 */
import type { FrontendInput } from '../studio/frontend/page.js';

export interface EvidencePage { url: string; finalUrl?: string; depth?: number; title?: string | null; headings?: { level: number; text: string }[]; locations?: { address?: { street?: string; city?: string; formatted?: string } }[] }
export interface EvidenceAsset { id: string; pages?: string[]; outcome?: string; reason?: string; alt?: string }
export interface HeroEvidence {
  /** the listing's branch page, or null when the listing's website is the whole site (nothing changes then) */
  branch: string | null;
  why: string;
  /** headline candidates: the branch page's own headings first, then chain-wide lines that speak only for this place */
  lines: { text: string; page: string }[];
  /** hero photos, the branch page's first */
  photos: { id: string; pages: string[]; from: 'branch' | 'chain' }[];
  excluded: { lines: { text: string; page: string; why: string }[]; photos: { id: string; pages: string[]; why: string; /** another place's photo (left out of this listing's pages), or a chain-wide one (kept, not for the hero) */ kind: 'elsewhere' | 'chain' }[] };
  /** what the saved research cannot give (e.g. branch photos never downloaded) */
  limitations: string[];
}

const norm = (u: string) => { try { const x = new URL(u); return `${x.host.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}`.toLowerCase(); } catch { return u.toLowerCase(); } };
const isRoot = (u: string) => { try { return new URL(u).pathname.replace(/\/+$/, '') === ''; } catch { return true; } };
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** the names a text puts after "in", "at", "across"…, each list kept together ("in Lahore, Karachi and Islamabad") */
export function namesAfterPlaceWords(text: string): string[][] {
  const NAME = "[A-Z][\\p{L}'’-]*(?:[ \\t]+[A-Z][\\p{L}'’-]*)*";
  const re = new RegExp(`\\b(?:in|at|across|throughout|serving|around)[ \\t]+(${NAME}(?:[ \\t]*(?:,|&|\\band\\b)[ \\t]*${NAME})*)`, 'gu');
  return [...text.matchAll(re)].map((m) => m[1].split(/[ \t]*(?:,|&|\band\b)[ \t]*/).map((p) => p.trim()).filter(Boolean));
}
const inAddress = (place: string, address: string) => place.split(/\s+/).every((w) => address.toLowerCase().includes(w.toLowerCase()));
/**
 * The places a text names. With known places (the cities and areas of the saved pages' addresses), a name is a place
 * when it is one of them or sits in a list beside one ("in Springfield, Shelbyville and Ogdenville"); "in Three Simple
 * Steps" is not. Without them, every name after a place word counts.
 */
export function placesNamed(text: string, address = '', known?: Set<string>): string[] {
  const isPlace = (p: string) => !known || known.has(p.toLowerCase()) || inAddress(p, address);
  return namesAfterPlaceWords(text).flatMap((group) => (group.length > 1 && group.some(isPlace) ? group : group.filter(isPlace)));
}
/** places a text names that the listing's address does not contain */
export const foreignPlaces = (text: string, address: string, known?: Set<string>) => placesNamed(text, address, known).filter((p) => !inAddress(p, address));
/** the cities and areas the saved pages' structured addresses name (the listing's own and other branches') */
export function knownPlaces(pages: EvidencePage[], address: string): Set<string> {
  const out = new Set<string>();
  const add = (s?: string) => { for (const part of (s ?? '').split(',')) { const t = part.replace(/\b[A-Z]{2}-[A-Z]{2}\b|\d+/g, '').trim(); if (/^[A-Z][\p{L}'’ .-]{2,}$/u.test(t)) out.add(t.toLowerCase()); } };
  add(address);
  for (const p of pages) for (const l of p.locations ?? []) { add(l.address?.city); add(l.address?.street); add(l.address?.formatted); }
  return out;
}

export function heroEvidence(o: { website?: string; address?: string; pages: EvidencePage[]; assets: EvidenceAsset[]; input: Pick<FrontendInput, 'ownLines' | 'photos'> }): HeroEvidence {
  const address = o.address ?? '';
  const none = (why: string): HeroEvidence => ({ branch: null, why, lines: [], photos: o.input.photos.map((p) => ({ id: p.id, pages: p.pages ?? [], from: 'chain' as const })), excluded: { lines: [], photos: [] }, limitations: [] });
  if (!o.website) return none('the listing has no website');
  if (isRoot(o.website)) return none('the listing\'s website is the whole site (its home page)');
  const branch = o.pages.find((p) => norm(p.finalUrl ?? p.url) === norm(o.website!) || norm(p.url) === norm(o.website!));
  if (!branch) return none(`the listing's website page (${o.website}) was not read in the saved research`);
  const branchUrl = branch.finalUrl ?? branch.url, bKey = norm(branchUrl);
  const known = knownPlaces(o.pages, address);
  // another place's page: its own structured address is not the listing's, or its title or main heading names a place
  // the listing is not in
  const street = (s?: string) => key(s ?? '').split(' ').slice(0, 3).join(' ');
  const mine = street(address);
  const elsewhere = new Map<string, string>();
  for (const p of o.pages) {
    const u = norm(p.finalUrl ?? p.url);
    if (u === bKey) continue;
    const other = (p.locations ?? []).map((l) => l.address).find((a) => a && (a.street || a.formatted) && street(a.street ?? a.formatted) !== mine);
    // (a chain-wide page that names this listing's place among others is background, not another place's page)
    const head = [p.title ?? '', ...(p.headings ?? []).filter((h) => h.level === 1).map((h) => h.text)].join(' . ');
    const named = placesNamed(head, address, known), away = foreignPlaces(head, address, known);
    if (other) elsewhere.set(u, `another branch's page (${clean(other.formatted ?? other.street ?? '')})`);
    else if (away.length && away.length === named.length) elsewhere.set(u, `a page about ${away.join(', ')}`);
  }
  // headline candidates: the branch page's own headings (main heading first), then the chain's lines
  const lines: HeroEvidence['lines'] = [], exLines: HeroEvidence['excluded']['lines'] = [];
  const seen = new Set<string>();
  const add = (text: string, page: string) => {
    const t = clean(text), k = key(t);
    if (!k || seen.has(k) || t.split(' ').length < 2) return;
    seen.add(k);
    const away = foreignPlaces(t, address, known);
    if (away.length) exLines.push({ text: t, page, why: `names ${away.join(', ')}, which is not in this listing's address` });
    else lines.push({ text: t, page });
  };
  for (const h of [...(branch.headings ?? [])].sort((a, b) => a.level - b.level)) add(h.text, branchUrl);
  const where = (line: string) => o.pages.find((p) => (p.headings ?? []).some((h) => key(h.text) === key(line)) || key(p.title ?? '') === key(line));
  for (const l of o.input.ownLines) {
    const page = where(l);
    const u = page ? page.finalUrl ?? page.url : 'the website';
    if (page && elsewhere.has(norm(u))) { const k = key(l); if (!seen.has(k)) { seen.add(k); exLines.push({ text: clean(l), page: u, why: elsewhere.get(norm(u))! }); } continue; }
    add(l, u);
  }
  // photos: the branch page's first; one shown only on other places' pages, or whose description names another place,
  // is not hero evidence
  const photos: HeroEvidence['photos'] = [], exPhotos: HeroEvidence['excluded']['photos'] = [];
  for (const p of o.input.photos) {
    const pages = p.pages ?? o.assets.find((a) => a.id === p.id)?.pages ?? [];
    const onBranch = pages.some((u) => norm(u) === bKey);
    const away = foreignPlaces(p.alt ?? '', address, known);
    if (onBranch) photos.push({ id: p.id, pages, from: 'branch' });
    else if (pages.length && pages.every((u) => elsewhere.has(norm(u)))) exPhotos.push({ id: p.id, pages, kind: 'elsewhere', why: `shown only on ${[...new Set(pages.map((u) => elsewhere.get(norm(u))))].join('; ')}` });
    else if (away.length) exPhotos.push({ id: p.id, pages, kind: 'elsewhere', why: `its description names ${away.join(', ')}, which is not in this listing's address` });
    else photos.push({ id: p.id, pages, from: 'chain' });
  }
  photos.sort((a, b) => (a.from === b.from ? 0 : a.from === 'branch' ? -1 : 1));
  // with the branch's own photos to lead it, the hero does not use chain-wide ones (the chain's marketing cards and other
  // spaces' pictures stay available to the rest of the page)
  if (photos.some((p) => p.from === 'branch')) {
    for (const p of photos.filter((x) => x.from === 'chain')) exPhotos.push({ id: p.id, pages: p.pages, kind: 'chain', why: 'chain-wide (the branch page has its own photos to lead the hero)' });
    photos.splice(0, photos.length, ...photos.filter((x) => x.from === 'branch'));
  }
  // the branch page's pictures the saved research never downloaded cannot be used: say so
  const used = new Set(o.input.photos.map((p) => p.id));
  const missed = o.assets.filter((a) => (a.pages ?? []).some((u) => norm(u) === bKey) && !used.has(a.id) && !['usable', 'graphic', 'icon'].includes(a.outcome ?? ''));
  const limitations: string[] = [];
  if (missed.length) limitations.push(`${missed.length} picture(s) on the branch page were never downloaded in the saved research (${[...new Set(missed.map((a) => a.reason ?? a.outcome ?? 'not downloaded'))].join('; ')}): ${missed.map((a) => a.id).join(', ')}. They cannot be hero photos until the site is read again.`);
  if (!photos.some((p) => p.from === 'branch')) limitations.push('No usable photo comes from the branch page itself; any hero photo is a chain-wide one.');
  return { branch: branchUrl, why: 'the listing\'s website is one page of a larger site: that page leads the hero', lines, photos, excluded: { lines: exLines, photos: exPhotos }, limitations };
}

/** the generator's input with the hero evidence applied: branch lines first, other places' lines out, other places'
 *  photos out of this listing's pages altogether (never its gallery), chain-wide photos kept but not for the hero, the
 *  branch's photos first */
export function applyHeroEvidence(input: FrontendInput, ev: HeroEvidence): FrontendInput {
  if (!ev.branch) return input;
  const out = new Set(ev.excluded.lines.map((l) => key(l.text)));
  const ownLines = [...ev.lines.map((l) => l.text), ...input.ownLines.filter((l) => !out.has(key(l)) && !ev.lines.some((x) => key(x.text) === key(l)))].slice(0, 20);
  const elsewhere = new Set(ev.excluded.photos.filter((p) => p.kind === 'elsewhere').map((p) => p.id));
  const why = new Map(ev.excluded.photos.filter((p) => p.kind === 'chain').map((p) => [p.id, p.why]));
  const order = new Map(ev.photos.map((p, i) => [p.id, i]));
  const photos = input.photos.filter((p) => !elsewhere.has(p.id))
    .map((p) => (why.has(p.id) ? { ...p, uses: p.uses.filter((u) => u !== 'hero'), notForHero: why.get(p.id) } : p))
    .sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
  return { ...input, ownLines, photos };
}
