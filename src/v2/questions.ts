/**
 * The owner question round: after the first preview, Roger asks for what the page is missing (at most four at a time,
 * one by one, every one skippable), keeps each answer as the owner's own fact, and rebuilds the page once when the
 * round is over. A business whose logo Roger could not get is asked for it first. Questions suit the business: a food business is asked for its signature dishes and how people get its
 * food; every business for its address, a line about itself, and how to reach it.
 */
import type { V2Brief } from './types.js';
import { isFood } from './design.js';

export interface OwnerQuestion {
  field: string;
  /** what the page gains (said to the owner when their answers are in) */
  gain: string;
  ask: (b: V2Brief) => string;
  quickReplies?: string[];
  /** only for food businesses (true), only for others (false), or for all (undefined) */
  food?: boolean;
  /** asked only when this is true for the business (otherwise: when its fact is not known yet) */
  need?: (b: V2Brief) => boolean;
  /** the answer read from the owner's text (null: not understood) */
  read: (text: string) => string | string[] | null;
}

/** a list in the owner's words: "BBQ, karahi and naan" → ["BBQ", "Karahi", "Naan"] */
export function readList(text: string): string[] | null {
  const items = text.trim().replace(/^(we (do|offer|serve|have)|services?:?|our [a-z ]+ (are|is))\s*/i, '').split(/\s*(?:,|;|\/|\n|\band\b|&)\s*/i)
    .map((s) => s.trim().replace(/^[-•*\d.)\s]+/, '').replace(/[.!]+$/, '')).filter((s) => /[a-z]/i.test(s) && s.length <= 60 && !/[<>]/.test(s));
  const seen = new Set<string>();
  const unique = items.filter((s) => { const k = s.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).map((s) => s.charAt(0).toUpperCase() + s.slice(1));
  return unique.length ? unique.slice(0, 12) : null;
}
/** a link the owner sent: https only (a bare domain or wa.me link gets https) */
export function readLink(text: string): string | null {
  const m = text.match(/\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"']*)?)/i);
  if (!m) return null;
  const url = /^https?:\/\//i.test(m[1]) ? m[1].replace(/^http:/i, 'https:') : `https://${m[1]}`;
  try { return new URL(url).protocol === 'https:' ? url : null; } catch { return null; }
}
/** a short line of the owner's own words */
const readLine = (min: number, max: number) => (text: string) => { const t = text.trim().replace(/\s+/g, ' '); return t.length >= min && t.length <= max && /[a-z]/i.test(t) && !/[<>]/.test(t) ? t : null; };
const readEmail = (text: string) => text.trim().match(/[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/i)?.[0] ?? null;

export const QUESTIONS: OwnerQuestion[] = [
  // the logo is mandatory and carries the brand: asked first whenever Roger could not get a usable one
  { field: 'logo', gain: 'your logo', read: readLink, need: (b) => !b.logoCandidate.usable,
    ask: () => "I couldn't get your logo from your website, so the preview shows a simple mark for now. Could you send a link to your logo image? (On your website, right-click the logo and choose \"Copy image address\".) Or tap Skip." },
  { field: 'dishes', food: true, gain: 'your signature dishes', read: readList,
    ask: () => 'What are 3 to 5 dishes people come back for? Just list them, separated by commas.' },
  { field: 'services', food: true, gain: 'how people can get your food', read: readList,
    ask: () => 'How can people get your food? For example: dine-in, takeaway, home delivery, catering. Just list them.' },
  { field: 'services', food: false, gain: 'your services', read: readList,
    ask: () => 'What services do you offer? Just list them, separated by commas.' },
  { field: 'orderUrl', gain: 'an order button', read: readLink,
    ask: (b) => isFood(b) ? 'Do you take orders online (foodpanda, your own site, a WhatsApp link)? Send the link, or tap Skip.' : 'Can customers book or order online? Send the link, or tap Skip.' },
  { field: 'address', gain: 'your full address', read: readLine(8, 200),
    ask: () => "What's your full address? A landmark helps too (for example: \"next to the main market\")." },
  { field: 'story', gain: 'a line about you', read: readLine(10, 240),
    ask: () => 'In one line, what makes your place special?' },
  { field: 'email', gain: 'your email', read: readEmail,
    ask: () => "What's the best email for customers to reach you?" },
];
/** at most this many questions in one round */
export const ROUND_SIZE = 4;

/** the questions this business's page still needs (its facts, the round so far), in order */
export function questionsFor(b: V2Brief, done: string[] = []): OwnerQuestion[] {
  const food = isFood(b);
  const seen = new Set<string>();
  return QUESTIONS.filter((q) => (q.food === undefined || q.food === food) && (q.need ? q.need(b) : !b.facts[q.field]?.usable) && !done.includes(q.field))
    .filter((q) => (seen.has(q.field) ? false : (seen.add(q.field), true)));
}
export const questionByField = (b: V2Brief, field: string) => QUESTIONS.find((q) => q.field === field && (q.food === undefined || q.food === isFood(b)));
