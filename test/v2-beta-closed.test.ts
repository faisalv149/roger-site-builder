// On a beta deploy (ROGER_BETA=1) V2 stays unreachable even with ROGER_V2=1: the beta's allowlist is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-v2-beta-'));
Object.assign(process.env, { MOCK: '1', CLAUDE_CLI: '0', ANTHROPIC_API_KEY: '', DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out'), ROGER_NO_LISTEN: '1', ROGER_BETA: '1', ROGER_V2: '1', STUDIO_PASSWORD: 'pw' });
const { default: app } = await import('../src/server.js');
const server = app.listen(0);
const BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
test.after(() => server.close());

test('beta + V2 flag: /api/v2 and /v2/p are not part of the beta', async () => {
  const auth = { authorization: `Basic ${Buffer.from('roger:pw').toString('base64')}` };
  assert.equal((await fetch(`${BASE}/api/v2/inbound`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{"from":"imsg-x","text":"hi"}' })).status, 404);
  assert.equal((await fetch(`${BASE}/v2/p/${'a'.repeat(32)}`)).status, 404);
  assert.equal((await fetch(`${BASE}/api/health`)).status, 200, 'the beta itself still serves');
});
