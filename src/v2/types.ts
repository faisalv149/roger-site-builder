/** V2 records. Stored in V2's own collections (v2-runs, v2-conversations, v2-links); nothing here is shared with the beta. */

/** where a fact came from: the website page, the Google listing (as saved by research), or the customer's own text */
export interface V2Source { type: 'website' | 'google' | 'owner' | 'inference'; ref: string; locator?: string }
export interface V2Fact<T = string | string[]> {
  field: string; value: T | null;
  status: 'verified' | 'conflicting' | 'needs_review' | 'unknown';
  sources: V2Source[];
  /** may be shown on a page: verified, with at least one source */
  usable: boolean;
  note?: string;
  /** an action's label as the source words it (an order link's "order online") */
  label?: string;
}
export interface V2PhotoClearance {
  id: string; source: 'google' | 'website' | 'owner';
  /** the saved label (what the photo shows), and which saved record it came from; never a new vision call */
  label: string | null; labelFrom: string | null;
  /** the media gate's decision and the customer-preview clearance (open staff reviews, people) */
  gate: 'ok' | 'withhold' | 'review'; cleared: boolean; reasons: string[];
  /** may the page show it, and why not (Phase 2: cleared website photos through Roger's image route, cleared Google
   *  photos through the existing listing-photo path with their credit) */
  shown: boolean; notShownWhy?: string;
  /** what clearance rests on: the saved label only (no one has looked), or a staff inspection of the image itself */
  inspection: 'saved label only' | 'staff inspected: no problem' | 'staff inspected: withheld';
  /** what the page needs to show it: the photo's address, size, and (Google) its fingerprint */
  url?: string; width?: number; height?: number; fp?: string;
}
/** the business's own words or a verified detail the design may paraphrase, with where it came from */
export interface V2Evidence { id: string; text: string; source: V2Source }
export interface V2Brief {
  schema: 'roger.v2-brief'; version: 1 | 2;
  businessKey: string; revision: number; builtAt: string;
  /** the Google listing's place id ("" for a business known from its website alone): Google photos and reviews use it */
  placeId: string;
  /** status: the research's identity status; confirmed: the customer confirmed this exact business by text */
  identity: { name: V2Fact<string>; category: V2Fact<string>; status: string; mapsUrl: string | null; confirmed: { by: 'customer text'; at: string } | null };
  websiteUrl: V2Fact<string>;
  branchScope: { status: 'single' | 'multiple' | 'unresolved' | 'unknown'; locationId: string | null; address: string | null; otherLocations: number; reason: string };
  /** Every page shows a logo. usable: Roger holds a checked copy of the business's own logo (`image`: from its website
   *  header, downloaded, checked to be a decodable logo-sized image and not a photo; or verified in the research), so the
   *  page shows it; otherwise the page shows a drawn mark beside the name (the design's own, or Roger's monogram) */
  logoCandidate: { url: string | null; status: 'none' | 'candidate' | 'confirmed'; sources: V2Source[]; note: string; usable: boolean; image?: V2LogoImage; rejected?: string };
  /** each important fact with its sources: phone, email, address, city, hours, services, serviceArea, orderUrl, and what the customer added */
  facts: Record<string, V2Fact>;
  /** the website's own words (story, claims, services, offerings, the lines on its pages): what a design may paraphrase */
  evidence: V2Evidence[];
  /** the action the page leads with, and why */
  desiredAction: { id: string; why: string };
  /** important facts with no usable value, and the text question that would settle each (null: not asked by text) */
  missing: { field: string; why: string; ask: string | null }[];
  photos: V2PhotoClearance[];
  /** brand colours measured on the website (evidence, not a rule) */
  brandColours: string[];
  /** the saved records this brief was built from (no network) */
  from: { brief: string; photoLabels: string[] };
}

export type VersionState = 'draft' | 'customer-review' | 'staff-approved' | 'published';
/** a designed page's checks: what blocks it from the customer, and what staff should look at */
export interface V2Check {
  at: string;
  /** factual claims the page makes, each with the evidence it cites and whether that evidence supports it */
  claims: { text: string; cites: string[]; supported: boolean; why?: string }[];
  /** what Roger removed from the generated code (scripts, handlers, outside links, unknown images...) */
  sanitized: string[];
  render: { ran: boolean; widths: { width: number; height: number; metrics: Record<string, unknown>; problems: string[]; notes: string[] }[] };
  blocking: string[]; notes: string[];
  /** Roger's own pipeline failed its self-test (a known-good page did not pass): no repair is sent; staff recheck after the fix */
  pipelineFault?: { at: string; problems: string[] };
}
/** the designed code Claude returned (before Roger fills facts, actions, photos and Google content) */
export interface V2Code {
  idea: string; html: string; css: string; fonts: string[];
  /** asked for since the composition prompt (optional: earlier designs have neither): the h1 as written, and the hero chosen and why */
  headline?: string; composition?: { hero: string; reason: string };
  /** ideas for AI hero photographs (the design's own, for its hero photo frame); Roger may play some as a slideshow */
  heroShots?: string[];
}
export interface V2Design {
  model: string; via: string; attempts: number; repairs: string[]; costUsd: number; ms: number;
  /** a later version reuses the first version's design with the facts as they are now (no AI call) */
  reusedFrom?: number;
  calls: { stage: string; attempt: number; inputTokens: number; outputTokens: number; costUsd: number; cacheHit: boolean }[];
}
export interface V2Version {
  n: number; at: string; trigger: string;
  /** draft: made and checked, seen by staff only; customer-review: at the private link; staff-approved: a person approved
   *  this exact version; published: live (not part of Phase 2) */
  state: VersionState;
  build: 'queued' | 'building' | 'done' | 'failed'; queuedAt?: string; heartbeatAt?: string; error?: string;
  brief?: V2Brief; code?: V2Code; design?: V2Design;
  /** the compiled page (facts, actions and photos filled; Google content filled when served) */
  html?: string; check?: V2Check; ms?: number;
  sharedAt?: string; approvedBy?: string; approvedAt?: string;
}
export type RunStage = 'start' | 'choose' | 'confirm' | 'researching' | 'building' | 'asking' | 'review' | 'held';
export interface V2Candidate { placeId: string; businessKey: string; name: string; address?: string; rating?: number; reviewCount?: number; mapsUrl?: string }
export interface V2Run {
  id: string; from: string; createdAt: string; updatedAt: string; stage: RunStage;
  choices?: V2Candidate[]; candidate?: V2Candidate; confirmedAt?: string;
  /** the owner question round (src/v2/questions.ts): the questions it holds in order, and what the owner answered or skipped */
  round?: { queue: string[]; answered: string[]; skipped: string[]; startedAt: string };
  /** the one missing fact asked by text, and what the customer answered */
  asked?: { field: string; question: string; at: string; answeredAt?: string };
  /** facts the customer gave in this conversation (V2 only: never written to the beta's owner inputs) */
  ownerFacts: Record<string, V2Fact>;
  versions: V2Version[];
  /** sha256 of the private preview token */
  tokenHash?: string;
  /** staff changes waiting to be told to the customer in one text (after the last of a quick series) */
  staffNotice?: { dueAt: string; n: number };
  /** an AI-generated hero image (src/v2/hero-image.ts): placed in the hero of the next version; labelled AI-generated */
  heroImage?: { id: string; prompt: string; model: string; endpoint: string; usd: number; at: string; width: number; height: number; requestId?: string };
  /** a hero slideshow: its AI-generated images in order (the first is the still image without motion) */
  heroImages?: { id: string; prompt: string; model: string; endpoint: string; usd: number; at: string; width: number; height: number; requestId?: string }[];
  /** how this business's hero slideshow moves (chosen at random once, then kept) and how long each image stays */
  heroShow?: { kind: HeroShowKind; seconds: number };
  /** the design direction Roger chose for this page (src/v2/directions.ts), kept for every later version */
  direction?: string;
  /** what the business's own brand looked like when its direction was chosen (src/v2/brand-look.ts) */
  brandLook?: { at: string; character: string; fits: string[]; established: boolean; by: string };
  /** the private invite this conversation belongs to (its limits: businesses, designs per business, AI spend) */
  inviteId?: string;
  /** live research of a business Roger had not researched (Google listing and website): the studio job, and its outcome */
  research?: { jobId: string; startedAt: string; finishedAt?: string; costUsd?: number; failed?: string };
  /** what V2 spent on this run: Claude (actual, from the usage records), images (none: no Higgsfield) */
  costs: { aiUsd: number; imageUsd: number; googleCalls: number };
}
export interface V2Message { dir: 'in' | 'out'; text?: string; url?: string; title?: string; subtitle?: string; quickReplies?: string[]; at: string;
  /** a card's picture, and the text its "This is my business" button sends */
  image?: string; choice?: string }
export interface V2Conversation { from: string; startedAt: string; runId?: string; messages: V2Message[]; pending?: boolean }

/** a checked copy of the business's own logo, held by Roger (the business's own image, not Google content) */
export interface V2LogoImage {
  /** the trimmed logo as a PNG data URI, at most 160px tall */
  dataUri: string;
  width: number;
  height: number;
  /** wide (name beside a mark), stacked (name under or over a mark), square (a mark or badge) */
  shape: 'wide' | 'stacked' | 'square';
  /** the logo's main colour (its most common opaque colour), to judge it against the header behind it */
  tone: string;
  /** a transparent background: the header shows through, so the tone must read on it */
  transparent: boolean;
  from: string;
  checkedAt: string;
}

/** the ways a hero slideshow can move from one image to the next */
export const HERO_SHOW_KINDS = ['kenburns', 'slide', 'wipe', 'rise', 'zoom'] as const;
export type HeroShowKind = typeof HERO_SHOW_KINDS[number];
