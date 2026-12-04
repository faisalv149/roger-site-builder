/**
 * The V2 Phase 1 conversation (the iMessage simulator's ?intake=v2): a greeting → the business, resolved against
 * Roger's SAVED research with the existing resolver → the customer confirms the exact business → a factual preview at
 * a private link → one missing fact asked by text → the answer updates the preview. Nothing is sent to a real phone.
 */
import { parseBusinessInput, resolveBusiness } from '../studio/resolve-business.js';
import { nameSimilarity } from '../sources/identity.js';
import { nameMatch, savedBusinessSearch } from './saved-search.js';
import { ownerFact } from './brief.js';
import { getRun, launchBuild, newRun, queueVersion, updateConversation, updateRun } from './builds.js';
import type { V2Candidate, V2Message, V2Run } from './types.js';
import { v2Live } from './config.js';
import { chargeInvite, hasResearch, inviteProblem, limitText, startResearch } from './research.js';
import { questionByField } from './questions.js';
/** "a, b and c" */
export const listWords = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
import { listingCard } from '../imessage/custom-flow.js';
import type { BusinessCandidate } from '../types.js';

const now = () => new Date().toISOString();
const out = (text: string, quickReplies?: string[]): V2Message => ({ dir: 'out', text, at: now(), ...(quickReplies ? { quickReplies } : {}) });
const GREETING = /^\s*(hi|hello|hey|hiya|good (morning|afternoon|evening))\b[\s,!.]*(roger)?[\s!.]*$/i;
const YES = /^\s*(y|yes|yep|yeah|yup|correct|right|that'?s (us|it|me|right|correct)|it is)\b/i;
const NO = /^\s*(n|no|nope|not (it|us|me|quite)|wrong|that'?s not)\b/i;
const SKIP = /^\s*(skip|skip for now|not now|later|no thanks)\b/i;
const ASK_NAME = "What's the name of your business, and the town it's in?";

/** what the customer's answer says, for the field asked (null: not understood) */
export function readAnswer(field: string, text: string): string | string[] | null {
  const t = text.trim();
  if (field === 'email') return t.match(/[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/i)?.[0] ?? null;
  if (field === 'services') {
    const items = t.replace(/^(we (do|offer)|services?:?|our services are)\s*/i, '').split(/\s*(?:,|;|\/|\n|\band\b|&)\s*/i)
      .map((s) => s.trim().replace(/[.!]+$/, '')).filter((s) => /[a-z]/i.test(s) && s.length <= 60 && !/[<>]/.test(s));
    const seen = new Set<string>();
    const unique = items.filter((s) => { const k = s.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).map((s) => s.charAt(0).toUpperCase() + s.slice(1));
    return unique.length ? unique.slice(0, 12) : null;
  }
  return null;
}
const confirmText = (c: V2Candidate) => `Is this your business?\n${c.name}${c.address ? `\n${c.address}` : ''}`;
const candidateOf = (c: { placeId: string; name: string; address?: string; rating?: number; reviewCount?: number; mapsUrl?: string }): V2Candidate => ({ placeId: c.placeId, businessKey: `place-${c.placeId}`, name: c.name,
  ...(c.address ? { address: c.address } : {}), ...(c.rating ? { rating: c.rating } : {}), ...(c.reviewCount ? { reviewCount: c.reviewCount } : {}), ...(c.mapsUrl ? { mapsUrl: c.mapsUrl } : {}) });
const YES_REPLY = "Yes, that's us", NO_REPLY = "No, that's not it", NONE_REPLY = 'None of these';
const NONE = /^\s*(none( of (these|them))?|neither)\b/i;
/** a business found for the customer, as a card: its Google photo (credited), name, address and rating; tapping it opens
 *  the listing in Google Maps, and its button sends `choice` (a plain message when there is no card for it) */
async function cardOf(c: V2Candidate, n?: number, choice?: string): Promise<V2Message> {
  const plain = { text: [`${n ? `${n}. ` : ''}${c.name}`, c.address].filter(Boolean).join('\n') };
  const r: { text: string; url?: string; title?: string; subtitle?: string; image?: string; choice?: string } = await listingCard({ placeId: c.placeId, name: c.name, address: c.address, rating: c.rating, reviewCount: c.reviewCount, mapsUrl: c.mapsUrl } as BusinessCandidate, n, choice).catch(() => plain);
  return r.url ? { dir: 'out', at: now(), text: '', url: r.url, title: r.title, subtitle: r.subtitle, ...(r.image ? { image: r.image } : {}), ...(r.choice ? { choice: r.choice } : {}) } : out(r.text);
}
/** "Is this your business?" with the business's card and its yes/no replies */
const confirmCards = async (c: V2Candidate): Promise<V2Message[]> => [out('Is this your business?'), await cardOf(c, undefined, YES_REPLY),
  out(`Tap "This is my business" to start your preview. If it isn't yours, reply "No" or send me its name exactly as it shows on Google Maps.`, [YES_REPLY, NO_REPLY])];

async function step(run: V2Run, text: string, at: string): Promise<{ replies: V2Message[]; build?: number }> {
  switch (run.stage) {
    case 'start': case 'choose': {
      if (run.stage === 'choose' && run.choices?.length) {
        const pick = /^\s*(\d)\s*$/.test(text) ? run.choices[Number(text.trim()) - 1] : run.choices.find((c) => nameSimilarity(c.name, text) >= 0.85);
        if (pick) { await updateRun(run.id, (r) => { r.candidate = pick; r.stage = 'confirm'; delete r.choices; }); return { replies: await confirmCards(pick) }; }
        if (NONE.test(text)) { await updateRun(run.id, (r) => { r.stage = 'start'; delete r.choices; }); return { replies: [out("No problem. Send me the business's name exactly as it shows on Google Maps, with the town.")] }; }
      }
      if (GREETING.test(text)) return { replies: [out(`Hi! I'm Roger. I can put together a preview of a website for your business. ${ASK_NAME}`)] };
      let res = await resolveBusiness({ text }, { search: savedBusinessSearch });
      // the business's name as given, without the town: a town word is never a name match ("Radiant Plumbing, Austin TX"
      // is not the saved "Austin Plumbing, Heating & Air" in Wisconsin)
      const given = parseBusinessInput({ text }).name ?? text;
      const close = (c: { name: string }) => nameSimilarity(c.name, given) >= 0.6 || nameMatch(c.name, given) >= 0.5;
      // a business Roger has not researched: found on Google (when live research is on), confirmed, then researched
      if (v2Live() && res.status !== 'confirmed' && !res.candidates.some(close)) {
        const live = await resolveBusiness({ text }).catch(() => undefined);
        if (live?.status === 'need-name') return { replies: [out(`That looks like an address. ${ASK_NAME}`)] };
        if (live) res = live;
      }
      if (res.status === 'confirmed') {
        const c = candidateOf(res.candidate);
        await updateRun(run.id, (r) => { r.candidate = c; r.stage = 'confirm'; delete r.choices; });
        return { replies: await confirmCards(c) };
      }
      // only businesses whose name is close to the one given are offered (never a list of other researched businesses)
      // close: the whole name is alike, or most of its words are there (allowing plurals and one-letter typos: "vouge tower")
      const near = res.candidates.filter(close);
      if (near.length) {
        const choices = near.slice(0, 3).map(candidateOf);
        // one business: straight to "is this yours?" with its card
        if (choices.length === 1) {
          await updateRun(run.id, (r) => { r.candidate = choices[0]; r.stage = 'confirm'; delete r.choices; });
          return { replies: [out('I found this business on Google.'), ...await confirmCards(choices[0])] };
        }
        // several: a card each, each with its own button
        await updateRun(run.id, (r) => { r.choices = choices; r.stage = 'choose'; });
        const labels = choices.map((_, i) => String(i + 1));
        return { replies: [out(`I found ${choices.length} businesses on Google. Which one is yours?`), ...await Promise.all(choices.map((c, i) => cardOf(c, i + 1, labels[i]))),
          out(`Tap "This is my business" under yours. If none of these is yours, tap "${NONE_REPLY}".`, [...labels, NONE_REPLY])] };
      }
      return { replies: [out(v2Live()
        ? `I couldn't find that business on Google. Could you send its name exactly as it shows on Google Maps, with the town?`
        : `I couldn't find that one among the businesses Roger has already researched (this test only covers those). ${ASK_NAME}`)] };
    }
    case 'confirm': {
      if (YES.test(text)) {
        // an invite's limits: businesses, one preview at a time, its AI spend and the day's
        const problem = await inviteProblem(run, 'research');
        if (problem) return { replies: [out(limitText(problem))] };
        await chargeInvite(run, 'research');
        if (!(await hasResearch(run.candidate!.businessKey))) {
          if (!v2Live()) return { replies: [out("I don't have research for that business yet. A person at Roger will pick it up.")] };
          await updateRun(run.id, (r) => { r.confirmedAt = at; });
          await startResearch(run);
          return { replies: [out("Great. I'm looking up your business first (its Google listing and website), then I'll design your preview. This takes a few minutes; the link will be here.")] };
        }
        const vp = await inviteProblem(run, 'version', 1);
        if (vp) return { replies: [out(limitText(vp))] };
        let n = 0;
        await updateRun(run.id, (r) => { r.confirmedAt = at; r.stage = 'building'; n = queueVersion(r, 'customer confirmed the business').n; });
        await chargeInvite(run, 'version', n);
        return { replies: [out("Great. I'm making a first preview from what I already know about the business. The link will be here in a moment.")], build: n };
      }
      if (NO.test(text)) { await updateRun(run.id, (r) => { r.stage = 'start'; delete r.candidate; }); return { replies: [out(`No problem. ${ASK_NAME}`)] }; }
      return { replies: [out(`Sorry, I just need a yes or no. ${confirmText(run.candidate!)}`, [YES_REPLY, NO_REPLY])] };
    }
    case 'asking': {
      // one question of the owner round at a time: an answer is kept as the owner's own fact, a skip is remembered, and
      // the next question follows; when the round is over the page is rebuilt once with everything the owner sent
      const field = run.asked!.field;
      const brief = [...run.versions].reverse().find((v) => v.brief)?.brief;
      const q = brief ? questionByField(brief, field) : undefined;
      const skip = SKIP.test(text);
      const value = skip ? null : (q ? q.read(text) : readAnswer(field, text));
      if (!skip && !value) return { replies: [out(`Sorry, I didn't catch that. ${run.asked!.question}`, ['Skip'])] };
      const round = run.round ?? { queue: [field], answered: [], skipped: [], startedAt: at };
      const answered = value ? [...round.answered, field] : round.answered, skipped = skip ? [...round.skipped, field] : round.skipped;
      const next = round.queue.find((f) => !answered.includes(f) && !skipped.includes(f));
      const nextQ = next && brief ? questionByField(brief, next) : undefined;
      const fact = value ? { ...ownerFact(field, value, at), ...(field === 'orderUrl' ? { label: 'order online' } : {}) } : undefined;
      if (nextQ) {
        const question = nextQ.ask(brief!);
        await updateRun(run.id, (r) => { if (fact) r.ownerFacts[field] = fact; r.round = { ...round, answered, skipped }; r.asked = { field: next!, question, at }; });
        return { replies: [out(`${value ? 'Got it.' : 'No problem.'} ${round.queue.indexOf(next!) + 1}/${round.queue.length}: ${question}`, nextQ.quickReplies ?? ['Skip'])] };
      }
      // the round is over
      if (!answered.length) {
        await updateRun(run.id, (r) => { r.round = { ...round, answered, skipped }; r.asked!.answeredAt = at; r.stage = 'review'; });
        return { replies: [out('No problem. Your preview stays as it is; reply here any time with changes.')] };
      }
      const gains = answered.map((f) => (brief ? questionByField(brief, f)?.gain : undefined) ?? f);
      const vp = await inviteProblem(run, 'version', run.versions.length + 1);
      if (vp) { await updateRun(run.id, (r) => { if (fact) r.ownerFacts[field] = fact; r.round = { ...round, answered, skipped }; r.asked!.answeredAt = at; r.stage = 'review'; }); return { replies: [out(`Thanks, noted. ${limitText(vp)}`)] }; }
      let n = 0;
      await updateRun(run.id, (r) => { if (fact) r.ownerFacts[field] = fact; r.round = { ...round, answered, skipped }; r.asked!.answeredAt = at; r.stage = 'building'; n = queueVersion(r, `customer answered: ${answered.join(', ')}`).n; });
      await chargeInvite(run, 'version', n);
      return { replies: [out(`Thanks! Updating your preview with ${listWords(gains)} now.`)], build: n };
    }
    case 'researching': return { replies: [out("Still looking up your business. I'll design your preview next and text the link here.")] };
    case 'building': return { replies: [out("Still working on your preview. I'll text the link here.")] };
    case 'held': return { replies: [out("A person at Roger is checking your preview before you see it. I'll text you here.")] };
    default: return { replies: [out('Your preview is at the same private link. Reply here with anything you would like changed, and a person at Roger will pick it up.')] };
  }
}

/** one text from the customer: saved, answered, and (when a preview is due) a build started */
export async function handleV2Text(from: string, text: string, opts: { inviteId?: string } = {}): Promise<{ replies: V2Message[]; messageCount: number; pending: boolean }> {
  const at = now();
  let build: { runId: string; n: number } | undefined, replies: V2Message[] = [];
  const convo = await updateConversation(from, async (c) => {
    c.messages.push({ dir: 'in', text: text.slice(0, 2000), at });
    let run = c.runId ? await getRun(c.runId) : undefined;
    if (!run) { run = await newRun(from, opts.inviteId); c.runId = run.id; }
    const s = await step(run, text.slice(0, 2000), at);
    replies = s.replies;
    if (s.build) build = { runId: run.id, n: s.build };
    c.messages.push(...replies);
    c.pending = !!build || run.stage === 'researching' || (await getRun(run.id))?.stage === 'researching';
  });
  if (build) void launchBuild(build.runId, build.n);
  return { replies, messageCount: convo.messages.length, pending: !!build };
}
