// The logo is mandatory on every V2 page. This module turns the research's logo candidate (the image in the business
// website's header) into a checked copy Roger holds: downloaded once, decodable, logo-sized, not a photo, trimmed to its
// edges and kept as a small PNG data URI with its shape and main colour. A business with no usable logo image gets a
// drawn mark instead (see compile.ts placeLogo), so a page never goes without one.
import crypto from 'node:crypto';
import sharp from 'sharp';
import { studioDocs } from '../store.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fetchRaw } from '../util/http.js';
import type { V2Brief, V2LogoImage } from './types.js';

type LogoFetcher = (url: string) => Promise<Buffer | null>;
/** Wix serves resized copies (".../media/<file>/v1/fill/..."): its original file comes first, the copy as asked second */
export const logoUrls = (url: string) => {
  const wix = url.match(/^(https:\/\/static\.wixstatic\.com\/media\/[^/]+)\/v1\//);
  return wix ? [wix[1], url] : [url];
};
const execFileP = promisify(execFile);
/** the system's curl, a few tries with pauses: some networks reset Node's connection to certain image hosts (seen with
 *  Wix's image server) while letting other clients through some of the time */
async function curlFetch(url: string, tries = 3): Promise<Buffer | null> {
  for (let i = 0; i < tries; i++) {
    const r = await execFileP('curl', ['-sS', '-L', '--http1.1', '--proto', '=https', '--proto-redir', '=https', '-m', '20', '--max-filesize', '6000000', '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', '-o', '-', '-w', '', '--fail', url],
      { encoding: 'buffer', maxBuffer: 7_000_000, timeout: 25_000, windowsHide: true }).catch(() => null);
    if (r?.stdout?.length) return r.stdout;
    await new Promise((res) => setTimeout(res, 1200 * (i + 1)));
  }
  return null;
}
const realFetcher: LogoFetcher = async (url) => {
  for (const u of logoUrls(url)) {
    // some business sites are slow or refuse a bare client: a longer wait and a browser-like request
    const res = await fetchRaw(u, { timeoutMs: 30_000, maxBytes: 6_000_000, asBrowser: true }).catch(() => null);
    if (res?.ok && res.body.length) return res.body;
    const viaCurl = process.env.NODE_TEST_CONTEXT ? null : await curlFetch(u);
    if (viaCurl) return viaCurl;
  }
  return null;
};
let fetcher: LogoFetcher = realFetcher;
/** tests swap the download (no outbound request); null restores the real one */
export const setV2LogoFetcher = (f: LogoFetcher | null) => { fetcher = f ?? realFetcher; };

const LOGOS = 'v2-logos';
const FAILED_RETRY_MS = 6 * 3600_000;
const keyOf = (url: string) => crypto.createHash('sha256').update(url).digest('hex').slice(0, 24);

/** check one image as a logo: the same tests as the builder's header logo (decodable, big enough, not a photo) */
export async function vetLogo(url: string, buf: Buffer): Promise<{ image: V2LogoImage } | { rejected: string }> {
  if (/\.ico(\?|$)/i.test(url)) return { rejected: '.ico favicons are too small for a header logo' };
  try {
    const meta = await sharp(buf, { density: 300 }).metadata();
    const isSvg = meta.format === 'svg', w = meta.width ?? 0, h = meta.height ?? 0;
    if (!isSvg && (h < 32 || w < 48)) return { rejected: `too small for a header logo (${w}x${h})` };
    const trimmed = await sharp(buf, { density: 300 }).trim({ threshold: 12 }).resize({ height: 160, withoutEnlargement: !isSvg }).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
    const { data, info } = await sharp(trimmed.data).ensureAlpha().resize(120, 120, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
    const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
    let opaque = 0, transparent = 0;
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i + 3] < 128) { transparent++; continue; }
      opaque++;
      const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      const e = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
      e.r += data[i]; e.g += data[i + 1]; e.b += data[i + 2]; e.n++; buckets.set(key, e);
    }
    if (!opaque) return { rejected: 'the image is empty (fully transparent)' };
    const transparentRatio = transparent / (opaque + transparent);
    if (buckets.size > 900 && transparentRatio < 0.02) return { rejected: 'looks like a photo, not a logo' };
    const top = [...buckets.values()].sort((a, b) => b.n - a.n)[0];
    const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
    const tone = `#${hex(top.r / top.n)}${hex(top.g / top.n)}${hex(top.b / top.n)}`;
    const aspect = trimmed.info.width / trimmed.info.height;
    return { image: {
      dataUri: `data:image/png;base64,${trimmed.data.toString('base64')}`, width: trimmed.info.width, height: trimmed.info.height,
      shape: aspect >= 2 ? 'wide' : aspect >= 1.15 ? 'stacked' : 'square', tone, transparent: transparentRatio > 0.05, from: url, checkedAt: new Date().toISOString(),
    } };
  } catch (e) {
    return { rejected: `not a readable image (${(e as Error).message.slice(0, 60)})` };
  }
}

/** the brief's logo, resolved: a checked copy of the website logo when it passes (kept, so later versions download
 *  nothing), or the reason it did not (the page then shows a drawn mark) */
export async function resolveLogo(c: V2Brief['logoCandidate']): Promise<V2Brief['logoCandidate']> {
  if (!c.url) return { ...c, usable: false, note: 'no logo image found in the saved research: the page shows a drawn mark beside the name until the owner sends their logo' };
  const key = keyOf(c.url);
  const saved = await studioDocs.get<{ image?: V2LogoImage; rejected?: string; at: string }>(LOGOS, key).catch(() => null);
  let got = saved && (saved.image || Date.now() - Date.parse(saved.at) < FAILED_RETRY_MS) ? saved : null;
  if (!got) {
    const buf = await fetcher(c.url);
    const v = buf ? await vetLogo(c.url, buf) : { rejected: 'the logo image could not be downloaded' };
    got = { ...v, at: new Date().toISOString() };
    await studioDocs.put(LOGOS, key, got).catch(() => undefined);
  }
  if (got.image) {
    const from = c.status === 'confirmed' ? 'verified in the research' : 'taken from the website header and checked (a logo-sized image, not a photo)';
    return { ...c, usable: true, image: got.image, rejected: undefined, note: `${from}; staff confirm it with the owner` };
  }
  return { ...c, usable: false, image: undefined, rejected: got.rejected, note: `the website logo was not usable (${got.rejected}): the page shows a drawn mark beside the name until the owner sends their logo` };
}
