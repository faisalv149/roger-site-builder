/**
 * Which icon stands for a dish or a service: the first rule whose words match. Each rule names a line icon (Tabler
 * Icons, MIT) and a 3D icon (Microsoft Fluent Emoji 3D, MIT, by its emoji code). Only these icons are bundled (see
 * scripts/build-v2-icons.ts). No icon shows a person: icons of things only.
 */
export interface IconRule { re: RegExp; line: string; d3: string }

export const FOOD_ICONS: IconRule[] = [
  { re: /tikka|chicken leg|drumstick|wings?\b|broast|fried chicken|tandoori chicken|roast chicken/, line: 'meat', d3: '1f357' },
  { re: /steak|beef|burger patty/, line: 'meat', d3: '1f969' },
  { re: /kebab|kabab|seekh|boti|skewer|bar\.?\s?b\.?\s?q|bbq|barbe?cue|grill|ribs|chops|mutton|lamb|meat/, line: 'grill', d3: '1f356' },
  { re: /karahi|kadai|curry|handi|qorma|korma|nihari|haleem|daal|\bdal\b|masala|stew|paya|jalfrezi/, line: 'soup', d3: '1f958' },
  { re: /biryani|pulao|pilaf|fried rice|\brice\b/, line: 'bowl-chopsticks', d3: '1f35b' },
  { re: /naan|nan\b|roti|paratha|chapati|kulcha|flatbread|pita|tandoor/, line: 'bread', d3: '1fad3' },
  { re: /fries|chips/, line: 'burger', d3: '1f35f' },
  { re: /burger/, line: 'burger', d3: '1f354' },
  { re: /pizza/, line: 'pizza', d3: '1f355' },
  { re: /sandwich|club|sub\b|panini/, line: 'bread', d3: '1f96a' },
  { re: /shawarma|wrap|roll|burrito|paratha roll/, line: 'bread', d3: '1f32f' },
  { re: /taco/, line: 'pepper', d3: '1f32e' },
  { re: /noodle|chow ?mein|ramen|pho\b/, line: 'bowl-chopsticks', d3: '1f35c' },
  { re: /pasta|spaghetti|lasagn|macaroni/, line: 'bowl-chopsticks', d3: '1f35d' },
  { re: /sushi|maki|nigiri/, line: 'fish', d3: '1f363' },
  { re: /prawn|shrimp|seafood|lobster/, line: 'fish', d3: '1f364' },
  { re: /fish/, line: 'fish', d3: '1f41f' },
  { re: /salad|raita|coleslaw/, line: 'salad', d3: '1f957' },
  { re: /soup|broth/, line: 'soup', d3: '1f372' },
  { re: /egg|omelet|breakfast|halwa puri|anda/, line: 'egg', d3: '1f373' },
  { re: /samosa|dumpling|momo|pakora|spring roll/, line: 'cooker', d3: '1f95f' },
  { re: /hot ?dog|sausage/, line: 'sausage', d3: '1f32d' },
  { re: /pancake|waffle/, line: 'cookie', d3: '1f95e' },
  { re: /cupcake|muffin/, line: 'cake', d3: '1f9c1' },
  { re: /cake|gateau|cheesecake/, line: 'cake', d3: '1f370' },
  { re: /cookie|biscuit|brownie/, line: 'cookie', d3: '1f36a' },
  { re: /pie|tart|quiche/, line: 'cake', d3: '1f967' },
  { re: /croissant|pastr|bun|sourdough|loaf|baguette|bakery|bread/, line: 'baguette', d3: '1f950' },
  { re: /donut|doughnut/, line: 'cookie', d3: '1f369' },
  { re: /ice ?cream|kulfi|gelato|sundae|frozen yogh?urt/, line: 'ice-cream', d3: '1f368' },
  { re: /dessert|sweet|kheer|gulab|mithai|halwa|jalebi|custard/, line: 'cake', d3: '1f36e' },
  { re: /coffee|espresso|latte|cappuccino|americano|mocha/, line: 'coffee', d3: '2615' },
  { re: /\btea\b|chai|kahwa|green tea/, line: 'cup', d3: '1f375' },
  { re: /juice|smoothie|shake|lassi|lemonade|soda|drink|beverage|mocktail/, line: 'glass-full', d3: '1f964' },
  { re: /cheese/, line: 'cheese', d3: '1f9c0' },
  { re: /sizzler|platter|plate|thali|combo|deal|meal/, line: 'tools-kitchen-2', d3: '1f37d-fe0f' },
];

export const SERVICE_ICONS: IconRule[] = [
  // ways to get food
  { re: /dine.?in|dining|seating|family hall|sit.?down|restaurant/, line: 'armchair', d3: '1fa91' },
  { re: /take.?away|takeout|take.?out|pick.?up|carry.?out|collection/, line: 'shopping-bag', d3: '1f961' },
  { re: /deliver/, line: 'motorbike', d3: '1f6f5' },
  { re: /cater|event|party|wedding|function|banquet/, line: 'confetti', d3: '1f389' },
  { re: /drive.?thr/, line: 'car', d3: '1f697' },
  { re: /book|reserv|appointment/, line: 'calendar-event', d3: '1f5d3-fe0f' },
  { re: /custom (cake|order)|birthday/, line: 'cake', d3: '1f382' },
  // trades and services: what the job is about first, then the general repair rules
  { re: /emergenc|24\s?\/\s?7|24.hour|urgent|same.day/, line: 'urgent', d3: '1f6a8' },
  { re: /inspect|estimate|assess|survey|camera|diagnos/, line: 'search', d3: '1f50d' },
  { re: /storm|hail|wind damage/, line: 'cloud-storm', d3: '26c8-fe0f' },
  { re: /gutter|downspout/, line: 'cloud-rain', d3: '1f327-fe0f' },
  { re: /roof|shingle|re-?roof/, line: 'home', d3: '1f3e0' },
  { re: /siding|masonry|brick|chimney|exterior/, line: 'building', d3: '1f9f1' },
  { re: /skylight|window/, line: 'window', d3: '1fa9f' },
  { re: /solar/, line: 'solar-panel', d3: '2600-fe0f' },
  { re: /insurance|claim|warrant/, line: 'file-certificate', d3: '1f4c4' },
  { re: /drain|clog|unclog|toilet|hydro.?jet|rooter/, line: 'droplet', d3: '1faa0' },
  { re: /leak|water damage|flood|sump/, line: 'ripple', d3: '1f30a' },
  { re: /faucet|sink|fixture|water line|water filt|softener/, line: 'droplet', d3: '1f6b0' },
  { re: /bath|shower|tub/, line: 'bath', d3: '1f6c1' },
  { re: /water heater|tankless|boiler|heater|heating|geyser|furnace|\bgas\b/, line: 'flame', d3: '1f525' },
  { re: /sewer|pipe|repip|plumb|backflow|septic/, line: 'tool', d3: '1f527' },
  { re: /\bac\b|a\/c|air.?condition|cooling|hvac/, line: 'snowflake', d3: '2744-fe0f' },
  { re: /electric|wiring|power|socket/, line: 'bolt', d3: '26a1' },
  { re: /light/, line: 'bulb', d3: '1f4a1' },
  { re: /clean|wash|janitor|sanitiz/, line: 'wash', d3: '1f9fd' },
  { re: /paint/, line: 'paint', d3: '1f58c-fe0f' },
  { re: /construct|renovat|remodel|build|carpent|hammer|addition/, line: 'hammer', d3: '1f528' },
  { re: /commercial|business|office/, line: 'building', d3: '1f3d7-fe0f' },
  { re: /repair|fix|maintenance|install|replace|service/, line: 'tools', d3: '1f9f0' },
  { re: /repair|fix|maintenance|install|replace|service/, line: 'tool', d3: '1f6e0-fe0f' },
  { re: /hair|barber|cut|shave|beard|trim/, line: 'scissors', d3: '1f488' },
  { re: /salon|beauty|facial|makeup|spa|massage|skin|nail/, line: 'massage', d3: '1f9f4' },
  { re: /dent|teeth|tooth/, line: 'dental', d3: '1f9b7' },
  { re: /clinic|doctor|medical|health|check.?up|physio/, line: 'stethoscope', d3: '1fa7a' },
  { re: /pharma|medicine|prescription/, line: 'stethoscope', d3: '1f48a' },
  { re: /pet|groom|vet/, line: 'paw', d3: '1f43e' },
  { re: /\bcar\b|auto|mechanic|tyre|tire|vehicle/, line: 'car', d3: '1f697' },
  { re: /gym|fitness|training|workout|strength/, line: 'barbell', d3: '1f4aa' },
  { re: /yoga|pilates|meditat/, line: 'yoga', d3: '1f33f' },
  { re: /garden|landscap|lawn|plant|tree/, line: 'plant', d3: '1f331' },
  { re: /computer|\bit\b|software|web|tech|network|laptop/, line: 'device-laptop', d3: '1f4bb' },
  { re: /mov(ing|ers)|packing|courier|shipping|parcel/, line: 'package', d3: '1f4e6' },
  { re: /key|lock/, line: 'key', d3: '1f511' },
  { re: /home|house|residential/, line: 'home', d3: '1f3e0' },
  { re: /gift/, line: 'gift', d3: '1f381' },
  { re: /payment|card|cash/, line: 'credit-card', d3: '1f4b3' },
];

/** when nothing matches: a plate for a dish, a star for a service */
export const FALLBACK = { dish: { line: 'tools-kitchen-2', d3: '1f37d-fe0f' }, service: { line: 'star', d3: '2b50' } };

/** the icon for one item: a dish looks in the food rules first, a service in the service rules first; an icon a card
 *  beside it already shows is passed over for the item's next matching icon (two cards look alike only when nothing else fits) */
export function iconFor(item: string, kind: 'dish' | 'service', used?: Set<string>): { line: string; d3: string } {
  const t = item.toLowerCase();
  const order = kind === 'dish' ? [FOOD_ICONS, SERVICE_ICONS] : [SERVICE_ICONS, FOOD_ICONS];
  const hits = order.flatMap((rules) => rules.filter((r) => r.re.test(t))).map((r) => ({ line: r.line, d3: r.d3 }));
  const pick = hits.find((h) => !used?.has(h.d3)) ?? hits[0] ?? FALLBACK[kind];
  used?.add(pick.d3);
  return pick;
}

/** every icon the rules can name (what the build script bundles) */
export const ALL_ICONS = { line: [...new Set([...FOOD_ICONS, ...SERVICE_ICONS].map((r) => r.line).concat(FALLBACK.dish.line, FALLBACK.service.line))],
  d3: [...new Set([...FOOD_ICONS, ...SERVICE_ICONS].map((r) => r.d3).concat(FALLBACK.dish.d3, FALLBACK.service.d3))] };
