/**
 * The V2 brief: the saved research brief (studio-briefs), reshaped around what a design and a conversation need: each
 * important fact with its sources, the website's own words (evidence a design may paraphrase), the website URL, the
 * branch scope, the logo candidate, the desired customer action, the missing facts, and each photo's clearance from
 * SAVED labels (a vision label, or the photo's own meaningful description). Built from saved records only.
 */
import type { BusinessBrief, SiteInventory, SourceRef } from '../studio/schema.js';
import type { FrontendInput } from '../studio/frontend/page.js';
import type { PhotoDecision } from '../studio/frontend/media-gate.js';
import { gatePhotos } from '../studio/frontend/media-gate.js';
import { photoClearance } from '../splash/art-direction-page.js';
import { photoSubject } from '../splash/art-director.js';
import { isListing } from '../studio/concepts/listing-photos.js';
import { getPictureNotes } from '../studio/revise.js';
import { studioDocs } from '../store.js';
import type { V2Brief, V2Evidence, V2Fact, V2PhotoClearance, V2Source } from './types.js';

/** a staff look at a photo itself (V2 only): what it shows that its saved label may have missed */
export interface V2PhotoReview { businessKey: string; photoId: string; finding: 'person' | 'other' | 'ok'; note: string; reviewer: string; at: string }
export const photoReviewId = (businessKey: string, photoId: string) => `${businessKey}--${photoId}`.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 160);

type Photo = FrontendInput['photos'][number];
type Fact<T> = { value: T | null; status: V2Fact['status']; sources: SourceRef[]; note?: string };

/** a source as V2 records it (a listing is named, never by its place ID) */
export const v2Source = (s: SourceRef): V2Source => ({ type: s.sourceType, ref: s.url.startsWith('google:') ? 'Google listing (saved research)' : s.url, ...(s.locator ? { locator: s.locator } : {}) });
const usable = (f: Pick<V2Fact, 'value' | 'status' | 'sources'>) => f.status === 'verified' && f.value !== null && (!Array.isArray(f.value) || f.value.length > 0) && f.sources.length > 0;
function fromFact<T, V extends string | string[]>(field: string, f: Fact<T> | undefined, map: (v: T) => V | null): V2Fact<V> {
  const value = f && f.value !== null ? map(f.value) : null;
  const out = { field, value, status: f ? (value === null && f.status === 'verified' ? 'unknown' : f.status) : 'unknown', sources: (f?.sources ?? []).map(v2Source), usable: false, ...(f?.note ? { note: f.note } : {}) } as V2Fact<V>;
  out.usable = usable(out);
  return out;
}
/** a fact the customer gave by text: verified by the owner's own words, sourced to the message */
export function ownerFact(field: string, value: string | string[], messageAt: string): V2Fact {
  return { field, value, status: 'verified', sources: [{ type: 'owner', ref: 'customer text (simulated iMessage)', locator: messageAt }], usable: true };
}

/** the text questions V2 can ask and read (one per conversation) */
export const ASK: Record<string, string> = {
  services: "One thing I couldn't find: what services do you offer? Just list them, separated by commas.",
  email: "One thing I couldn't find: what's the best email for customers to reach you?",
};
const IMPORTANT = ['phone', 'address', 'hours', 'services', 'email', 'serviceArea'] as const;
const ORDER = /\b(order|book|reserve|reservation|appointment|schedule|buy)\b/i;
/** words in a label that describe people at work (the trades and roles the shared person rule does not list) */
export const PEOPLE_AT_WORK = /\b(roofers?|workers?|crew|installers?|technicians?|employees?|stylists?|barbers? (?:cutting|trimming|shaving)|(?:plumbers?|contractors?|electricians?|painters?|mechanics?) (?:installing|fitting|working|repairing|painting)|hands? (?:holding|installing|working))\b/i;

/** saved photo labels for a business: every photo with a known subject in its saved jobs (latest wins), read only */
export async function savedPhotoLabels(businessKey: string): Promise<{ photos: Photo[]; input: FrontendInput | null; from: string[]; reviews: { id: string; reason: string }[] }> {
  type Saved = { id: string; createdAt: string; businessKey?: string; plan?: { businessKey?: string }; input?: FrontendInput; withheld?: PhotoDecision[] };
  const jobs = [
    ...(await studioDocs.list<Saved>('splash-jobs')).map((j) => ({ j, kind: 'splash job' })),
    ...(await studioDocs.list<Saved>('studio-frontend-jobs')).map((j) => ({ j, kind: 'site job' })),
    // V2's own look at the listing's photos (src/v2/photo-labels.ts), for a business no earlier job labelled
    ...(await studioDocs.list<Saved>('v2-photo-labels')).map((j) => ({ j, kind: 'V2 photo look' })),
  ].filter(({ j }) => (j.plan?.businessKey ?? j.businessKey) === businessKey && j.input?.photos?.some((p) => photoSubject(p)))
    .sort((a, b) => a.j.createdAt.localeCompare(b.j.createdAt));
  const byId = new Map<string, Photo>(), from = new Set<string>(), reviews = new Map<string, string>();
  let input: FrontendInput | null = null;
  for (const { j, kind } of jobs) {
    for (const p of j.input!.photos.filter((x) => photoSubject(x))) byId.set(p.id, p);
    for (const d of j.withheld ?? []) if (d.action === 'review') reviews.set(d.id, d.reason);
    from.add(`${kind} labels saved ${j.createdAt.slice(0, 10)}`);
    input = j.input!;
  }
  return { photos: [...byId.values()], input, from: [...from], reviews: [...reviews].map(([id, reason]) => ({ id, reason })) };
}

/** the menu as the research read it: a menu page of the website, or a menu document it links (never a guess) */
function menuOf(brief: BusinessBrief, inventory?: SiteInventory): V2Fact<string> {
  const secure = (u: string) => u.startsWith('https://');
  const page = inventory?.pages.find((p) => p.type === 'menu' && (p.status === 'read' || p.status === 'rendered') && secure(p.finalUrl ?? p.url));
  const doc = !page ? brief.offerings.documents.find((d) => /menu/i.test(d.kind) && secure(d.url)) : undefined;
  const url = page ? (page.finalUrl ?? page.url) : doc?.url;
  return url ? { field: 'menuUrl', value: url, status: 'verified', sources: [{ type: 'website', ref: url, locator: page ? 'a menu page the research read' : 'a menu document the website links' }], usable: true, label: 'menu' }
    : { field: 'menuUrl', value: null, status: 'unknown', sources: [], usable: false, note: 'the research found no menu page or menu document' };
}

/** the website's own words a design may paraphrase: story, claims, services, offerings, and the lines on its pages */
function evidenceOf(brief: BusinessBrief, input: FrontendInput | null): V2Evidence[] {
  const out: V2Evidence[] = [];
  const add = (text: string | undefined | null, source: V2Source) => { const t = (text ?? '').replace(/\s+/g, ' ').trim(); if (t.length >= 3 && !out.some((e) => e.text === t)) out.push({ id: `e${out.length + 1}`, text: t.slice(0, 400), source }); };
  const web = (refs: SourceRef[] | undefined): V2Source => (refs?.[0] ? v2Source(refs[0]) : { type: 'website', ref: brief.identity.website.value ?? 'website' });
  if (brief.story.status === 'verified' && brief.story.value) add(`${brief.story.value.heading ? `${brief.story.value.heading}: ` : ''}${brief.story.value.text}`, web(brief.story.sources));
  for (const c of brief.claims) if (c.status === 'verified' && c.value) add(c.value, web(c.sources));
  for (const s of brief.services.items) add(`${s.name}${s.description?.status === 'verified' && s.description.value ? `: ${s.description.value}` : ''}`, { type: 'website', ref: s.evidence[0]?.url ?? 'website', ...(s.evidence[0]?.locator ? { locator: s.evidence[0].locator } : {}) });
  for (const o of brief.offerings.items.slice(0, 12)) add(`${o.section ? `${o.section}: ` : ''}${o.name}${o.description ? ` (${o.description})` : ''}${o.price?.status === 'verified' ? ` ${o.price.text}` : ''}`, web(o.sources));
  for (const line of (input?.ownLines ?? []).slice(0, 12)) add(line, { type: 'website', ref: brief.identity.website.value ?? 'website', locator: 'own words on its pages' });
  return out.slice(0, 30);
}

export async function buildV2Brief(brief: BusinessBrief, opts: { ownerFacts?: Record<string, V2Fact>; at?: string; confirmedAt?: string; labels?: Awaited<ReturnType<typeof savedPhotoLabels>>; inventory?: SiteInventory; photoReviews?: V2PhotoReview[] } = {}): Promise<V2Brief> {
  const at = opts.at ?? new Date().toISOString();
  const addr = brief.contact.address;
  const hours = brief.hours.listing.status === 'verified' && brief.hours.listing.value?.length ? brief.hours.listing : brief.hours.website;
  const services: Fact<string[]> = brief.services.status === 'known' && brief.services.items.length
    ? { value: brief.services.items.map((s) => s.name), status: brief.services.items.every((s) => s.status === 'verified') ? 'verified' : 'needs_review', sources: brief.services.items.flatMap((s) => s.evidence.map((e) => ({ url: e.url, sourceType: 'website' as const, locator: e.locator }))).slice(0, 6) }
    : { value: null, status: 'unknown', sources: [] };
  // an order or booking link the website itself shows (its hero or header), with the website's own label
  const cta = [brief.callsToAction.primary, brief.callsToAction.secondary].find((c) => c && /^https:\/\//i.test(c.href) && ORDER.test(c.label));
  const booking = !cta && brief.callsToAction.booking && /^https:\/\//i.test(brief.callsToAction.booking) ? brief.callsToAction.booking : null;
  const orderUrl: V2Fact<string> = cta ? { field: 'orderUrl', value: cta.href, status: 'verified', sources: [{ type: 'website', ref: brief.identity.website.value ?? 'website', locator: cta.locator }], usable: true, label: cta.label }
    : booking ? { field: 'orderUrl', value: booking, status: 'verified', sources: [{ type: 'website', ref: brief.identity.website.value ?? 'website', locator: 'booking link' }], usable: true, label: 'book' }
      : { field: 'orderUrl', value: null, status: 'unknown', sources: [], usable: false };
  const facts: Record<string, V2Fact> = {
    phone: fromFact('phone', brief.contact.phone, (v) => v),
    email: fromFact('email', brief.contact.email, (v) => v),
    address: fromFact('address', addr, (v) => v.formatted),
    city: fromFact('city', addr, (v) => v.city),
    hours: fromFact('hours', hours, (v) => v),
    services: fromFact('services', services, (v) => v),
    serviceArea: fromFact('serviceArea', brief.serviceArea, (v) => (v.places.length ? v.places : null)),
    orderUrl,
    menuUrl: menuOf(brief, opts.inventory),
  };
  for (const [k, f] of Object.entries(opts.ownerFacts ?? {})) facts[k] = f;
  // a logo link the owner sent is their logo (confirmed); it is never a fact the page shows as text
  const ownerLogo = facts.logo?.usable && typeof facts.logo.value === 'string' ? facts.logo : undefined;
  delete (facts as Record<string, V2Fact>).logo;
  const missing = IMPORTANT.filter((k) => !facts[k].usable).map((k) => ({ field: k, why: facts[k].status === 'unknown' ? 'not found in the saved research' : `${facts[k].status.replace('_', ' ')} in the saved research`, ask: ASK[k] ?? null }));

  const locs = brief.locations;
  const primary = locs.items.find((l) => l.id === locs.primaryId);
  const branchScope: V2Brief['branchScope'] = locs.status === 'single' ? { status: 'single', locationId: primary?.id ?? null, address: primary?.address.formatted ?? null, otherLocations: 0, reason: 'one location in the saved research' }
    : locs.status === 'multiple' && primary ? { status: 'multiple', locationId: primary.id, address: primary.address.formatted, otherLocations: locs.items.length - 1, reason: `the page is for the listing's location; the research found ${locs.items.length - 1} other location(s)` }
      : locs.status === 'multiple' ? { status: 'unresolved', locationId: null, address: null, otherLocations: locs.items.length, reason: 'the sources list several addresses and which one this page is for is not settled' }
        : { status: 'unknown', locationId: null, address: null, otherLocations: 0, reason: 'no location in the saved research' };

  // the logo itself only when its identity is established (verified in the research, or confirmed by the owner); otherwise a wordmark
  const logo = brief.brand.logo;
  const logoCandidate: V2Brief['logoCandidate'] = ownerLogo
    ? { url: String(ownerLogo.value), status: 'confirmed', sources: ownerLogo.sources, usable: /^https:\/\//i.test(String(ownerLogo.value)), note: 'sent by the owner' }
    : logo.value?.url
    ? { url: logo.value.url, status: logo.status === 'verified' ? 'confirmed' : 'candidate', sources: logo.sources.map(v2Source), usable: logo.status === 'verified' && /^https:\/\//i.test(logo.value.url), note: logo.status === 'verified' ? 'verified in the research' : 'found on the website but not confirmed as the logo: the page uses a text wordmark until the owner confirms it' }
    : { url: null, status: 'none', sources: [], usable: false, note: 'no logo found in the saved research: a text wordmark' };

  const labels = opts.labels ?? await savedPhotoLabels(brief.businessKey);
  const staffReviews = opts.photoReviews ?? (await studioDocs.list<V2PhotoReview>('v2-photo-reviews')).filter((r) => r.businessKey === brief.businessKey);
  const notes = await getPictureNotes(brief.businessKey, brief.revision).catch(() => undefined);
  const reviews = [...labels.reviews, ...(notes?.pictures ?? []).map((p) => ({ id: p.id, reason: [p.note, ...p.review].join(' ') }))];
  const gate = labels.input ? gatePhotos({ ...labels.input, photos: labels.photos }, at).decisions : [];
  const photos: V2PhotoClearance[] = labels.photos.map((p) => {
    const g = gate.find((d) => d.id === p.id);
    const c = photoClearance(p, { reviews });
    const staff = staffReviews.find((x) => x.photoId === p.id);
    // a label that describes people at work ("Roofers installing shingles") is not proof the photo may be shown: the shared
    // person rule knows words like "person" or "staff", not trades, so V2 asks staff to look first (an "ok" review clears it)
    const people = (photoSubject(p) ?? '').match(PEOPLE_AT_WORK)?.[0];
    const cleared = c.cleared && g?.action !== 'withhold' && (!staff || staff.finding === 'ok') && (!people || staff?.finding === 'ok');
    if (people && !staff) c.reasons.push(`its saved label describes people ("${people}"): staff must look at the image before it is shown`);
    const source = isListing(p) ? 'google' : 'website';
    const displayable = source === 'google' ? !!p.fp : /^https:\/\//i.test(p.url);
    return {
      id: p.id, source, label: photoSubject(p), labelFrom: labels.from.at(-1) ?? null, gate: g?.action ?? 'ok', cleared, reasons: [...(g ? [g.reason] : []), ...c.reasons, ...(staff && staff.finding !== 'ok' ? [`staff photo review (${staff.reviewer}, ${staff.at.slice(0, 10)}): ${staff.note}`] : [])],
      inspection: !staff ? 'saved label only' as const : staff.finding === 'ok' ? 'staff inspected: no problem' as const : 'staff inspected: withheld' as const,
      shown: cleared && displayable, ...(cleared && displayable ? {} : { notShownWhy: !cleared ? 'not cleared for a customer preview' : source === 'google' ? 'no fingerprint to match the live Google photo' : 'no secure address' }),
      url: p.url, width: p.width, height: p.height, ...(p.fp ? { fp: p.fp } : {}),
    };
  });
  const labelled = new Set(photos.map((p) => p.id));
  for (const [source, ids] of [['google', brief.assets.google.ids], ['website', brief.assets.website.ids]] as const) for (const id of ids) if (!labelled.has(id)) photos.push({ id, source, label: null, labelFrom: null, gate: 'review', cleared: false, reasons: ['no saved label: what it shows is unknown (V2 makes no vision call)'], shown: false, notShownWhy: 'not cleared for a customer preview', inspection: 'saved label only' });

  // the page leads with ordering only when the website itself does: an order link the owner sends is an extra action (the
  // design adds it), never a change of main action under a saved design
  const desiredAction = facts.orderUrl.usable && facts.orderUrl.sources.some((x) => x.type === 'website') ? { id: 'order', why: `the website leads with "${facts.orderUrl.label}"` }
    : facts.phone.usable ? { id: 'call', why: 'a verified phone number and no online ordering or booking link' }
      : facts.address.usable ? { id: 'directions', why: 'a verified address and no phone or order link' } : { id: 'website', why: 'only the website is known' };
  return {
    schema: 'roger.v2-brief', version: 2, businessKey: brief.businessKey, revision: brief.revision, builtAt: at,
    placeId: brief.identity.listing?.placeId ?? '',
    identity: { name: fromFact('name', brief.identity.name, (v) => v), category: fromFact('category', brief.identity.category, (v) => v), status: brief.identity.status, mapsUrl: brief.identity.listing?.mapsUrl ?? null, confirmed: opts.confirmedAt ? { by: 'customer text', at: opts.confirmedAt } : null },
    websiteUrl: fromFact('website', brief.identity.website, (v) => v),
    branchScope, logoCandidate, facts, evidence: evidenceOf(brief, labels.input), desiredAction, missing, photos,
    brandColours: brief.brand.colors.filter((c) => c.confidence !== 'low').map((c) => c.hex).filter((h, i, a) => a.indexOf(h) === i).slice(0, 4),
    from: { brief: `${brief.businessKey.replace(/^place-.*/, 'saved listing research').replace(/^site-.*/, 'saved website research')} revision ${brief.revision}`, photoLabels: labels.from },
  };
}
