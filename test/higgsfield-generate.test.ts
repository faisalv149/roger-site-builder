import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { generateOnce, SmokeStop } from '../scripts/higgsfield/client.js';

const ID = 'kid_TESTONLY_1234', SECRET = 'sec_TESTONLY_abcdef987654';
const env = { HIGGSFIELD_API_KEY: `${ID}:${SECRET}` };
const png = await sharp({ create: { width: 2048, height: 878, channels: 3, background: '#2a2a30' } }).png().toBuffer();

function fake(usd: number) {
  const calls: string[] = [];
  let polls = 0;
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input); calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url === 'https://cdn.example/g.png') return new Response(png, { status: 200 });
    if (url.includes('/estimate/')) return reply(200, { usd: String(usd) });
    if (url.includes('/requests/')) return reply(200, ++polls < 2 ? { status: 'in_progress' } : { status: 'completed', images: [{ url: 'https://cdn.example/g.png' }] });
    return reply(200, { status: 'queued', request_id: 'req-9' });
  }) as typeof fetch;
  return { f, calls };
}
const body = { prompt: 'Abstract amber light on charcoal. Abstract only. No people.', aspect_ratio: '21:9', resolution: '2k', prompt_extend: false };

test('generateOnce: estimated, then exactly one image submitted, polled and downloaded; no video; the URL is not returned', async () => {
  const api = fake(0.015);
  const r = await generateOnce({ env, fetch: api.f, endpoint: 'z-image/turbo', body, maxUsd: 1.5, sleep: async () => undefined });
  assert.deepEqual([r.width, r.height, r.format, r.estimated_usd, r.request_id], [2048, 878, 'png', 0.015, 'req-9']);
  assert.equal(api.calls.filter((c) => c === 'POST https://api.higgsfield.ai/estimate/z-image/turbo').length, 1);
  assert.equal(api.calls.filter((c) => c === 'POST https://api.higgsfield.ai/z-image/turbo').length, 1, 'one submit');
  assert.ok(api.calls.every((c) => !/video|dop|kling|seedance/i.test(c)));
  assert.ok(!JSON.stringify({ ...r, buffer: undefined }).includes('cdn.example'));
});

test('generateOnce: over what is left of the cap, it stops before any submit', async () => {
  const api = fake(0.4);
  await assert.rejects(generateOnce({ env, fetch: api.f, endpoint: 'z-image/turbo', body, maxUsd: 0.2, sleep: async () => undefined }), (e: unknown) => e instanceof SmokeStop && e.kind === 'cost');
  assert.deepEqual(api.calls, ['POST https://api.higgsfield.ai/estimate/z-image/turbo']);
});
