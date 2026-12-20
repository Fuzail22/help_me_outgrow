// G11 browser test: an admin makes a group, adds a person, and narrows a topic to that group; others stop seeing it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '../pw.mjs';
import { startStack, APP } from '../stack.mjs';

let stack, browser;
before(async () => { stack = await startStack(); browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); await stack?.stop(); });

async function signedIn(name, path) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/auth/dev', (route) => { const b = JSON.parse(route.request().postData() ?? '{}'); return route.continue({ postData: JSON.stringify({ ...b, name }) }); });
  await page.goto(APP + path);
  await page.getByRole('button', { name: 'Continue as demo user' }).click();
  return { context, page, errors };
}
const topicTitles = (page) => page.evaluate(async () => (await (await fetch('/api/me/limits')).json()).topics.map((t) => t.title));

test('a topic shown only to a group: members see it, everyone else does not, and Everyone brings it back', async () => {
  const asha = await signedIn('Asha', '/admin'); await asha.page.getByText('This account is not an admin').waitFor();
  const ravi = await signedIn('Ravi', '/admin'); await ravi.page.getByText('This account is not an admin').waitFor();
  assert.ok((await topicTitles(ravi.page)).includes('Loss'));

  const { context, page, errors } = await signedIn('Owner', '/admin/groups');
  await page.getByRole('heading', { name: 'Groups' }).waitFor();
  await page.getByLabel('Name').fill('Hospice volunteers');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('link', { name: 'Hospice volunteers' }).click();
  await page.getByText('Nobody in this group yet.').waitFor();
  await page.getByLabel(/Add a person/).fill('asha@');
  await page.getByRole('button', { name: 'Find' }).click();
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('cell', { name: 'asha@dev.invalid' }).waitFor();

  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Topics' }).click();
  await page.getByRole('link', { name: 'Loss' }).first().click();
  await page.getByRole('heading', { name: 'Who sees this topic' }).waitFor();
  await page.getByLabel('Only chosen groups and people (hidden from everyone else)').check();
  await page.getByLabel(/Hospice volunteers/).check();
  await page.getByRole('button', { name: 'Save' }).first().click();
  await page.getByText('Saved.').waitFor();
  await page.getByText('Now: 1 group — Hospice volunteers').waitFor();

  assert.ok((await topicTitles(asha.page)).includes('Loss'), 'a member still sees it');
  assert.ok(!(await topicTitles(ravi.page)).includes('Loss'), 'someone outside the group does not');

  // The picker itself (not just the api): the member sees the topic, the outsider and a signed-out visitor do not.
  const cards = async (pg) => { await pg.goto(APP + '/start'); await pg.getByRole('searchbox', { name: 'Search topics' }).waitFor(); await pg.locator('.finder .cards .card').first().waitFor(); return pg.locator('.finder .cards .card strong').allTextContents(); };
  assert.ok((await cards(asha.page)).includes('Loss'), 'the member sees it in the picker');
  assert.ok(!(await cards(ravi.page)).includes('Loss'), 'the outsider does not');
  const anon = await browser.newContext({ viewport: { width: 1200, height: 900 } }); const anonPage = await anon.newPage();
  assert.ok(!(await cards(anonPage)).includes('Loss'), 'a signed-out visitor does not see a restricted topic');
  await anon.close();

  await page.getByRole('radio', { name: 'Everyone', exact: true }).check();
  await page.getByRole('button', { name: 'Save' }).first().click();
  await page.getByText('Now: Everyone').waitFor();
  assert.ok((await topicTitles(ravi.page)).includes('Loss'));
  assert.deepEqual(errors, []);
  for (const c of [context, asha.context, ravi.context]) await c.close();
});

test('topic search on the picker filters the cards, says so when nothing matches', async () => {
  const { context, page, errors } = await signedIn('Searcher', '/admin');
  await page.getByText('This account is not an admin').waitFor(); await page.goto(APP + '/start');
  const search = page.getByRole('searchbox', { name: 'Search topics' });
  await search.waitFor(); await page.locator('.finder .cards .card').first().waitFor();
  const all = await page.locator('.finder .cards .card strong').allTextContents();
  assert.ok(all.length > 1, 'several topics to search');
  await search.fill(all[0].slice(0, 4).toLowerCase());
  assert.ok((await page.locator('.finder .cards .card strong').allTextContents()).includes(all[0]));
  await search.fill('zzzz-no-such-topic');
  await page.getByText(/No topic matches/).waitFor();
  assert.equal(await page.locator('.finder .cards .card').count(), 0);
  await search.fill('');
  assert.equal(await page.locator('.finder .cards .card').count(), all.length);
  assert.deepEqual(errors, []);
  await context.close();
});
