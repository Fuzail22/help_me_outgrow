import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { ORIGIN, setup } from './helpers.js';
import { aliasOf } from '../src/insights.js';

const W = { 'x-admin': '1' };
const vid = (n: number) => n.toString(16).padStart(32, '0');
const signals = { language: 'en-IN', timezone: 'Asia/Kolkata', deviceType: 'phone', os: 'Android', browser: 'Chrome', screenW: 412, screenH: 915, colorScheme: 'dark', installed: false, referrerHost: 'instagram.com' };

async function world() {
  const s = await setup({ adminOwnerEmail: 'owner@dev.invalid' });
  const owner = s.as((await s.signIn('Owner')).cookie);
  const loss = s.platform.addTopic({ slug: 'loss', title: 'Loss' }); const sleep = s.platform.addTopic({ slug: 'sleepless', title: 'Sleepless nights' });
  const work = s.platform.addTopic({ slug: 'burnt-out', title: 'Burnt out' }); const hidden = s.platform.addTopic({ slug: 'hidden', title: 'Hidden' });
  await owner.put(`/api/admin/topics/${loss._id}/tags`, { tags: ['grief'] }).set(W).expect(200);
  await owner.put(`/api/admin/topics/${sleep._id}/tags`, { tags: ['sleep', 'night'] }).set(W).expect(200);
  await owner.put(`/api/admin/topics/${work._id}/lines/${work._id}_l0/tags`, { tags: ['sleep'] }).set(W).expect(200);
  await owner.put(`/api/admin/topics/${hidden._id}/audience`, { mode: 'restricted' }).set(W).expect(200);
  const send = (b: object, cookie?: string) => { const r = request(s.app).post('/api/insights/events').set('origin', ORIGIN); if (cookie) r.set('cookie', cookie); return r.send(b); };
  const suggestions = (v: string, cookie?: string) => { const r = request(s.app).get(`/api/suggestions?visitorId=${v}`); if (cookie) r.set('cookie', cookie); return r.expect(200).then((x) => x.body.suggestions); };
  return { s, owner, loss, sleep, work, hidden, send, suggestions };
}

describe('G14: suggestions and pseudonymous visitor insights', () => {
  it('records signals and events; interest in a topic spreads to its tags; searched tag words count', async () => {
    const { s, loss, send } = await world();
    await send({ visitorId: vid(1), signals, events: [{ type: 'view', topicId: loss._id }, { type: 'pick', topicId: loss._id }, { type: 'tag', tag: 'Night' }, { type: 'search', words: 'grief at night' }] }).expect(204)
      .then((r) => expect(String(r.headers['set-cookie'])).toMatch(/hmo_vid=0+1; .*HttpOnly/));
    const v = (await s.ctx.store.visitors.findOne({ _id: vid(1) }))!;
    expect(v).toMatchObject({ alias: aliasOf(vid(1)), visits: 1, userId: null, country: 'IN', signals: { language: 'en-IN', deviceType: 'phone' }, topics: { [loss._id]: 4 }, searches: [{ words: 'grief at night' }] });
    expect(v.tags).toEqual({ grief: 3, night: 3 }); // view 0.5 + pick 1.5 + searched 1 = 3; tag 2 + searched 1
    expect(v.counts).toEqual({ events: 4, suggestionsShown: 0, suggestionsClicked: 0 });
    // Bad input is refused; unknown signal keys are dropped.
    await send({ visitorId: 'not-an-id', events: [] }).expect(422);
    await send({ visitorId: vid(1), signals: { secretThing: 1 }, events: [] }).expect(204);
    expect((await s.ctx.store.visitors.findOne({ _id: vid(1) }))!.signals).not.toHaveProperty('secretThing');
  });

  it('suggests by own interest, then tags, then people like them; never a hidden or followed topic; says why', async () => {
    const { s, loss, sleep, work, hidden, send, suggestions } = await world();
    // Someone with the same language chose Burnt out.
    await send({ visitorId: vid(2), signals, events: [{ type: 'pick', topicId: work._id }, { type: 'follow', topicId: work._id }] }).expect(204);
    // This visitor showed interest in sleep.
    await send({ visitorId: vid(3), signals, events: [{ type: 'tag', tag: 'sleep' }, { type: 'tag', tag: 'sleep' }] }).expect(204);
    const got = await suggestions(vid(3));
    expect(got.map((x: any) => x.title)).toEqual(['Sleepless nights', 'Burnt out', 'Loss']);
    expect(got[0].reason).toBe('Matches your interest in sleep');
    expect(got.map((x: any) => x.id)).not.toContain(hidden._id);
    // Signed in and following Sleepless nights: it is left out.
    const asha = await s.signIn('Asha');
    await s.as(asha.cookie).post('/api/enrolments', { topicId: sleep._id, slots: [{ day: 1, time: '08:00' }], timezone: 'Asia/Kolkata', endDate: '2026-12-19' }).expect(201);
    expect((await suggestions(vid(3), asha.cookie)).map((x: any) => x.title)).toEqual(['Burnt out', 'Loss']);
    // A brand-new visitor gets what is popular.
    expect((await suggestions(vid(9)))[0]).toMatchObject({ title: 'Burnt out' });
    void loss;
  });

  it('turning it off deletes the browser’s record and the signed-in person’s; deleting an account does too', async () => {
    const { s, loss, send } = await world();
    const asha = await s.signIn('Asha');
    await send({ visitorId: vid(4), events: [{ type: 'view', topicId: loss._id }] }, asha.cookie).expect(204);
    expect((await s.ctx.store.visitors.findOne({ _id: vid(4) }))!.userId).toBe(asha.id);
    await send({ visitorId: vid(5), events: [{ type: 'view', topicId: loss._id }] }, asha.cookie).expect(204);
    expect((await request(s.app).delete(`/api/insights/me?visitorId=${vid(4)}`).set('origin', ORIGIN).set('cookie', asha.cookie).expect(200)).body).toEqual({ deleted: 2 });
    await send({ visitorId: vid(6), events: [] }, asha.cookie).expect(204);
    const { deleteUser } = await import('../src/users.js');
    await deleteUser(s.ctx, asha.id);
    expect(await s.ctx.store.visitors.count({})).toBe(0);
  });

  it('admins see visitors by alias only (no name, email or account id), with totals; viewers and up', async () => {
    const { s, owner, loss, send } = await world();
    const asha = await s.signIn('Asha');
    await send({ visitorId: vid(7), signals, events: [{ type: 'view', topicId: loss._id }, { type: 'search', words: 'grief' }, { type: 'suggestion_shown' }, { type: 'suggestion_click', topicId: loss._id }] }, asha.cookie).expect(204);
    await send({ visitorId: vid(8), signals: { ...signals, deviceType: 'desktop', os: 'Windows' }, events: [] }).expect(204);
    const r = (await owner.get('/api/admin/visitors').expect(200)).body;
    expect(r.summary).toMatchObject({ visitors: 2, signedIn: 1, active7d: 2, suggestions: { shown: 1, clicked: 1, rate: 100 }, topSearches: [{ key: 'grief', count: 1 }] });
    expect(r.summary.deviceType).toEqual(expect.arrayContaining([{ key: 'phone', count: 1 }, { key: 'desktop', count: 1 }]));
    expect(r.summary.topTopics[0]).toMatchObject({ key: 'Loss' });
    const row = r.visitors.find((x: any) => x.alias === aliasOf(vid(7)));
    expect(row).toMatchObject({ signedIn: true, deviceType: 'phone', topTopics: [{ title: 'Loss' }], lastSearch: 'grief' });
    const text = JSON.stringify(r) + JSON.stringify((await owner.get(`/api/admin/visitors/${row.alias}`).expect(200)).body);
    for (const secret of [asha.id, 'asha@', 'Asha', vid(7)]) expect(text).not.toContain(secret);
    const detail = (await owner.get(`/api/admin/visitors/${row.alias}`).expect(200)).body;
    expect(detail).toMatchObject({ signals: { os: 'Android' }, searchList: [{ words: 'grief' }], tags: [{ tag: 'grief' }] });
    expect(detail.suggestions.length).toBeGreaterThan(0);
    await owner.get('/api/admin/visitors/v-nope').expect(404);
    await s.as(asha.cookie).get('/api/admin/visitors').expect(403);
  });
});
