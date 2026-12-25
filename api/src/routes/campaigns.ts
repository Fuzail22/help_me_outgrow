import type { RequestHandler, Router } from 'express';
import { z } from 'zod';
import type { Ctx } from '../context.js';
import { h, HttpError, parse } from '../http.js';
import { newId } from '../ids.js';
import { audit, type AdminRequest } from '../admin/auth.js';
import { rateLimit } from '../growth.js';
import { campaignTouch } from './auth.js';
import { DuplicateKeyError } from '../store/types.js';
import type { AdminRole, CampaignLink } from '../store/schema.js';

/**
 * G16: campaign links, one per place a link goes (a reel, a WhatsApp group, a newsletter…), and what each brought:
 * visits (anonymous daily counters), sign-ups (the account's first touch), first courses and purchases.
 * Design: docs/design/LLD.md, G16.
 */
export const CHANNELS: Record<string, { label: string; medium: string; prefix: string }> = {
  instagram: { label: 'Instagram', medium: 'social', prefix: 'ig' },
  whatsapp: { label: 'WhatsApp', medium: 'messaging', prefix: 'wa' },
  youtube: { label: 'YouTube', medium: 'video', prefix: 'yt' },
  facebook: { label: 'Facebook', medium: 'social', prefix: 'fb' },
  linkedin: { label: 'LinkedIn', medium: 'social', prefix: 'li' },
  x: { label: 'X', medium: 'social', prefix: 'x' },
  email: { label: 'Email', medium: 'email', prefix: 'email' },
  custom: { label: 'Custom', medium: '', prefix: '' },
};
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{1,40}$/, 'Use lower-case letters, digits, dots, dashes or underscores (up to 40)');
const createBody = z.object({
  channel: z.enum(Object.keys(CHANNELS) as [string, ...string[]]), source: slug, medium: slug.optional(), campaign: slug,
  placement: z.string().trim().min(1).max(200), postedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(), notes: z.string().trim().max(500).default(''),
});
const patchBody = z.object({ placement: z.string().trim().min(1).max(200).optional(), postedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), notes: z.string().trim().max(500).optional(), archived: z.boolean().optional() });

export const linkUrl = (origin: string, l: Pick<CampaignLink, 'source' | 'medium' | 'campaign'>) =>
  `${origin}/?${new URLSearchParams({ utm_source: l.source, utm_medium: l.medium, utm_campaign: l.campaign })}`;

/** The next free source for a channel and a short name: ig_reel1, ig_reel2 … */
export async function suggestSource(ctx: Ctx, channel: string, kind: string) {
  const base = [CHANNELS[channel]?.prefix, kind.toLowerCase().replace(/[^a-z0-9]+/g, '')].filter(Boolean).join('_') || 'link';
  const taken = new Set((await ctx.store.campaignLinks.find({ source: { $regex: `^${base.replace(/[.]/g, '\\.')}\\d+$` } })).map((l) => l.source));
  for (let n = 1; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`;
}

/** Per source: visits, sign-ups, first courses, paid orders and revenue (by currency). */
async function stats(ctx: Ctx) {
  const [hits, users] = await Promise.all([ctx.store.campaignHits.find({}), ctx.store.users.find({ 'arrivedVia.source': { $exists: true, $ne: null } })]);
  const by = new Map<string, { visits: number; signups: number; courses: number; paid: number; revenue: Record<string, number>; lastVisit: string | null }>();
  const get = (s: string) => { let x = by.get(s); if (!x) { x = { visits: 0, signups: 0, courses: 0, paid: 0, revenue: {}, lastVisit: null }; by.set(s, x); } return x; };
  for (const h of hits) { const x = get(h.source); x.visits += h.visits; if (!x.lastVisit || h.day > x.lastVisit) x.lastVisit = h.day; }
  const sourceOf = new Map<string, string>();
  for (const u of users) { const x = get(u.arrivedVia!.source); x.signups++; if (u.firstCourseAt) x.courses++; sourceOf.set(u._id, u.arrivedVia!.source); }
  if (sourceOf.size) {
    const paid = await ctx.store.orders.find({ status: 'paid', userId: { $in: [...sourceOf.keys()] } });
    const buyers = new Map<string, Set<string>>();
    for (const o of paid) {
      const s = sourceOf.get(o.userId)!; const x = get(s);
      x.revenue[o.currency] = (x.revenue[o.currency] ?? 0) + o.amountMinor;
      const b = buyers.get(s) ?? new Set(); b.add(o.userId); buyers.set(s, b);
    }
    for (const [s, b] of buyers) get(s).paid = b.size;
  }
  return by;
}

export function campaignRoutes(ctx: Ctx, api: Router) {
  /** One anonymous visit per browser session through a utm_source (the app sends it once). No id is kept. */
  api.post('/api/campaigns/hit', h(async (req, res) => {
    const b = parse(campaignTouch, req.body);
    rateLimit(ctx, `hit:${req.ip}`, 30, ctx.now().getTime());
    const day = ctx.now().toISOString().slice(0, 10); const _id = `${b.source}|${day}`;
    if (!(await ctx.store.campaignHits.updateOne({ _id }, { $inc: { visits: 1 } }))) {
      await ctx.store.campaignHits.insertOne({ _id, source: b.source, day, visits: 1 }).catch(async (e) => { if (e instanceof DuplicateKeyError) await ctx.store.campaignHits.updateOne({ _id }, { $inc: { visits: 1 } }); else throw e; });
    }
    res.status(204).end();
  }));
}

export function campaignAdminRoutes(ctx: Ctx) {
  return (api: Router, need: (r: AdminRole) => RequestHandler) => {
    const A = '/api/admin/campaigns';
    const who = (req: unknown) => (req as AdminRequest).admin.email;
    const zero = { visits: 0, signups: 0, courses: 0, paid: 0, revenue: {}, lastVisit: null };

    api.get(A, need('viewer'), h(async (_req, res) => {
      const [links, by] = await Promise.all([ctx.store.campaignLinks.find({}, { sort: { createdAt: -1 } }), stats(ctx)]);
      const known = new Set(links.map((l) => l.source));
      res.json({
        channels: CHANNELS,
        links: links.map((l) => ({ ...l, url: linkUrl(ctx.config.appOrigin, l), stats: by.get(l.source) ?? zero })),
        // Sources seen in visits or sign-ups that have no link here (typed by hand, or an old link): register them.
        untracked: [...by].filter(([s]) => !known.has(s)).map(([source, st]) => ({ source, ...st })).sort((a, b) => b.visits - a.visits),
      });
    }));
    api.get(`${A}/suggest`, need('editor'), h(async (req, res) => {
      const channel = typeof req.query.channel === 'string' && CHANNELS[req.query.channel] ? req.query.channel : 'custom';
      res.json({ source: await suggestSource(ctx, channel, typeof req.query.kind === 'string' ? req.query.kind.slice(0, 20) : ''), medium: CHANNELS[channel].medium });
    }));
    api.post(A, need('editor'), h(async (req, res) => {
      const b = parse(createBody, req.body);
      const medium = b.medium ?? CHANNELS[b.channel].medium;
      if (!medium) throw new HttpError(422, 'validation_failed', 'Name the medium for a custom channel (e.g. poster, podcast, partner)');
      const l: CampaignLink = { _id: newId('cl_'), source: b.source, medium, campaign: b.campaign, channel: b.channel, placement: b.placement, postedAt: b.postedAt ?? null, notes: b.notes, createdBy: who(req), createdAt: ctx.now(), archivedAt: null };
      await ctx.store.campaignLinks.insertOne(l).catch((e) => { if (e instanceof DuplicateKeyError) throw new HttpError(409, 'source_taken', `“${b.source}” is already a link; choose another name`); throw e; });
      await audit(ctx, who(req), 'campaign.create', l.source, null, { medium, campaign: l.campaign, channel: l.channel, placement: l.placement });
      res.status(201).json({ ...l, url: linkUrl(ctx.config.appOrigin, l) });
    }));
    /** Where it went, the date and notes can change; the link itself (its UTM values) cannot, since it may be out. */
    api.patch(`${A}/:id`, need('editor'), h(async (req, res) => {
      if (['source', 'medium', 'campaign', 'channel'].some((k) => k in (req.body ?? {}))) throw new HttpError(422, 'link_fixed', 'A link’s source, medium and campaign cannot change once made: archive it and make a new one');
      const b = parse(patchBody, req.body);
      const before = await ctx.store.campaignLinks.findOne({ _id: req.params.id });
      if (!before) throw new HttpError(404, 'not_found', 'No such link');
      const { archived, ...rest } = b;
      const set = { ...rest, ...(archived !== undefined ? { archivedAt: archived ? ctx.now() : null } : {}) };
      const l = (await ctx.store.campaignLinks.findOneAndUpdate({ _id: before._id }, { $set: set }))!;
      await audit(ctx, who(req), archived !== undefined ? (archived ? 'campaign.archive' : 'campaign.unarchive') : 'campaign.update', l.source,
        { placement: before.placement, postedAt: before.postedAt, notes: before.notes }, { placement: l.placement, postedAt: l.postedAt, notes: l.notes });
      res.json({ ...l, url: linkUrl(ctx.config.appOrigin, l) });
    }));
  };
}
