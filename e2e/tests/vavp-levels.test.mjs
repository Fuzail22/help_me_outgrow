// Levels and their rewards (VAVP), every path a customer can take: rating notes, a friend joining, a social post (rejected,
// then approved), "all of these" levels, each reward (more times a day, longer course, own topic) and how rewards stack.
// (Level 1 by a link visit with "more times a day" is in growth.test.mjs.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from '../pw.mjs';
import { startStack, APP } from '../stack.mjs';
import { adminCall, json, limits, person, receiveNotes, startCourse, topicId } from '../flows.mjs';

let stack, browser;
before(async () => { stack = await startStack(); browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); await stack?.stop(); });

const owner = async () => { const o = await person(browser, stack, 'Owner', '/admin'); await o.page.getByRole('heading', { name: 'Overview' }).waitFor(); return o; };
const growth = async (page) => (await json(page, 'GET', '/api/growth')).body;

test('level 1 by rating 9 notes → "Longer course" → 3 more notes on that topic, also on the course already running', async () => {
  const p = await person(browser, stack, 'Rater9', '/manage', { push: true });
  const enr = await startCourse(p.page, /^Loss/, 3);
  assert.equal(enr.maxItems, 90);
  const msgs = await receiveNotes(stack, p.page, p.push, 9);
  assert.equal(msgs.length, 9);
  // Rate each on its quote page: helpful or not, both count.
  for (const [i, m] of msgs.entries()) {
    const url = JSON.parse(m.payload).url;
    await p.page.goto(url);
    await p.page.getByRole('button', { name: i % 3 === 2 ? 'Not for me' : 'Helpful' }).click();
    await p.page.getByRole('button', { name: i % 3 === 2 ? 'Not for me' : 'Helpful' }).and(p.page.locator('[aria-pressed="true"]')).waitFor();
  }
  // The Grow page reads ratings from the platform there and then (elsewhere they are kept for a minute).
  await p.page.goto(`${APP}/growth`);
  const dialog = p.page.getByRole('dialog', { name: 'Level 1 reached' });
  await dialog.waitFor();
  await dialog.getByRole('radio', { name: /Longer course/ }).click();
  await dialog.getByLabel('For which topic?').selectOption({ label: 'Loss' });
  await dialog.getByRole('button', { name: 'Unlock it' }).click();
  await dialog.getByText('You chose Longer course').waitFor();
  await dialog.getByRole('button', { name: 'Done' }).click();
  const loss = await topicId(p.page, 'Loss');
  assert.equal((await limits(p.page)).perTopic[loss].maxItems, 93);
  const running = (await json(p.page, 'GET', '/api/enrolments')).body.enrolments.find((e) => e.id === enr.id);
  assert.equal(running.maxItems, 93, 'the running course got the 3 notes too');
  // One pick per level: the page shows the choice made, with no second pick.
  await p.page.reload();
  await p.page.getByText('You chose Longer course').waitFor();
  assert.equal(await p.page.getByRole('button', { name: 'Unlock it' }).count(), 0);
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('a friend joins through my link: levels 1 and 2; two "more times a day" picks on one topic count the larger (2), not 1 + 2', async () => {
  const me = await person(browser, stack, 'Inviter', '/growth');
  const url = await me.page.locator('.reflink code').innerText();
  // The friend opens the link and signs up on their own phone.
  const friend = await browser.newContext({ ...devices['Pixel 7'] });
  const fp = await friend.newPage();
  await fp.route('**/auth/dev', (r) => r.continue({ postData: JSON.stringify({ ...JSON.parse(r.request().postData() ?? '{}'), name: 'Joiner' }) }));
  await fp.goto(url); await fp.waitForURL(`${APP}/?welcome=1`);
  await fp.goto(`${APP}/manage`); await fp.getByRole('button', { name: 'Continue as demo user' }).click();
  await fp.getByRole('heading', { name: 'My notes' }).waitFor();
  await friend.close();

  await me.page.goto(`${APP}/growth`);
  const g = await growth(me.page);
  assert.deepEqual(g.levels.map((l) => l.reached), [true, true]);
  // The celebration shows the highest level; the other pick is on the page.
  const dialog = me.page.getByRole('dialog', { name: 'Level 2 reached' });
  await dialog.waitFor();
  await dialog.getByRole('radio', { name: /More notes a day/ }).click();
  await dialog.getByLabel('For which topic?').selectOption({ label: 'Low mood' });
  await dialog.getByRole('button', { name: 'Unlock it' }).click();
  await dialog.getByText('You chose More notes a day').waitFor();
  await dialog.getByRole('button', { name: 'Done' }).click();
  const level1 = me.page.locator('.levels > li').first();
  await level1.getByRole('radio', { name: /More notes a day/ }).click();
  await level1.getByLabel('For which topic?').selectOption({ label: 'Low mood' });
  await level1.getByRole('button', { name: 'Unlock it' }).click();
  await level1.getByText('You chose More notes a day').waitFor();
  const low = await topicId(me.page, 'Low mood');
  assert.equal((await limits(me.page)).perTopic[low].maxSlots, 5, 'base 3 + the larger pick (2); stacking is "largest" by default');
  assert.deepEqual(me.errors, []);
  await me.close();
});

test('an "all of these" level with a social post: a rejected post does not count, an approved one does; reward: your own topic', async () => {
  const o = await owner();
  const s = (await adminCall(o.page, 'GET', '/settings/growth')).body.data;
  s.levels = [{ level: 1, mode: 'all', tasks: [{ type: 'referral_visits', count: 1 }, { type: 'approved_posts', count: 1 }] }];
  s.vavp.vavp3 = { levels: { 1: 1 } };
  assert.equal((await adminCall(o.page, 'PUT', '/settings/growth', s)).status, 200);

  const me = await person(browser, stack, 'Poster', '/growth');
  await me.page.getByText('all of these').waitFor();
  const url = await me.page.locator('.reflink code').innerText();
  // My own device's visit does not count.
  await me.page.goto(url); await me.page.waitForURL(`${APP}/?welcome=1`);
  assert.equal((await growth(me.page)).levels[0].tasks[0].have, 0);
  const friend = await browser.newContext({ ...devices['Pixel 7'] });
  const fp = await friend.newPage(); await fp.goto(url); await fp.waitForURL(`${APP}/?welcome=1`); await friend.close();
  let g = await growth(me.page);
  assert.deepEqual(g.levels[0].tasks.map((t) => t.have), [1, 0]);
  assert.equal(g.levels[0].reached, false, 'all of these: one task is not enough');

  const review = async (verb) => {
    await me.page.goto(`${APP}/growth`);
    await me.page.getByRole('button', { name: 'I have sent the screenshot' }).click();
    await me.page.getByText('Thanks. We will review it soon.').waitFor();
    await o.page.goto(`${APP}/admin/proofs`);
    const row = o.page.getByRole('row').filter({ hasText: 'poster@dev.invalid' }).filter({ has: o.page.getByRole('button', { name: 'Approve' }) });
    await row.getByRole('button', { name: verb }).click();
    await o.page.getByRole('row').filter({ hasText: 'poster@dev.invalid' }).getByRole('button', { name: 'Approve' }).waitFor({ state: 'detached' });
  };
  await review('Reject');
  g = await growth(me.page);
  assert.deepEqual(g.levels[0].tasks.map((t) => t.have), [1, 0], 'a rejected post does not count');
  await review('Approve');
  await me.page.goto(`${APP}/growth`);
  const dialog = me.page.getByRole('dialog', { name: 'Level 1 reached' });
  await dialog.waitFor();
  await dialog.getByRole('radio', { name: /Your own topic/ }).click();
  assert.equal(await dialog.getByLabel('For which topic?').count(), 0, 'no topic to choose for an own topic');
  await dialog.getByRole('button', { name: 'Unlock it' }).click();
  await dialog.getByText('You chose Your own topic').waitFor();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await me.page.getByRole('link', { name: 'Write your topic' }).click();
  await me.page.getByLabel('Title').fill('My mornings');
  await me.page.getByRole('button', { name: 'Create' }).click();
  await me.page.getByText('My mornings').first().waitFor();
  await me.page.goto(`${APP}/start`);
  await me.page.locator('.finder').getByRole('button', { name: /^My mornings/ }).waitFor();
  assert.deepEqual(me.errors, []);
  await me.close(); await o.close();
});
