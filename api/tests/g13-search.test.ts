import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { setup } from './helpers.js';

const W = { 'x-admin': '1' };

describe('G13: topics people can search, with their tags', () => {
  it('before sign-in lists only public, unretired topics for everyone, with topic and note tags', async () => {
    const s = await setup({ adminOwnerEmail: 'owner@dev.invalid' });
    const owner = s.as((await s.signIn('Owner')).cookie);
    const loss = s.platform.addTopic({ slug: 'loss', title: 'Loss', description: 'When someone is gone.' }, 4);
    const grief = s.platform.addTopic({ slug: 'grief' });
    s.platform.addTopic({ slug: 'draft', visibility: 'private' });
    s.platform.addTopic({ slug: 'old', retiredAt: '2026-01-01T00:00:00Z' });
    s.platform.addTopic({ slug: 'journal-prompts', visibility: 'private' });
    await owner.put(`/api/admin/topics/${loss._id}/tags`, { tags: ['bereavement'] }).set(W).expect(200);
    await owner.put(`/api/admin/topics/${loss._id}/lines/${loss._id}_l1/tags`, { tags: ['sleep'] }).set(W).expect(200);
    await owner.put(`/api/admin/topics/${grief._id}/audience`, { mode: 'restricted', groupIds: [], userIds: [] }).set(W).expect(200);
    const r = await request(s.app).get('/api/public/topics').expect(200);
    expect(r.headers['cache-control']).toBe('public, max-age=60');
    expect(r.body.topics).toEqual([{ id: loss._id, slug: 'loss', title: 'Loss', description: 'When someone is gone.', sensitive: false, itemCount: 4, repeat: false, tags: ['bereavement'], noteTags: ['sleep'] }]);
  });

  it('signed in, the person’s own list carries the same tags (and their restricted topics)', async () => {
    const s = await setup({ adminOwnerEmail: 'owner@dev.invalid' });
    const owner = s.as((await s.signIn('Owner')).cookie);
    const grief = s.platform.addTopic({ slug: 'grief' });
    const asha = await s.signIn('Asha');
    await owner.put(`/api/admin/topics/${grief._id}/tags`, { tags: ['loss', 'night'] }).set(W).expect(200);
    await owner.put(`/api/admin/topics/${grief._id}/audience`, { mode: 'restricted', userIds: [asha.id] }).set(W).expect(200);
    const mine = (await s.as(asha.cookie).get('/api/me/limits').expect(200)).body.topics;
    expect(mine).toMatchObject([{ id: grief._id, tags: ['loss', 'night'], noteTags: [] }]);
    expect((await request(s.app).get('/api/public/topics').expect(200)).body.topics).toEqual([]);
  });
});
