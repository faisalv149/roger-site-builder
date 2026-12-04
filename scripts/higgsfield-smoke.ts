/**
 * Higgsfield image API smoke test: one still image, no video, nothing customer-facing.
 *   npx tsx scripts/higgsfield-smoke.ts          (stops if an image was already made)
 *   npx tsx scripts/higgsfield-smoke.ts --again  (make another)
 * The key comes from .env (gitignored): HIGGSFIELD_API_KEY=<key id>:<key secret>. It is never printed.
 */
import 'dotenv/config';
import path from 'node:path';
import { credentials, redact, runSmoke, SmokeStop } from './higgsfield/client.js';

/** an unexpected error's text with the key taken out (when there is one) */
const safe = (msg: string) => { try { return redact(msg, credentials(process.env).secrets); } catch { return msg; } };

// (an empty OUT_DIR= in .env means "not set", as in src/config.ts: results always go under the gitignored out/)
const outDir = path.resolve(process.env.OUT_DIR || 'out', 'higgsfield-smoke');
try {
  const r = await runSmoke({ env: process.env, outDir, again: process.argv.includes('--again'), log: (l) => console.log(l) });
  console.log(`\nDone. ${r.model} (${r.endpoint}): ${r.image.width}x${r.image.height} ${r.image.format}, estimated $${r.cost_usd.estimated}, ${(r.timing_ms.total / 1000).toFixed(1)} s total (${(r.timing_ms.generation / 1000).toFixed(1)} s generating).`);
  console.log(`Image: ${r.image.path}\nRecord: ${path.relative(process.cwd(), path.join(outDir, 'result.json'))}`);
} catch (e) {
  if (e instanceof SmokeStop) { console.error(`\nSTOPPED (${e.kind}):\n${e.message}`); process.exit(e.kind === 'setup' ? 2 : 1); }
  console.error(`\nSTOPPED (unexpected): ${safe((e as Error).message)}`);
  process.exit(1);
}
