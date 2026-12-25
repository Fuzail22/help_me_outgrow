/** A random id for this browser (not a fingerprint): referral visits from your own devices never count. */
const KEY = 'hmo_device'; const REF = 'hmo_ref'; const REF_DAYS = 30;
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
export function deviceId(): string {
  try { let id = localStorage.getItem(KEY); if (!id) { id = random(); localStorage.setItem(KEY, id); } return id; } catch { return random(); }
}
/** The referral code this browser arrived with, kept for 30 days so a later sign-up still counts. */
export function rememberRef(code: string) { try { localStorage.setItem(REF, JSON.stringify({ code, at: Date.now() })); } catch { /* private mode */ } }
export function currentRef(): string | null {
  try { const r = JSON.parse(localStorage.getItem(REF) ?? 'null'); return r && Date.now() - r.at < REF_DAYS * 86400000 ? r.code : null; } catch { return null; }
}
/**
 * G16: the campaign link this browser arrived through (utm_source, utm_medium, utm_campaign), kept 30 days so a later
 * sign-up still counts for it. The first link wins until it expires. Not sent with a sign-in from a browser that asks
 * not to be tracked (Global Privacy Control); the anonymous visit count still includes it.
 */
export interface Campaign { source: string; medium: string | null; campaign: string | null }
const CAMPAIGN = 'hmo_campaign'; const CAMPAIGN_DAYS = 30;
const clean = (v: string | null) => { const x = (v ?? '').trim().toLowerCase(); return /^[a-z0-9_.-]{1,60}$/.test(x) ? x : null; };
export function campaignFromUrl(href: string): Campaign | null {
  const u = new URL(href); const source = clean(u.searchParams.get('utm_source'));
  return source ? { source, medium: clean(u.searchParams.get('utm_medium')), campaign: clean(u.searchParams.get('utm_campaign')) } : null;
}
export function rememberCampaign(c: Campaign) {
  try { if (!currentCampaign()) localStorage.setItem(CAMPAIGN, JSON.stringify({ ...c, at: Date.now() })); } catch { /* private mode */ }
}
export function currentCampaign(): Campaign | null {
  try { const c = JSON.parse(localStorage.getItem(CAMPAIGN) ?? 'null'); return c && Date.now() - c.at < CAMPAIGN_DAYS * 86400000 ? { source: c.source, medium: c.medium ?? null, campaign: c.campaign ?? null } : null; } catch { return null; }
}
const gpc = () => (navigator as any).globalPrivacyControl === true;
export const arrival = () => ({ deviceId: deviceId(), ref: currentRef(), campaign: gpc() ? null : currentCampaign() });
