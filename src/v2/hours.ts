/**
 * Opening hours, designed by Roger (the design binds them with data-fact-list="hours"; Roger fills every page's hours
 * the same careful way, in the style of the page's design direction). Days with the same hours are told once: every day
 * alike is one card or line; otherwise consecutive alike days are grouped into rows. Each line has an icon (a sun for an early opening, a
 * moon for a late close, a clock otherwise, a closed sign), and the visitor's today is marked, with "open now" or
 * "closed now", by Roger's page script. Colours come from the section it sits in (currentColor), so it fits any design.
 */
import type { CheerioAPI } from 'cheerio';
import type { HoursStyle } from './directions.js';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Day { idx: number; text: string; closed: boolean; open24: boolean; open?: number; close?: number }

/** "11:00 AM" → minutes after midnight */
function minutes(t: string): number | undefined {
  const m = t.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([AP]M)$/i);
  if (!m) return undefined;
  let h = Number(m[1]) % 12;
  if (/p/i.test(m[3])) h += 12;
  return h * 60 + Number(m[2] ?? 0);
}
/** "11:00 AM" → "11 AM"; "5:30 PM" stays */
const short = (t: string) => t.trim().replace(/:00(?=\s*[AP]M)/i, '').replace(/\s+/g, ' ');

/** Google's "Monday: 11:00 AM – 5:00 AM" lines, one per day (null when they are not in that shape) */
export function parseHours(lines: string[]): Day[] | null {
  const out: Day[] = [];
  for (const line of lines) {
    const m = line.match(/^\s*(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s*:\s*(.+)$/i);
    if (!m) return null;
    const idx = DAYS.findIndex((d) => d.toLowerCase() === m[1].toLowerCase());
    const rest = m[2].trim();
    if (/closed/i.test(rest)) { out.push({ idx, text: 'Closed', closed: true, open24: false }); continue; }
    if (/open 24 hours/i.test(rest)) { out.push({ idx, text: 'Open 24 hours', closed: false, open24: true, open: 0, close: 1440 }); continue; }
    // one span per day here ("11:00 AM – 5:00 AM"); a day with two spans keeps its words as they are
    const spans = rest.split(/\s*,\s*/);
    const first = spans[0].split(/\s*[–-]\s*/);
    const open = minutes(first[0] ?? ''), close = minutes(first[1] ?? '');
    const text = spans.map((s) => s.split(/\s*[–-]\s*/).map(short).join(' – ')).join(', ');
    out.push({ idx, text, closed: false, open24: false, ...(spans.length === 1 && open !== undefined && close !== undefined ? { open, close } : {}) });
  }
  return out.length ? out.sort((a, b) => a.idx - b.idx) : null;
}

const SVG = (path: string) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const ICONS = {
  sun: SVG('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: SVG('<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/>'),
  clock: SVG('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  closed: SVG('<circle cx="12" cy="12" r="9"/><path d="M8.5 15.5l7-7"/>'),
};
/** a late close: past 10 PM, or after midnight */
const late = (d: Day) => !d.closed && !d.open24 && d.open !== undefined && d.close !== undefined && (d.close <= d.open || d.close >= 22 * 60);
const early = (d: Day) => !d.closed && d.open !== undefined && d.open <= 8 * 60;
const iconOf = (d: Day) => (d.closed ? ICONS.closed : late(d) ? ICONS.moon : early(d) ? ICONS.sun : ICONS.clock);
const noteOf = (d: Day) => (d.closed || d.open24 ? '' : late(d) ? 'Late night' : early(d) ? 'Early start' : '');
const span = (a: Day, b: Day) => (a.idx === b.idx ? SHORT[a.idx] : `${SHORT[a.idx]} – ${SHORT[b.idx]}`);
/** each day's hours for the page script (open and close in minutes; closed, or open around the clock) */
const dataOf = (d: Day) => ` data-day="${d.idx}"${d.closed ? ' data-closed=""' : ''}${d.open24 ? ' data-allday=""' : ''}${d.open !== undefined && d.close !== undefined && !d.open24 ? ` data-open="${d.open}" data-close="${d.close}"` : ''}`;


/** the designed hours for these lines, in the page's style (undefined: they are not in Google's day-by-day shape; the
 *  plain list stays). card: a feature card or soft rows with icons; ledger: typographic rows with a dotted leader, no
 *  boxes; board: a schedule board of square tiles. The week is kept as data for the page script, never drawn as chips */
export function hoursHtml(lines: string[], style: HoursStyle = 'card'): string | undefined {
  const days = parseHours(lines);
  if (!days || days.length < 7) return undefined;
  const now = '<p class="v2-hours__now" hidden></p>';
  const week = `<ul class="v2-hours__week" hidden>${days.map((d) => `<li${dataOf(d)}></li>`).join('')}</ul>`;
  const same = new Set(days.map((d) => d.text)).size === 1;
  if (same && style === 'card') {
    const d = days[0];
    return `<div class="v2-hours v2-hours--card" data-hours=""><div class="v2-hours__all"><span class="v2-hours__icon">${iconOf(d)}</span><span class="v2-hours__body"><span class="v2-hours__label">${d.closed ? 'Closed every day' : 'Open every day'}</span><span class="v2-hours__time">${esc(d.text)}</span>${noteOf(d) ? `<span class="v2-hours__note">${noteOf(d)}</span>` : ''}</span></div>${now}${week}</div>`;
  }
  // consecutive days alike, told once (every day alike: one row)
  const groups: Day[][] = [];
  if (same) groups.push(days);
  else for (const d of days) { const g = groups.at(-1); if (g && g[0].text === d.text && g.at(-1)!.idx === d.idx - 1) g.push(d); else groups.push([d]); }
  const rows = groups.map((g) => `<li class="v2-hours__row${g[0].closed ? ' is-closed' : ''}" data-days="${g.map((d) => d.idx).join(',')}"><span class="v2-hours__icon">${iconOf(g[0])}</span><span class="v2-hours__d">${same ? 'Every day' : span(g[0], g.at(-1)!)}</span><span class="v2-hours__t">${esc(g[0].text)}</span>${noteOf(g[0]) ? `<span class="v2-hours__note">${noteOf(g[0])}</span>` : ''}</li>`).join('');
  return `<div class="v2-hours v2-hours--${style}" data-hours="">${now}<ul class="v2-hours__rows">${rows}</ul>${week}</div>`;
}

/** every hours list the design bound, designed in the page's style (returns what changed) */
export function placeHours($: CheerioAPI, lines: string[], style: HoursStyle = 'card'): string[] {
  const html = hoursHtml(lines, style);
  if (!html) return [];
  let n = 0;
  $('[data-fact-list="hours"]').each((_, el) => { $(el).replaceWith(html); n++; });
  return n ? [`hours: Roger's designed hours (${style} style: alike days told once, today and open now)`] : [];
}

const mix = (p: number) => `color-mix(in srgb,currentColor ${p}%,transparent)`;
/** the hours' look, in the colours of the section it sits in; every style wraps instead of squeezing in a narrow column */
export const HOURS_CSS = '.v2-hours{display:grid;gap:14px;max-width:760px;min-width:0;margin:0 0 24px;padding:0}'
  + '.v2-hours svg{display:block;width:100%;height:100%}.v2-hours__week{display:none!important}'
  + '.v2-hours__rows{list-style:none;margin:0;padding:0;display:grid;gap:8px}'
  + '.v2-hours__row{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;min-width:0}'
  + '.v2-hours__d{font-weight:800}.v2-hours__t{font-weight:600;overflow-wrap:anywhere}.v2-hours__row.is-closed{opacity:.7}'
  + `.v2-hours__note{display:inline-block;padding:3px 10px;border-radius:999px;font-size:.78em;font-weight:700;letter-spacing:.04em;background:${mix(12)}}`
  + `.v2-hours__now{margin:0;justify-self:start;display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;font-weight:700;font-size:.9em;border:1px solid ${mix(25)}}`
  + '.v2-hours__now::before{content:"";width:9px;height:9px;border-radius:50%;background:#16a34a;box-shadow:0 0 0 3px rgba(22,163,74,.25)}.v2-hours__now.is-closed::before{background:#9ca3af;box-shadow:none}'
  // card: a feature card (every day alike) or soft rows with icons
  + `.v2-hours__all{display:flex;flex-wrap:wrap;gap:14px 18px;align-items:center;padding:20px 22px;border-radius:18px;background:${mix(7)};border:1px solid ${mix(18)}}`
  + `.v2-hours__all .v2-hours__icon{flex:none;width:52px;height:52px;padding:12px;border-radius:50%;background:${mix(12)}}`
  + '.v2-hours__body{display:grid;gap:2px;min-width:0}.v2-hours__body .v2-hours__note{justify-self:start;margin-top:4px}'
  + '.v2-hours__label{font-size:.8em;font-weight:700;letter-spacing:.12em;text-transform:uppercase;opacity:.75}'
  + '.v2-hours__time{font-size:clamp(1.4rem,3vw,2.1rem);font-weight:800;line-height:1.1}'
  + `.v2-hours--card .v2-hours__row{padding:12px 16px;border-radius:14px;border:1px solid ${mix(16)}}`
  + `.v2-hours--card .v2-hours__row .v2-hours__icon{flex:none;width:36px;height:36px;padding:7px;border-radius:50%;background:${mix(10)}}`
  + '.v2-hours--card .v2-hours__d{min-width:84px}.v2-hours--card .v2-hours__t{flex:1 1 auto}'
  + `.v2-hours--card .v2-hours__row.is-today{background:${mix(9)};border-color:${mix(40)}}`
  // ledger: type and rules only, a dotted leader between the days and the hours
  + '.v2-hours--ledger .v2-hours__rows{gap:0}.v2-hours--ledger .v2-hours__icon{display:none}'
  + `.v2-hours--ledger .v2-hours__row{padding:11px 0;border-bottom:1px solid ${mix(22)}}`
  + `.v2-hours--ledger .v2-hours__d{flex:1 1 auto;display:flex;align-items:baseline;gap:10px;font-weight:600}.v2-hours--ledger .v2-hours__d::after{content:"";flex:1 1 24px;border-bottom:2px dotted ${mix(35)}}`
  + '.v2-hours--ledger .v2-hours__t{margin-left:auto;text-align:right}'
  + '.v2-hours--ledger .v2-hours__note{background:none;padding:0;font-weight:600;font-style:italic;opacity:.75;flex-basis:100%;text-align:right}'
  + '.v2-hours--ledger .v2-hours__row.is-today .v2-hours__d,.v2-hours--ledger .v2-hours__row.is-today .v2-hours__t{font-weight:800}'
  + '.v2-hours--ledger .v2-hours__row.is-today .v2-hours__d::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:currentColor;align-self:center}'
  // board: a schedule board of square tiles
  + '.v2-hours--board .v2-hours__rows{gap:0;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));border:2px solid currentColor}'
  + `.v2-hours--board .v2-hours__row{display:grid;align-content:start;gap:6px;padding:16px;box-shadow:inset 0 0 0 1px ${mix(30)}}`
  + '.v2-hours--board .v2-hours__icon{display:none}'
  + '.v2-hours--board .v2-hours__d{font-size:.78em;letter-spacing:.14em;text-transform:uppercase;opacity:.8}'
  + '.v2-hours--board .v2-hours__t{font-size:clamp(1.15rem,2.4vw,1.45rem);font-weight:800;line-height:1.15}'
  + '.v2-hours--board .v2-hours__note{justify-self:start;border-radius:0;text-transform:uppercase;font-size:.7em}'
  + `.v2-hours--board .v2-hours__row.is-today{background:${mix(12)}}.v2-hours--board .v2-hours__now{border-radius:0;border-width:2px}`;
