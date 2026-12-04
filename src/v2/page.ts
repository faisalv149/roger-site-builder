/**
 * The actions a V2 page may link, each built from a usable fact (Roger writes every href; the design writes the label),
 * and the rule that a label must say where its link goes ("See the menu" goes to a menu, not to a home page).
 */
import type { V2Brief } from './types.js';

const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** the dialable form of a displayed phone number (digits and a leading +; a US 10-digit number gets +1) */
export const telHref = (phone: string) => { const d = phone.replace(/[^\d+]/g, ''); return `tel:${d.startsWith('+') ? d : d.length === 10 ? `+1${d}` : d}`; };
export const directionsHref = (b: V2Brief) => b.identity.mapsUrl ?? (b.facts.address?.usable ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(str(b.facts.address.value))}` : null);

export interface V2Action { id: string; href: string; what: string; external: boolean }
/** the actions the page may link, from usable facts only (the checks hold every link to this list) */
export function pageActions(b: V2Brief): V2Action[] {
  const out: V2Action[] = [];
  if (b.facts.orderUrl?.usable) out.push({ id: 'order', href: str(b.facts.orderUrl.value), what: `the website's own ${b.facts.orderUrl.label ?? 'order'} page`, external: true });
  if (b.facts.menuUrl?.usable) out.push({ id: 'menu', href: str(b.facts.menuUrl.value), what: 'the menu on the website (a page or document the research read)', external: true });
  if (b.facts.phone?.usable) out.push({ id: 'call', href: telHref(str(b.facts.phone.value)), what: 'calls the verified phone number', external: false });
  const dir = directionsHref(b);
  if (dir) out.push({ id: 'directions', href: dir, what: 'opens directions to the verified address', external: true });
  if (b.facts.email?.usable) out.push({ id: 'email', href: `mailto:${str(b.facts.email.value)}`, what: 'emails the verified address', external: false });
  if (b.websiteUrl.usable && /^https?:\/\//i.test(str(b.websiteUrl.value))) out.push({ id: 'website', href: str(b.websiteUrl.value), what: "opens the current website's home page", external: true });
  return out;
}

/** what a label promises: the kinds of destination its words name (none: a neutral label such as "Come say hi") */
const INTENTS: [string, RegExp][] = [
  ['menu', /\bmenus?\b/i],
  ['order', /\b(order|buy|shop now|checkout|cart|pre-?order)\b/i],
  ['book', /\b(book|booking|appointments?|reserve|reservations?|schedule)\b/i],
  ['call', /\b(call|phone|ring)\b/i],
  ['text', /\b(text|sms)\b/i],
  ['email', /\b(e-?mail)\b/i],
  ['directions', /\b(directions?|maps?|find us|get here|navigate|route)\b/i],
  ['website', /\b(website|web ?site|site)\b/i],
];
export const labelIntents = (label: string): string[] => INTENTS.filter(([, re]) => re.test(label)).map(([k]) => k);
/** the destinations each action really is (an order link from a "book" call to action is a booking destination) */
export function actionKinds(b: V2Brief, id: string): string[] {
  if (id === 'order') return /\b(book|appointment|reserv|schedul)/i.test(b.facts.orderUrl?.label ?? '') ? ['book'] : ['order'];
  return [id];
}
/** a label that names a different destination from its link's: what it names, and an action that really goes there */
export function labelMismatch(b: V2Brief, actionId: string, label: string): { wants: string[]; better: string | null } | null {
  const wants = labelIntents(label);
  if (!wants.length) return null;
  const kinds = actionKinds(b, actionId);
  if (wants.some((w) => kinds.includes(w))) return null;
  const better = pageActions(b).find((a) => wants.some((w) => actionKinds(b, a.id).includes(w)))?.id ?? null;
  return { wants, better };
}
