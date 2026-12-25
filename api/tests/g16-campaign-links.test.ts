import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { ALL_DAYS, ORIGIN, setup } from './helpers.js';
import { createPayments } from '../src/payments/index.js';

const W = { 'x-admin': '1' };
const ig = { channel: 'instagram', source: 'ig_reel1', campaign: 'launch_dec26', placement: 'Reel: three ways to rest', postedAt: '2026-12-26' };

async function world() {
  const s = await setup({ adminOwnerEmail: 'owner@dev.invalid' });
  s.ctx.payments = createPayments({ razorpay: null, stripe: null, mockOrigin: ORIGIN });
  const owner = s.as((await s.signIn('Owner')).cookie);
  const invite = async (name: string, role: string) => { await owner.post('/api/admin/admins', { email: `${name.toLowerCase()}@dev.invalid`, role }).set(W).expect(201); return s.as((await s.signIn(name)).cookie); };
  const editor = await invite('Ed', 'editor');
  const loss = s.platform.addTopic({ slug: 'loss' });
  const hit = (b: object) => request(s.app).post('/api/campaigns/hit').set('origin', ORIGIN).send(b);
  const list = async () => (await owner.get('/api/admin/campaigns').expect(200)).body;
  /** A new person signing up from a campaign link (the app sends what it remembered with the sign-in). */
  const signUp = async (name: string, campaign: object | null) => {
    const r = await request(s.app).post('/auth/dev').set('origin', ORIGIN).send({ name, ...(campaign ? { campaign } : {}) }).expect(200);
    return { cookie: String(r.headers['set-cookie']).split(';')[0], id: r.body.user.id as string };
  };
  return { s, owner, invite, editor, loss, hit, list, signUp };
}

describe('G16: campaign links', () => {
  it('an editor makes one link per placement: the link carries source, medium and campaign; the medium follows the channel', async () => {
    const { editor, list } = await world();
    const l = (await editor.post('/api/admin/campaigns', ig).set(W).expect(201)).body;
    expect(l).toMatchObject({ source: 'ig_reel1', medium: 'social', campaign: 'launch_dec26', channel: 'instagram', placement: 'Reel: three ways to rest', postedAt: '2026-12-26', archivedAt: null });
    expect(l.url).toBe(`${ORIGIN}/?utm_source=ig_reel1&utm_medium=social&utm_campaign=launch_dec26`);
    // Custom channel: the medium is named by the editor; without one it is refused.
    await editor.post('/api/admin/campaigns', { channel: 'custom', source: 'poster_cafe1', campaign: 'launch_dec26', placement: 'Poster at the café' }).set(W).expect(422);
    const c = (await editor.post('/api/admin/campaigns', { channel: 'custom', source: 'Poster_Cafe1', medium: 'Poster', campaign: 'launch_dec26', placement: 'Poster at the café' }).set(W).expect(201)).body;
    expect(c).toMatchObject({ source: 'poster_cafe1', medium: 'poster' });
    expect((await list()).links.map((x: any) => x.source).sort()).toEqual(['ig_reel1', 'poster_cafe1']);
  });

  it('suggests the next free name; a used source is refused; bad characters are refused', async () => {
    const { editor } = await world();
    expect((await editor.get('/api/admin/campaigns/suggest?channel=instagram&kind=reel').expect(200)).body).toEqual({ source: 'ig_reel1', medium: 'social' });
    await editor.post('/api/admin/campaigns', ig).set(W).expect(201);
    expect((await editor.get('/api/admin/campaigns/suggest?channel=instagram&kind=reel').expect(200)).body.source).toBe('ig_reel2');
    expect((await editor.get('/api/admin/campaigns/suggest?channel=whatsapp&kind=group').expect(200)).body).toEqual({ source: 'wa_group1', medium: 'messaging' });
    expect((await editor.post('/api/admin/campaigns', ig).set(W).expect(409)).body.error.code).toBe('source_taken');
    await editor.post('/api/admin/campaigns', { ...ig, source: 'ig reel 2!' }).set(W).expect(422);
  });

  it('the link itself cannot change; where it went, the date and notes can; archive and bring back; all audited', async () => {
    const { owner, editor } = await world();
    const l = (await editor.post('/api/admin/campaigns', ig).set(W).expect(201)).body;
    expect((await editor.patch(`/api/admin/campaigns/${l._id}`, { source: 'ig_reel9' }).set(W).expect(422)).body.error.code).toBe('link_fixed');
    expect((await editor.patch(`/api/admin/campaigns/${l._id}`, { placement: 'Reel: rest, pinned', notes: 'Boosted ₹500' }).set(W).expect(200)).body).toMatchObject({ placement: 'Reel: rest, pinned', notes: 'Boosted ₹500', source: 'ig_reel1' });
    expect((await editor.patch(`/api/admin/campaigns/${l._id}`, { archived: true }).set(W).expect(200)).body.archivedAt).not.toBeNull();
    expect((await editor.patch(`/api/admin/campaigns/${l._id}`, { archived: false }).set(W).expect(200)).body.archivedAt).toBeNull();
    await editor.patch('/api/admin/campaigns/cl_nope', { notes: 'x' }).set(W).expect(404);
    const log = (await owner.get('/api/admin/audit').expect(200)).body.entries.map((e: any) => e.action).filter((a: string) => a.startsWith('campaign'));
    expect(log).toEqual(['campaign.unarchive', 'campaign.archive', 'campaign.update', 'campaign.create']);
  });

  it('roles: viewers see the links and numbers; only editors and up make or change them', async () => {
    const { s, invite, editor } = await world();
    const viewer = await invite('View', 'viewer'); const support = await invite('Sup', 'support');
    await editor.post('/api/admin/campaigns', ig).set(W).expect(201);
    expect((await viewer.get('/api/admin/campaigns').expect(200)).body.links).toHaveLength(1);
    for (const c of [viewer, support]) await c.post('/api/admin/campaigns', { ...ig, source: 'ig_reel2' }).set(W).expect(403);
    await s.as((await s.signIn('Nobody')).cookie).get('/api/admin/campaigns').expect(403);
  });

  it('what each link brought: visits, sign-ups (first touch only), first courses, paid orders and revenue; unknown sources listed', async () => {
    const { s, editor, loss, hit, list, signUp } = await world();
    await editor.post('/api/admin/campaigns', ig).set(W).expect(201);
    await editor.post('/api/admin/campaigns', { ...ig, channel: 'whatsapp', source: 'wa_group1', placement: 'Family group' }).set(W).expect(201);
    for (let i = 0; i < 3; i++) await hit({ source: 'ig_reel1', medium: 'social', campaign: 'launch_dec26' }).expect(204);
    await hit({ source: 'tiktok_bio', medium: 'social' }).expect(204);
    await hit({ source: 'bad source!' }).expect(422);

    const a = await signUp('Asha', { source: 'ig_reel1', medium: 'social', campaign: 'launch_dec26' });
    const b = await signUp('Bea', { source: 'ig_reel1', medium: 'social', campaign: 'launch_dec26' });
    await signUp('Cy', { source: 'wa_group1', medium: 'messaging' });
    await signUp('Dee', null);
    // A later visit through another link does not move an existing account.
    await signUp('Asha', { source: 'wa_group1' });
    expect((await s.ctx.store.users.findOne({ _id: a.id }))!.arrivedVia).toMatchObject({ source: 'ig_reel1', medium: 'social', campaign: 'launch_dec26' });
    // Asha starts a course and buys one more a day; Bea does neither.
    await s.as(a.cookie).post('/api/enrolments', { topicId: loss._id, slots: ALL_DAYS('08:00'), timezone: 'Asia/Kolkata', endDate: '2026-12-19' }).expect(201);
    await s.as(a.cookie).post('/api/enrolments', { topicId: loss._id, slots: ALL_DAYS('09:00'), timezone: 'Asia/Kolkata', endDate: '2026-12-19' }).expect(409);
    const o = (await s.as(a.cookie).post('/api/upgrade/orders', { product: 'vavp1_unit', topicId: loss._id, tz: 'Asia/Kolkata' }).expect(201)).body;
    await s.as(a.cookie).post(`/api/payments/mock/${o.orderId}`, { result: 'paid' }).expect(200);
    void b;

    const r = await list();
    const row = (src: string) => r.links.find((l: any) => l.source === src).stats;
    expect(row('ig_reel1')).toEqual({ visits: 3, signups: 2, courses: 1, paid: 1, revenue: { INR: 1000 }, lastVisit: '2026-11-20' });
    expect(row('wa_group1')).toMatchObject({ visits: 0, signups: 1, courses: 0, paid: 0 });
    expect(r.untracked).toEqual([expect.objectContaining({ source: 'tiktok_bio', visits: 1, signups: 0 })]);
  });

  it('a junk campaign on sign-in is ignored, not an error', async () => {
    const { s, signUp } = await world();
    const u = await signUp('Eve', { source: '<script>' });
    expect((await s.ctx.store.users.findOne({ _id: u.id }))!.arrivedVia ?? null).toBeNull();
  });
});
