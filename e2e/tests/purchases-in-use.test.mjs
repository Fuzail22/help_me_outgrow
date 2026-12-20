// G5 browser tests, after the money: what a buyer can do with each purchase, through the real screens.
// (Buying itself, prices and the admin's orders: upgrade.test.mjs.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from '../pw.mjs';
import { startStack, APP } from '../stack.mjs';
import { wirePush } from '../browser.mjs';

let stack, browser;
before(async () => { stack = await startStack(); browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); await stack?.stop(); });

async function person(name, path, { push = false } = {}) {
  const context = await browser.newContext({ ...devices['Pixel 7'], timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  if (push) await wirePush(context, page, stack);
  await page.route('**/auth/dev', (route) => { const b = JSON.parse(route.request().postData() ?? '{}'); return route.continue({ postData: JSON.stringify({ ...b, name }) }); });
  await page.goto(APP + path);
  await page.getByRole('button', { name: 'Continue as demo user' }).click();
  return { context, page, errors };
}
/** Buys a product through the upgrade page and the local test checkout. */
async function buy(page, title, topic, result = 'Pay (test)') {
  await page.goto(`${APP}/upgrade`);
  await page.getByRole('heading', { name: 'Upgrade' }).waitFor();
  if (topic) await page.getByLabel(/For which topic/).selectOption({ label: topic });
  await page.locator('.product').filter({ hasText: title }).getByRole('button', { name: 'Buy' }).click();
  await page.getByRole('heading', { name: 'Test checkout' }).waitFor();
  await page.getByRole('button', { name: result }).click();
}
const limits = (page) => page.evaluate(() => fetch('/api/me/limits').then((r) => r.json()));
/** From the times step of onboarding (signed in): one week, consent, notifications on. Returns the create response. */
async function finishOnboarding(page) {
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('radio', { name: '1 week' }).click();
  await page.getByRole('button', { name: 'Continue' }).click(); // already signed in: straight to notifications
  await page.getByRole('checkbox').check();
  const created = page.waitForResponse((r) => r.url().endsWith('/api/enrolments') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Turn on notifications' }).click();
  const res = await created;
  await page.getByRole('heading', { name: 'You are set.' }).waitFor();
  return res;
}
const addTimesUpTo = async (page, n) => { for (let i = 2; i <= n; i++) await page.getByRole('button', { name: '+ Add another time' }).click(); };

test('one more a day, then a new course with 4 times a day through onboarding (the picker offers 4)', async () => {
  const p = await person('Fourtimes', '/upgrade', { push: true });
  await buy(p.page, 'One more notification a day', 'Loss');
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  assert.match(await p.page.locator('main').innerText(), /works straight away/);

  await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder').getByRole('button', { name: /^Loss/ }).click();
  await p.page.getByRole('heading', { name: 'When should a note arrive?' }).waitFor();
  await p.page.getByText('(up to 4 a day)').waitFor();
  await addTimesUpTo(p.page, 4);
  assert.equal(await p.page.getByRole('button', { name: '+ Add another time' }).count(), 0, 'no 5th time');
  const chosen = await Promise.all([1, 2, 3, 4].map((i) => p.page.getByLabel(`Time ${i}`, { exact: true }).inputValue()));
  assert.equal(new Set(chosen).size, 4, `four different times: ${chosen}`);
  const res = await finishOnboarding(p.page);
  assert.equal(res.status(), 201, await res.text());
  assert.equal(new Set((await res.json()).slots.map((s) => s.time)).size, 4);
  // Another topic is still at the free allowance.
  await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder').getByRole('button', { name: /^Burnt out/ }).click();
  await p.page.getByText('(up to 3 a day)').waitFor();
  assert.deepEqual(p.errors, []);
  await p.context.close();
});

test('a course already running: after buying, My notes offers the extra time and saves 4 times', async () => {
  const p = await person('Running', '/manage', { push: true });
  await p.page.getByRole('heading', { name: 'My notes' }).waitFor();
  await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder').getByRole('button', { name: /^Loss/ }).click();
  await addTimesUpTo(p.page, 3);
  assert.equal((await finishOnboarding(p.page)).status(), 201);
  await p.page.goto(`${APP}/manage`);
  const card = p.page.locator('.enrolment').filter({ hasText: 'Loss' });
  await card.waitFor();
  assert.equal(await card.getByText(/You can have up to/).count(), 0, 'no hint before buying');

  await buy(p.page, 'One more notification a day', 'Loss');
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  await p.page.getByRole('link', { name: 'Go to my notes' }).click();
  await card.getByText('You can have up to 4 notes a day on this topic now.').waitFor();
  await card.getByRole('button', { name: 'Add a time' }).click();
  await card.getByRole('button', { name: '+ Add another time' }).click();
  await card.getByRole('button', { name: 'Save times' }).click();
  await card.getByText(/4 times a day|4 a day/).first().waitFor();
  assert.equal(await card.getByText(/You can have up to/).count(), 0, 'hint gone once used');
  assert.deepEqual(p.errors, []);
  await p.context.close();
});

test('a failed payment unlocks nothing; the next one, paid, does', async () => {
  const p = await person('Unlucky', '/upgrade');
  await buy(p.page, 'One more notification a day', 'Loss', 'Fail');
  await p.page.getByRole('heading', { name: 'The payment did not go through' }).waitFor();
  const lossId = (await limits(p.page)).topics.find((t) => t.title === 'Loss').id;
  assert.equal((await limits(p.page)).perTopic[lossId].maxSlots, 3);
  await buy(p.page, 'One more notification a day', 'Loss');
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  assert.equal((await limits(p.page)).perTopic[lossId].maxSlots, 4);
  assert.deepEqual(p.errors, []);
  await p.context.close();
});

test('own topic: bought, created on My topic, and offered when choosing a topic', async () => {
  const p = await person('Writer', '/upgrade');
  await buy(p.page, 'Your own topic, just for you', null);
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  await p.page.goto(`${APP}/my-topic`);
  await p.page.getByRole('heading', { name: 'Your own topic' }).waitFor();
  await p.page.getByLabel('Title').fill('Morning pages');
  await p.page.getByRole('button', { name: 'Create' }).click();
  await p.page.getByText('Morning pages').first().waitFor();
  await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder').getByRole('button', { name: /^Morning pages/ }).waitFor();
  assert.deepEqual(p.errors, []);
  await p.context.close();
});

test('times chosen for a topic with more allowed are not carried to one with fewer (Back, or a fresh visit)', async () => {
  const p = await person('Switcher', '/upgrade', { push: true });
  await buy(p.page, 'One more notification a day', 'Loss');
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  // How many time fields show, once the page has settled (it fits the times to the topic just after rendering).
  const times = async () => { await p.page.waitForTimeout(400); return p.page.locator('input[type="time"]').count(); };
  // 4 times on Loss, then Back and another topic: it allows 3, so only 3 times are kept, and the page says so.
  await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder').getByRole('button', { name: /^Loss/ }).click();
  await addTimesUpTo(p.page, 4);
  assert.equal(await times(), 4);
  await p.page.getByRole('button', { name: 'Back' }).click();
  await p.page.locator('.finder').getByRole('button', { name: /^Burnt out/ }).click();
  await p.page.getByText('(up to 3 a day)').waitFor();
  assert.equal(await times(), 3, 'the 4th time is dropped for a topic that allows 3');
  await p.page.getByText(/allows up to 3 a day/).waitFor();
  // The same from a fresh visit: the remembered choices are fitted to the topic picked now.
  await p.page.getByRole('button', { name: 'Back' }).click();
  await p.page.locator('.finder').getByRole('button', { name: /^Loss/ }).click();
  while (await times() < 4) await p.page.getByRole('button', { name: '+ Add another time' }).click();
  await p.page.goto(`${APP}/manage`); await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder').getByRole('button', { name: /^Low mood/ }).click();
  await p.page.getByText('(up to 3 a day)').waitFor();
  assert.equal(await times(), 3);
  // And it goes through to the end.
  const res = await finishOnboarding(p.page);
  assert.equal(res.status(), 201, await res.text());
  assert.equal(new Set((await res.json()).slots.map((s) => s.time)).size, 3);
  assert.deepEqual(p.errors, []);
  await p.context.close();
});

test('if the limit drops mid-way (a purchase revoked), the last step sends the person back to the times, with why', async () => {
  const p = await person('Revoked', '/upgrade', { push: true });
  await buy(p.page, 'One more notification a day', 'Loss');
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder').getByRole('button', { name: /^Loss/ }).click();
  await addTimesUpTo(p.page, 4);
  await p.page.getByRole('button', { name: 'Continue' }).click();
  await p.page.getByRole('radio', { name: '1 week' }).click();
  await p.page.getByRole('button', { name: 'Continue' }).click();
  await p.page.getByRole('checkbox').check();
  // Meanwhile the owner revokes the purchase.
  const o = await person('Owner', '/admin');
  await o.page.getByRole('heading', { name: 'Overview' }).waitFor();
  const call = (m, path) => o.page.evaluate(async ({ m, path }) => (await fetch(`/api/admin${path}`, { method: m, headers: { 'x-admin': '1' } })).text(), { m, path });
  const users = JSON.parse(await call('GET', '/users?q=revoked@')).users;
  const person_ = JSON.parse(await call('GET', `/users/${users[0].id}`));
  await call('DELETE', `/users/${users[0].id}/entitlements/${person_.entitlements.find((e) => e.source === 'purchase')._id}`);
  await o.context.close();
  await p.page.getByRole('button', { name: 'Turn on notifications' }).click();
  await p.page.getByRole('heading', { name: 'When should a note arrive?' }).waitFor();
  await p.page.getByText('“Loss” allows up to 3 a day.').waitFor();
  assert.equal(await p.page.locator('input[type="time"]').count(), 3);
  const res = await finishOnboarding(p.page);
  assert.equal(res.status(), 201, await res.text());
  assert.deepEqual(p.errors, []);
  await p.context.close();
});
