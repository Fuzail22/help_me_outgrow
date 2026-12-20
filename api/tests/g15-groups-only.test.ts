import { describe, expect, it } from 'vitest';
import { ALL_DAYS, setup } from './helpers.js';

const W = { 'x-admin': '1' };
const body = (topicId: string) => ({ topicId, slots: ALL_DAYS('08:00'), timezone: 'Asia/Kolkata', endDate: '2026-12-19' });

async function world() {
  const s = await setup({ adminOwnerEmail: 'owner@dev.invalid' });
  const owner = s.as((await s.signIn('Owner')).cookie);
  const invite = async (name: string, role: string) => { await owner.post('/api/admin/admins', { email: `${name.toLowerCase()}@dev.invalid`, role }).set(W).expect(201); return s.as((await s.signIn(name)).cookie); };
  const editor = await invite('Ed', 'editor');
  const loss = s.platform.addTopic({ slug: 'loss' }); const work = s.platform.addTopic({ slug: 'work' });
  const ward = s.platform.addTopic({ slug: 'ward' }); const night = s.platform.addTopic({ slug: 'night' }); const other = s.platform.addTopic({ slug: 'other' });
  const asha = await s.signIn('Asha'); const ravi = await s.signIn('Ravi');
  const nurses = (await editor.post('/api/admin/groups', { name: 'Nurses' }).set(W).expect(201)).body;
  const choir = (await editor.post('/api/admin/groups', { name: 'Choir' }).set(W).expect(201)).body;
  const elsewhere = (await editor.post('/api/admin/groups', { name: 'Elsewhere' }).set(W).expect(201)).body;
  for (const [g, u] of [[nurses, asha], [choir, asha], [nurses, ravi]] as const) await editor.post(`/api/admin/groups/${g._id}/members`, { userIds: [u.id] }).set(W).expect(201);
  await editor.put(`/api/admin/topics/${ward._id}/audience`, { mode: 'restricted', groupIds: [nurses._id] }).set(W).expect(200);
  await editor.put(`/api/admin/topics/${night._id}/audience`, { mode: 'restricted', groupIds: [choir._id] }).set(W).expect(200);
  await editor.put(`/api/admin/topics/${other._id}/audience`, { mode: 'restricted', groupIds: [elsewhere._id], userIds: [asha.id] }).set(W).expect(200);
  const slugs = async (cookie: string) => (await s.as(cookie).get('/api/me/limits').expect(200)).body.topics.map((t: any) => t.slug).sort();
  return { s, owner, invite, editor, loss, work, ward, night, other, asha, ravi, nurses, choir, slugs };
}

describe('G15: show some people only their groups’ topics', () => {
  it('a group set to "only these topics" hides public topics from its members; other groups’ and named topics still show', async () => {
    const { editor, asha, ravi, nurses, slugs } = await world();
    expect(await slugs(asha.cookie)).toEqual(['loss', 'night', 'other', 'ward', 'work']);
    const g = (await editor.patch(`/api/admin/groups/${nurses._id}`, { exclusive: true }).set(W).expect(200)).body;
    expect(g.exclusive).toBe(true);
    // Asha: Nurses (ward) and Choir (night) topics, and the one that names her; no public topics.
    expect(await slugs(asha.cookie)).toEqual(['night', 'other', 'ward']);
    expect(await slugs(ravi.cookie)).toEqual(['ward']);
    // Someone in no such group is unaffected.
    const { body } = await editor.get('/api/admin/groups').expect(200);
    expect(body.groups.find((x: any) => x.name === 'Nurses')).toMatchObject({ exclusive: true, memberCount: 2 });
    await editor.patch(`/api/admin/groups/${nurses._id}`, { exclusive: false }).set(W).expect(200);
    expect(await slugs(ravi.cookie)).toEqual(['loss', 'ward', 'work']);
  });

  it('a person’s own setting wins: "groups only" for one person, or "all" despite their group', async () => {
    const { s, owner, editor, asha, ravi, nurses, slugs } = await world();
    const v = (await editor.put(`/api/admin/users/${ravi.id}/topic-scope`, { scope: 'groups' }).set(W).expect(200)).body;
    expect(v).toMatchObject({ scope: 'groups', groupsOnly: { on: true, because: { kind: 'person' } }, topics: [{ title: 'ward' }] });
    expect(await slugs(ravi.cookie)).toEqual(['ward']);
    expect(await slugs(asha.cookie)).toEqual(['loss', 'night', 'other', 'ward', 'work']);
    await editor.patch(`/api/admin/groups/${nurses._id}`, { exclusive: true }).set(W).expect(200);
    await editor.put(`/api/admin/users/${asha.id}/topic-scope`, { scope: 'all' }).set(W).expect(200);
    expect(await slugs(asha.cookie)).toEqual(['loss', 'night', 'other', 'ward', 'work']);
    // Back to following the groups: the Nurses setting applies again, and the admin sees why.
    await editor.put(`/api/admin/users/${asha.id}/topic-scope`, { scope: 'follow' }).set(W).expect(200);
    expect((await s.ctx.store.users.findOne({ _id: asha.id }))!).not.toHaveProperty('topicScope');
    const p = (await owner.get(`/api/admin/users/${asha.id}`).expect(200)).body.topicAccess;
    expect(p).toMatchObject({ scope: 'follow', groupsOnly: { on: true, because: { kind: 'group', groups: [{ name: 'Nurses' }] } } });
    expect(p.topics.map((t: any) => t.title).sort()).toEqual(['night', 'other', 'ward']);
    await editor.put(`/api/admin/users/${asha.id}/topic-scope`, { scope: 'everything' }).set(W).expect(422);
    await editor.put('/api/admin/users/u_nobody/topic-scope', { scope: 'all' }).set(W).expect(404);
  });

  it('hidden public topics cannot be started; running courses on them go on; own topics stay', async () => {
    const { s, owner, editor, loss, asha, nurses, slugs } = await world();
    const c = s.as(asha.cookie);
    const e = (await c.post('/api/enrolments', body(loss._id)).expect(201)).body;
    await owner.post(`/api/admin/users/${asha.id}/entitlements`, { kind: 'own_topic', topicId: null, amount: 1, months: null, note: 'gift' }).set(W).expect(201);
    const own = (await c.post('/api/own-topics', { title: 'Mine', visibility: 'private' }).expect(201)).body;
    await editor.patch(`/api/admin/groups/${nurses._id}`, { exclusive: true }).set(W).expect(200);
    expect(await slugs(asha.cookie)).toEqual(['night', 'other', own.platformTopicId.replace(/^t_/, ''), 'ward'].sort());
    expect((await c.get('/api/enrolments').expect(200)).body.enrolments).toMatchObject([{ id: e.id, status: 'active' }]);
    await c.patch(`/api/enrolments/${e.id}`, { action: 'pause' }).expect(200);
    await c.patch(`/api/enrolments/${e.id}`, { action: 'cancel' }).expect(200);
    await c.post('/api/enrolments', body(loss._id)).expect(404);
    expect((await c.get('/api/suggestions').expect(200)).body.suggestions.map((x: any) => x.title)).not.toContain('loss');
  });

  it('is for editors and up, and audited', async () => {
    const { owner, invite, editor, asha, nurses } = await world();
    const support = await invite('Sup', 'support');
    await support.patch(`/api/admin/groups/${nurses._id}`, { exclusive: true }).set(W).expect(403);
    await support.put(`/api/admin/users/${asha.id}/topic-scope`, { scope: 'groups' }).set(W).expect(403);
    await editor.patch(`/api/admin/groups/${nurses._id}`, { exclusive: true }).set(W).expect(200);
    await editor.put(`/api/admin/users/${asha.id}/topic-scope`, { scope: 'groups' }).set(W).expect(200);
    const log = (await owner.get('/api/admin/audit').expect(200)).body.entries;
    expect(log[0]).toMatchObject({ action: 'user.topic_scope', target: 'asha@dev.invalid', before: { scope: 'follow' }, after: { scope: 'groups' } });
    expect(log[1]).toMatchObject({ action: 'group.update', before: { exclusive: false }, after: { exclusive: true } });
  });
});
