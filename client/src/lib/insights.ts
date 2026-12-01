import { deviceId } from './device';

/**
 * G14: what this browser tells us, and what the person does here, used only to suggest topics (never sold or shared).
 * On by default with a notice on the first visit; "Turn off" stops it and deletes what was kept. A browser that sends
 * Global Privacy Control starts with it off. Nothing here identifies a person: no canvas, audio or font probing.
 */
const API = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const PREF = 'hmo_personalise'; const NOTICE = 'hmo_personalise_notice'; const SENT = 'hmo_signals_sent';
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const gpc = () => (navigator as any).globalPrivacyControl === true;

export const personaliseOn = () => (get(PREF) ?? (gpc() ? 'off' : 'on')) === 'on';
export const noticeSeen = () => get(NOTICE) === '1' || get(PREF) !== null;
export const markNoticeSeen = () => put(NOTICE, '1');
const listeners = new Set<() => void>();
export const onPersonaliseChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

export async function setPersonalise(on: boolean) {
  put(PREF, on ? 'on' : 'off'); markNoticeSeen(); queue.length = 0;
  try { sessionStorage.removeItem(SENT); } catch { /* ignore */ }
  listeners.forEach((f) => f());
  if (!on) await fetch(`${API}/api/insights/me?visitorId=${deviceId()}`, { method: 'DELETE', credentials: API ? 'include' : 'same-origin' }).catch(() => undefined);
  else void sendSignals();
}

function parseUa(ua: string) {
  const browser = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other';
  const version = (/(?:Edg|SamsungBrowser|OPR|Firefox|CriOS|Chrome|Version)\/(\d+)/.exec(ua) ?? [])[1] ?? '';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const tablet = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua));
  return { browser, browserVersion: version, os, deviceType: tablet ? 'tablet' : /Mobi|iPhone|Android/.test(ua) ? 'phone' : 'desktop' } as const;
}
const mq = (q: string) => { try { return matchMedia(q).matches; } catch { return false; } };

/** Everything the browser exposes that can help choose topics (language, time, device, settings, how they arrived). */
export async function collectSignals() {
  const n = navigator as any; const ua = parseUa(navigator.userAgent);
  const s: Record<string, unknown> = {
    ...ua, language: navigator.language, languages: [...(navigator.languages ?? [])].slice(0, 10), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    utcOffsetMin: -new Date().getTimezoneOffset(), localHour: new Date().getHours(),
    screenW: screen.width, screenH: screen.height, viewportW: innerWidth, viewportH: innerHeight, pixelRatio: Math.round(devicePixelRatio * 100) / 100, colorDepth: screen.colorDepth,
    orientation: screen.orientation?.type ?? '', colorScheme: mq('(prefers-color-scheme: dark)') ? 'dark' : 'light', reducedMotion: mq('(prefers-reduced-motion: reduce)'),
    contrastMore: mq('(prefers-contrast: more)'), forcedColors: mq('(forced-colors: active)'), touchPoints: navigator.maxTouchPoints ?? 0, coarsePointer: mq('(pointer: coarse)'),
    installed: mq('(display-mode: standalone)') || n.standalone === true, notifications: 'Notification' in window ? Notification.permission : 'unsupported',
    cookies: navigator.cookieEnabled, doNotTrack: n.doNotTrack === '1', gpc: gpc(),
  };
  if (n.hardwareConcurrency) s.cores = n.hardwareConcurrency;
  if (n.deviceMemory) s.memoryGb = n.deviceMemory;
  if (n.connection) { s.connection = n.connection.effectiveType ?? ''; s.saveData = !!n.connection.saveData; }
  if (n.userAgentData) {
    s.mobile = n.userAgentData.mobile; s.platform = n.userAgentData.platform; s.brands = n.userAgentData.brands?.map((b: any) => `${b.brand} ${b.version}`).slice(0, 6);
    try { const hi = await n.userAgentData.getHighEntropyValues(['model', 'platformVersion', 'architecture']); Object.assign(s, { model: hi.model ?? '', platformVersion: hi.platformVersion ?? '', architecture: hi.architecture ?? '' }); } catch { /* not offered */ }
  }
  // How they arrived: kept from the first page of this visit.
  try {
    const first = JSON.parse(sessionStorage.getItem('hmo_arrival') ?? 'null') ?? (() => { const u = new URL(location.href); const a = { referrerHost: document.referrer ? new URL(document.referrer).host : '', utmSource: u.searchParams.get('utm_source') ?? '', utmMedium: u.searchParams.get('utm_medium') ?? '', utmCampaign: u.searchParams.get('utm_campaign') ?? '', landingPath: u.pathname }; sessionStorage.setItem('hmo_arrival', JSON.stringify(a)); return a; })();
    Object.assign(s, Object.fromEntries(Object.entries(first).filter(([, v]) => v)));
  } catch { /* ignore */ }
  return s;
}

export type InsightEvent = { type: 'view' | 'search' | 'tag' | 'pick' | 'follow' | 'suggestion_shown' | 'suggestion_click'; topicId?: string; tag?: string; words?: string };
const queue: InsightEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
async function post(events: InsightEvent[], signals?: Record<string, unknown>, keepalive = false) {
  await fetch(`${API}/api/insights/events`, { method: 'POST', keepalive, credentials: API ? 'include' : 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ visitorId: deviceId(), events, ...(signals ? { signals } : {}) }) }).catch(() => undefined);
}
/** Once per browser session: the signals (and any waiting events). */
export async function sendSignals() {
  if (!personaliseOn()) return;
  try { if (sessionStorage.getItem(SENT)) return; sessionStorage.setItem(SENT, '1'); } catch { /* ignore */ }
  const signals = await collectSignals();
  sending = sending.then(() => post(queue.splice(0, 50), signals));
  await sending;
}
let sending: Promise<void> = Promise.resolve();
export function flush(keepalive = false): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!queue.length || !personaliseOn()) { queue.length = 0; return sending; }
  const events = queue.splice(0, 50);
  sending = sending.then(() => post(events, undefined, keepalive));
  return sending;
}
export function track(e: InsightEvent) {
  if (!personaliseOn()) return;
  queue.push(e);
  if (!timer) timer = setTimeout(() => flush(), 1500);
}
if (typeof window !== 'undefined') addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(true); });

export interface Suggestion { id: string; slug: string; title: string; description: string; tags: string[]; reason: string }
export async function suggestions(limit = 3): Promise<Suggestion[]> {
  if (!personaliseOn()) return [];
  await flush();
  const r = await fetch(`${API}/api/suggestions?visitorId=${deviceId()}&limit=${limit}`, { credentials: API ? 'include' : 'same-origin' }).catch(() => null);
  return r?.ok ? (await r.json()).suggestions : [];
}
