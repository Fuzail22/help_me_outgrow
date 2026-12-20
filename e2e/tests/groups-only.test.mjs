// G15 browser test: a group whose members see only topics shared with their groups, and a person's own setting.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '../pw.mjs';
import { startStack, APP } from '../stack.mjs';

let stack, browser;
before(async () => { stack = await startStack(); browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); await stack?.stop(); });

async function signedIn(name, path) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/auth/dev', (route) => { const b = JSON.parse(route.request().postData() ?? '{}'); return route.continue({ postData: JSON.stringify({ ...b, name }) }); });
  await page.goto(APP + path);
  await page.getByRole('button', { name: 'Continue as demo user' }).click();
  return { context, page, errors };
}
/** The topics a person can choose on the picker (the search list, not suggestions). */
const picker = async (pg) => {
  await pg.goto(APP + '/start');
  await pg.locator('.finder .cards .card').first().or(pg.getByText('No topics are available to you yet.')).first().waitFor();
  return pg.locator('.finder .cards .card strong').allTextContents();
};

test('members of a "only these topics" group see only their groups’ topics; a person’s setting overrides it', async () => {
  const asha = await signedIn('Asha', '/admin'); await asha.page.getByText('This account is not an admin').waitFor();
  const ravi = await signedIn('Ravi', '/admin'); await ravi.page.getByText('This account is not an admin').waitFor();
  const everything = await picker(ravi.page);
  assert.ok(everything.length >= 4, 'Ravi sees all topics at first: ' + JSON.stringify(everything));

  const { context, page, errors } = await signedIn('Owner', '/admin/groups');
  const nav = (name) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true }).click();
  await page.getByRole('heading', { name: 'Groups' }).waitFor();
  await page.getByLabel('Name').fill('Ward staff');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('link', { name: 'Ward staff' }).click();
  await page.getByLabel(/Add a person/).fill('asha@'); await page.getByRole('button', { name: 'Find' }).click();
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('cell', { name: 'asha@dev.invalid' }).waitFor();
  // Share one topic with the group, then switch the group to "only their groups' topics".
  await nav('Topics');
  await page.getByRole('link', { name: 'Loss', exact: true }).first().click();
  await page.getByLabel('Only chosen groups and people (hidden from everyone else)').check();
  await page.getByLabel(/Ward staff/).check();
  await page.getByRole('button', { name: 'Save' }).first().click();
  await page.getByText('Saved.').waitFor();
  await nav('Groups');
  await page.getByRole('link', { name: 'Ward staff' }).click();
  await page.getByLabel(/Members see only topics shared with their groups/).check();
  await page.getByLabel(/Members see only topics shared with their groups/).and(page.locator(':checked')).waitFor();
  await nav('Groups');
  await page.locator('.badge', { hasText: 'only their groups’ topics' }).waitFor();

  assert.deepEqual(await picker(asha.page), ['Loss'], 'Asha sees only the topic shared with her group');
  assert.deepEqual((await picker(ravi.page)).sort(), everything.filter((t) => t !== 'Loss').sort(), 'Ravi is not in the group: everything open to him');

  // Ravi's own setting: only his groups' topics (he has none, so nothing).
  await nav('People');
  await page.getByRole('link', { name: 'Ravi' }).click();
  await page.getByRole('heading', { name: 'Topics they see' }).waitFor();
  await page.getByRole('combobox', { name: 'Topics they see' }).selectOption('groups');
  await page.getByText('Only topics shared with their groups or with them', { exact: true }).waitFor();
  await page.getByText('set on this person').waitFor();
  assert.deepEqual(await picker(ravi.page), []);
  await ravi.page.getByText('No topics are available to you yet.').waitFor();

  // Asha: the group's setting, and why; her own "all" overrides it.
  await nav('People');
  await page.getByRole('link', { name: 'Asha' }).click();
  await page.getByText('because of the group Ward staff').waitFor();
  await page.getByRole('combobox', { name: 'Topics they see' }).selectOption('all');
  await page.getByText('Every topic open to them', { exact: true }).waitFor();
  assert.ok((await picker(asha.page)).length > 1, 'with "all", Asha sees public topics again');
  assert.deepEqual(errors, []);
  for (const c of [context, asha.context, ravi.context]) await c.close();
});
