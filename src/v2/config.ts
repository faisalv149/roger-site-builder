/**
 * V2: a separate generation path driven by the iMessage simulator. Off unless ROGER_V2=1. With the flag off, no V2
 * route, worker step or open path exists, and every existing behaviour is unchanged. Phase 1 read saved research only;
 * Phase 2 adds one capped Claude design call per business, and shows Google photos and reviews only through the existing
 * compliant display path. No Higgsfield call.
 */
export const v2Enabled = () => process.env.ROGER_V2 === '1';
/** a deployment that serves V2 only (ROGER_V2_SITE=1, with ROGER_V2=1): the V2 simulator, the customer's private links,
 *  the staff invites page and the health check; everything else is closed, and staff pages need the staff password */
export const v2Site = () => v2Enabled() && process.env.ROGER_V2_SITE === '1';
/** a business Roger has not researched yet is found on Google and researched live (ROGER_V2_LIVE=1); otherwise V2 covers
 *  saved research only */
export const v2Live = () => process.env.ROGER_V2_LIVE === '1';
/** invite links (customers testing with their own link and its limits): off on the V2 site unless ROGER_V2_INVITES=1.
 *  With them off, the V2 site is staff-only: one simulator link behind the staff password, no per-link limits */
export const v2InvitesOn = () => !v2Site() || process.env.ROGER_V2_INVITES === '1';
/** the V2 site's simulator is for staff only (invites off) */
export const v2StaffSimulator = () => v2Site() && !v2InvitesOn();
/** the V2 site's paths (everything else answers 404 there) */
export const V2_SITE_PATHS = /^\/$|^\/app\/?$|^\/app\/(index\.html|imessage-reviews\.(html|js|css)|v2\.(html|js)|version\.js)$|^\/imessage\/(index\.html|imessage\.(js|css))?$|^\/api\/v2\/|^\/v2\/(p|img)\/|^\/v2\/motion-[a-f0-9]{10}\.js$|^\/v2\/gen\/|^\/v2\/icon3d\/|^\/api\/health$|^\/api\/version$|^\/api\/staff\/me$|^\/api\/studio\/beta-invites(\/|$)|^\/gphoto\/|^\/cards\/|^\/robots\.txt$|^\/favicon/;
/** where the simulated conversation's private links and the page's images point (no real message is ever sent) */
export const v2Origin = () => (process.env.ROGER_PUBLIC_ORIGIN || process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '');
/** a run's private preview path: /v2/p/<32 hex> */
export const PREVIEW_TOKEN = /^[a-f0-9]{32}$/;
/** open without the staff password: the private link, and a run's cleared website photos (the route checks clearance) */
export const v2OpenPath = (path: string) => v2Enabled() && (/^\/v2\/p\/[a-f0-9]{32}$/.test(path) || /^\/v2\/motion-[a-f0-9]{10}\.js$/.test(path) || /^\/v2\/icon3d\/[0-9a-f-]{3,30}\.webp$/.test(path) || /^\/v2\/gen\/v2_[a-f0-9]{16}\/gen_[a-f0-9]{12}\/\d{3,4}$/.test(path) || /^\/v2\/img\/v2_[a-f0-9]{16}\/[A-Za-z0-9_.-]{1,80}\/\d{3,4}$/.test(path));
