import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { CANDIDATES, credentials, runSmoke, SmokeStop, SETUP_MESSAGE } from '../scripts/higgsfield/client.js';

// a fake key: the tests check it never appears in any message or file
const ID = 'kid_TESTONLY_1234', SECRET = 'sec_TESTONLY_abcdef987654';
const env = { HIGGSFIELD_API_KEY: `${ID}:${SECRET}` };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hf-smoke-'));
const png = await sharp({ create: { width: 2048, height: 1152, channels: 3, background: '#203050' } }).png().toBuffer();

/** a fake Higgsfield: estimates per endpoint, one job that runs queued → in_progress → its end state */
function fakeApi(o: { estimates?: Record<string, number | null>; estimateStatus?: number; submitStatus?: number; end?: string; echoAuth?: boolean } = {}) {
  const calls: { method: string; url: string; body?: string; auth?: string }[] = [];
  let polls = 0;
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? 'GET';
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
    calls.push({ method, url, body: init?.body as string | undefined, auth });
    if (url === 'https://cdn.example/out.png') return new Response(png, { status: 200, headers: { 'content-type': 'image/png' } });
    if (url.includes('/estimate/')) {
      if (o.estimateStatus) return reply(o.estimateStatus, { detail: o.echoAuth ? `Invalid credentials for ${auth}` : 'Invalid credentials' });
      const ep = url.split('/estimate/')[1], usd = (o.estimates ?? { 'z-image/turbo': 0.02, 'alibaba/qwen-image-3/text-to-image': 0.035, 'higgsfield-ai/soul/standard': 0.06 })[ep];
      return usd === null || usd === undefined ? reply(422, { detail: 'unsupported parameters' }) : reply(200, { usd: String(usd) });
    }
    if (url.includes('/requests/')) { polls++; return reply(200, polls === 1 ? { status: 'in_progress', request_id: 'req-1' } : o.end === 'completed' || !o.end ? { status: 'completed', request_id: 'req-1', images: [{ url: 'https://cdn.example/out.png' }] } : { status: o.end, request_id: 'req-1', error: o.end === 'failed' ? 'model error' : null }); }
    if (o.submitStatus) return reply(o.submitStatus, { detail: 'Insufficient balance' });
    return reply(200, { status: 'queued', request_id: 'req-1', status_url: 'https://api.higgsfield.ai/requests/req-1/status' });
  }) as typeof fetch;
  return { f, calls };
}
const opts = (f: typeof fetch, outDir = tmp()) => ({ env, fetch: f, outDir, sleep: async () => undefined });
const leaks = (s: string) => s.includes(SECRET) || s.includes(ID);
async function stop(p: Promise<unknown>): Promise<SmokeStop> { try { await p; } catch (e) { assert.ok(e instanceof SmokeStop, String(e)); return e; } assert.fail('expected a stop'); }

test('no key, half a key, or a key in two parts: a clear setup message, never the value', async () => {
  const none = await stop(runSmoke({ env: {}, outDir: tmp(), fetch: fakeApi().f }));
  assert.equal(none.kind, 'setup');
  assert.equal(none.message, SETUP_MESSAGE);
  assert.match(none.message, /HIGGSFIELD_API_KEY=<key id>:<key secret>/);
  assert.match(none.message, /\.env \(gitignored\)/);
  const half = await stop(runSmoke({ env: { HIGGSFIELD_API_KEY: SECRET }, outDir: tmp(), fetch: fakeApi().f }));
  assert.equal(half.kind, 'setup');
  assert.ok(!leaks(half.message));
  assert.equal(credentials({ HIGGSFIELD_KEY_ID: ID, HIGGSFIELD_KEY_SECRET: SECRET }).header, `Key ${ID}:${SECRET}`, 'the documented header, not Bearer');
  assert.equal(credentials({ HIGGSFIELD_API_KEY: ` "${ID}:${SECRET}" ` }).header, `Key ${ID}:${SECRET}`);
});

test('authentication is checked first, by the estimate; a rejected key stops before any image request and is never echoed', async () => {
  const api = fakeApi({ estimateStatus: 401, echoAuth: true });
  const s = await stop(runSmoke(opts(api.f)));
  assert.equal(s.kind, 'auth');
  assert.ok(!leaks(s.message), 'the key is redacted even when the server echoes it');
  assert.match(s.message, /\[redacted\]/);
  assert.equal(api.calls.length, 1);
  assert.match(api.calls[0].url, /\/estimate\//);
  assert.equal(api.calls[0].auth, `Key ${ID}:${SECRET}`);
});

test('the cheapest estimated candidate is chosen; one that cannot be estimated is skipped; over the cap nothing is generated', async () => {
  const api = fakeApi({ estimates: { 'z-image/turbo': null, 'alibaba/qwen-image-3/text-to-image': 0.05, 'higgsfield-ai/soul/standard': 0.03 } });
  const r = await runSmoke(opts(api.f));
  assert.equal(r.endpoint, 'higgsfield-ai/soul/standard');
  assert.equal(r.estimate.usd, 0.03);
  assert.match(r.estimate.candidates[0].error ?? '', /HTTP 422/);
  const dear = fakeApi({ estimates: { 'z-image/turbo': 0.9, 'alibaba/qwen-image-3/text-to-image': 0.8, 'higgsfield-ai/soul/standard': 0.7 } });
  const s = await stop(runSmoke({ ...opts(dear.f), maxUsd: 0.25 }));
  assert.equal(s.kind, 'cost');
  assert.ok(dear.calls.every((c) => c.url.includes('/estimate/')), 'no image was requested');
});

test('an empty balance (403 on submit) stops with a setup message; no file is written', async () => {
  const dir = tmp();
  const s = await stop(runSmoke({ ...opts(fakeApi({ submitStatus: 403 }).f, dir) }));
  assert.equal(s.kind, 'balance');
  assert.match(s.message, /balance/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('one still image: estimated, submitted once, polled, downloaded and recorded (model, cost, size, time, path)', async () => {
  const dir = tmp(), api = fakeApi();
  const r = await runSmoke(opts(api.f, dir));
  assert.equal(r.model, 'Z-Image Turbo');
  assert.deepEqual([r.image.width, r.image.height, r.image.format], [2048, 1152, 'png']);
  assert.equal(r.cost_usd.estimated, 0.02);
  assert.ok(r.timing_ms.total >= r.timing_ms.generation && r.timing_ms.generation >= 0);
  assert.ok(fs.existsSync(path.join(dir, 'hero-test.png')));
  const submits = api.calls.filter((c) => c.method === 'POST' && !c.url.includes('/estimate/'));
  assert.equal(submits.length, 1, 'exactly one image request');
  assert.equal(submits[0].url, 'https://api.higgsfield.ai/z-image/turbo');
  assert.deepEqual(JSON.parse(submits[0].body!), CANDIDATES[0].body);
  assert.ok(api.calls.every((c) => !/video|dop|kling|seedance|image2video|text2video/i.test(c.url)), 'no video endpoint');
  const saved = fs.readFileSync(path.join(dir, 'result.json'), 'utf8');
  assert.ok(!leaks(saved), 'the record holds no key');
  assert.ok(!saved.includes('cdn.example'), 'the signed output URL is not recorded');
  // one test image only: running again stops unless asked
  const again = await stop(runSmoke(opts(fakeApi().f, dir)));
  assert.equal(again.kind, 'already-done');
});

test('a failed or nsfw result stops clearly and writes nothing', async () => {
  for (const end of ['failed', 'nsfw']) {
    const dir = tmp();
    const s = await stop(runSmoke(opts(fakeApi({ end }).f, dir)));
    assert.equal(s.kind, 'generation');
    assert.match(s.message, new RegExp(`ended "${end}"`));
    assert.deepEqual(fs.readdirSync(dir), []);
  }
});
