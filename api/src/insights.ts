import { createHash } from 'node:crypto';
import type { Request, RequestHandler, Response, Router } from 'express';
import { z } from 'zod';
import type { Ctx } from './context.js';
import { h, HttpError, parse } from './http.js';
import { readCookie, sessionUser } from './session.js';
import { publicTopicsList, topicsFor } from './limits.js';
import { noteTags, topicTags } from './tags.js';
import { countryOf } from './payments/catalog.js';
import { rateLimit } from './growth.js';
import { DuplicateKeyError } from './store/types.js';
import type { AdminRole, Visitor } from './store/schema.js';
import type { PlatformTopic } from './platform.js';

/**
 * G14: topic suggestions from what this browser tells us and what the person does here, and a pseudonymous view of
 * the same for admins. Used only to suggest topics; never sold or shared. People are told on their first visit and
 * can turn it off (which deletes what was kept); a browser sending Global Privacy Control starts with it off.
 * Design: docs/design/LLD.md, G14.
 */
export const VISITOR_COOKIE = 'hmo_vid';
const VID = /^[a-f0-9]{32}$/;
export const aliasOf = (id: string) => 'v-' + createHash('sha256').update('hmo-visitor:' + id).digest('hex').slice(0, 10);
export const WEIGHTS = { view: 1, search: 1, tag: 2, pick: 3, follow: 5, suggestion_click: 2 } as const;
const MAX = { events: 50, searches: 20, topics: 60, tags: 80 };

const str = (n: number) => z.string().max(n);
/** What the browser exposes (all optional; unknown keys are dropped). No canvas, audio or font probing. */
export const signalsSchema = z.object({
  language: str(35), languages: z.array(str(35)).max(10), timezone: str(64), utcOffsetMin: z.number().int().min(-900).max(900),
  platform: str(40), mobile: z.boolean(), brands: z.array(str(60)).max(6), model: str(60), platformVersion: str(30), architecture: str(20),
  browser: str(30), browserVersion: str(20), os: str(30), deviceType: z.enum(['phone', 'tablet', 'desktop']),
  screenW: z.number().int().min(0).max(20000), screenH: z.number().int().min(0).max(20000), viewportW: z.number().int().min(0).max(20000), viewportH: z.number().int().min(0).max(20000),
  pixelRatio: z.number().min(0).max(10), colorDepth: z.number().int().min(0).max(64), orientation: str(30),
  colorScheme: z.enum(['light', 'dark']), reducedMotion: z.boolean(), contrastMore: z.boolean(), forcedColors: z.boolean(),
  cores: z.number().int().min(0).max(1024), memoryGb: z.number().min(0).max(1024), touchPoints: z.number().int().min(0).max(64), coarsePointer: z.boolean(),
  connection: str(20), saveData: z.boolean(), installed: z.boolean(), notifications: z.enum(['default', 'granted', 'denied', 'unsupported']),
  cookies: z.boolean(), doNotTrack: z.boolean(), gpc: z.boolean(),
  referrerHost: str(120), utmSource: str(60), utmMedium: str(60), utmCampaign: str(80), landingPath: str(120), localHour: z.number().int().min(0).max(23),
}).partial();
const event = z.object({
  type: z.enum(['view', 'search', 'tag', 'pick', 'follow', 'suggestion_shown', 'suggestion_click']),
  topicId: str(64).optional(), tag: str(40).optional(), words: str(80).optional(), at: z.number().int().optional(),
});
const body = z.object({ visitorId: z.string().regex(VID), signals: signalsSchema.optional(), events: z.array(event).max(MAX.events).default([]) });

const bump = (m: Record<string, number>, k: string, by: number) => { m[k] = Math.round(((m[k] ?? 0) + by) * 100) / 100; };
const top = (m: Record<string, number>, n: number) => Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n));

/** Who is asking: the signed-in person if any (linked to the visitor, never shown to admins). */
async function optionalUser(ctx: Ctx, req: Request) { try { return await sessionUser(ctx, req); } catch { return null; } }

/** Records signals and events for a visitor (creating it on first contact). Topic and tag interests add up. */
export async function record(ctx: Ctx, input: z.infer<typeof body>, extra: { userId: string | null; country: string }) {
  const now = ctx.now();
  const v: Visitor = (await ctx.store.visitors.findOne({ _id: input.visitorId })) ?? {
    _id: input.visitorId, alias: aliasOf(input.visitorId), firstSeen: now, lastSeen: now, visits: 0, userId: null, country: extra.country,
    signals: {}, topics: {}, tags: {}, searches: [], counts: { events: 0, suggestionsShown: 0, suggestionsClicked: 0 },
  };
  const fresh = !v.visits || now.getTime() - v.lastSeen.getTime() > 30 * 60_000;
  const all = input.events.length ? await ctx.platform.topics() : [];
  const tagsOf = input.events.some((e) => e.topicId) ? await (async () => { const ids = all.map((t) => t._id); const [tt, nt] = await Promise.all([topicTags(ctx, ids), noteTags(ctx, ids)]); return (id: string) => [...new Set([...tt(id), ...nt.topic(id)])]; })() : () => [];
  const known = new Set(all.map((t) => t._id));
  for (const e of input.events) {
    v.counts.events++;
    if (e.type === 'suggestion_shown') { v.counts.suggestionsShown++; continue; }
    if (e.type === 'suggestion_click') v.counts.suggestionsClicked++;
    const w = WEIGHTS[e.type as keyof typeof WEIGHTS] ?? 0;
    if (e.topicId && known.has(e.topicId)) {
      bump(v.topics, e.topicId, w);
      for (const g of tagsOf(e.topicId)) bump(v.tags, g, w / 2);
    }
    if (e.tag) bump(v.tags, e.tag.toLowerCase().slice(0, 30), w);
    if (e.type === 'search' && e.words?.trim()) {
      const words = e.words.trim().toLowerCase().slice(0, 80);
      v.searches = [{ words, at: now }, ...v.searches.filter((x) => x.words !== words)].slice(0, MAX.searches);
      // A searched word that is a tag counts towards that tag.
      const allTags = new Set(Object.keys(v.tags));
      for (const word of words.split(/\s+/)) if (allTags.has(word)) bump(v.tags, word, WEIGHTS.search);
    }
  }
  v.topics = top(v.topics, MAX.topics); v.tags = top(v.tags, MAX.tags);
  const next = { ...v, lastSeen: now, visits: v.visits + (fresh ? 1 : 0), userId: extra.userId ?? v.userId, country: extra.country || v.country, signals: { ...v.signals, ...(input.signals ?? {}) } };
  const { _id, ...fields } = next;
  if (!(await ctx.store.visitors.updateOne({ _id }, { $set: fields }))) {
    await ctx.store.visitors.insertOne(next).catch(async (e) => { if (e instanceof DuplicateKeyError) await ctx.store.visitors.updateOne({ _id }, { $set: fields }); else throw e; });
  }
  return next;
}

export interface Suggestion { id: string; slug: string; title: string; description: string; tags: string[]; reason: string; score: number }

/**
 * Up to `limit` topics this visitor may see and is not following now, best first, each with the main reason. Their own
 * interest (topics ×2, tags on the topic ×2, on its notes ×1) outweighs what people with the same language or country
 * chose (up to 2) and what everyone chose (up to 1), which mainly order things for a new visitor.
 */
export async function suggest(ctx: Ctx, v: Visitor | null, candidates: PlatformTopic[], exclude: Set<string>, limit = 3): Promise<Suggestion[]> {
  const ids = candidates.map((t) => t._id);
  const [tt, nt, crowd] = await Promise.all([topicTags(ctx, ids), noteTags(ctx, ids), ctx.store.visitors.find({}, { sort: { lastSeen: -1 }, limit: 2000 })]);
  const tagsOf = (id: string) => [...new Set([...tt(id), ...nt.topic(id)])];
  const lang = v?.signals.language?.slice(0, 2); const country = v?.country;
  const popular = (pred: (x: Visitor) => boolean) => { const m = new Map<string, number>(); for (const x of crowd) if (x._id !== v?._id && pred(x)) for (const [id, s] of Object.entries(x.topics)) m.set(id, (m.get(id) ?? 0) + Math.min(s, 10)); return m; };
  const near = popular((x) => (!!lang && x.signals.language?.slice(0, 2) === lang) || (!!country && country !== 'XX' && x.country === country));
  const everyone = popular(() => true);
  const max = (m: Map<string, number>) => Math.max(1, ...m.values());
  const nearMax = max(near), allMax = max(everyone);
  const out: Suggestion[] = [];
  for (const t of candidates) {
    if (exclude.has(t._id)) continue;
    const own = v?.topics[t._id] ?? 0;
    // A tag on the topic itself counts twice as much as the same tag on some of its notes.
    const onTopic = new Set(tt(t._id));
    const tagHits = tagsOf(t._id).map((g) => [g, (v?.tags[g] ?? 0) * (onTopic.has(g) ? 2 : 1)] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]);
    const tagScore = tagHits.reduce((a, [, s]) => a + s, 0);
    const nearScore = (near.get(t._id) ?? 0) / nearMax; const allScore = (everyone.get(t._id) ?? 0) / allMax;
    const parts: [number, string][] = [
      [own * 2, `Because you looked at “${t.title}”`],
      [tagScore, tagHits.length ? `Matches your interest in ${tagHits.slice(0, 2).map(([g]) => g).join(' and ')}` : ''],
      [nearScore * 2, lang || country ? 'Chosen by people like you (same language or region)' : ''],
      [allScore, 'Popular with people here'],
    ];
    const score = parts.reduce((a, [s]) => a + s, 0);
    const reason = parts.filter(([s, r]) => s > 0 && r).sort((a, b) => b[0] - a[0])[0]?.[1] ?? 'A good place to start';
    out.push({ id: t._id, slug: t.slug, title: t.title, description: t.description, tags: tt(t._id), reason, score: Math.round(score * 100) / 100 });
  }
  return out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit);
}

const visitorIdOf = (req: Request, given?: unknown) => {
  const id = typeof given === 'string' && VID.test(given) ? given : readCookie(req, VISITOR_COOKIE);
  return id && VID.test(id) ? id : null;
};
const setVisitorCookie = (ctx: Ctx, res: Response, id: string) => res.cookie(VISITOR_COOKIE, id, { httpOnly: true, sameSite: 'lax', secure: ctx.config.secureCookies, maxAge: 365 * 86400000, path: '/' });

export function insightRoutes(ctx: Ctx, api: Router) {
  /** Signals and events from the browser. Anonymous is fine; a signed-in person's visitor is linked to them. */
  api.post('/api/insights/events', h(async (req, res) => {
    const b = parse(body, req.body);
    rateLimit(ctx, `insights:${b.visitorId}`, 60, ctx.now().getTime());
    const user = await optionalUser(ctx, req);
    await record(ctx, b, { userId: user?._id ?? null, country: countryOf(req.headers, b.signals?.timezone) });
    setVisitorCookie(ctx, res, b.visitorId);
    res.status(204).end();
  }));
  /** Suggestions for this visitor (and person, if signed in): only topics they may follow and are not following now. */
  api.get('/api/suggestions', h(async (req, res) => {
    const id = visitorIdOf(req, req.query.visitorId);
    const user = await optionalUser(ctx, req);
    const v = id ? await ctx.store.visitors.findOne({ _id: id }) : null;
    const candidates = user ? await topicsFor(ctx, user) : await publicTopicsList(ctx);
    const following = user ? new Set((await ctx.platform.enrolments(user._id)).filter((e) => e.status === 'active' || e.status === 'paused').map((e) => e.topicId)) : new Set<string>();
    res.set('Cache-Control', 'private, no-store');
    res.json({ suggestions: await suggest(ctx, v, candidates, following, Math.min(6, Number(req.query.limit) || 3)) });
  }));
  /** Turning personalisation off deletes what was kept for this browser (and for the signed-in person). */
  api.delete('/api/insights/me', h(async (req, res) => {
    const id = visitorIdOf(req, req.query.visitorId);
    const user = await optionalUser(ctx, req);
    let n = 0;
    if (id) n += await ctx.store.visitors.deleteMany({ _id: id });
    if (user) n += await ctx.store.visitors.deleteMany({ userId: user._id });
    res.clearCookie(VISITOR_COOKIE, { path: '/' });
    res.json({ deleted: n });
  }));
}

/** Admin: pseudonymous visitors (alias only; never a name, email or account id), their signals and preferences. */
export function insightAdminRoutes(ctx: Ctx) {
  return (api: Router, need: (r: AdminRole) => RequestHandler) => {
    const A = '/api/admin';
    const titles = async () => new Map((await ctx.platform.topics()).map((t) => [t._id, t.title]));
    const row = (v: Visitor, title: Map<string, string>) => ({
      alias: v.alias, firstSeen: v.firstSeen, lastSeen: v.lastSeen, visits: v.visits, signedIn: !!v.userId, country: v.country === 'XX' ? 'unknown' : v.country,
      deviceType: v.signals.deviceType ?? null, os: v.signals.os ?? null, browser: v.signals.browser ?? null, language: v.signals.language ?? null, timezone: v.signals.timezone ?? null,
      installed: v.signals.installed ?? null, colorScheme: v.signals.colorScheme ?? null, referrerHost: v.signals.referrerHost ?? null, utmSource: v.signals.utmSource ?? null,
      topTopics: Object.entries(v.topics).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, score]) => ({ title: title.get(id) ?? '(removed topic)', score })),
      topTags: Object.entries(v.tags).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([tag, score]) => ({ tag, score })),
      searches: v.searches.length, lastSearch: v.searches[0]?.words ?? null, counts: v.counts,
    });
    api.get(`${A}/visitors`, need('viewer'), h(async (_req, res) => {
      const [list, title] = await Promise.all([ctx.store.visitors.find({}, { sort: { lastSeen: -1 }, limit: 1000 }), titles()]);
      const tally = (f: (v: Visitor) => string | null | undefined) => { const m: Record<string, number> = {}; for (const v of list) { const k = f(v) || 'unknown'; m[k] = (m[k] ?? 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([key, count]) => ({ key, count })); };
      const sum = (f: (v: Visitor) => Record<string, number>, name: (k: string) => string) => { const m: Record<string, number> = {}; for (const v of list) for (const [k, s] of Object.entries(f(v))) m[k] = (m[k] ?? 0) + s; return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, score]) => ({ key: name(k), score: Math.round(score) })); };
      const week = ctx.now().getTime() - 7 * 86400000;
      const shown = list.reduce((a, v) => a + v.counts.suggestionsShown, 0); const clicked = list.reduce((a, v) => a + v.counts.suggestionsClicked, 0);
      const words: Record<string, number> = {}; for (const v of list) for (const s of v.searches) words[s.words] = (words[s.words] ?? 0) + 1;
      res.json({
        summary: {
          visitors: list.length, signedIn: list.filter((v) => v.userId).length, active7d: list.filter((v) => v.lastSeen.getTime() >= week).length,
          suggestions: { shown, clicked, rate: shown ? Math.round((clicked / shown) * 1000) / 10 : 0 },
          deviceType: tally((v) => v.signals.deviceType), os: tally((v) => v.signals.os), browser: tally((v) => v.signals.browser), language: tally((v) => v.signals.language?.slice(0, 2)),
          country: tally((v) => (v.country === 'XX' ? null : v.country)), referrer: tally((v) => v.signals.utmSource || v.signals.referrerHost || 'direct'), colorScheme: tally((v) => v.signals.colorScheme),
          topTopics: sum((v) => v.topics, (k) => title.get(k) ?? '(removed topic)'), topTags: sum((v) => v.tags, (k) => k),
          topSearches: Object.entries(words).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([key, count]) => ({ key, count })),
        },
        visitors: list.map((v) => row(v, title)),
      });
    }));
    api.get(`${A}/visitors/:alias`, need('viewer'), h(async (req, res) => {
      const v = await ctx.store.visitors.findOne({ alias: req.params.alias });
      if (!v) throw new HttpError(404, 'not_found', 'No such visitor');
      const title = await titles();
      const candidates = await publicTopicsList(ctx);
      res.json({
        ...row(v, title), signals: v.signals,
        topics: Object.entries(v.topics).sort((a, b) => b[1] - a[1]).map(([id, score]) => ({ title: title.get(id) ?? '(removed topic)', score })),
        tags: Object.entries(v.tags).sort((a, b) => b[1] - a[1]).map(([tag, score]) => ({ tag, score })),
        searchList: v.searches, suggestions: (await suggest(ctx, v, candidates, new Set(), 5)).map(({ title: t, reason, score }) => ({ title: t, reason, score })),
      });
    }));
  };
}
