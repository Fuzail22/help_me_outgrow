// Every paid product and payment outcome, bought and then used through the real screens.
// (One more a day + using it, a failed payment, a private own topic: purchases-in-use.test.mjs; price ladder and the
// admin's orders: upgrade.test.mjs.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '../pw.mjs';
import { startStack, APP } from '../stack.mjs';
import { adminCall, buy, json, limits, person, startCourse, topicId } from '../flows.mjs';

let stack, browser;
before(async () => { stack = await startStack(); browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); await stack?.stop(); });
const owner = async () => { const o = await person(browser, stack, 'Owner', '/admin'); await o.page.getByRole('heading', { name: 'Overview' }).waitFor(); return o; };
const product = (page, title) => page.locator('.product').filter({ has: page.getByText(title, { exact: true }) });

test('three more a day (bundle, ₹109): 6 times on that topic; then no more paid times can be bought for it', async () => {
  const p = await person(browser, stack, 'Bundler', '/upgrade');
  await p.page.getByLabel(/For which topic/).selectOption({ label: 'Burnt out' });
  await product(p.page, 'Three more notifications a day').getByText('₹109').waitFor();
  await buy(p.page, 'Three more notifications a day', 'Burnt out');
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  assert.equal((await limits(p.page)).perTopic[await topicId(p.page, 'Burnt out')].maxSlots, 6);
  await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder').getByRole('button', { name: /^Burnt out/ }).click();
  await p.page.getByText('(up to 6 a day)').waitFor();
  // The cap: 3 paid extra times per topic. Both cards say so instead of offering Buy.
  await p.page.goto(`${APP}/upgrade`);
  await p.page.getByLabel(/For which topic/).selectOption({ label: 'Burnt out' });
  for (const title of ['One more notification a day', 'Three more notifications a day']) {
    await product(p.page, title).getByText(/At most 3 paid extra notifications on one topic/).waitFor();
    assert.equal(await product(p.page, title).getByRole('button', { name: 'Buy' }).count(), 0);
  }
  // Another topic can still be bought for.
  await p.page.getByLabel(/For which topic/).selectOption({ label: 'Loss' });
  await product(p.page, 'One more notification a day').getByRole('button', { name: 'Buy' }).waitFor();
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('more notes (3 for ₹10, 20 for ₹50): each adds to the course already running on that topic', async () => {
  const p = await person(browser, stack, 'Reader', '/manage', { push: true });
  const enr = await startCourse(p.page, /^Low mood/, 1);
  assert.equal(enr.maxItems, 90);
  const notes = async () => (await json(p.page, 'GET', '/api/enrolments')).body.enrolments.find((e) => e.id === enr.id).maxItems;
  await p.page.goto(`${APP}/upgrade`);
  await p.page.getByLabel(/For which topic/).selectOption({ label: 'Low mood' });
  await product(p.page, '3 more notes').getByText('₹10').waitFor();
  await product(p.page, '20 more notes').getByText('₹50').waitFor();
  await buy(p.page, '3 more notes', 'Low mood');
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  assert.equal(await notes(), 93);
  await buy(p.page, '20 more notes', 'Low mood');
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  assert.equal(await notes(), 113);
  const lim = (await limits(p.page)).perTopic[enr.topicId];
  assert.deepEqual([lim.maxItems, lim.parts.paidItems], [113, 23]);
  await p.page.goto(`${APP}/upgrade`);
  const have = await p.page.locator('.callout', { hasText: 'What you have' }).innerText();
  assert.match(have, /\+3 more notes on Low mood/); assert.match(have, /\+20 more notes on Low mood/);
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('own topic open to others: bought, written, reviewed; approved shows to everyone, a rejected one to nobody', async () => {
  const w = await person(browser, stack, 'Author', '/upgrade');
  const o = await owner();
  const reader = await person(browser, stack, 'Reader2', '/manage');
  const picker = async (pg) => { await pg.goto(`${APP}/start`); await pg.locator('.finder .cards .card').first().waitFor(); return pg.locator('.finder .cards .card strong').allTextContents(); };
  for (const [title, verdict] of [['Open mornings', 'Approve and publish'], ['Open evenings', 'Reject']]) {
    await buy(w.page, 'Your own topic, open to others', null);
    await w.page.getByRole('heading', { name: 'Thank you' }).waitFor();
    await w.page.goto(`${APP}/my-topic`);
    await w.page.getByRole('radio', { name: 'Anyone (after review)' }).click();
    await w.page.getByLabel('Title').fill(title);
    await w.page.getByRole('button', { name: 'Create' }).click();
    const card = () => w.page.locator('main').locator('div, li').filter({ has: w.page.getByText(title, { exact: true }) }).filter({ has: w.page.locator('.badge') }).last();
    await card().getByText('Waiting for review').waitFor();
    assert.ok(!(await picker(reader.page)).includes(title), 'not shown to others before review');
    await o.page.goto(`${APP}/admin/topics`);
    const row = o.page.locator('li').filter({ hasText: title });
    await row.getByRole('button', { name: verdict }).click();
    await row.waitFor({ state: 'detached' });
    await w.page.goto(`${APP}/my-topic`);
    await card().getByText(verdict === 'Reject' ? 'Not approved' : 'Public', { exact: true }).waitFor();
  }
  const seen = await picker(reader.page);
  assert.ok(seen.includes('Open mornings'), 'approved: others can follow it');
  assert.ok(!seen.includes('Open evenings'), 'rejected: others cannot');
  assert.deepEqual(w.errors, []);
  await w.close(); await o.close(); await reader.close();
});

test('payment outcomes: cancelled at the provider, and still waiting for confirmation', async () => {
  const p = await person(browser, stack, 'Waiter', '/upgrade');
  await p.page.goto(`${APP}/upgrade/done?cancelled=1`);
  await p.page.getByRole('heading', { name: 'Payment cancelled' }).waitFor();
  assert.match(await p.page.locator('main').innerText(), /Nothing was charged/);
  // An order that was opened but not paid yet: the page waits for the provider.
  const o = await json(p.page, 'POST', '/api/upgrade/orders', { product: 'vavp3_private', topicId: null, tz: 'Asia/Kolkata' });
  assert.equal(o.status, 201);
  await p.page.goto(`${APP}/upgrade/done?order=${o.body.orderId}`);
  await p.page.getByRole('heading', { name: 'Waiting for the payment' }).waitFor();
  // Paid while the person waits: the page notices.
  await json(p.page, 'POST', `/api/payments/mock/${o.body.orderId}`, { result: 'paid' });
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor({ timeout: 10000 });
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('the pricing page shows the live prices; abroad prices are in US dollars; with sales abroad off, a waitlist', async () => {
  const visitor = await browser.newContext({ locale: 'en-IN' }); const v = await visitor.newPage();
  await v.goto(`${APP}/pricing`);
  await v.getByText('Three together').waitFor();
  const text = await v.locator('main').innerText();
  for (const s of ['First extra notification: ₹10', 'Second extra notification: ₹50', 'Third extra notification: ₹100', 'Three together: ₹109', 'Outside India']) assert.ok(text.includes(s), s);
  // The owner changes a price: the page follows.
  const o = await owner();
  const pricing = (await adminCall(o.page, 'GET', '/settings/pricing')).body.data;
  assert.equal((await adminCall(o.page, 'PUT', '/settings/pricing', { ...pricing, vavp1Units: [1500, 5000, 10000] })).status, 200);
  await v.reload(); await v.getByText('First extra notification: ₹15').waitFor();

  // Someone in New York pays in dollars.
  const ny = await person(browser, stack, 'Yorker', '/upgrade', { timezoneId: 'America/New_York', locale: 'en-US' });
  await ny.page.getByLabel(/For which topic/).selectOption({ label: 'Loss' });
  await product(ny.page, 'One more notification a day').getByText('$1.00').waitFor();
  await buy(ny.page, 'One more notification a day', 'Loss');
  await ny.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  assert.equal((await limits(ny.page)).perTopic[await topicId(ny.page, 'Loss')].maxSlots, 4);

  // Sales abroad switched off: the same person is offered a waitlist instead.
  assert.equal((await adminCall(o.page, 'PUT', '/settings/pricing', { ...pricing, international: false })).status, 200);
  await ny.page.goto(`${APP}/upgrade`);
  await ny.page.getByText('Payments are not open in your country yet').waitFor();
  assert.equal(await ny.page.locator('.product').count(), 0);
  await ny.page.getByLabel('Email').fill('yorker@example.com');
  await ny.page.getByRole('button', { name: 'Tell me' }).click();
  await ny.page.getByText('Thanks, we will write when it opens.').waitFor();
  // India is unaffected.
  const inr = await person(browser, stack, 'Mumbai', '/upgrade');
  await inr.page.getByLabel(/For which topic/).selectOption({ label: 'Loss' });
  await product(inr.page, 'One more notification a day').getByText('₹10').waitFor();
  assert.equal((await adminCall(o.page, 'PUT', '/settings/pricing', pricing)).status, 200);
  assert.deepEqual([...ny.errors, ...inr.errors], []);
  for (const c of [ny, inr, o]) await c.close(); await visitor.close();
});

// Last in the file: it moves the api's clock.
test('ending soon, then ended: the reminder on My notes and Upgrade, the extra time and the own topic stop, courses go on', async () => {
  const p = await person(browser, stack, 'Expiring', '/manage', { push: true });
  await buy(p.page, 'One more notification a day', 'Loss');
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  await buy(p.page, 'Your own topic, just for you', null);
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  await p.page.goto(`${APP}/my-topic`); await p.page.getByLabel('Title').fill('Short-lived'); await p.page.getByRole('button', { name: 'Create' }).click();
  await p.page.getByText('Short-lived').first().waitFor();
  const enr = await startCourse(p.page, /^Loss/, 4, { duration: '1 week' });
  const terms = (await json(p.page, 'GET', '/api/upgrade/catalog?tz=Asia/Kolkata')).body.mine.map((m) => m.expiresAt);
  const days = Math.ceil((Date.parse(terms.sort()[0]) - Date.now()) / 86400000);

  await stack.apiClock(days - 2); // under 3 days left
  await p.page.goto(`${APP}/manage`);
  await p.page.getByText(/paid privileges end in under 3 days/).waitFor();
  await p.page.goto(`${APP}/upgrade`);
  await p.page.getByText('What you have').waitFor();
  assert.equal(await p.page.getByText(/ends in under 3 days/).count(), 2);

  await stack.apiClock(days + 1); // ended
  const loss = (await limits(p.page)).perTopic[enr.topicId];
  assert.equal(loss.parts.paidSlots, 0);
  await p.page.goto(`${APP}/upgrade`);
  await p.page.getByRole('heading', { name: 'Upgrade' }).waitFor(); await p.page.locator('.product').first().waitFor();
  assert.equal(await p.page.getByText('What you have').count(), 0);
  await p.page.goto(`${APP}/my-topic`);
  await p.page.getByText(/privilege ended/).waitFor();
  await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder .cards .card').first().waitFor();
  assert.ok(!(await p.page.locator('.finder .cards .card strong').allTextContents()).includes('Short-lived'), 'own topic no longer offered');
  const running = (await json(p.page, 'GET', '/api/enrolments')).body.enrolments.find((e) => e.id === enr.id);
  assert.equal(running.status, 'active', 'the course already running is not stopped');
  await stack.apiClock(0);
  assert.deepEqual(p.errors, []);
  await p.close();
});
