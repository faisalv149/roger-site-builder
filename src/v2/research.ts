/**
 * V2 for any business: a business Roger has not researched is researched live once the customer confirms it (the same
 * studio research job the beta's custom intake runs: Google listing, website, photos, brief), and the first design
 * starts when that research is saved. Invite limits (businesses, designs per business, AI spend, the day's spend) are
 * checked before research and before each design, with V2's own costs.
 */
import { v2InvitesOn } from './config.js';
import { capProblem, recordCharge, type BetaCharge } from '../beta.js';
import { onClaudeCall } from '../content/claude.js';
import { getBrief, getStudioJob, resumeIfStale, startStudioJob } from '../studio/jobs.js';
import { chargeCost } from '../imessage/custom-intake.js';
import { getRun, launchBuild, queueVersion, updateConversation, updateRun } from './builds.js';
import type { V2Message, V2Run } from './types.js';
import { studioDocs } from '../store.js';

/** tests swap these (no Google, website or Claude call in a test) */
export const v2ResearchDeps = { getBrief, startStudioJob, getStudioJob, resumeIfStale };

const now = () => new Date().toISOString();
const out = (text: string): V2Message => ({ dir: 'out', text, at: now() });

// research spend: Claude calls made in this process while a run's research job runs (the research job has no ledger)
const calls: { at: number; costUsd: number }[] = [];
onClaudeCall((c) => { if (c.costUsd) { calls.push({ at: Date.parse(c.at), costUsd: c.costUsd }); if (calls.length > 5000) calls.splice(0, 1000); } });
const spentBetween = (a: string, b: string) => calls.filter((c) => c.at >= Date.parse(a) && c.at <= Date.parse(b)).reduce((s, c) => s + c.costUsd, 0);

/** whether Roger already holds research for this business (the first design can start at once) */
export async function hasResearch(businessKey: string): Promise<boolean> {
  return !!(await v2ResearchDeps.getBrief(businessKey).catch(() => ({ brief: undefined }))).brief;
}

/** what a charge on an invite has cost: a V2 run's research and designs from the run itself (undefined while running) */
export async function v2ChargeCost(c: BetaCharge): Promise<number | undefined> {
  if (!c.runId.startsWith('v2_')) return chargeCost(c);
  const run = await getRun(c.runId);
  if (!run) return 0;
  if (c.kind === 'research') return !run.research ? 0 : run.research.finishedAt || run.research.failed ? run.research.costUsd ?? 0 : undefined;
  const v = run.versions.find((x) => x.n === c.n);
  return !v || v.build === 'done' || v.build === 'failed' ? v?.design?.costUsd ?? 0 : undefined;
}

/** why this invite may not start the work now (undefined: it may); no invite (staff) has no limits here */
export async function inviteProblem(run: V2Run, kind: BetaCharge['kind'], n?: number): Promise<string | undefined> {
  return run.inviteId && v2InvitesOn() ? capProblem(run.inviteId, kind, { runId: run.id, n }, v2ChargeCost) : undefined;
}
export async function chargeInvite(run: V2Run, kind: BetaCharge['kind'], n?: number): Promise<void> {
  if (run.inviteId && v2InvitesOn()) await recordCharge(run.inviteId, { kind, from: run.from, runId: run.id, ...(n ? { n } : {}) });
}
/** a limit, said plainly to the customer */
export const limitText = (problem: string) => /still being made/.test(problem)
  ? "I'm still working on your other preview. I'll text you here when it's ready."
  : "This test link has reached its limit, so I can't start another preview on it. A person at Roger can help.";

/** start the research of the confirmed business (the run moves to 'researching') */
export async function startResearch(run: V2Run): Promise<void> {
  const job = await v2ResearchDeps.startStudioJob({ google: run.candidate!.placeId });
  await updateRun(run.id, (r) => { r.stage = 'researching'; r.research = { jobId: job.id, startedAt: now() }; });
}

/** one advance at a time per run */
const advancing = new Map<string, Promise<void>>();
/** move researching runs on: a finished research starts the first design; a failed one is held for a person at Roger */
export async function advanceV2Research(opts: { runId?: string } = {}): Promise<void> {
  const runs = opts.runId ? [await getRun(opts.runId)].filter((r): r is V2Run => !!r) : (await studioDocs.list<V2Run>('v2-runs'));
  for (const run of runs.filter((r) => r.stage === 'researching' && r.research && !r.research.finishedAt && !r.research.failed)) {
    const busy = advancing.get(run.id);
    if (busy) { await busy; continue; }
    const p = advanceOne(run).finally(() => advancing.delete(run.id));
    advancing.set(run.id, p);
    await p;
  }
}

async function advanceOne(run: V2Run): Promise<void> {
  const found = await v2ResearchDeps.getStudioJob(run.research!.jobId);
  const job = found ? await v2ResearchDeps.resumeIfStale(found) : undefined;
  const want = run.candidate!.businessKey;
  const failed = !job ? 'the research job is missing'
    : job.status === 'failed' ? `research failed${job.error ? `: ${job.error}` : ''}`
      : job.status === 'done' && job.businessKey && job.businessKey !== want ? `the research identified ${job.businessKey}, not the confirmed listing ${want}` : '';
  if (failed) {
    await updateRun(run.id, (r) => { r.stage = 'held'; r.research!.failed = failed.slice(0, 300); r.research!.costUsd = spentBetween(r.research!.startedAt, now()); });
    await updateConversation(run.from, (c) => { c.messages.push(out("I couldn't finish looking up your business. A person at Roger will check it and text you here.")); c.pending = false; });
    return;
  }
  if (job!.status !== 'done' || !job!.businessKey) return;
  // researched: the first design starts now (within the invite's limits)
  const problem = await inviteProblem(run, 'version', 1);
  let n = 0;
  await updateRun(run.id, (r) => {
    r.research!.finishedAt = now(); r.research!.costUsd = spentBetween(r.research!.startedAt, r.research!.finishedAt);
    if (problem) { r.stage = 'held'; return; }
    r.stage = 'building'; n = queueVersion(r, 'research finished').n;
  });
  if (problem) { await updateConversation(run.from, (c) => { c.messages.push(out(limitText(problem))); c.pending = false; }); return; }
  await chargeInvite(run, 'version', n);
  void launchBuild(run.id, n);
}
