/**
 * Photo labels for a business V2 has not seen photos of. V2's photo gate clears a photo only when it knows what the photo
 * shows (a saved label); labels used to come only from earlier splash or site jobs, so a business researched live had
 * none and its pages showed no photos. Here the builder's own photo step (frontendInputFromBrief: the listing's photos
 * downloaded small, in memory, and described by the same vision classifier as the live builder) runs once per research
 * revision, and its labelled input is kept where savedPhotoLabels reads it. Nothing of Google's image is kept: only the
 * label, size and fingerprint, as the builder already records them.
 */
import { studioDocs } from '../store.js';
import { frontendInputFromBrief } from '../studio/frontend/jobs.js';
import type { FrontendInput } from '../studio/frontend/page.js';

export interface V2PhotoLook { id: string; businessKey: string; revision?: number; createdAt: string; input: FrontendInput; ms: number }
/** tests swap the look (no download or vision call in a test) */
export const v2PhotoLookDeps = { look: (businessKey: string) => frontendInputFromBrief(businessKey) };

const docId = (businessKey: string) => `look-${businessKey}`.slice(0, 160);
const running = new Map<string, Promise<V2PhotoLook | undefined>>();

/** the saved look for this business, made now when there is none (one at a time per business; a failure leaves none) */
export async function ensurePhotoLook(businessKey: string, revision?: number): Promise<V2PhotoLook | undefined> {
  const saved = await studioDocs.get<V2PhotoLook>('v2-photo-labels', docId(businessKey));
  if (saved && (revision === undefined || saved.revision === undefined || saved.revision === revision)) return saved;
  const busy = running.get(businessKey);
  if (busy) return busy;
  const p = (async () => {
    const t = Date.now();
    try {
      const input = await v2PhotoLookDeps.look(businessKey);
      const look: V2PhotoLook = { id: docId(businessKey), businessKey, revision, createdAt: new Date().toISOString(), input, ms: Date.now() - t };
      await studioDocs.put('v2-photo-labels', look.id, look);
      console.log(`[v2] photos looked at for ${businessKey}: ${input.photos.filter((x) => (x as { seen?: string }).seen || x.alt).length} labelled in ${Math.round(look.ms / 1000)}s`);
      return look;
    } catch (e) {
      console.warn(`[v2] photo look for ${businessKey} failed: ${(e as Error).message}`);
      return undefined;
    } finally { running.delete(businessKey); }
  })();
  running.set(businessKey, p);
  return p;
}
