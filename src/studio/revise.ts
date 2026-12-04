/**
 * A new brief revision from a saved snapshot, with pictures the crawl found on a page but never downloaded (over its
 * download budget) and that were fetched later. Nothing is crawled and no model is asked: the pictures' probes (size,
 * format, fingerprint) are added to a copy of the snapshot, and the brief is rebuilt by the normal builder from it. The
 * earlier revision and its snapshot stay exactly as they are.
 *
 * Each added picture keeps its page, address, size and identity, and a note of what is known and what is not (where the
 * page shows it; that its content does not by itself prove the place; people; usage rights). The questions stay open
 * for staff: none is marked confirmed.
 */
import { getBrief, saveBrief } from './jobs.js';
import { buildFromSnapshot } from './brief.js';
import { getSnapshot, saveSnapshot, snapshotIdOf, type SourceSnapshot } from './snapshot.js';
import { studioDocs } from '../store.js';

export interface AddedPicture {
  url: string;
  /** the page of the saved crawl that shows it */
  page: string;
  width: number; height: number; format?: string; bytes?: number;
  /** identity: the hash of the bytes as fetched, and the 64-bit difference hash (hex) the crawler uses for near-duplicates */
  sha256?: string; dhash?: string;
  /** when the fetched bytes were not kept: the hash of the copy that was (named for what it is) */
  qaCopySha256?: string;
  artwork?: boolean;
  /** what is known about it, in plain words */
  note: string;
  /** what staff must still decide (people in it, usage rights…): open questions, never marked confirmed here */
  review: string[];
}
export interface PictureNote { id: string; url: string; page: string; width: number; height: number; outcome: string; note: string; review: string[]; confirmed: false; identity: { sha256?: string; dhash?: string; bytes?: number; qaCopySha256?: string }; /** the revision these notes were carried over from */ carriedFrom?: number }
export interface PictureNotes { businessKey: string; revision: number; fromRevision: number; at: string; pictures: PictureNote[]; /** the picture staff chose to lead the hero, and why (its own notes and questions stay as they are) */ heroChoice?: { id: string; by: 'staff'; at: string; why: string } }

/** a copy of the snapshot with the pictures' probes added (a picture already downloaded is left as it was) */
export function withAddedPictures(s: SourceSnapshot, pictures: AddedPicture[]): SourceSnapshot {
  const assets = s.assets.filter((a) => !pictures.some((p) => p.url === a.url && !a.ok));
  for (const p of pictures) {
    if (assets.some((a) => a.url === p.url && a.ok)) continue;
    assets.push({ url: p.url, ok: true, status: 200, width: p.width, height: p.height, format: p.format, bytes: p.bytes, sha256: p.sha256, artwork: p.artwork ?? false, dhash: p.dhash });
  }
  const next = { ...s, assets };
  return { ...next, id: snapshotIdOf(next) };
}

export const pictureNotesKey = (businessKey: string, revision: number) => `${businessKey}--r${revision}`;
export const getPictureNotes = (businessKey: string, revision?: number) => (revision ? studioDocs.get<PictureNotes>('studio-picture-notes', pictureNotesKey(businessKey, revision)) : Promise.resolve(undefined));

/**
 * Save a new revision of a business's brief with the pictures added. Each picture must be one the saved crawl found on
 * the page named (so nothing new is invented); the summary is the earlier revision's, carried over (no model is asked).
 */
export async function reviseBriefWithPictures(businessKey: string, fromRevision: number, pictures: AddedPicture[], jobId: string): Promise<{ revision: number; created: boolean; snapshotId: string; notes: PictureNotes }> {
  const { brief, inventory } = await getBrief(businessKey, fromRevision);
  if (!brief || !inventory) throw new Error(`No saved brief r${fromRevision} for ${businessKey}.`);
  const snap = await getSnapshot(brief.snapshotId);
  if (!snap) throw new Error(`The snapshot of r${fromRevision} (${brief.snapshotId}) is not saved.`);
  for (const p of pictures) {
    const found = inventory.assets.find((a) => a.url === p.url);
    if (!found) throw new Error(`${p.url} is not a picture the saved crawl found.`);
    if (!(found.pages ?? []).includes(p.page)) throw new Error(`${p.url} was not found on ${p.page} in the saved crawl.`);
  }
  const next = withAddedPictures(snap, pictures);
  await saveSnapshot(next);
  const built = await buildFromSnapshot(next);
  built.brief.summary = brief.summary; // carried over: no model is asked
  const saved = await saveBrief(built.brief, built.inventory, jobId);
  const notes: PictureNotes = {
    businessKey, revision: saved.revision, fromRevision, at: new Date().toISOString(),
    pictures: pictures.map((p) => {
      const a = built.inventory.assets.find((x) => x.url === p.url);
      return { id: a?.id ?? '', url: p.url, page: p.page, width: p.width, height: p.height, outcome: a?.outcome ?? 'unknown', note: p.note, review: p.review, confirmed: false, identity: { sha256: p.sha256, dhash: p.dhash, bytes: p.bytes, ...(p.qaCopySha256 ? { qaCopySha256: p.qaCopySha256 } : {}) } };
    }),
  };
  await studioDocs.put('studio-picture-notes', pictureNotesKey(businessKey, saved.revision), notes);
  return { revision: saved.revision, created: saved.created, snapshotId: next.id, notes };
}

/** whether one picture's staff notes were carried over to a new revision, and why not when they were not */
export interface NoteCarry { id: string; carried: boolean; why: string }

/**
 * A new revision with an earlier revision's content, made the latest on purpose: rebuilt from that revision's own saved
 * snapshot (the same content, checked by its hash; nothing is crawled and no model is asked) and saved as the next
 * revision, recorded as a copy of it with the reason. Staff notes saved with another revision are carried over by
 * carryPictureNotes (same id, same page, the same picture by fingerprint). The earlier revisions are not touched.
 */
/** fingerprints within this many bits are the same picture (the brief builder's own near-duplicate rule) */
export const SAME_PICTURE_BITS = 5;
const bitsApart = (a: string, b: string) => { let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`), n = 0; while (x) { n += Number(x & 1n); x >>= 1n; } return n; };

/**
 * Carry another revision's staff picture notes onto a revision: only for pictures with the same id, shown on the same
 * page, whose fingerprints are the same picture (within SAME_PICTURE_BITS, the brief builder's near-duplicate rule).
 * Each carried note takes its identity from this revision's own download; none is marked confirmed. Writes this
 * revision's notes only.
 */
export async function carryPictureNotes(businessKey: string, revision: number, notesFrom?: number): Promise<{ carried: NoteCarry[]; notes: PictureNotes }> {
  const { brief, inventory } = await getBrief(businessKey, revision);
  if (!brief || !inventory) throw new Error(`No saved brief r${revision} for ${businessKey}.`);
  const snap = await getSnapshot(brief.snapshotId);
  if (!snap) throw new Error(`The snapshot of r${revision} is not saved.`);
  const prev = notesFrom ? await getPictureNotes(businessKey, notesFrom) : undefined;
  const carried: NoteCarry[] = [], pictures: PictureNote[] = [];
  for (const n of prev?.pictures ?? []) {
    const a = inventory.assets.find((x) => x.id === n.id);
    const probe = a ? snap.assets.find((p) => p.url === a.url && p.ok) : undefined;
    if (!a) { carried.push({ id: n.id, carried: false, why: 'not a picture of this revision' }); continue; }
    if (!(a.pages ?? []).includes(n.page)) { carried.push({ id: n.id, carried: false, why: `not shown on ${n.page} in this revision` }); continue; }
    if (!probe?.dhash || !n.identity.dhash) { carried.push({ id: n.id, carried: false, why: `no fingerprint to compare (${!probe?.dhash ? 'not downloaded in this revision' : 'none in the notes'})` }); continue; }
    const apart = bitsApart(n.identity.dhash, probe.dhash);
    // the same file, when the notes' fingerprint was taken from a converted copy (its pixels shift a little): the same
    // address, size and byte count, and no other picture of this revision with that size and byte count
    const sameFile = !!n.identity.qaCopySha256 && n.url === a.url && !!probe.bytes && n.identity.bytes === probe.bytes && n.width === probe.width && n.height === probe.height
      && snap.assets.filter((x) => x.ok && x.bytes === probe.bytes && x.width === probe.width && x.height === probe.height).length === 1;
    if (apart > SAME_PICTURE_BITS && !sameFile) { carried.push({ id: n.id, carried: false, why: `fingerprints ${apart} bits apart (more than ${SAME_PICTURE_BITS}): not shown to be the same picture` }); continue; }
    pictures.push({ ...n, url: a.url, width: a.width ?? n.width, height: a.height ?? n.height, outcome: a.outcome, confirmed: false, carriedFrom: notesFrom, identity: { sha256: probe.sha256, dhash: probe.dhash, bytes: probe.bytes } });
    carried.push({ id: n.id, carried: true, why: apart <= SAME_PICTURE_BITS ? `same id and page; fingerprints ${apart} bit(s) apart` : `same id and page; the same file (same address, ${probe.width}x${probe.height}, ${probe.bytes} bytes, unique in this revision); the notes' fingerprint came from a converted QA copy and is ${apart} bits off` });
  }
  // staff's hero choice already saved on this revision stays
  const kept = (await getPictureNotes(businessKey, revision))?.heroChoice;
  const notes: PictureNotes = { businessKey, revision, fromRevision: notesFrom ?? revision, at: new Date().toISOString(), pictures, ...(kept ? { heroChoice: kept } : {}) };
  await studioDocs.put('studio-picture-notes', pictureNotesKey(businessKey, revision), notes);
  return { carried, notes };
}

export async function reviseFromRevision(businessKey: string, fromRevision: number, o: { notesFrom?: number; reason: string; jobId: string }): Promise<{ revision: number; snapshotId: string; carried: NoteCarry[]; notes: PictureNotes }> {
  const { brief, inventory, index } = await getBrief(businessKey, fromRevision);
  if (!brief || !inventory || !index) throw new Error(`No saved brief r${fromRevision} for ${businessKey}.`);
  const snap = await getSnapshot(brief.snapshotId);
  if (!snap) throw new Error(`The snapshot of r${fromRevision} (${brief.snapshotId}) is not saved.`);
  const built = await buildFromSnapshot(snap);
  if (built.brief.briefHash !== brief.briefHash) throw new Error(`Rebuilt from its snapshot, r${fromRevision} gave different content (${built.brief.briefHash.slice(0, 12)} vs ${brief.briefHash.slice(0, 12)}): not copied.`);
  const revision = Math.max(index.latest, ...index.revisions.map((r) => r.revision)) + 1;
  const at = new Date().toISOString();
  built.brief.revision = revision;
  built.brief.summary = brief.summary; // carried over: no model is asked
  await studioDocs.put('studio-briefs', `${businessKey}--r${revision}`, built.brief);
  await studioDocs.put('studio-inventories', `${businessKey}--r${revision}`, built.inventory);
  index.revisions.push({ revision, briefHash: built.brief.briefHash, snapshotId: snap.id, jobId: o.jobId, at, copyOf: fromRevision, reason: o.reason });
  index.latest = revision;
  await studioDocs.put('studio-index', businessKey, index);
  const { carried, notes } = await carryPictureNotes(businessKey, revision, o.notesFrom);
  return { revision, snapshotId: snap.id, carried, notes };
}

/**
 * Record the picture staff chose to lead the hero for a revision. It must be a usable picture of that revision shown on
 * the page named (the listing's branch page); its notes and open questions are kept exactly as they are (nothing is
 * marked confirmed). Writes that revision's picture notes only.
 */
export async function setHeroChoice(businessKey: string, revision: number, id: string, page: string, why: string): Promise<PictureNotes> {
  const { inventory } = await getBrief(businessKey, revision);
  if (!inventory) throw new Error(`No saved brief r${revision} for ${businessKey}.`);
  const a = inventory.assets.find((x) => x.id === id);
  if (!a || a.outcome !== 'usable') throw new Error(`${id} is not a usable picture of r${revision}.`);
  if (!(a.pages ?? []).includes(page)) throw new Error(`${id} is not shown on ${page} in r${revision}.`);
  const notes = (await getPictureNotes(businessKey, revision)) ?? { businessKey, revision, fromRevision: revision, at: new Date().toISOString(), pictures: [] };
  const next: PictureNotes = { ...notes, heroChoice: { id, by: 'staff', at: new Date().toISOString(), why } };
  await studioDocs.put('studio-picture-notes', pictureNotesKey(businessKey, revision), next);
  return next;
}
