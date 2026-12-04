// The V2 site (ROGER_V2=1, ROGER_V2_SITE=1, ROGER_V2_LIVE=1): only V2 is served; a client uses a private invite link
// (no staff password); a business Roger has not researched is found on Google, confirmed, researched, then designed;
// invite limits apply. Mock Google listings, no Claude or website call (the research job is a stand-in).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-v2-site-'));
Object.assign(process.env, { MOCK: '1', CLAUDE_CLI: '0', ANTHROPIC_API_KEY: '', GOOGLE_MAPS_API_KEY: '', DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out'), ROGER_NO_LISTEN: '1',
  ROGER_V2: '1', ROGER_V2_SITE: '1', ROGER_V2_LIVE: '1', ROGER_V2_INVITES: '1', STUDIO_PASSWORD: 'pw', ROGER_PUBLIC_ORIGIN: 'https://v2.example' });
delete process.env.ROGER_BETA; delete process.env.ROGER_WORKER;

const { default: app } = await import('../src/server.js');
const R = await import('../src/v2/research.js');
const D = await import('../src/v2/design.js');
const { getRun } = await import('../src/v2/builds.js');
const { getInvite } = await import('../src/beta.js');
(await import('../src/v2/photo-labels.js')).v2PhotoLookDeps.look = async () => { throw new Error('no photo look in tests'); };
D.setV2Transport(null); // no design call in this test: a build that starts fails plainly
const server = app.listen(0);
const BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
test.after(() => server.close());
const staff = { authorization: `Basic ${Buffer.from('roger:pw').toString('base64')}` };
const json = { 'content-type': 'application/json' };

// the research job: a stand-in whose outcome each test sets
let jobOutcome: { status: string; businessKey?: string; error?: string } = { status: 'running' };
Object.assign(R.v2ResearchDeps, {
  startStudioJob: async () => ({ id: 'sj_test' }),
  getStudioJob: async () => ({ id: 'sj_test', ...jobOutcome }),
  resumeIfStale: async (j: unknown) => j,
});

test('the V2 site serves V2 only, and its staff pages need the staff password', async () => {
  assert.equal((await fetch(`${BASE}/api/studio/jobs`, { headers: staff })).status, 404, 'the old Studio is not part of the V2 site');
  assert.equal((await fetch(`${BASE}/api/imessage/inbound`, { method: 'POST', headers: { ...staff, ...json }, body: '{}' })).status, 404);
  const root = await fetch(`${BASE}/`, { redirect: 'manual', headers: staff });
  assert.equal(root.headers.get('location'), '/app/v2.html', 'staff land on the V2 dashboard');
  assert.equal((await fetch(`${BASE}/api/v2/inbound`, { method: 'POST', headers: json, body: '{"from":"imsg-anon1","text":"hi"}' })).status, 401, 'no invite, no password: refused');
  assert.equal((await fetch(`${BASE}/api/studio/beta-invites`)).status, 401);
  assert.equal((await fetch(`${BASE}/api/health`)).status, 200);
  assert.equal((await fetch(`${BASE}/imessage/`)).status, 200);
});

test('invites off (the default on the V2 site): one staff simulator link behind the staff password; an invite token opens nothing and no invite limit applies', async () => {
  const was = process.env.ROGER_V2_INVITES;
  delete process.env.ROGER_V2_INVITES;
  try {
    const page = await fetch(`${BASE}/imessage/?intake=v2`, { headers: { accept: 'text/html' } });
    assert.equal(page.status, 401, 'the simulator page asks for the staff password');
    assert.match(page.headers.get('www-authenticate') ?? '', /Basic realm="Roger Studio"/);
    assert.equal((await fetch(`${BASE}/imessage/?intake=v2`, { headers: { ...staff, accept: 'text/html' } })).status, 200);
    // its calls get the challenge too, so the browser reuses the staff login
    const anon = await fetch(`${BASE}/api/v2/inbound`, { method: 'POST', headers: json, body: '{"from":"imsg-staff0","text":"hi"}' });
    assert.equal(anon.status, 401);
    assert.match(anon.headers.get('www-authenticate') ?? '', /Basic/);
    // an invite token is ignored: it opens nothing
    const made = await (await fetch(`${BASE}/api/studio/beta-invites`, { method: 'POST', headers: { ...staff, ...json }, body: JSON.stringify({ label: 'old link' }) })).json() as { token: string };
    assert.equal((await fetch(`${BASE}/api/v2/inbound`, { method: 'POST', headers: json, body: JSON.stringify({ from: 'imsg-staff0', text: 'hi', invite: made.token }) })).status, 401);
    // staff text Roger with no invite, and the conversation carries none (no invite limit can stop it)
    const r = await (await fetch(`${BASE}/api/v2/inbound`, { method: 'POST', headers: { ...staff, ...json }, body: JSON.stringify({ from: 'imsg-staff1', text: 'Hi Roger' }) })).json() as { replies: { text?: string }[] };
    assert.match(r.replies[0].text ?? '', /I'm Roger/);
    assert.equal(await R.inviteProblem({ id: 'v2_x', inviteId: 'bi_anything' } as never, 'research'), undefined, 'no invite limit is checked');
  } finally { process.env.ROGER_V2_INVITES = was; }
});

test('a client with a private invite link: finds a business Roger has not researched on Google, confirms it, Roger researches it and then designs (within the invite limits)', async () => {
  const made = await (await fetch(`${BASE}/api/studio/beta-invites`, { method: 'POST', headers: { ...staff, ...json }, body: JSON.stringify({ label: 'client' }) })).json() as { id: string; url: string; token: string };
  assert.match(made.url, /^https:\/\/v2\.example\/imessage\/\?intake=v2&invite=/);
  const say = async (from: string, text: string, invite = made.token) => (await fetch(`${BASE}/api/v2/inbound`, { method: 'POST', headers: json, body: JSON.stringify({ from, text, invite }) })).json() as Promise<{ replies: { text: string }[] }>;
  const from = 'imsg-client1';
  await say(from, 'Hi Roger');
  // other plumbers share only the trade word: just this business is offered
  // one business found: "Is this your business?" with its card (photo, name, address, rating) and its button
  const found = (await say(from, 'BlueLine Plumbing Denver')) as unknown as { replies: { text: string; title?: string; url?: string; subtitle?: string; choice?: string; quickReplies?: string[] }[] };
  assert.deepEqual(found.replies.map((r) => r.text).slice(0, 2), ['I found this business on Google.', 'Is this your business?']);
  const card = found.replies[2];
  assert.deepEqual([card.title, card.choice], ['BlueLine Plumbing & Drain', "Yes, that's us"]);
  assert.ok(card.url, 'the card opens the listing');
  assert.match(card.subtitle!, /Kalamath St/);
  assert.deepEqual(found.replies[3].quickReplies, ["Yes, that's us", "No, that's not it"]);
  assert.doesNotMatch(JSON.stringify(found.replies), /Copperleaf|Hearthstone/);
  const yes = await say(from, "Yes, that's us");
  assert.match(yes.replies[0].text, /looking up your business first/);
  // the conversation is the invite's, and readable with the invite (not by another invite or without one)
  const read = await fetch(`${BASE}/api/v2/conversations/${from}`, { headers: { 'x-roger-invite': made.token } });
  assert.equal(read.status, 200);
  const runId = ((await read.json()) as { runId: string }).runId;
  assert.equal((await fetch(`${BASE}/api/v2/conversations/${from}`)).status, 401);
  let run = (await getRun(runId))!;
  assert.deepEqual([run.stage, run.inviteId, run.research?.jobId], ['researching', made.id, 'sj_test']);
  assert.deepEqual((await getInvite(made.id))!.charges.map((c) => c.kind), ['research'], 'the business counts against the invite');
  assert.match((await say(from, 'how is it going?')).replies[0].text, /Still looking up your business/);
  // the research finishes: the first design is queued (its build fails here: no design call in tests)
  jobOutcome = { status: 'done', businessKey: run.candidate!.businessKey };
  await R.advanceV2Research({ runId });
  run = (await getRun(runId))!;
  assert.ok(run.research?.finishedAt);
  assert.equal(run.versions[0]?.trigger, 'research finished');
  assert.deepEqual((await getInvite(made.id))!.charges.map((c) => c.kind), ['research', 'version']);
});

test('research that fails or finds another listing is held for a person at Roger, and the client is told plainly', async () => {
  const made = await (await fetch(`${BASE}/api/studio/beta-invites`, { method: 'POST', headers: { ...staff, ...json }, body: JSON.stringify({ label: 'client 2' }) })).json() as { token: string };
  const say = async (text: string) => (await fetch(`${BASE}/api/v2/inbound`, { method: 'POST', headers: json, body: JSON.stringify({ from: 'imsg-client2', text, invite: made.token }) })).json() as Promise<{ replies: { text: string }[] }>;
  jobOutcome = { status: 'running' };
  await say('BlueLine Plumbing Denver'); await say('yes');
  const c = await (await fetch(`${BASE}/api/v2/conversations/imsg-client2`, { headers: { 'x-roger-invite': made.token } })).json() as { runId: string };
  jobOutcome = { status: 'done', businessKey: 'place-someone-else' };
  await R.advanceV2Research({ runId: c.runId });
  const run = (await getRun(c.runId))!;
  assert.equal(run.stage, 'held');
  assert.match(run.research!.failed!, /not the confirmed listing/);
  const msgs = await (await fetch(`${BASE}/api/v2/conversations/imsg-client2`, { headers: { 'x-roger-invite': made.token } })).json() as { messages: { text?: string }[] };
  assert.match(msgs.messages.at(-1)!.text!, /couldn't finish looking up your business/);
});

test("an invite's business limit stops a new preview with a plain message", async () => {
  const made = await (await fetch(`${BASE}/api/studio/beta-invites`, { method: 'POST', headers: { ...staff, ...json }, body: JSON.stringify({ label: 'client 3' }) })).json() as { id: string; token: string };
  const inv = (await getInvite(made.id))!;
  inv.limits.businesses = 0;
  const { studioDocs } = await import('../src/store.js');
  await studioDocs.put('beta-invites', made.id, inv);
  const say = async (text: string) => (await fetch(`${BASE}/api/v2/inbound`, { method: 'POST', headers: json, body: JSON.stringify({ from: 'imsg-client3', text, invite: made.token }) })).json() as Promise<{ replies: { text: string }[] }>;
  await say('BlueLine Plumbing Denver');
  assert.match((await say('yes')).replies[0].text, /reached its limit/);
});

test('the built-in client link (ROGER_CLIENT_INVITE) opens the V2 simulator without the staff page, with the usual limits, and can be revoked', async () => {
  const token = 'clientLinkToken_0123456789abcdef';
  process.env.ROGER_CLIENT_INVITE = token;
  const say = async (from: string, text: string, invite = token) => fetch(`${BASE}/api/v2/inbound`, { method: 'POST', headers: json, body: JSON.stringify({ from, text, invite }) });
  const r = await say('imsg-builtin1', 'Hi Roger');
  assert.equal(r.status, 200);
  assert.match(((await r.json()) as { replies: { text: string }[] }).replies[0].text, /I'm Roger/);
  assert.equal((await say('imsg-builtin2', 'Hi', 'clientLinkToken_wrong_0123456789')).status, 401, 'a wrong key is refused');
  const { listInvites, revokeInvite } = await import('../src/beta.js');
  const inv = (await listInvites()).find((i) => i.label === 'client link')!;
  const { config } = await import('../src/config.js');
  assert.deepEqual([inv.froms, inv.limits.businesses, inv.limits.spendUsd], [['imsg-builtin1'], config.beta.inviteBusinesses, config.beta.inviteSpendUsd], 'the usual invite limits');
  await revokeInvite(inv.id);
  assert.equal((await say('imsg-builtin3', 'Hi')).status, 401, 'a revoked built-in link stays closed');
  delete process.env.ROGER_CLIENT_INVITE;
});
