// Listing a Supabase collection is cheap on egress: an unchanged collection costs only a count-and-latest-change check;
// a change downloads just the changed documents; deletions, new documents and edits are all seen. In-memory stand-in
// for Supabase's REST API (no network).
import test from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic' });
type Row = { collection: string; id: string; data: unknown; updated_at: string };
const rows = new Map<string, Row>();
let clock = 0, bytes = 0;
const stamp = () => `2026-11-28T00:00:${String(++clock).padStart(2, '0')}.000+00:00`;
const send = (body: unknown, headers: Record<string, string> = {}) => { const s = JSON.stringify(body); bytes += s.length; return new Response(s, { headers: { 'content-type': 'application/json', ...headers } }); };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  assert.equal(url.host, 'synthetic.invalid');
  const method = init?.method ?? 'GET';
  if (method === 'POST') { const b = JSON.parse(String(init!.body)); rows.set(`${b.collection}/${b.id}`, { ...b, updated_at: stamp() }); return send({}); }
  const col = url.searchParams.get('collection')!.slice(3);
  let list = [...rows.values()].filter((r) => r.collection === col);
  if (method === 'DELETE') { const id = url.searchParams.get('id')!.slice(3); rows.delete(`${col}/${id}`); return send({}); }
  const ids = url.searchParams.get('id');
  if (ids?.startsWith('in.(')) { const want = ids.slice(4, -1).split(',').map((x) => JSON.parse(x)); list = list.filter((r) => want.includes(r.id)); }
  const select = url.searchParams.get('select')!;
  if (select === 'updated_at') {
    const latest = list.sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
    return send(latest ? [{ updated_at: latest.updated_at }] : [], { 'content-range': `0-0/${list.length}` });
  }
  list.sort((a, b) => a.id.localeCompare(b.id));
  return send(list.map((r) => Object.fromEntries(select.split(',').map((k) => [k, r[k as keyof Row]]))));
}) as typeof fetch;
const S = await import('../src/supabase.js');
test.after(() => { globalThis.fetch = realFetch; });

test('a Supabase list downloads only what changed; an unchanged collection costs a tiny check', async () => {
  const big = 'x'.repeat(50_000);
  for (const id of ['a', 'b', 'c']) await S.sbPutDoc('jobs', id, JSON.stringify({ id, big, status: 'done' }));
  bytes = 0;
  assert.deepEqual((await S.sbListDocs('jobs')).map((d) => JSON.parse(d).id), ['a', 'b', 'c']);
  assert.ok(bytes > 150_000, 'the first list downloads every document');
  // nothing changed: only the quick check
  bytes = 0;
  assert.equal((await S.sbListDocs('jobs')).length, 3);
  assert.ok(bytes < 200, `an unchanged collection costs only the check (${bytes} bytes)`);
  // one document changes: only that one is downloaded again
  await S.sbPutDoc('jobs', 'b', JSON.stringify({ id: 'b', big, status: 'queued' }));
  bytes = 0;
  const after = (await S.sbListDocs('jobs')).map((d) => JSON.parse(d));
  assert.deepEqual(after.map((d) => d.status), ['done', 'queued', 'done']);
  assert.ok(bytes > 50_000 && bytes < 60_000, `only the changed document is downloaded (${bytes} bytes)`);
  // a new document and a deletion are both seen
  await S.sbPutDoc('jobs', 'd', JSON.stringify({ id: 'd', status: 'queued' }));
  await S.sbDelDoc('jobs', 'a');
  assert.deepEqual((await S.sbListDocs('jobs')).map((d) => JSON.parse(d).id), ['b', 'c', 'd']);
  // another collection is listed on its own
  assert.deepEqual(await S.sbListDocs('empty'), []);
});
