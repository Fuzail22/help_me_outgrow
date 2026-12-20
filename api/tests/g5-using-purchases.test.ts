import { describe, expect, it } from 'vitest';
import { ALL_DAYS, ORIGIN, setup } from './helpers.js';
import { createPayments } from '../src/payments/index.js';

/**
 * G5, after the money: what each purchase unlocks, straight away and for exactly as long as it lasts. The payment
 * mechanics (signatures, webhooks, prices) are in g5-payments.test.ts; these tests follow a buyer using what they paid for.
 */
const W = { 'x-admin': '1' };
const india = { tz: 'Asia/Kolkata' };
const times = (...t: string[]) => t.flatMap(ALL_DAYS);
// 21 days: 4 times a day needs 84 notes, inside the 90 everyone has (30 days would need 120: "not enough notes").
const course = (topicId: string, slots: { day: number; time: string }[], extra: object = {}) => ({ topicId, slots, timezone: 'Asia/Kolkata', endDate: '2026-12-10', ...extra });
const FOUR = times('07:00', '10:00', '13:00', '16:00');

async function shop() {
  const s = await setup({ adminOwnerEmail: 'owner@dev.invalid' });
  s.ctx.payments = createPayments({ razorpay: null, stripe: null, mockOrigin: ORIGIN });
  const loss = s.platform.addTopic({ slug: 'loss' }, 200); const work = s.platform.addTopic({ slug: 'work' }, 200);
  const buyer = await s.signIn('Buyer'); const c = s.as(buyer.cookie);
  /** Orders a product through the mock checkout and pays (or fails) it. */
  const buy = async (product: string, topicId: string | null, result: 'paid' | 'failed' = 'paid') => {
    const o = (await c.post('/api/upgrade/orders', { product, topicId, ...india }).expect(201)).body;
    return (await c.post(`/api/payments/mock/${o.orderId}`, { result }).expect(200)).body;
  };
  const limit = async (topicId: string) => (await c.get('/api/me/limits').expect(200)).body.perTopic[topicId];
  return { s, loss, work, buyer, c, buy, limit };
}

describe('G5: one more notification a day (VAVP1)', () => {
  it('works at once: the limit rises to 4 on that topic only, and a course with 4 times can start (5 cannot)', async () => {
    const { s, loss, work, c, buy, limit } = await shop();
    expect((await limit(loss._id)).maxSlots).toBe(3);
    expect((await c.post('/api/enrolments', course(loss._id, FOUR)).expect(422)).body.error).toMatchObject({ code: 'too_many_slots', details: { max: 3 } });
    expect(await buy('vavp1_unit', loss._id)).toMatchObject({ status: 'paid', termMonths: 12 });
    expect(await limit(loss._id)).toMatchObject({ maxSlots: 4, parts: { base: 3, paidSlots: 1 } });
    expect((await limit(work._id)).maxSlots).toBe(3);
    const e = (await c.post('/api/enrolments', course(loss._id, FOUR)).expect(201)).body;
    expect(new Set(e.slots.map((x: any) => x.time)).size).toBe(4);
    expect(s.platform.calls.find((x) => x.method === 'createEnrolment')!.args[1]).toMatchObject({ topicId: loss._id });
    await c.post('/api/enrolments', course(work._id, FOUR)).expect(422);
    await c.post('/api/enrolments', course(loss._id, times('07:00', '09:00', '11:00', '13:00', '15:00'))).set('x', '1').expect((r) => { if (r.status !== 409 && r.status !== 422) throw new Error(`got ${r.status}`); });
  });

  it('a course already running on that topic can add the 4th time right after paying (it was refused before)', async () => {
    const { c, loss, buy } = await shop();
    const e = (await c.post('/api/enrolments', course(loss._id, times('07:00', '13:00', '21:00'))).expect(201)).body;
    await c.patch(`/api/enrolments/${e.id}`, { slots: FOUR }).expect(422);
    await buy('vavp1_unit', loss._id);
    const after = (await c.patch(`/api/enrolments/${e.id}`, { slots: FOUR }).expect(200)).body;
    expect(new Set(after.slots.map((x: any) => x.time)).size).toBe(4);
  });

  it('units add up (₹10, then ₹50); the bundle adds 3; at most 3 paid on a topic; the platform’s 24 a day is the ceiling', async () => {
    const { s, c, loss, work, buy, limit } = await shop();
    await buy('vavp1_unit', loss._id);
    const cat = (await c.get(`/api/upgrade/catalog?topicId=${loss._id}&tz=Asia/Kolkata`).expect(200)).body;
    expect(cat.products.find((p: any) => p.id === 'vavp1_unit').amountMinor).toBe(5000);
    expect(cat.mine).toMatchObject([{ kind: 'slots', topicId: loss._id, amount: 1, endingSoon: false }]);
    await buy('vavp1_unit', loss._id);
    expect((await limit(loss._id)).maxSlots).toBe(5);
    // Two bought already: a bundle of 3 would pass the 3-per-topic cap.
    expect((await c.post('/api/upgrade/orders', { product: 'vavp1_bundle3', topicId: loss._id, ...india }).expect(409)).body.error.message).toMatch(/At most 3/);
    await buy('vavp1_unit', loss._id);
    expect((await limit(loss._id)).maxSlots).toBe(6);
    await c.post('/api/upgrade/orders', { product: 'vavp1_unit', topicId: loss._id, ...india }).expect(409);
    await buy('vavp1_bundle3', work._id);
    expect((await limit(work._id)).maxSlots).toBe(6);
    s.platform.policyValue.maxPerDay = 5;
    expect((await limit(work._id)).maxSlots).toBe(5);
  });

  it('lasts its term: “ending soon” 3 days before; then the paid time is gone (the free allowance remains) and running courses go on', async () => {
    const { s, c, loss, buy, limit } = await shop();
    await buy('vavp1_unit', loss._id); // first buyer: 12 months
    const e = (await c.post('/api/enrolments', course(loss._id, FOUR, { endDate: '2026-12-01' })).expect(201)).body;
    // A 4-time course on the base 90 notes runs out after 22 days; with 20 more notes the same course is 27 days.
    s.clock.advanceDays(363); // under 3 days left of the 12 months
    expect((await c.get('/api/upgrade/catalog?tz=Asia/Kolkata').expect(200)).body.mine[0].endingSoon).toBe(true);
    s.clock.advanceDays(3);
    // The paid one is gone; what is left is the free allowance, which by now has grown with the account's age.
    const after = await limit(loss._id);
    expect(after.parts.paidSlots).toBe(0);
    expect(after.maxSlots).toBe(after.parts.base);
    expect((await c.get('/api/upgrade/catalog?tz=Asia/Kolkata').expect(200)).body.mine).toEqual([]);
    expect(s.platform.enrol.get(e.id)!.status).toBe('active'); // never cancelled by us
  });

  it('nothing is unlocked by a failed payment; paying the same order afterwards unlocks once', async () => {
    const { s, c, loss, buy, limit } = await shop();
    expect(await buy('vavp1_unit', loss._id, 'failed')).toMatchObject({ status: 'failed' });
    expect((await limit(loss._id)).maxSlots).toBe(3);
    expect(await s.ctx.store.entitlements.count({})).toBe(0);
    const o = (await s.ctx.store.orders.find({}))[0];
    await c.post(`/api/payments/mock/${o._id}`, { result: 'paid' }).expect(200);
    await c.post(`/api/payments/mock/${o._id}`, { result: 'paid' }).expect(200);
    expect(await s.ctx.store.entitlements.count({})).toBe(1);
    expect((await limit(loss._id)).maxSlots).toBe(4);
  });

  it('an owner who revokes a purchase takes the extra time away again; admin shows the order and the privilege', async () => {
    const { s, c, loss, buyer, buy, limit } = await shop();
    const owner = s.as((await s.signIn('Owner')).cookie);
    await buy('vavp1_unit', loss._id);
    const orders = (await owner.get('/api/admin/orders').expect(200)).body;
    expect(JSON.stringify(orders)).toContain('vavp1_unit');
    const person = (await owner.get(`/api/admin/users/${buyer.id}`).expect(200)).body;
    const ent = person.entitlements.find((e: any) => e.source === 'purchase');
    expect(ent).toMatchObject({ kind: 'slots', topicId: loss._id, amount: 1, active: true });
    expect(person.orders[0]).toMatchObject({ product: 'vavp1_unit', status: 'paid', termMonths: 12 });
    await owner.del(`/api/admin/users/${buyer.id}/entitlements/${ent._id}`).set(W).expect(204);
    expect((await limit(loss._id)).maxSlots).toBe(3);
    void c;
  });

  it('cannot be bought for a topic the person may not see (hidden by its audience)', async () => {
    const { s, c, loss } = await shop();
    const owner = s.as((await s.signIn('Owner')).cookie);
    await owner.put(`/api/admin/topics/${loss._id}/audience`, { mode: 'restricted' }).set(W).expect(200);
    await c.post('/api/upgrade/orders', { product: 'vavp1_unit', topicId: loss._id, ...india }).expect(422);
    await c.post('/api/upgrade/orders', { product: 'vavp1_unit', topicId: null, ...india }).expect(422);
  });
});

describe('G5: more notes (VAVP2)', () => {
  it('raises the notes per course at once, and a course already running on that topic gets them too', async () => {
    const { s, c, loss, work, buy, limit } = await shop();
    const e = (await c.post('/api/enrolments', course(loss._id, times('08:00'))).expect(201)).body;
    expect(e.maxItems).toBe(90);
    await buy('vavp2_1', loss._id); // 20 more notes
    expect(await limit(loss._id)).toMatchObject({ maxItems: 110, parts: { paidItems: 20 } });
    expect((await limit(work._id)).maxItems).toBe(90);
    expect(s.platform.enrol.get(e.id)!.maxItems).toBe(110);
    // A course that needs more than 90 notes: refused on the other topic, accepted on the one with 20 more.
    await c.post('/api/enrolments', course(work._id, times('08:00', '20:00'), { endDate: '2027-01-08' })).expect(422);
    await c.patch(`/api/enrolments/${e.id}`, { action: 'cancel' }).expect(200);
    await c.post('/api/enrolments', course(loss._id, times('08:00', '20:00'), { endDate: '2027-01-08' })).expect(201);
  });
});

describe('G5: own topic (VAVP3)', () => {
  it('private: unlocks creating one topic of their own, used once; public goes to review first', async () => {
    const { c, buy } = await shop();
    await c.post('/api/own-topics', { title: 'Mine', visibility: 'private' }).expect(402);
    await buy('vavp3_private', null);
    const t = (await c.post('/api/own-topics', { title: 'Mine', visibility: 'private' }).expect(201)).body;
    expect(t).toMatchObject({ status: 'live', visibility: 'private' });
    await c.post('/api/own-topics', { title: 'Second', visibility: 'private' }).expect(402);
    await c.post('/api/own-topics', { title: 'Open one', visibility: 'public' }).expect(402);
    await buy('vavp3_public', null);
    expect((await c.post('/api/own-topics', { title: 'Open one', visibility: 'public' }).expect(201)).body).toMatchObject({ status: 'review' });
    // Their own topic can be followed straight away.
    const mine = (await c.get('/api/me/limits').expect(200)).body.topics.map((x: any) => x.title);
    expect(mine).toContain('Mine');
  });
});
