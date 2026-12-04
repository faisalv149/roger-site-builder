// V2 is off by default: no V2 route, no open preview path, and the simulator's other intakes keep their endpoints.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-v2-off-'));
Object.assign(process.env, { MOCK: '1', CLAUDE_CLI: '0', ANTHROPIC_API_KEY: '', DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out'), ROGER_NO_LISTEN: '1', STUDIO_PASSWORD: 'pw', ROGER_BETA: '' });
delete process.env.ROGER_V2;
const { default: app } = await import('../src/server.js');
const server = app.listen(0);
const BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
test.after(() => server.close());
const auth = { authorization: `Basic ${Buffer.from('roger:pw').toString('base64')}` };

test('flag off: the V2 routes do not exist, and the private preview path is not open', async () => {
  assert.equal((await fetch(`${BASE}/api/v2/inbound`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{"from":"imsg-x","text":"hi"}' })).status, 404);
  assert.equal((await fetch(`${BASE}/api/v2/conversations/imsg-x`, { headers: auth })).status, 404);
  assert.equal((await fetch(`${BASE}/v2/p/${'a'.repeat(32)}`)).status, 401, 'without V2 the path is not open: the staff password applies');
  assert.equal((await fetch(`${BASE}/v2/p/${'a'.repeat(32)}`, { headers: auth })).status, 404);
});

test('the simulator: the normal and custom intakes keep their endpoints; only ?intake=v2 uses the V2 ones', () => {
  const js = fs.readFileSync(path.join(process.cwd(), 'public/imessage/imessage.js'), 'utf8');
  assert.match(js, /const INBOUND = V2 \? '\/api\/v2\/inbound' : '\/api\/imessage\/inbound';/);
  assert.match(js, /\$\{V2 \? '\/api\/v2\/conversations\/' : '\/api\/conversations\/'\}/);
  assert.match(js, /\.\.\.\(INTAKE && !V2 \? \{ intake: INTAKE \} : \{\}\)/, 'the custom intake still sends intake=custom');
});
