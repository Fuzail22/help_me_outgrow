import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import request from 'supertest';
import { ORIGIN, setup } from './helpers.js';

const W = { 'x-admin': '1' };
async function world() {
  const s = await setup({ adminOwnerEmail: 'owner@dev.invalid' });
  const owner = s.as((await s.signIn('Owner')).cookie);
  const invite = async (name: string, role: string) => { await owner.post('/api/admin/admins', { email: `${name.toLowerCase()}@dev.invalid`, role }).set(W).expect(201); return s.as((await s.signIn(name)).cookie); };
  const editor = await invite('Ed', 'editor');
  const loss = s.platform.addTopic({ slug: 'loss' }, 5); const grief = s.platform.addTopic({ slug: 'grief' }, 3);
  const line = (t: { _id: string }, i: number) => `${t._id}_l${i}`;
  return { s, owner, invite, editor, loss, grief, line };
}

describe('G12: tags on topics and notes', () => {
  it('tags a topic and single notes; cleans, de-duplicates and sorts; shows them in the admin lists', async () => {
    const { editor, loss, line } = await world();
    expect((await editor.put(`/api/admin/topics/${loss._id}/tags`, { tags: [' Grief ', 'grief', 'Night-time', 'sleep!'] }).set(W).expect(200)).body).toEqual({ tags: ['grief', 'night-time', 'sleep'] });
    await editor.put(`/api/admin/topics/${loss._id}/lines/${line(loss, 0)}/tags`, { tags: ['Morning', 'hope'] }).set(W).expect(200);
    await editor.put(`/api/admin/topics/${loss._id}/lines/${line(loss, 1)}/tags`, { tags: ['hope'] }).set(W).expect(200);
    const t = (await editor.get('/api/admin/topics').expect(200)).body.topics.find((x: any) => x._id === loss._id);
    expect(t).toMatchObject({ tags: ['grief', 'night-time', 'sleep'], noteTags: ['hope', 'morning'] });
    const lines = (await editor.get(`/api/admin/topics/${loss._id}/lines`).expect(200)).body.lines;
    expect(lines.slice(0, 3).map((l: any) => l.tags)).toEqual([['hope', 'morning'], ['hope'], []]);
    expect((await editor.get('/api/admin/tags').expect(200)).body.tags).toEqual([
      { tag: 'grief', topics: 1, notes: 0 }, { tag: 'hope', topics: 0, notes: 2 }, { tag: 'morning', topics: 0, notes: 1 }, { tag: 'night-time', topics: 1, notes: 0 }, { tag: 'sleep', topics: 1, notes: 0 },
    ]);
    // Clearing the tags removes the document.
    await editor.put(`/api/admin/topics/${loss._id}/tags`, { tags: [] }).set(W).expect(200);
  });

  it('refuses unknown topics and notes, a note from another topic, too long or too many tags', async () => {
    const { s, editor, loss, grief, line } = await world();
    await editor.put('/api/admin/topics/t_nope/tags', { tags: ['x'] }).set(W).expect(404);
    await editor.put(`/api/admin/topics/${loss._id}/lines/${line(grief, 0)}/tags`, { tags: ['x'] }).set(W).expect(404);
    expect((await editor.put(`/api/admin/topics/${loss._id}/tags`, { tags: ['x'.repeat(31)] }).set(W).expect(422)).body.error.code).toBe('invalid_tag');
    expect((await editor.put(`/api/admin/topics/${loss._id}/tags`, { tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }).set(W).expect(422)).body.error.code).toBe('too_many_tags');
    expect(await s.ctx.store.topicTags.count({})).toBe(0);
  });

  it('tags many notes at once (add and remove), and renames, merges and deletes a tag everywhere', async () => {
    const { editor, loss, line } = await world();
    const ids = [0, 1, 2].map((i) => line(loss, i));
    expect((await editor.post(`/api/admin/topics/${loss._id}/lines/tags`, { lineIds: ids, add: ['calm', 'hope'] }).set(W).expect(200)).body).toEqual({ changed: 3 });
    expect((await editor.post(`/api/admin/topics/${loss._id}/lines/tags`, { lineIds: ids.slice(0, 2), remove: ['calm'] }).set(W).expect(200)).body).toEqual({ changed: 2 });
    await editor.post(`/api/admin/topics/${loss._id}/lines/tags`, { lineIds: ['nope'], add: ['x'] }).set(W).expect(404);
    await editor.put(`/api/admin/topics/${loss._id}/tags`, { tags: ['calm'] }).set(W).expect(200);
    expect((await editor.patch('/api/admin/tags/calm', { to: 'Peace' }).set(W).expect(200)).body).toEqual({ tag: 'peace', items: 2 });
    // Renaming onto an existing tag merges: no duplicates.
    await editor.patch('/api/admin/tags/peace', { to: 'hope' }).set(W).expect(200);
    const tags = (await editor.get(`/api/admin/topics/${loss._id}/lines`).expect(200)).body.lines.slice(0, 3).map((l: any) => l.tags);
    expect(tags).toEqual([['hope'], ['hope'], ['hope']]);
    await editor.del('/api/admin/tags/hope').set(W).expect(204);
    expect((await editor.get('/api/admin/tags').expect(200)).body.tags).toEqual([]);
    await editor.del('/api/admin/tags/hope').set(W).expect(404);
  });

  it('is for editors and up, and every change is audited', async () => {
    const { s, owner, invite, editor, loss, line } = await world();
    const support = await invite('Sup', 'support');
    await support.get('/api/admin/tags').expect(403);
    await support.put(`/api/admin/topics/${loss._id}/tags`, { tags: ['x'] }).set(W).expect(403);
    await editor.put(`/api/admin/topics/${loss._id}/tags`, { tags: ['x'] }).set(W).expect(200);
    await editor.put(`/api/admin/topics/${loss._id}/lines/${line(loss, 0)}/tags`, { tags: ['y'] }).set(W).expect(200);
    await editor.post(`/api/admin/topics/${loss._id}/lines/tags`, { lineIds: [line(loss, 1)], add: ['y'] }).set(W).expect(200);
    await editor.patch('/api/admin/tags/y', { to: 'z' }).set(W).expect(200);
    await editor.del('/api/admin/tags/z').set(W).expect(204);
    const log = (await owner.get('/api/admin/audit').expect(200)).body.entries.map((e: any) => e.action).filter((a: string) => /tag/.test(a));
    expect(log).toEqual(['tag.delete', 'tag.rename', 'line.tags.bulk', 'line.tags', 'topic.tags']);
    await request(s.app).put(`/api/admin/topics/${loss._id}/tags`).set('origin', ORIGIN).set(W).send({ tags: [] }).expect(401);
  });

  it('the zip import reads a "# tags:" line for the topic and a tags column for notes', async () => {
    const { s, owner } = await world();
    const cookie = (await s.signIn('Owner')).cookie;
    const send = (buf: Buffer, dry: boolean) => request(s.app).post(`/api/admin/topics/import${dry ? '?dryRun=1' : ''}`).set('cookie', cookie).set('origin', ORIGIN).set(W).set('content-type', 'application/zip').send(buf);
    const zip = Buffer.from(zipSync({ 'calm.csv': strToU8('# slug: calm\n# title: Calm\n# tags: Sleep, night\nbody,tags\n"Breathe out slowly.",breath; Night\n"Nothing to fix tonight."\n') }));
    const preview = (await send(zip, true).expect(200)).body.topics[0];
    expect(preview).toMatchObject({ action: 'create', tags: ['night', 'sleep'] });
    await send(zip, false).expect(200);
    const t = (await owner.get('/api/admin/topics').expect(200)).body.topics.find((x: any) => x.slug === 'calm');
    expect(t).toMatchObject({ tags: ['night', 'sleep'], noteTags: ['breath', 'night'] });
    const lines = (await owner.get(`/api/admin/topics/${t._id}/lines`).expect(200)).body.lines;
    expect(lines.map((l: any) => l.tags)).toEqual([['breath', 'night'], []]);
    expect(s.platform.topicsList.length).toBe(3);
  });
});
