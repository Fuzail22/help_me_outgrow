import { z } from 'zod';
import type { Ctx } from './context.js';
import { HttpError, h, parse } from './http.js';
import type { RequestHandler, Router } from 'express';
import { audit, type AdminRequest } from './admin/auth.js';
import type { AdminRole } from './store/schema.js';
import { DuplicateKeyError } from './store/types.js';

/**
 * Tags on topics and on single notes (design: docs/design/LLD.md, G12). Kept in this app, keyed by the platform's
 * topic and line ids; the platform knows nothing about them. A tag is lower-case words, digits and dashes.
 */
export const TAG_LIMITS = { perItem: 20, length: 30 };
export const normTag = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N} -]/gu, '').replace(/\s+/g, ' ').trim();

/** Cleans, de-duplicates and checks a list of tags; throws 422 with the reason. */
export function cleanTags(raw: string[]): string[] {
  const out = [...new Set(raw.map(normTag).filter(Boolean))];
  const long = out.find((t) => t.length > TAG_LIMITS.length);
  if (long) throw new HttpError(422, 'invalid_tag', `“${long}” is longer than ${TAG_LIMITS.length} characters`);
  if (out.length > TAG_LIMITS.perItem) throw new HttpError(422, 'too_many_tags', `At most ${TAG_LIMITS.perItem} tags`);
  return out.sort();
}
export const tagList = z.array(z.string().max(60)).max(50);

/** Tags of every topic, and of every note of the given topics (one read each). */
export async function topicTags(ctx: Ctx, topicIds?: string[]) {
  const docs = await ctx.store.topicTags.find(topicIds ? { _id: { $in: topicIds } } : {});
  const m = new Map(docs.map((d) => [d._id, d.tags])); return (id: string) => m.get(id) ?? [];
}
export async function noteTags(ctx: Ctx, topicIds: string[]) {
  const docs = await ctx.store.noteTags.find({ topicId: { $in: topicIds } });
  const byLine = new Map(docs.map((d) => [d._id, d.tags]));
  const byTopic = new Map<string, Set<string>>();
  for (const d of docs) { const s = byTopic.get(d.topicId) ?? new Set(); d.tags.forEach((t) => s.add(t)); byTopic.set(d.topicId, s); }
  return { line: (id: string) => byLine.get(id) ?? [], topic: (id: string) => [...(byTopic.get(id) ?? [])].sort() };
}

type TagCol = Ctx['store']['topicTags'] | Ctx['store']['noteTags'];
/** Saves an item's tags (no tags: the document goes). Two saves at once: the second insert becomes an update. */
export async function saveTags(col: TagCol, id: string, fields: { tags: string[]; updatedAt: Date; updatedBy: string; topicId?: string }) {
  if (!fields.tags.length) { await col.deleteMany({ _id: id }); return; }
  const save = () => col.updateOne({ _id: id }, { $set: fields });
  if (await save()) return;
  await (col as Ctx['store']['noteTags']).insertOne({ _id: id, ...fields } as any).catch(async (e) => { if (e instanceof DuplicateKeyError) await save(); else throw e; });
}


/** G12 admin: tag topics and notes (one at a time or many notes at once); rename, merge or delete a tag everywhere. */
export function tagAdminRoutes(ctx: Ctx) {
  return (api: Router, need: (r: AdminRole) => RequestHandler) => {
    const A = '/api/admin';
    const who = (req: unknown) => (req as AdminRequest).admin.email;
    const topic = async (id: string) => { const t = (await ctx.platform.topics()).find((x) => x._id === id); if (!t) throw new HttpError(404, 'not_found', 'Topic not found'); return t; };

    api.get(`${A}/tags`, need('editor'), h(async (_req, res) => {
      const [tt, nt] = await Promise.all([ctx.store.topicTags.find({}), ctx.store.noteTags.find({})]);
      const count = new Map<string, { topics: number; notes: number }>();
      const bump = (t: string, k: 'topics' | 'notes') => { const c = count.get(t) ?? { topics: 0, notes: 0 }; c[k]++; count.set(t, c); };
      tt.forEach((d) => d.tags.forEach((t) => bump(t, 'topics'))); nt.forEach((d) => d.tags.forEach((t) => bump(t, 'notes')));
      res.json({ tags: [...count].map(([tag, c]) => ({ tag, ...c })).sort((a, b) => a.tag.localeCompare(b.tag)) });
    }));
    api.put(`${A}/topics/:id/tags`, need('editor'), h(async (req, res) => {
      const t = await topic(req.params.id);
      const tags = cleanTags(parse(z.object({ tags: tagList }), req.body).tags);
      const before = (await ctx.store.topicTags.findOne({ _id: t._id }))?.tags ?? [];
      await saveTags(ctx.store.topicTags, t._id, { tags, updatedAt: ctx.now(), updatedBy: who(req) });
      await audit(ctx, who(req), 'topic.tags', t.slug, { tags: before }, { tags });
      res.json({ tags });
    }));
    api.put(`${A}/topics/:id/lines/:lineId/tags`, need('editor'), h(async (req, res) => {
      const t = await topic(req.params.id);
      const line = (await ctx.platform.lines(t._id)).find((l) => l.id === req.params.lineId);
      if (!line) throw new HttpError(404, 'not_found', 'Note not found');
      const tags = cleanTags(parse(z.object({ tags: tagList }), req.body).tags);
      const before = (await ctx.store.noteTags.findOne({ _id: line.id }))?.tags ?? [];
      await saveTags(ctx.store.noteTags, line.id, { topicId: t._id, tags, updatedAt: ctx.now(), updatedBy: who(req) });
      await audit(ctx, who(req), 'line.tags', `${t.slug} #${line.number}`, { tags: before }, { tags });
      res.json({ tags });
    }));
    /** Many notes at once: add and/or remove tags on each chosen note. */
    api.post(`${A}/topics/:id/lines/tags`, need('editor'), h(async (req, res) => {
      const t = await topic(req.params.id);
      const b = parse(z.object({ lineIds: z.array(z.string().min(1).max(64)).min(1).max(1000), add: tagList.default([]), remove: tagList.default([]) }), req.body);
      const add = cleanTags(b.add); const remove = new Set(b.remove.map(normTag));
      const lines = new Map((await ctx.platform.lines(t._id)).map((l) => [l.id, l]));
      const missing = b.lineIds.filter((id) => !lines.has(id));
      if (missing.length) throw new HttpError(404, 'not_found', 'Some of these notes are not in this topic', { missing });
      const have = new Map((await ctx.store.noteTags.find({ _id: { $in: b.lineIds } })).map((d) => [d._id, d.tags]));
      let changed = 0;
      for (const id of new Set(b.lineIds)) {
        const before = have.get(id) ?? [];
        const tags = cleanTags([...before.filter((x) => !remove.has(x)), ...add]);
        if (tags.join('|') === before.join('|')) continue;
        await saveTags(ctx.store.noteTags, id, { topicId: t._id, tags, updatedAt: ctx.now(), updatedBy: who(req) }); changed++;
      }
      if (changed) await audit(ctx, who(req), 'line.tags.bulk', t.slug, null, { notes: changed, add, remove: [...remove] });
      res.json({ changed });
    }));
    /** Rename a tag everywhere; renaming onto an existing tag merges the two. */
    api.patch(`${A}/tags/:tag`, need('editor'), h(async (req, res) => {
      const from = normTag(req.params.tag); const [to] = cleanTags([parse(z.object({ to: z.string().max(60) }), req.body).to]);
      if (!to) throw new HttpError(422, 'invalid_tag', 'Give the new name');
      let n = 0;
      for (const col of [ctx.store.topicTags, ctx.store.noteTags] as TagCol[]) {
        for (const d of await col.find({ tags: from })) { await col.updateOne({ _id: d._id }, { $set: { tags: cleanTags([...d.tags.filter((x) => x !== from), to]), updatedAt: ctx.now(), updatedBy: who(req) } }); n++; }
      }
      if (!n) throw new HttpError(404, 'not_found', 'No such tag');
      await audit(ctx, who(req), 'tag.rename', from, { tag: from }, { tag: to, items: n });
      res.json({ tag: to, items: n });
    }));
    api.delete(`${A}/tags/:tag`, need('editor'), h(async (req, res) => {
      const tag = normTag(req.params.tag); let n = 0;
      for (const col of [ctx.store.topicTags, ctx.store.noteTags] as TagCol[]) {
        for (const d of await col.find({ tags: tag })) { await saveTags(col, d._id, { ...('topicId' in d ? { topicId: (d as any).topicId } : {}), tags: d.tags.filter((x) => x !== tag), updatedAt: ctx.now(), updatedBy: who(req) }); n++; }
      }
      if (!n) throw new HttpError(404, 'not_found', 'No such tag');
      await audit(ctx, who(req), 'tag.delete', tag, { items: n }, null);
      res.status(204).end();
    }));
  };
}
