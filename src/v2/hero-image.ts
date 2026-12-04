/**
 * An AI-generated hero image for a V2 page (Higgsfield), written from the business's research: an illustrative scene of
 * what the business does, never its actual premises, people, signage, text or logo (so nothing on the page passes an
 * invented picture off as the business's own). The image is Roger's own file (not Google content): stored, served by
 * Roger at /v2/gen/<run>/<id>/<width>, and placed in the hero of the next version; the page's notes say it is
 * AI-generated, for staff and the owner to approve before anything is published.
 */
import crypto from 'node:crypto';
import sharp from 'sharp';
import { studioDocs } from '../store.js';
import { generateOnce } from '../../scripts/higgsfield/client.js';
import { getRun, updateRun } from './builds.js';
import { claudeVisionJson } from '../content/claude.js';
import { HERO_SHOW_KINDS, type V2Run } from './types.js';

export interface V2HeroImage { id: string; prompt: string; model: string; endpoint: string; usd: number; at: string; width: number; height: number; requestId?: string;
  /** what the image check saw, and the attempts it turned down (each with its model, cost and reasons) */
  check?: { ok: boolean; describes: string; by: string }; rejected?: { model: string; usd: number; reasons: string[] }[] }

export interface ImageCheck { ok: boolean; reasons: string[]; describes: string; by: string }
/** tests swap the look (no vision call in a test) */
export const heroCheckDeps = { vision: claudeVisionJson };
/**
 * The generated image looked at before it is used: no lettering or text-like marks anywhere (AI images often draw fake
 * menus and signs), no signage or logos, no people or hands, no visible defects (melted shapes, extra skewers growing
 * from nothing). Without a vision answer the image is not used (never shipped unchecked).
 */
export async function checkHeroImage(buf: Buffer): Promise<ImageCheck> {
  const small = await sharp(buf).resize({ width: 1024, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  const r = await heroCheckDeps.vision<{ text_or_lettering: boolean; signage_or_logo: boolean; people_or_hands: boolean; defects: string[]; describes: string }>({
    system: 'You inspect an AI-generated website hero image before a business uses it. Be strict: any letter-like or word-like marks anywhere, even blurred or tiny, count as text.',
    prompt: 'Look at the whole image, edges and corners included. Report whether it contains any text, lettering or letter-like marks (menus, boards, labels, captions, watermarks); any signage or logo; any people, faces or hands. Under defects, list only generation defects a website visitor would notice at a glance when the image fills a screen (obviously melted or merged objects, clearly impossible shapes, duplicated parts that stand out); leave out subtle details a visitor would not notice. Describe what it shows in one short sentence.',
    images: [small], toolName: 'image_check', toolDescription: 'What the generated image contains',
    schema: { type: 'object', additionalProperties: false, required: ['text_or_lettering', 'signage_or_logo', 'people_or_hands', 'defects', 'describes'],
      properties: { text_or_lettering: { type: 'boolean' }, signage_or_logo: { type: 'boolean' }, people_or_hands: { type: 'boolean' }, defects: { type: 'array', items: { type: 'string' } }, describes: { type: 'string' } } },
    timeoutMs: 60_000,
  }).catch(() => null);
  if (!r) return { ok: false, reasons: ['the image could not be checked (no vision answer)'], describes: '', by: 'none' };
  const d = r.data;
  const reasons = [d.text_or_lettering ? 'it contains text or lettering' : '', d.signage_or_logo ? 'it contains signage or a logo' : '', d.people_or_hands ? 'it shows people or hands' : '', ...d.defects.map((x) => `defect: ${x}`)].filter(Boolean);
  return { ok: !reasons.length, reasons, describes: d.describes, by: 'Claude vision' };
}
/** a stored image: made for a run, and kept for its business (a later page for the same business may use it) */
interface Stored extends V2HeroImage { runId: string; businessKey?: string; data: string }

/** the models tried, best for a photographic food or place scene first */
export const HERO_MODELS = [
  { endpoint: 'higgsfield-ai/soul/standard', model: 'SOUL (standard)', body: (prompt: string) => ({ prompt, resolution: '1080p', aspect_ratio: '16:9', batch_size: 1 }) },
  { endpoint: 'alibaba/qwen-image-3/text-to-image', model: 'Qwen Image 3', body: (prompt: string) => ({ prompt, resolution: '2k', aspect_ratio: '16:9', prompt_extend: false, enable_thinking: false }) },
  { endpoint: 'z-image/turbo', model: 'Z-Image Turbo', body: (prompt: string) => ({ prompt, resolution: '2k', aspect_ratio: '16:9', prompt_extend: false }) },
];

/** generate one hero image for a run, store it, and record it on the run (the next version places it) */
export async function generateHeroImage(runId: string, prompt: string, o: { env?: Record<string, string | undefined>; maxUsd?: number } = {}): Promise<V2HeroImage> {
  const img = await generateCheckedImage(runId, prompt, o);
  await updateRun(runId, (r) => { r.heroImage = img; });
  return img;
}

/**
 * A hero slideshow: one checked image per prompt (each prompt a different shot of what the business does), added after
 * the images the run already has (its single hero image first, if it had one). The way it moves is chosen at random once
 * per business and kept, so a business keeps its own look from one version to the next.
 */
export async function addHeroSlides(runId: string, prompts: string[], o: { env?: Record<string, string | undefined>; maxUsd?: number } = {}): Promise<{ added: V2HeroImage[]; failed: string[] }> {
  const added: V2HeroImage[] = [], failed: string[] = [];
  for (const p of prompts) {
    try { added.push(await generateCheckedImage(runId, p, o)); } catch (e) { failed.push((e as Error).message.slice(0, 300)); }
  }
  await updateRun(runId, (r) => {
    const have = r.heroImages ?? (r.heroImage ? [r.heroImage] : []);
    r.heroImages = [...have, ...added];
    r.heroShow ??= { kind: HERO_SHOW_KINDS[crypto.randomInt(HERO_SHOW_KINDS.length)], seconds: 5 };
  });
  return { added, failed };
}
/** how many slides a business gets when none is asked for: two to five, at random */
export const randomSlideCount = () => 2 + crypto.randomInt(4);

/** one image, generated and checked (up to three tries), stored; the run's image spend counts every try */
async function generateCheckedImage(runId: string, prompt: string, o: { env?: Record<string, string | undefined>; maxUsd?: number } = {}): Promise<V2HeroImage> {
  const run = await getRun(runId);
  if (!run) throw new Error('no such run');
  const errors: string[] = [];
  const rejected: NonNullable<V2HeroImage['rejected']> = [];
  // up to three tries: the best photographic model twice, then the next; each image is checked before it is used
  const tries = [HERO_MODELS[0], HERO_MODELS[0], HERO_MODELS[1]];
  for (const [i, m] of tries.entries()) {
    try {
      const ask = i === 0 ? prompt : `${prompt} Absolutely no writing of any kind anywhere in the image: no menus, boards, labels, letters or numbers; plain dark shadow where the scene ends.`;
      const g = await generateOnce({ env: o.env ?? process.env, endpoint: m.endpoint, body: m.body(ask), maxUsd: o.maxUsd ?? 5 });
      const clean = (await trimLightFrame(g.buffer)).buffer;
      const chk = await checkHeroImage(clean);
      if (!chk.ok) { rejected.push({ model: m.model, usd: g.estimated_usd, reasons: chk.reasons }); await updateRun(runId, (r) => { r.costs.imageUsd = (r.costs.imageUsd ?? 0) + g.estimated_usd; }); continue; }
      // kept as a web-ready JPEG (2400 px wide at most): the route sizes it for each screen
      const jpg = await sharp(clean).resize({ width: 2400, withoutEnlargement: true }).jpeg({ quality: 84, mozjpeg: true }).toBuffer({ resolveWithObject: true });
      const img: V2HeroImage = { id: `gen_${crypto.randomBytes(6).toString('hex')}`, prompt: ask, model: m.model, endpoint: m.endpoint, usd: g.estimated_usd, at: new Date().toISOString(), width: jpg.info.width, height: jpg.info.height, requestId: g.request_id,
        check: { ok: true, describes: chk.describes, by: chk.by }, ...(rejected.length ? { rejected } : {}) };
      await studioDocs.put('v2-generated', img.id, { ...img, runId, ...(run.candidate ? { businessKey: run.candidate.businessKey } : {}), data: jpg.data.toString('base64') } satisfies Stored);
      await updateRun(runId, (r) => { r.costs.imageUsd = (r.costs.imageUsd ?? 0) + img.usd; });
      return img;
    } catch (e) { errors.push(`${m.model}: ${(e as Error).message.slice(0, 200)}`); }
  }
  throw new Error(`no clean hero image after ${tries.length} tries (${[...rejected.map((r) => `${r.model}: ${r.reasons.join(', ')}`), ...errors].join('; ')})`);
}

/**
 * A white frame some models paint around a picture (a "printed photo" look) is cut away, and the picture is brought back
 * to 16:9. Only a light frame is trimmed: a dark, plain edge is part of the scene (a shadow a design writes over).
 */
export async function trimLightFrame(buf: Buffer): Promise<{ buffer: Buffer; trimmed: boolean }> {
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, c = info.channels;
  const avg = (pts: [number, number][]) => pts.reduce((a, [x, y]) => { const i = (y * W + x) * c; return a + (data[i] + data[i + 1] + data[i + 2]) / 3; }, 0) / pts.length;
  const n = 48, row = (y: number) => Array.from({ length: n }, (_, k) => [Math.floor((k + 0.5) * W / n), y] as [number, number]), col = (x: number) => Array.from({ length: n }, (_, k) => [x, Math.floor((k + 0.5) * H / n)] as [number, number]);
  const light = [avg(row(1)), avg(row(H - 2)), avg(col(1)), avg(col(W - 2))].filter((v) => v > 228).length;
  if (light < 2) return { buffer: buf, trimmed: false };
  const t = await sharp(buf).trim({ background: '#ffffff', threshold: 40 }).toBuffer({ resolveWithObject: true });
  const w = t.info.width, h = Math.round(w * 9 / 16);
  const out = await sharp(t.data).resize({ width: w, height: Math.min(h, t.info.height) === h ? h : t.info.height, fit: 'cover' }).resize({ width: w, height: h, fit: 'cover' }).png().toBuffer();
  return { buffer: out, trimmed: true };
}

/** a stored hero image at a width (for the route) */
export async function heroImageBytes(runId: string, id: string, width: number): Promise<Buffer | undefined> {
  const doc = await studioDocs.get<Stored>('v2-generated', id);
  if (!doc) return undefined;
  // the run it was made for, or any run for the same business
  if (doc.runId !== runId) { const run = await getRun(runId); if (!doc.businessKey || run?.candidate?.businessKey !== doc.businessKey) return undefined; }
  return sharp(Buffer.from(doc.data, 'base64')).resize({ width: Math.min(width, doc.width), withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
}

/**
 * The hero images a business already has (made for any earlier page of it), checked ones only, oldest first, and the
 * slideshow motion its pages already use: a new page for the same business keeps them (no new image is made).
 */
export async function businessHeroSet(businessKey: string, exceptRun?: string): Promise<{ images: V2HeroImage[]; show?: V2Run['heroShow'] } | undefined> {
  const docs = (await studioDocs.list<Stored>('v2-generated')).filter((d) => d.businessKey === businessKey && d.check?.ok).sort((a, b) => a.at.localeCompare(b.at));
  if (!docs.length) return undefined;
  const images = docs.map(({ data: _d, runId: _r, businessKey: _b, ...img }) => img);
  const earlier = (await studioDocs.list<V2Run>('v2-runs')).filter((r) => r.id !== exceptRun && r.candidate?.businessKey === businessKey && r.heroShow).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  return { images, show: earlier?.heroShow };
}
