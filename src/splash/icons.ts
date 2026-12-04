/**
 * PROPOSAL (not wired into pages yet): a small, Roger-owned map from verified actions and amenities to Lucide icon names
 * (lucide.dev, ISC licence; the SVGs would be vendored with the licence, not fetched). Rules:
 *   - an icon is only ever shown beside its visible text label (never instead of it); the icon itself is aria-hidden;
 *   - only for a verified action (one Roger built from a fact) or an amenity the business itself states;
 *   - nothing else gets an icon: no decorative icons on headings, paragraphs, cards or lists in general;
 *   - an amenity that matches no entry simply has no icon.
 */
export const ACTION_ICONS: Record<string, string> = {
  call: 'phone', text: 'message-square', email: 'mail', directions: 'navigation', book: 'calendar-check', order: 'shopping-bag', quote: 'file-text', hours: 'clock',
};

/** amenities, by the business's own words: the first pattern that matches gives the icon */
export const AMENITY_ICONS: [RegExp, string][] = [
  [/\b(wi-?fi|internet)\b/i, 'wifi'],
  [/\bmeeting rooms?\b|\bboardrooms?\b|\bconference rooms?\b/i, 'presentation'],
  [/\b24[- ]?hours?\b|\b24\/7\b|\ball[- ]day access\b/i, 'clock'],
  [/\bpower backup\b|\bgenerator\b|\bups\b/i, 'battery-charging'],
  [/\bcctv\b|\bsecurity cameras?\b/i, 'cctv'],
  [/\bmember access\b|\bkey ?card\b|\baccess control\b/i, 'key-round'],
  [/\bonsite staff\b|\breception(ist)?\b|\bfront desk\b/i, 'user-check'],
  [/\btea\b|\bcoffee\b/i, 'coffee'],
  [/\bparking\b/i, 'square-parking'],
  [/\bwheelchair\b|\baccessible\b/i, 'accessibility'],
  [/\bprint(er|ing)\b/i, 'printer'],
  [/\bair[- ]?condition(ed|ing)\b|\bac\b/i, 'snowflake'],
];

/** the icon for a verified action kind, or none */
export const actionIcon = (kind: string): string | undefined => ACTION_ICONS[kind];

/** the icon for an amenity the business states (its own words, verified), or none: an unverified one never gets one */
export function amenityIcon(label: string, verified: boolean): string | undefined {
  if (!verified || !label.trim()) return undefined;
  return AMENITY_ICONS.find(([re]) => re.test(label))?.[1];
}
