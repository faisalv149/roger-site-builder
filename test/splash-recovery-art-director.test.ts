import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-recovery-ad-'));
Object.assign(process.env, { MOCK: '1', CLAUDE_CLI: '0', ANTHROPIC_API_KEY: '', DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out') });
const { studioDocs } = await import('../src/store.js');
const { recoverInterruptedSplashJobs, getSplashJob } = await import('../src/splash/jobs.js');

test('an interrupted job that follows an Art Director plan is failed for staff, never restarted without its plan and cap', async () => {
  const old = new Date(Date.now() - 10 * 60_000).toISOString();
  await studioDocs.put('splash-jobs', 'sp_00000000000000ad', { id: 'sp_00000000000000ad', createdAt: old, updatedAt: old, heartbeatAt: old, placeId: 'p1', status: 'generating', stage: 'designing the site', costUsd: 0.45, attempts: 2, artDirection: { source: 'test', accepted: {}, hero: {}, changes: [], photos: [], followed: {} } });
  const out = await recoverInterruptedSplashJobs('test-owner');
  assert.deepEqual(out, { rechecked: [], restarted: [], failed: ['sp_00000000000000ad'] });
  const j = await getSplashJob('sp_00000000000000ad');
  assert.equal(j?.status, 'failed');
  assert.match(j?.error ?? '', /while following an Art Director plan: not restarted automatically/);
});
