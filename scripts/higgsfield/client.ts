/**
 * Higgsfield image API smoke test (one still image, no video). Kept apart from Roger's customer generation and
 * deployment: nothing in src/ imports this, and it writes only under out/higgsfield-smoke/.
 *
 * From the official docs (docs.higgsfield.ai, read 2026-11-26):
 * - base https://api.higgsfield.ai; header `Authorization: Key <key id>:<key secret>` (not Bearer)
 * - POST /estimate/{endpoint_id} with the generation body returns {"usd": "…"} for the authenticated account. It needs
 *   valid credentials, so it is also the authentication check (there is no account, balance or pricing endpoint, and
 *   the docs publish no per-image prices: the cheapest model is found by estimating each candidate)
 * - POST /{endpoint_id} submits a job: {status, request_id, status_url, cancel_url}; GET /requests/{id}/status until
 *   completed | failed | nsfw | canceled; the image is images[0].url (kept 7 days)
 * - 401 invalid credentials; 403 insufficient balance (or a disabled key); failed and nsfw requests are not charged
 *
 * The key is never printed or written: every message and file passes through redact().
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

export const HIGGSFIELD_BASE = 'https://api.higgsfield.ai';

/** a hero background with nothing real in it: no people, premises, products, text or logos */
export const SMOKE_PROMPT = 'Abstract website hero background, wide 16:9 composition: a soft diagonal gradient from deep navy to warm amber, subtle paper grain, a few gentle overlapping geometric shapes, calm open space on the left for text. No text, no letters, no logos, no people, no buildings, no products.';

/** hero-capable still-image candidates (16:9, at least about 1920 px wide), cheapest chosen by estimate */
export interface Candidate { endpoint: string; model: string; body: Record<string, unknown> }
export const CANDIDATES: Candidate[] = [
  { endpoint: 'z-image/turbo', model: 'Z-Image Turbo', body: { prompt: SMOKE_PROMPT, resolution: '2k', aspect_ratio: '16:9', prompt_extend: false } },
  { endpoint: 'alibaba/qwen-image-3/text-to-image', model: 'Qwen Image 3', body: { prompt: SMOKE_PROMPT, resolution: '2k', aspect_ratio: '16:9', prompt_extend: false, enable_thinking: false } },
  { endpoint: 'higgsfield-ai/soul/standard', model: 'SOUL (standard)', body: { prompt: SMOKE_PROMPT, resolution: '1080p', aspect_ratio: '16:9', batch_size: 1 } },
];

export class SmokeStop extends Error {
  constructor(readonly kind: 'setup' | 'auth' | 'balance' | 'cost' | 'already-done' | 'api' | 'generation' | 'timeout', message: string) { super(message); }
}

export const SETUP_MESSAGE = [
  'Higgsfield is not set up for the smoke test: no complete API key was found.',
  '1. Create an API key in the Higgsfield Console (console.higgsfield.ai). A key has a key ID and a secret.',
  '2. Add it to roger-site-builder/.env (gitignored), as one line:',
  '     HIGGSFIELD_API_KEY=<key id>:<key secret>',
  '   or as two lines: HIGGSFIELD_KEY_ID=<key id> and HIGGSFIELD_KEY_SECRET=<key secret>',
  '3. Make sure the account has a balance (the console shows it), then run: npx tsx scripts/higgsfield-smoke.ts',
].join('\n');

/** the Authorization header from the environment, or a setup stop (the value itself is never shown) */
export function credentials(env: Record<string, string | undefined>): { header: string; secrets: string[] } {
  const clean = (v?: string) => (v ?? '').trim().replace(/^["']|["']$/g, '');
  const whole = clean(env.HIGGSFIELD_API_KEY);
  const [id, secret] = whole ? [whole.slice(0, whole.indexOf(':')), whole.slice(whole.indexOf(':') + 1)] : [clean(env.HIGGSFIELD_KEY_ID), clean(env.HIGGSFIELD_KEY_SECRET)];
  if (whole && !whole.includes(':')) throw new SmokeStop('setup', `${SETUP_MESSAGE}\n(HIGGSFIELD_API_KEY is set but is not "<key id>:<key secret>": the secret part is missing.)`);
  if (!id || !secret) throw new SmokeStop('setup', SETUP_MESSAGE);
  return { header: `Key ${id}:${secret}`, secrets: [`${id}:${secret}`, secret, id].filter((s) => s.length >= 6) };
}

/** text with every key part replaced (for anything printed or saved) */
export const redact = (text: string, secrets: string[]) => secrets.reduce((t, s) => t.split(s).join('[redacted]'), text);

type Fetch = typeof fetch;

/**
 * A price lookup for planning (the Art Director's Higgsfield briefs): POST /estimate/{endpoint} only. It can never
 * generate anything: the only URL it builds is the estimate URL. Null when there is no complete key.
 */
export function higgsfieldEstimator(env: Record<string, string | undefined>, f: Fetch = fetch): ((endpoint: string, body: Record<string, unknown>) => Promise<number | null>) | null {
  let auth: ReturnType<typeof credentials>;
  try { auth = credentials(env); } catch { return null; }
  return async (endpoint, body) => {
    if (!/^[a-z0-9-]+(?:\/[a-z0-9.-]+)*$/i.test(endpoint)) throw new Error('not a model endpoint id');
    const res = await f(`${HIGGSFIELD_BASE}/estimate/${endpoint}`, { method: 'POST', headers: { Authorization: auth.header, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    const text = await res.text();
    if (res.status === 401) throw new Error('Higgsfield rejected the API key (HTTP 401)');
    if (!res.ok) throw new Error(redact(`HTTP ${res.status}: ${text.slice(0, 160)}`, auth.secrets));
    const usd = Number((JSON.parse(text) as { usd?: unknown }).usd);
    return Number.isFinite(usd) ? usd : null;
  };
}
export interface SmokeOpts {
  env: Record<string, string | undefined>;
  fetch?: Fetch;
  /** where results go (default out/higgsfield-smoke) */
  outDir: string;
  /** most one test image may cost (USD); default 0.25 or HIGGSFIELD_SMOKE_MAX_USD */
  maxUsd?: number;
  /** allow a second image when one was already made */
  again?: boolean;
  sleep?: (ms: number) => Promise<void>;
  pollMs?: number; timeoutMs?: number;
  log?: (line: string) => void;
}
export interface SmokeResult {
  status: 'completed';
  model: string; endpoint: string; request: Record<string, unknown>;
  estimate: { usd: number; candidates: { endpoint: string; model: string; usd?: number; error?: string }[]; cap_usd: number };
  cost_usd: { estimated: number; note: string };
  image: { path: string; width: number; height: number; format: string; bytes: number };
  timing_ms: { auth_and_estimate: number; generation: number; download: number; total: number };
  request_id: string; at: string;
}

type Api = ReturnType<typeof apiCaller>;
/** authenticated calls to the Higgsfield API, every reply's text with the key taken out */
function apiCaller(env: Record<string, string | undefined>, f: Fetch) {
  const { header, secrets } = credentials(env);
  const call = async (method: 'GET' | 'POST', url: string, body?: unknown, extra: Record<string, string> = {}) => {
    const res = await f(url, { method, headers: { Authorization: header, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    let json: unknown; try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, json: json as Record<string, unknown> | undefined, text: redact(text.slice(0, 400), secrets) };
  };
  const detail = (r: { json?: Record<string, unknown>; text: string }) => redact(typeof r.json?.detail === 'string' ? r.json.detail : JSON.stringify(r.json?.detail ?? r.text), secrets);
  return { call, detail, secrets, f };
}
/** an estimate's refusals as setup stops (the estimate needs valid credentials, so it is also the authentication check) */
function estimateStops(r: { status: number; json?: Record<string, unknown>; text: string }, api: Api): void {
  if (r.status === 401) throw new SmokeStop('auth', `Higgsfield rejected the API key (HTTP 401: ${api.detail(r)}). Check HIGGSFIELD_API_KEY in .env: it must be "<key id>:<key secret>" from console.higgsfield.ai.`);
  if (r.status === 403) throw new SmokeStop('balance', `Higgsfield refused the request (HTTP 403: ${api.detail(r)}). The account balance may be empty or the key disabled: add funds or check the key in console.higgsfield.ai, then run again.`);
}
/** ONE image: submitted once (an idempotency key, so a resent submit can never make a second), polled, downloaded */
async function submitAndDownload(api: Api, endpoint: string, body: Record<string, unknown>, o: { sleep?: (ms: number) => Promise<void>; pollMs?: number; timeoutMs?: number; log?: (l: string) => void }) {
  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const sub = await api.call('POST', `${HIGGSFIELD_BASE}/${endpoint}`, body, { 'Idempotency-Key': crypto.randomUUID() });
  if (sub.status === 401) throw new SmokeStop('auth', `Higgsfield rejected the API key on submit (HTTP 401: ${api.detail(sub)}).`);
  if (sub.status === 403) throw new SmokeStop('balance', `Higgsfield refused the image request (HTTP 403: ${api.detail(sub)}): the balance is likely insufficient. Add funds in console.higgsfield.ai; nothing was charged.`);
  const requestId = String(sub.json?.request_id ?? '');
  if (sub.status >= 300 || !requestId) throw new SmokeStop('api', `The image request was not accepted (HTTP ${sub.status}: ${api.detail(sub)}).`);
  o.log?.(`submitted ${endpoint}: ${requestId}`);
  let st = sub;
  const t1 = Date.now(), deadline = t1 + (o.timeoutMs ?? 240_000);
  while (!['completed', 'failed', 'nsfw', 'canceled'].includes(String(st.json?.status))) {
    if (Date.now() > deadline) throw new SmokeStop('timeout', `The image was not ready in time (request ${requestId}, last status "${st.json?.status}"). It was not resubmitted; check it in the console.`);
    await sleep(o.pollMs ?? 2000);
    st = await api.call('GET', `${HIGGSFIELD_BASE}/requests/${requestId}/status`);
    if (st.status >= 300) throw new SmokeStop('api', `Checking request ${requestId} failed (HTTP ${st.status}: ${api.detail(st)}).`);
  }
  if (st.json?.status !== 'completed') throw new SmokeStop('generation', `The image request ended "${st.json?.status}"${st.json?.error ? `: ${redact(String(st.json.error), api.secrets)}` : ''}. Failed and nsfw requests are not charged.`);
  const url = (st.json?.images as { url?: string }[] | undefined)?.[0]?.url;
  if (!url) throw new SmokeStop('api', `Request ${requestId} completed without an image URL.`);
  const t2 = Date.now();
  const img = await api.f(url);
  if (!img.ok) throw new SmokeStop('api', `Downloading the image failed (HTTP ${img.status}).`);
  const buf = Buffer.from(await img.arrayBuffer());
  const meta = await sharp(buf).metadata();
  return { buf, meta, requestId, generationMs: t2 - t1, downloadMs: Date.now() - t2 };
}

/** one smoke run: authenticate and estimate, generate ONE still image, download it, record it */
export async function runSmoke(o: SmokeOpts): Promise<SmokeResult> {
  const t0 = Date.now();
  const log = o.log ?? (() => undefined);
  const cap = o.maxUsd ?? Number(o.env.HIGGSFIELD_SMOKE_MAX_USD ?? 0.25);
  // one test image only: a finished run is not repeated unless asked
  const done = path.join(o.outDir, 'result.json');
  if (fs.existsSync(done) && !o.again) throw new SmokeStop('already-done', `A smoke-test image was already made (${done}). Run with --again to make another.`);
  const api = apiCaller(o.env, o.fetch ?? fetch);

  // 1. authentication and cost: estimate each candidate
  const candidates: SmokeResult['estimate']['candidates'] = [];
  for (const c of CANDIDATES) {
    const r = await api.call('POST', `${HIGGSFIELD_BASE}/estimate/${c.endpoint}`, c.body);
    estimateStops(r, api);
    const usd = Number(r.json?.usd);
    if (r.status === 200 && Number.isFinite(usd)) candidates.push({ endpoint: c.endpoint, model: c.model, usd });
    else candidates.push({ endpoint: c.endpoint, model: c.model, error: `HTTP ${r.status}: ${api.detail(r).slice(0, 160)}` });
    log(`estimate ${c.endpoint}: ${candidates.at(-1)!.usd !== undefined ? `$${usd}` : candidates.at(-1)!.error}`);
  }
  const priced = candidates.filter((c) => c.usd !== undefined).sort((a, b) => a.usd! - b.usd!);
  if (!priced.length) throw new SmokeStop('api', `No candidate model could be estimated: ${candidates.map((c) => `${c.endpoint} (${c.error})`).join('; ')}`);
  const pick = priced[0], chosen = CANDIDATES.find((c) => c.endpoint === pick.endpoint)!;
  if (pick.usd! > cap) throw new SmokeStop('cost', `The cheapest candidate (${pick.model}) is estimated at $${pick.usd}, above the smoke-test cap of $${cap}. Nothing was generated. Raise HIGGSFIELD_SMOKE_MAX_USD to allow it.`);
  const t1 = Date.now();

  // 2. one still image; 3. download it, measure it, record it (the signed output URL is not recorded)
  const g = await submitAndDownload(api, chosen.endpoint, chosen.body, o);
  fs.mkdirSync(o.outDir, { recursive: true });
  const file = path.join(o.outDir, `hero-test.${g.meta.format === 'jpeg' ? 'jpg' : g.meta.format ?? 'bin'}`);
  fs.writeFileSync(file, g.buf);
  const result: SmokeResult = {
    status: 'completed', model: chosen.model, endpoint: chosen.endpoint, request: chosen.body,
    estimate: { usd: pick.usd!, candidates, cap_usd: cap },
    cost_usd: { estimated: pick.usd!, note: "the account's own estimate before submitting; the API returns no final charge, so check the console for the billed amount" },
    image: { path: path.relative(process.cwd(), file).split(path.sep).join('/'), width: g.meta.width ?? 0, height: g.meta.height ?? 0, format: g.meta.format ?? 'unknown', bytes: g.buf.length },
    timing_ms: { auth_and_estimate: t1 - t0, generation: g.generationMs, download: g.downloadMs, total: Date.now() - t0 },
    request_id: g.requestId, at: new Date().toISOString(),
  };
  fs.writeFileSync(done, redact(JSON.stringify(result, null, 2), api.secrets));
  return result;
}

/**
 * ONE image for a planned request (e.g. an Art Director's abstract section ground): estimated first (which also checks
 * the key), refused before any submit when the estimate is over maxUsd, then submitted once and downloaded. The caller
 * decides where the bytes go; nothing is written here and the output URL is not returned.
 */
export async function generateOnce(o: { env: Record<string, string | undefined>; endpoint: string; body: Record<string, unknown>; maxUsd: number; fetch?: Fetch; sleep?: (ms: number) => Promise<void>; pollMs?: number; timeoutMs?: number; log?: (l: string) => void }) {
  const t0 = Date.now();
  const api = apiCaller(o.env, o.fetch ?? fetch);
  const est = await api.call('POST', `${HIGGSFIELD_BASE}/estimate/${o.endpoint}`, o.body);
  estimateStops(est, api);
  const usd = Number(est.json?.usd);
  if (est.status !== 200 || !Number.isFinite(usd)) throw new SmokeStop('api', `The request could not be estimated (HTTP ${est.status}: ${api.detail(est).slice(0, 160)}); nothing was generated.`);
  if (usd > o.maxUsd) throw new SmokeStop('cost', `The image is estimated at $${usd}, above what is left of the cap ($${o.maxUsd.toFixed(3)}). Nothing was generated.`);
  const t1 = Date.now();
  const g = await submitAndDownload(api, o.endpoint, o.body, o);
  return { buffer: g.buf, width: g.meta.width ?? 0, height: g.meta.height ?? 0, format: g.meta.format ?? 'unknown', estimated_usd: usd, request_id: g.requestId, timing_ms: { estimate: t1 - t0, generation: g.generationMs, download: g.downloadMs, total: Date.now() - t0 } };
}
