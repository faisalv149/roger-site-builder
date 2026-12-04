/**
 * A splash page job: collect and plan (steps 1–4), prepare the generator's input (checked photos, the media gate),
 * generate the page with Claude (one repair at most), compile it, and run the rendered review. Saved in
 * "splash-jobs"; the page is compiled again each time it is served, with Google content filled live.
 */
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { load } from 'cheerio';
import { config } from '../config.js';
import { studioDocs } from '../store.js';
import { claudeVia } from '../content/claude.js';
import { aiJson, apiTransport, cliTransport, CostCapExceeded, CostLedger, type AiTransport } from '../studio/concepts/ai.js';
import { frontendInputFromBrief } from '../studio/frontend/jobs.js';
import { gatePhotos, type PhotoDecision } from '../studio/frontend/media-gate.js';
import { reviewPages, type SiteReview } from '../studio/frontend/review.js';
import { fillListingPhotos } from '../studio/concepts/listing-photos.js';
import type { FrontendInput } from '../studio/frontend/page.js';
import { collectSplash, isSiteOnly, type SplashPlan } from './collect.js';
import { DIRECTIONS, directionText, pickDirection } from './directions.js';
import { DIRECTION_PROMPT, DIRECTION_SCHEMA, directionBrief, directionForPage, directionProblems, sitePagesFor, type DesignDirection, type RecentLook, type SitePage } from './direction.js';
import { assessHero, type HeroAssessment } from './hero.js';
import { BALANCED_SPLIT_KIT, KIT_VERSION } from './kit.js';
import { applyHeroEvidence, heroEvidence, type EvidenceAsset, type EvidencePage, type HeroEvidence } from './evidence.js';
import { getBrief } from '../studio/jobs.js';
import { getPictureNotes } from '../studio/revise.js';
import { heroPlanFor, heroPlanText, type HeroPlan } from './hero-plan.js';
import { compileSplash, dockActions, settleMotion, splashActions, splashCodeProblems, splashInput, stripSeasonal } from './build.js';
import { SPLASH_PROMPT, SPLASH_SCHEMA, type SplashCode } from './prompt.js';
import { fillGoogleSlots, liveListing } from './slots.js';
import { warmImages } from './images.js';
import { fontFile, selfHostFonts, type SplashFontFace } from './fonts.js';
import { assessGroundReadability, scrimCss, type GroundReadability } from './generated-check.js';
import { splashQa, type SplashQa } from './qa.js';
import { artDirectorContext, type ArtDirection } from './art-director.js';
import { artDirectionNote, artDirectionPageProblems, clearedInput, previewPlan, withGeneratedGrounds, type PreviewPlan } from './art-direction-page.js';
import { GENERATED_GROUND_KIT } from './kit.js';
import { isCalm, minimalContact, tradeRow, watchOuts } from './playbook.js';
import { heroCodeProblems, heroCompositionNote, heroPlanProblems, planHeroComposition, type HeroCompositionPlan } from './hero-composition.js';
import { assessHeroComposition, type HeroRenderReport } from './hero-check.js';
import { HERO_COMP_KIT } from './kit.js';
import { planScreens } from './screens.js';

export interface SplashJob {
  id: string; createdAt: string; updatedAt: string; placeId: string;
  status: 'queued' | 'collecting' | 'generating' | 'checking' | 'ready' | 'failed' | 'stopped';
  /** the beta: queued for the worker at; the running job's last beat; how often it was recovered after a stop */
  queuedAt?: string; heartbeatAt?: string; recoveries?: number;
  /** staff asked for the checks to run again on the page as it is (no AI): the worker runs them in the beta */
  recheckRequestedAt?: string;
  /** an update of this earlier page: its design kept, the facts collected again (the owner's answers); no AI when the
   *  design still fits the new plan; reused: whether it did */
  refreshFrom?: string; reused?: boolean;
  /** made with the Roger kit: 1 its CSS, motion and big footer; 2 with a hero sequence; 3 with motion treatments and
   *  their recorded reasons; 4 with the type hero that yields to the page's composition under a first-screen cap. Each
   *  page renders with the kit rules of its own version. Pages made before the kit keep their own look. */
  kit?: number;
  /** motion choices Roger changed because the page's markup could not carry them (reported with the checks) */
  motionRepairs?: string[];
  /** who the page is for: the iMessage run and the owner's conversation (quote requests go to them) */
  owner?: { from: string; runId: string };
  stage?: string; error?: string; instruction?: string;
  /** the visual direction the page was designed to (src/splash/directions.ts) */
  direction?: string;
  /** the sourced design direction decided before the code (src/splash/direction.ts), or why there is none */
  design?: DesignDirection; designNote?: string;
  /** the hero's evidence when the listing's website is one branch page: candidate lines, photos and what was left out */
  heroEvidence?: HeroEvidence;
  /** the hero Roger planned from the evidence (a branch photo to lead a split hero), when there is one */
  heroPlan?: HeroPlan | null;
  /** made from an accepted Art Director plan (src/splash/art-director.ts): the plan, and what photo clearance changed */
  artDirection?: { source: string; accepted: ArtDirection; hero: PreviewPlan['hero']; changes: string[]; photos: PreviewPlan['photos']; followed: ArtDirection };
  /** decorative generated images over a section's own CSS ground (kit 6), served from /api/splash/:id/generated/:asset */
  generated?: GeneratedGround[];
  /** kit 7: the hero composition plan (hero-composition.ts) and its rendered check (hero-check.ts) */
  heroComposition?: HeroCompositionPlan; heroCompositionProblems?: string[]; heroRender?: HeroRenderReport;
  /** the pages beside Home this site has */
  sitePages?: SitePage[];
  /** the hero as rendered at 1440 and 390 (after any repair) */
  hero?: HeroAssessment;
  /** seconds and AI dollars per stage */
  timings?: Record<string, number>; costs?: Record<string, number>;
  /** copy Roger took out of the designer's text (undated seasonal mentions), reported to staff */
  copyRepairs?: string[];
  plan?: SplashPlan; input?: FrontendInput; withheld?: PhotoDecision[];
  code?: SplashCode; costUsd: number; attempts: number; review?: SiteReview; model?: string;
  /** website photos Roger could not fetch from the website (the page's check reports them as not loading) */
  photosUnavailable?: string[];
  /** what the generator's checks made Claude repair (each rejected draft's problems) */
  repairs?: string[];
  /** step 9: the page's checks, as the spec reports them */
  qa?: SplashQa;
  /** the page's fonts as Roger serves them; families Google does not have fall back to the page's font stack */
  fonts?: { faces: SplashFontFace[]; missing: string[] };
}

/** a decorative generated image (never the business's own picture): where it sits, how it was made and what it cost */
export interface GeneratedGround { asset: string; screen: string; provider: string; model: string; endpoint: string; prompt: string; aspect_ratio: string; width: number; height: number; bytes: number; estimated_usd: number; ms: number; at: string; /** Roger's rendered readability check: the image is shown only once it passed (with its scrim), else off */ readability?: GroundReadability }

export const splashModel = () => process.env.SPLASH_MODEL || 'claude-opus-5-5';
export const splashCapUsd = () => Number(process.env.SPLASH_CAP_USD ?? 6);
export function splashTransport(): AiTransport | null { const via = claudeVia(); return !via ? null : via === 'api' ? apiTransport(splashModel()) : cliTransport(splashModel()); }

export const getSplashJob = (id: string) => studioDocs.get<SplashJob>('splash-jobs', id);
const save = (j: SplashJob) => studioDocs.put('splash-jobs', j.id, { ...j, updatedAt: new Date().toISOString() });
export const splashPreviewPath = (id: string, page = 'home') => `/api/studio/splash/${id}/preview${page === 'home' ? '' : `/${page}`}`;

/** what Claude is given: the plan, the trade's rules, the facts, actions and photos (no URLs, no Google content) */
export function splashBrief(plan: SplashPlan, input: FrontendInput, instruction = '', direction = '', pages: SitePage[] = [], heroPlan: HeroPlan | null = null): string {
  const row = tradeRow(plan.trade.row);
  const brief = {
    business: input.business,
    trade: { label: row.label, family: row.family, calm: isCalm(row), first_screen_must_answer: row.firstScreen, main_action: row.mainAction, contact_form: minimalContact(row) ? 'name, phone and preferred time only' : 'quote request', watch_outs: watchOuts(row), also: plan.trade.secondary ?? null, confidence: plan.trade.confidence },
    screen_plan: plan.screen_plan.screens,
    facts: input.facts,
    actions: input.actions.map((a) => ({ id: a.id, label: a.label })),
    photos: input.photos.map((p) => ({ id: p.id, width: p.width, height: p.height, shape: p.width > p.height * 1.15 ? 'landscape' : p.height > p.width * 1.15 ? 'portrait' : 'square', subject: p.seen || p.alt, fits: p.uses, ...(p.notForHero ? { not_for_hero: p.notForHero } : {}) })),
    hero_layouts_that_fit: heroLayouts(input),
    motion_cues: { visitor_task: row.firstScreen, own_words: input.ownLines.slice(0, 3), photo_subjects: input.photos.slice(0, 3).map((p) => ({ id: p.id, subject: p.seen || p.alt })), choose: 'Pick a hero sequence, a hero treatment and one section treatment from these actual materials, and record why in motion. Motion should reveal the business, not repeat a generic effect set.' },
    google: { rating: plan.fact_sheet.some((f) => f.field === 'rating'), review_count: plan.fact_sheet.some((f) => f.field === 'review_count'), selected_reviews: plan.material.reviews, open_now: plan.fact_sheet.some((f) => f.field === 'open_now'), hours_today: plan.fact_sheet.some((f) => f.field === 'hours') },
    brand: { colours: input.colours, logo: input.logo ? 'given (data-logo="brand")' : 'none: set the name as text' },
    own_lines: input.ownLines,
    ...(pages.length ? { site_pages: pages } : {}),
    ...(heroPlan ? { hero_plan: heroPlanText(heroPlan) } : {}),
  };
  return `Business data:\n${JSON.stringify(brief)}\n${direction ? `DESIGN DIRECTION for this page (follow it; it overrides the default look): ${direction}\n` : ''}${instruction ? `Staff direction: ${instruction}\n` : ''}Write the complete splash page now.`;
}

/**
 * Where a job runs. Locally (and in tests) in this process. In the Vercel beta (ROGER_WORKER=daemon) a web function only
 * queues it, and the background worker (src/worker.ts) claims and runs it, so no page depends on a request staying
 * alive. A running job beats every 30 s; one whose beat stops for 2 minutes was interrupted and is recovered once.
 */
const handOff = () => process.env.ROGER_WORKER === 'daemon' && process.env.ROGER_ROLE !== 'worker';
const active = new Map<string, Promise<unknown>>();
export const runningSplashJobs = () => active.size;
export const splashJobRunning = (id: string) => active.has(id);
const HEARTBEAT_MS = 30_000, STALE_MS = 120_000;
const inProgress = (j: SplashJob) => j.status === 'collecting' || j.status === 'generating' || j.status === 'checking';
const stale = (j: SplashJob) => Date.now() - Date.parse(j.heartbeatAt ?? j.updatedAt) >= STALE_MS;

/** run a job in this process, beating while it runs; a failure is saved on the job, never thrown */
function launch(job: SplashJob, work: () => Promise<unknown>): void {
  job.heartbeatAt = new Date().toISOString();
  const beat = setInterval(() => { job.heartbeatAt = new Date().toISOString(); void save(job).catch(() => undefined); }, HEARTBEAT_MS);
  beat.unref?.();
  const p = work().catch(async (e) => { job.status = 'failed'; job.error = (e as Error).message.slice(0, 600); await save(job); })
    .finally(() => { clearInterval(beat); active.delete(job.id); });
  active.set(job.id, p);
}
/** tests: wait for a job running in this process */
export const waitSplashJob = async (id: string) => { await active.get(id); return getSplashJob(id); };

/** the listing's website when it is one page of a larger site (not its home page): its branch page */
export function branchPageOf(plan: SplashPlan): string | undefined {
  const site = plan.fact_sheet.find((f) => f.field === 'website' && f.source === 'google');
  if (!site) return undefined;
  try { return new URL(String(site.value)).pathname.replace(/\/+$/, '') ? String(site.value) : undefined; } catch { return undefined; }
}

/** the hero evidence from the saved research of this listing (none when it cannot be read) */
export async function savedHeroEvidence(plan: SplashPlan, input: Pick<FrontendInput, 'ownLines' | 'photos'>): Promise<HeroEvidence> {
  const site = plan.fact_sheet.find((f) => f.field === 'website' && f.source === 'google') ?? plan.fact_sheet.find((f) => f.field === 'website');
  const address = String(plan.fact_sheet.find((f) => f.field === 'address')?.value ?? '');
  const saved = plan.businessKey ? await getBrief(plan.businessKey, plan.revision).catch(() => ({ inventory: undefined })) : { inventory: undefined };
  const inv = saved.inventory as unknown as { pages?: EvidencePage[]; assets?: EvidenceAsset[] } | undefined;
  return heroEvidence({ website: site ? String(site.value) : undefined, address, pages: inv?.pages ?? [], assets: inv?.assets ?? [], input });
}

/** the hero layouts the photos can carry (only photos that may lead the hero count) */
export function heroLayouts(input: FrontendInput): string[] {
  const ps = input.photos.filter((p) => !p.notForHero), big = ps.filter((p) => p.width >= 1400 && p.width > p.height * 1.15);
  return [...(big.length ? ['full'] : []), ...(ps.length ? ['split', 'marquee'] : []), ...(ps.length >= 3 ? ['collage'] : []), 'type'];
}

/** start a job for a Google place: queued for the worker in the beta, else run here in the background */
export async function startSplashJob(placeId: string, opts: { instruction?: string; owner?: SplashJob['owner']; refreshFrom?: string } & SplashJobOpts = {}): Promise<SplashJob> {
  const at = new Date().toISOString();
  const job: SplashJob = { id: `sp_${randomBytes(8).toString('hex')}`, createdAt: at, updatedAt: at, placeId, status: 'collecting', costUsd: 0, attempts: 0, instruction: opts.instruction?.slice(0, 1000), ...(opts.owner ? { owner: opts.owner } : {}), ...(opts.refreshFrom ? { refreshFrom: opts.refreshFrom } : {}) };
  if (handOff()) { job.status = 'queued'; job.queuedAt = at; await save(job); return job; }
  await save(job);
  launch(job, () => runSplashJob(job, opts));
  return job;
}

/** the worker's queue: each queued job claimed once (an atomic create, so two workers never both run it) and run */
export async function runQueuedSplashJobs(owner: string, opts: SplashJobOpts = {}): Promise<string[]> {
  const started: string[] = [];
  for (const j of await studioDocs.list<SplashJob>('splash-jobs')) {
    // a staff re-check: the checks again on the page as it is (no AI), once per request
    if (j.recheckRequestedAt && j.code && !active.has(j.id)) {
      if (!(await studioDocs.create('job-claims', `${j.id}-k-${j.recheckRequestedAt.replace(/\D/g, '')}`, { by: owner, at: new Date().toISOString() }))) continue;
      const job = await getSplashJob(j.id);
      if (!job?.recheckRequestedAt || active.has(job.id)) continue;
      delete job.recheckRequestedAt;
      launch(job, () => recheckSplash(job, opts));
      started.push(job.id);
      continue;
    }
    if (j.status !== 'queued' || !j.queuedAt || active.has(j.id)) continue;
    if (!(await studioDocs.create('job-claims', `${j.id}-q-${j.queuedAt.replace(/\D/g, '')}`, { by: owner, at: new Date().toISOString() }))) continue;
    const job = await getSplashJob(j.id);
    if (!job || job.status !== 'queued' || active.has(job.id)) continue;
    job.status = 'collecting';
    launch(job, () => runSplashJob(job, opts));
    started.push(job.id);
  }
  return started;
}

/**
 * Jobs whose beat stopped (the process running them was stopped): each is recovered once. A page already made only has
 * its checks run again (no AI); one stopped before that is made again. A job that stops a second time is failed.
 */
export async function recoverInterruptedSplashJobs(owner: string, opts: SplashJobOpts = {}): Promise<{ rechecked: string[]; restarted: string[]; failed: string[] }> {
  const out = { rechecked: [] as string[], restarted: [] as string[], failed: [] as string[] };
  for (const j of await studioDocs.list<SplashJob>('splash-jobs')) {
    if (!inProgress(j) || active.has(j.id) || !stale(j)) continue;
    const n = j.recoveries ?? 0;
    if (!(await studioDocs.create('job-claims', `${j.id}-r-${n}`, { by: owner, at: new Date().toISOString() }))) continue;
    const job = await getSplashJob(j.id);
    if (!job || !inProgress(job) || active.has(job.id)) continue;
    if (n >= 1) { job.status = 'failed'; job.error = `interrupted again (${job.stage ?? job.status}) after a recovery: not retried automatically`; await save(job); out.failed.push(job.id); continue; }
    // a job following an Art Director plan is never restarted here: a restart would run without its plan, its spend cap
    // and its saved-research inputs (it would make an unplanned page at the default cap)
    if (job.artDirection && !job.code) { job.status = 'failed'; job.error = `interrupted (${job.stage ?? job.status}) while following an Art Director plan: not restarted automatically; start it again with its plan`; await save(job); out.failed.push(job.id); continue; }
    job.recoveries = n + 1;
    if (job.code && job.plan && job.input) { launch(job, () => finishSplashChecks(job, opts)); out.rechecked.push(job.id); }
    else { job.status = 'collecting'; delete job.error; launch(job, () => runSplashJob(job, opts)); out.restarted.push(job.id); }
  }
  return out;
}

export interface SplashJobOpts {
  transport?: AiTransport; review?: false | { offline?: boolean };
  /** tests: the plan and the generator's base input without Places or a saved brief */
  collect?: (placeId: string) => Promise<SplashPlan>; prepare?: (plan: SplashPlan) => Promise<FrontendInput>;
  /** tests: no photo fetching (false), or a stand-in */
  images?: false; warm?: typeof warmImages; fonts?: typeof selfHostFonts;
  /** tests: no design-direction call (false): the page gets a catalogue look and no extra pages */
  direction?: false;
  /** an accepted Art Director plan to follow instead of the design-direction call (its photos are cleared first) */
  artDirection?: { plan: ArtDirection; source: string };
  /** the most this job's Claude calls may cost (default SPLASH_CAP_USD); a call whose worst case exceeds what is left is not sent */
  capUsd?: number;
  /** the page call's output limit (default 48000 with pages, 24000 without): a lower limit lowers its worst-case cost */
  maxOutputTokens?: number;
}

export async function runSplashJob(job: SplashJob, opts: SplashJobOpts = {}): Promise<SplashJob> {
  // 1-4: collect and plan (a saved brief and crawl are reused)
  const t0 = Date.now();
  job.stage = 'collecting the business'; await save(job);
  let plan = await (opts.collect ?? ((id: string) => collectSplash(id)))(job.placeId);
  job.plan = plan;
  if (plan.stop) { job.status = 'stopped'; job.error = plan.stop; await save(job); return job; }
  // the generator's input: the brief's checked photos (Google photos described and fingerprinted), the media gate
  job.stage = 'checking photos'; await save(job);
  // a listing whose website is one branch page of a larger site: that page's photos are kept first under the photo cap
  const base = await (opts.prepare ?? ((p: SplashPlan) => frontendInputFromBrief(p.businessKey!, p.revision, { preferPage: branchPageOf(p) })))(plan);
  const gated = gatePhotos(base);
  job.withheld = gated.decisions;
  // pictures added to the brief after the crawl keep their open questions (where they are from, people, usage rights)
  // in front of staff: each is a photo to look at before it is used, never marked confirmed here
  const added = plan.businessKey ? await getPictureNotes(plan.businessKey, plan.revision).catch(() => undefined) : undefined;
  for (const n of added?.pictures ?? []) if (gated.input.photos.some((p) => p.id === n.id)) job.withheld.push({ id: n.id, action: 'review', rule: 'added-picture', reason: [n.note, ...n.review].join(' '), at: added!.at });
  const row = tradeRow(plan.trade.row);
  // the plan counted the research's usable photos; the page gets only those that passed the checks and the gate
  if (gated.input.photos.length !== plan.material.photos) {
    const material = { ...plan.material, photos: gated.input.photos.length };
    plan = job.plan = { ...plan, material, screen_plan: planScreens(row, material) };
  }
  // a listing whose website is one branch page of a chain site: that page leads the hero (saved research only)
  job.heroEvidence = await savedHeroEvidence(plan, gated.input);
  let input = applyHeroEvidence(splashInput(plan, gated.input, row), job.heroEvidence);
  job.input = input;
  // the hero plan: a branch page with its own photo fit for a split leads the hero with it (staff's choice first)
  job.heroPlan = heroPlanFor(input, job.heroEvidence, added?.heroChoice?.id);
  // an accepted Art Director plan: photos PLANNED are not photos CLEARED. Open staff reviews (usage rights, people) and
  // person photos withhold a photo from the preview (a risk sentence never clears one); the generator gets cleared photos
  // only, and the plan's hero is kept, swapped for a cleared alternative, or replaced by the plan's fallback
  let preview: PreviewPlan | undefined;
  if (opts.artDirection) {
    preview = previewPlan(opts.artDirection.plan, artDirectorContext({ plan, input, heroPlan: job.heroPlan, heroEvidence: job.heroEvidence, withheld: job.withheld }));
    const at = new Date().toISOString();
    for (const p of preview.photos.filter((x) => !x.cleared)) job.withheld.push({ id: p.id, action: 'withhold', rule: 'art-director-clearance', reason: p.reasons.join(' '), at });
    input = job.input = clearedInput(input, preview);
    if (preview.hero.how !== 'as-planned') job.heroPlan = null;
    job.artDirection = { source: opts.artDirection.source, accepted: opts.artDirection.plan, hero: preview.hero, changes: preview.changes, photos: preview.photos, followed: preview.plan };
    // the home page's screens in the plan's order (the same screens)
    const order = preview.plan.sections.map((x) => x.screen);
    plan = job.plan = { ...plan, screen_plan: { ...plan.screen_plan, screens: [...plan.screen_plan.screens].sort((a, b) => order.indexOf(a.screen) - order.indexOf(b.screen)) } };
  }
  const generatedSlot = preview ? { asset: 'hf1', screen: preview.plan.higgsfield.screen } : null;
  // kit 7: the hero composition, chosen from the cleared photos, the main action, the tone and the Art Director's hero
  if (KIT_VERSION >= HERO_COMP_KIT) {
    const main = dockActions(splashActions(plan, input, row), row)?.main.kind;
    const ev = {
      name: input.business.name, category: input.business.category ?? null, city: null, trade: { row: row.id, family: row.family, calm: isCalm(row) },
      actions: input.actions.map((a) => ({ id: a.id, label: a.label })), primary: input.actions.find((a) => a.id === main)?.id ?? input.actions[0]?.id ?? 'call',
      photos: input.photos, colours: input.colours, headline: preview?.plan.headline.text ?? input.business.name,
      preferred: preview ? { layout: preview.plan.hero.layout, photo: preview.plan.hero.photo, source: 'art-director:hero' } : null,
    };
    job.heroComposition = planHeroComposition(ev);
    job.heroCompositionProblems = heroPlanProblems(job.heroComposition, ev);
  }
  const withheldIds = (job.withheld ?? []).filter((d) => d.action === 'withhold').map((d) => d.id);
  // an update: the earlier page's design with the facts as they are now, when it still fits (the same screens, every
  // binding still a known fact, every check of an answer passed); otherwise a new design in the same direction
  const before = job.refreshFrom ? await getSplashJob(job.refreshFrom) : undefined;
  if (before?.code) {
    const sameScreens = before.plan?.screen_plan.screens.map((s) => s.screen).join() === plan.screen_plan.screens.map((s) => s.screen).join();
    if (sameScreens && !splashCodeProblems(before.code, plan, input, { kit: !!before.kit, motionDirection: (before.kit ?? 0) >= 2, treatments: (before.kit ?? 0) >= 3 }).length) {
      job.code = before.code; job.fonts = before.fonts; job.model = before.model; job.reused = true; job.kit = before.kit; job.motionRepairs = before.motionRepairs;
      job.stage = 'updating the facts'; await save(job);
      const warmed = opts.images === false ? undefined : await warmImages(input.photos.filter((p) => /^https?:\/\//.test(p.url)).map((p) => p.url)).catch(() => undefined);
      if (warmed?.failed.length) job.photosUnavailable = input.photos.filter((p) => warmed.failed.includes(p.url)).map((p) => p.id);
      return finishSplashChecks(job, opts);
    }
    job.instruction = [job.instruction, `Keep the visual direction of the page this replaces: ${before.code.idea}`].filter(Boolean).join(' ').slice(0, 1000);
    if (before.direction) job.direction = before.direction;
  }
  const transport = opts.transport ?? splashTransport();
  if (!transport) throw new Error('Claude is not available on this server.');
  job.model = transport.model;
  const ledger = new CostLedger(opts.capUsd ?? splashCapUsd(), job.id);
  const timings: Record<string, number> = job.timings = { research: secs(t0) }, costs: Record<string, number> = job.costs = {};
  const layouts = heroLayouts(input);
  // the website photos fetched and sized while Claude works (the page is checked, and served, from Roger's copies)
  const warming = opts.images === false ? Promise.resolve(undefined)
    : (opts.warm ?? warmImages)(input.photos.filter((p) => /^https?:\/\//.test(p.url)).map((p) => p.url)).catch(() => undefined);

  // 5: the design direction, decided before any code (an update keeps its page's direction and pages)
  const offered = sitePagesFor(input, row);
  if (before?.design) { job.design = before.design; job.sitePages = before.sitePages; }
  else if (preview) {
    // the plan decides the look: no direction call and no catalogue look; the pages are the ones its navigation links
    job.direction = 'art-director';
    job.sitePages = offered.filter((p) => preview!.plan.navigation.items.some((i) => i.target === `page:${p.slug}`));
  }
  else if (opts.direction !== false) {
    job.status = 'generating'; job.stage = 'deciding the design direction'; await save(job);
    const t = Date.now();
    const others = (await studioDocs.list<SplashJob>('splash-jobs')).filter((j) => j.id !== job.id && (j.design || j.direction)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const recent: RecentLook[] = others.slice(0, 6).map((j) => j.design
      ? { family: j.design.family, layout: j.design.hero.layout, display: j.design.typography.display, headline: j.design.headline.text, mood: j.design.colours.mood }
      : { family: j.direction });
    const d = await aiJson<DesignDirection>({ stage: 'splash:direction-v1', system: DIRECTION_PROMPT, output: 'json', schema: DIRECTION_SCHEMA, maxOutputTokens: 4000, prompt: directionBrief(splashBrief(plan, input, job.instruction, '', [], job.heroPlan ?? null), offered, recent) },
      { transport, ledger, retries: 1, fieldRepair: false, validate: (x) => directionProblems(x, { input, plan, layouts, pages: offered, recent, heroPlan: job.heroPlan }) });
    timings.direction = secs(t); costs.direction = round(ledger.spentUsd);
    if (d.data) {
      job.design = d.data;
      job.sitePages = offered.filter((p) => d.data!.pages.includes(p.slug));
      // the home page's screens in the direction's order (the same screens)
      const order = d.data.sections;
      plan = job.plan = { ...plan, screen_plan: { ...plan.screen_plan, screens: [...plan.screen_plan.screens].sort((a, b) => order.indexOf(a.screen) - order.indexOf(b.screen)) } };
    } else job.designNote = `The design direction did not pass its checks (${d.errors.join('; ').slice(0, 400)}); the page used a direction from Roger's catalogue.`;
  }
  // without a sourced direction: a look from the catalogue, unlike the last pages and this business's earlier ones
  if (!job.design && !job.direction) {
    const others = (await studioDocs.list<SplashJob>('splash-jobs')).filter((j) => j.id !== job.id && j.direction);
    const recent = others.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4).map((j) => j.direction!);
    const earlier = others.filter((j) => j.placeId === job.placeId).map((j) => j.direction!);
    job.direction = pickDirection(layouts, recent, earlier).id;
  }
  if (job.design) job.direction = job.design.family;
  if (!job.sitePages && opts.direction !== false) job.sitePages = offered;
  const pages = job.sitePages ?? [];
  const dir = DIRECTIONS.find((d) => d.id === job.direction);
  const directionNote = (job.heroComposition ? `HERO COMPOSITION (follow it exactly): ${heroCompositionNote(job.heroComposition)}\n` : '') + (preview ? artDirectionNote(preview, pages, generatedSlot) : job.design ? directionForPage(job.design, pages) : dir ? directionText(dir, layouts) : '');

  // 6: the site in one call (Home and its pages), then one focused repair only for a concrete failure
  job.status = 'generating'; job.stage = pages.length ? `designing the site (home, ${pages.map((p) => p.slug).join(', ')})` : 'designing the page'; await save(job);
  const t1 = Date.now(), before1 = ledger.spentUsd;
  const seasonal: string[] = [];
  const brief = splashBrief(plan, input, job.instruction, directionNote, pages, job.heroPlan ?? null);
  const check = (code: SplashCode) => { seasonal.push(...stripSeasonal(code, { hoursCaveat: !!input.facts.hours })); return [...splashCodeProblems(code, plan, input, { kit: true, motionDirection: true, treatments: true, pages, direction: job.design, heroPlan: job.heroPlan }), ...(preview ? artDirectionPageProblems(code, preview, withheldIds, generatedSlot, input.facts) : []), ...(job.heroComposition ? heroCodeProblems(code, job.heroComposition) : [])]; };
  const tokens = opts.maxOutputTokens ?? (pages.length ? 48000 : 24000);
  const r = await aiJson<SplashCode>({ stage: 'splash:page-v1', system: SPLASH_PROMPT, output: 'json', schema: SPLASH_SCHEMA, maxOutputTokens: tokens, prompt: brief },
    // an undated seasonal word in the designer's own text is removed by Roger, not a reason to fail the page
    { transport, ledger, retries: 1, fieldRepair: false, validate: check });
  timings.generate = secs(t1); costs.generate = round(ledger.spentUsd - before1);
  job.copyRepairs = [...new Set(seasonal)].map((t) => `Removed an undated seasonal mention from the page: "${t}"`);
  job.kit = KIT_VERSION;
  job.costUsd = ledger.spentUsd; job.attempts = r.attempts; job.repairs = r.rejected.flatMap((x) => x.errors).slice(0, 12);
  if (!r.data) { job.status = 'failed'; job.error = `The page did not pass its checks after ${r.attempts} attempt(s): ${r.errors.join('; ').slice(0, 900)}`; if (r.last) job.code = r.last; await save(job); return job; }
  // the motion choices settled with the markup: one the page cannot carry becomes the subtle reveal (reported)
  const settled = settleMotion(r.data, { calm: isCalm(row) });
  job.code = settled.code; job.motionRepairs = settled.repairs;
  if (opts.images !== false) job.fonts = await (opts.fonts ?? selfHostFonts)(r.data.fonts).catch(() => undefined);
  const warmed = await warming;
  if (warmed?.failed.length) job.photosUnavailable = input.photos.filter((p) => warmed.failed.includes(p.url)).map((p) => p.id);

  // the hero as rendered at 1440 and 390: one focused repair when it fails (and no repair was spent on the draft)
  if (opts.review !== false) {
    job.stage = 'checking the hero at 1440 and 390'; await save(job);
    const t2 = Date.now();
    job.hero = await assessHero(await splashPage(job)).catch(() => undefined);
    if (job.hero?.problems.length && r.attempts === 1) {
      job.stage = 'repairing the hero'; await save(job);
      const before2 = ledger.spentUsd;
      const fix = await aiJson<SplashCode>({ stage: 'splash:hero-repair-v1', system: SPLASH_PROMPT, output: 'json', schema: SPLASH_SCHEMA, maxOutputTokens: tokens,
        prompt: `${brief}\n\nThe site as you made it:\n${JSON.stringify(job.code)}\n\nRendered with motion settled, its hero has these problems:\n${job.hero.problems.map((p) => `- ${p}`).join('\n')}\nReturn the complete JSON again, changing only what fixes these problems (the hero's and the header's markup and CSS); keep everything else exactly as it is.` },
        { transport, ledger, retries: 0, fieldRepair: false, validate: check })
        // a repair the spend cap does not allow is not sent: the first version stays, and its hero problems are reported
        .catch((e) => { if (!(e instanceof CostCapExceeded)) throw e; job.repairs = [...(job.repairs ?? []), `Hero repair not sent: ${e.message}`]; return { data: null }; });
      costs.repair = round(ledger.spentUsd - before2);
      if (fix.data) {
        const s2 = settleMotion(fix.data, { calm: isCalm(row) });
        const prev = job.code;
        job.code = s2.code; job.motionRepairs = s2.repairs;
        const again = await assessHero(await splashPage(job)).catch(() => undefined);
        if (again && again.problems.length <= job.hero.problems.length) { job.repairs = [...(job.repairs ?? []), ...job.hero.problems.map((p) => `Hero: ${p}`)]; job.hero = again; }
        else job.code = prev; // the repair made it worse: the first version stays
      }
      job.costUsd = ledger.spentUsd;
    }
    timings.hero = secs(t2);
  }
  return finishSplashChecks(job, opts);
}
const secs = (t: number) => Math.round((Date.now() - t) / 100) / 10;
const round = (usd: number) => Math.round(usd * 1000) / 1000;

/** staff: run the checks again on a page already made (no AI): on the worker in the beta, else here in the background */
export async function recheckSplashJob(id: string): Promise<SplashJob | undefined> {
  const job = await getSplashJob(id);
  if (!job?.code || !job.plan || !job.input || active.has(id)) return undefined;
  job.status = 'checking'; job.stage = 'checks requested again'; delete job.error;
  if (handOff()) { job.recheckRequestedAt = new Date().toISOString(); await save(job); return job; }
  await save(job);
  launch(job, () => recheckSplash(job));
  return job;
}

/**
 * A recheck (no AI): the page as it is served now. The added pictures' open questions come from the revision's current
 * picture notes (notes restored or added since are listed; none is marked confirmed), and a page made with the rendered
 * hero check has its hero measured again as it renders now; then the checks below.
 */
export async function recheckSplash(job: SplashJob, opts: SplashJobOpts = {}): Promise<SplashJob> {
  if (job.plan?.businessKey && job.input) {
    const notes = await getPictureNotes(job.plan.businessKey, job.plan.revision).catch(() => undefined);
    const given = new Set(job.input.photos.map((p) => p.id));
    job.withheld = [...(job.withheld ?? []).filter((d) => d.rule !== 'added-picture'),
      ...(notes?.pictures ?? []).filter((n) => given.has(n.id)).map((n) => ({ id: n.id, action: 'review' as const, rule: 'added-picture', reason: [n.note, ...n.review].join(' '), at: notes!.at }))];
  }
  if (job.hero && opts.review !== false) job.hero = await assessHero(await splashPage(job)).catch(() => job.hero);
  return finishSplashChecks(job, opts);
}

/** 9: the rendered review and the spec's checks on the page as served (no AI); then the job is ready */
export async function finishSplashChecks(job: SplashJob, opts: SplashJobOpts = {}): Promise<SplashJob> {
  if (opts.review !== false) {
    job.status = 'checking'; job.stage = 'checking at desktop and phone width'; await save(job);
    const t = Date.now();
    // first, whether text reads over each generated image (and with which scrim), so the review sees the final page
    await checkGeneratedGrounds(job).catch((e) => { for (const g of job.generated ?? []) g.readability = { checked: false, at: new Date().toISOString(), off: true, scrim: null, reason: `the readability check failed to run (${(e as Error).message.slice(0, 160)}): the image stays off`, tried: [] }; });
    const html = await splashPage(job);
    // every page of the site, at both widths (the links between them are the only internal links allowed)
    const subs = await Promise.all((job.sitePages ?? []).filter((p) => job.code?.pages?.some((g) => g.slug === p.slug)).map(async (p) => ({ slug: p.slug, html: await splashPage(job, { page: p.slug }) })));
    try { job.review = await reviewPages([{ slug: 'home', html }, ...subs], { version: job.id, offline: opts.review?.offline, links: [splashPreviewPath(job.id), ...subs.map((p) => splashPreviewPath(job.id, p.slug))] }); }
    catch (e) { job.review = { at: new Date().toISOString(), pass: false, ran: false, pages: [], problems: [`the rendered review failed to run: ${(e as Error).message}`] }; }
    // the spec's step 9 (fixes what Roger can: a dead link to the business's own page is removed)
    job.stage = 'running the final checks'; await save(job);
    job.qa = await splashQa(job, html, { links: opts.review?.offline ? false : undefined }).catch((e) => ({ at: new Date().toISOString(), passed: [], fixed: [], needs_human: [`The final checks failed to run: ${(e as Error).message}`], deadLinks: [] }));
    if (job.timings) job.timings.checks = secs(t);
    // a generated image the readability check turned off is a design note for staff (the section keeps its own ground)
    // kit 7: the hero as rendered, against its plan (staff notes, never a block on its own)
    if ((job.kit ?? 0) >= HERO_COMP_KIT && job.heroComposition) {
      job.heroRender = await assessHeroComposition(html, job.heroComposition).catch((e) => ({ ran: false, at: new Date().toISOString(), problems: [`the hero composition check failed to run: ${(e as Error).message.slice(0, 160)}`], runs: [] }));
      for (const p of job.heroRender.problems.slice(0, 8)) job.qa?.needs_human.push(`Hero composition: ${p}`);
    }
    for (const g of job.generated ?? []) if (g.readability?.off) job.qa?.needs_human.push(`The decorative generated image on the "${g.screen}" section is off: ${g.readability.reason}.`);
  }
  job.status = 'ready'; job.stage = undefined; await save(job);
  return job;
}

/**
 * What keeps a finished splash page from a customer: a failed or stopped job, a rendered review that did not run or found
 * broken output, and the checks' blocking findings (wrong or non-compliant content). Missing facts, accessibility notes
 * and design notes are for staff and never hold a preview back.
 */
export function splashBlocking(job: SplashJob): string[] {
  if (job.status === 'failed' || job.status === 'stopped') return [`generation ${job.status}: ${job.error ?? 'unknown'}`];
  if (job.status !== 'ready') return [`not finished (${job.status})`];
  const out: string[] = [];
  if (!job.review?.ran) out.push('the rendered review (credits, links, overflow) did not run');
  else out.push(...job.review.problems.map((p) => `rendered review: ${p}`));
  if (!job.qa) out.push('the final checks did not run');
  else out.push(...(job.qa.blocking ?? []).map((b) => `check: ${b}`));
  return out;
}

/** the page as served: compiled, then Google photos (with credits) and Google content filled live */
export async function splashPage(job: SplashJob, opts: { mode?: 'preview' | 'live'; canonical?: string; imageBase?: string; page?: string; /** the readability check only: every generated image on, no scrim */ assessGenerated?: boolean } = {}): Promise<string> {
  if (!job.code || !job.plan || !job.input) throw new Error('This splash page has not been made yet.');
  const html = compileSplash(job.code, job.plan, job.input, { id: job.id, mode: opts.mode ?? 'preview', canonical: opts.canonical, quoteAction: `/api/splash/${job.id}/quote`, imageBase: opts.imageBase ?? config.publicBaseUrl, fontFaces: job.fonts?.faces, deadLinks: job.qa?.deadLinks, kit: !!job.kit, kitVersion: job.kit, heroComposition: (job.kit ?? 0) >= HERO_COMP_KIT ? job.heroComposition : undefined, page: opts.page, pages: job.sitePages, pageHref: (slug) => splashPreviewPath(job.id, slug) });
  const withPhotos = await fillListingPhotos(html, { page: splashPreviewPath(job.id, opts.page) });
  const team = (job.plan.fact_sheet.find((f) => f.field === 'team')?.value as string[] | undefined)?.map((t) => t.split(' | ')[0]) ?? [];
  const live = isSiteOnly(job.placeId) ? null : await liveListing(job.placeId).catch(() => null);
  const filled = await fillGoogleSlots(withPhotos, live, { names: team, hideReviews: job.plan.trade.row === 'counseling', hideEmpty: (job.kit ?? 0) >= BALANCED_SPLIT_KIT });
  const base = opts.imageBase ?? config.publicBaseUrl;
  if ((job.kit ?? 0) < GENERATED_GROUND_KIT) return filled;
  // a generated image is shown only once Roger's readability check passed it (with its scrim); until then, or when the
  // check turned it off, the section keeps its own CSS ground
  const shown = (job.generated ?? []).filter((g) => opts.assessGenerated || (g.readability?.checked && !g.readability.off));
  return withGeneratedGrounds(filled, shown.map((g) => ({ asset: g.asset, screen: g.screen, url: `${base}/api/splash/${job.id}/generated/${g.asset}.webp`, ...(opts.assessGenerated ? {} : { scrim: scrimCss(g.readability!.scrim) }) })));
}

/** each generated image's readability, measured on the page as served (no AI); the decisions are kept on the job */
export async function checkGeneratedGrounds(job: SplashJob): Promise<void> {
  if ((job.kit ?? 0) < GENERATED_GROUND_KIT || !job.generated?.length) return;
  const html = await splashPage(job, { assessGenerated: true });
  const serve = async (url: string) => {
    const gen = /\/api\/splash\/(sp_[a-f0-9]{16})\/generated\/([a-z0-9_-]+)\.webp/i.exec(url);
    if (gen) { const d = await studioDocs.get<{ data: string; type: string }>('splash-generated', `${gen[1]}_${gen[2]}`); return d ? { body: Buffer.from(d.data, 'base64'), type: d.type } : undefined; }
    const font = /\/api\/splash\/fonts\/([a-f0-9]{24})\.woff2/.exec(url);
    if (font) { const b = await fontFile(font[1]); return b ? { body: b, type: 'font/woff2' } : undefined; }
    return undefined;
  };
  for (const g of job.generated) g.readability = await assessGroundReadability(html, g.screen, { serve });
}

/** the spec's output for a finished page: the page as served now (Google content filled live) and its checks */
export async function splashOutput(job: SplashJob, opts: { mode?: 'preview' | 'live'; canonical?: string } = {}) {
  if (!job.code || !job.plan) throw new Error('This splash page has not been made yet.');
  const html = await splashPage(job, opts);
  const ld = load(html)('script[type="application/ld+json"]').first().text();
  return {
    trade: { row: job.plan.trade.row, confidence: job.plan.trade.confidence },
    fact_sheet: job.plan.fact_sheet,
    open_questions: job.plan.open_questions,
    screen_plan: job.plan.screen_plan.screens.map((s) => ({ screen: s.screen, content: s.content })),
    design_tokens: job.code.design_tokens,
    html,
    jsonld: ld ? JSON.parse(ld) : {},
    qa: { passed: job.qa?.passed ?? [], fixed: job.qa?.fixed ?? [], needs_human: job.qa?.needs_human ?? (job.qa ? [] : ['The final checks have not run on this page.']) },
  };
}

/** a quote or appointment request from a splash page: kept for the owner and the Roger dashboard */
export interface SplashLead {
  id: string; jobId: string; placeId: string; at: string; fields: Record<string, string>; photoId?: string; photoNote?: string;
  /** sent to the owner's conversation (delivered: it left this server through their channel) */
  owner?: { from: string; at: string; delivered: boolean; note?: string };
}
export const getSplashLead = (id: string) => studioDocs.get<SplashLead>('splash-leads', id);
export const leadPhotoPath = (photoId: string) => `/api/splash/lead-photos/${photoId}`;

/** the owner's message for a quote or appointment request: who, how to reach them, what they need */
export function leadMessage(lead: SplashLead, opts: { origin?: string; appointment?: boolean } = {}): { text: string; image?: string } {
  const f = lead.fields;
  const lines = [
    `New ${opts.appointment ? 'appointment request' : 'quote request'} from your website: ${f.name}, ${f.phone}.`,
    f.need ? `They need: ${f.need}` : '', f.time ? `Preferred time: ${f.time}` : '', f.zip ? `ZIP: ${f.zip}` : '',
    lead.photoId ? 'They sent a photo.' : '',
  ].filter(Boolean);
  return { text: lines.join('\n'), ...(lead.photoId && opts.origin ? { image: `${opts.origin}${leadPhotoPath(lead.photoId)}` } : {}) };
}
/**
 * The visitor's photo of the job (quote requests only, never for a health trade): turned upright, at most 1600 px,
 * re-encoded so nothing of the camera's metadata (location, device) is kept, and stored apart from the lead.
 */
export async function saveSplashLead(jobId: string, body: Record<string, unknown>, photo?: { buffer: Buffer; mimetype: string }): Promise<SplashLead | undefined> {
  const job = await getSplashJob(jobId);
  if (!job) return undefined;
  const fields: Record<string, string> = {};
  for (const k of ['name', 'phone', 'zip', 'need', 'time']) if (typeof body[k] === 'string' && body[k]) fields[k] = String(body[k]).slice(0, 1000);
  if (!fields.name || !fields.phone) return undefined;
  const lead: SplashLead = { id: `ld_${randomBytes(8).toString('hex')}`, jobId, placeId: job.placeId, at: new Date().toISOString(), fields };
  if (photo?.buffer.length) {
    if (job.plan && minimalContact(tradeRow(job.plan.trade.row))) lead.photoNote = 'a photo was sent and not kept (health trade)';
    else {
      const data = /^image\//.test(photo.mimetype) ? await sharp(photo.buffer, { limitInputPixels: 80_000_000 }).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer().catch(() => undefined) : undefined;
      if (data) { lead.photoId = `lp_${randomBytes(8).toString('hex')}`; await studioDocs.put('splash-lead-photos', lead.photoId, { id: lead.photoId, leadId: lead.id, type: 'image/jpeg', data: data.toString('base64') }); }
      else lead.photoNote = 'the file sent was not a photo';
    }
  }
  await studioDocs.put('splash-leads', lead.id, lead);
  return lead;
}
