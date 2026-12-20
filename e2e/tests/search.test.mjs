// G13 browser test: people search topics by words and tags (on topics and their notes), and see their recent picks.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '../pw.mjs';
import { startStack, APP } from '../stack.mjs';

let stack, browser;
before(async () => { stack = await startStack(); browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); await stack?.stop(); });

/** Tags a few topics through the admin api (the admin UI is covered by tags.test.mjs). */
export async function tagTopics() {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route('**/auth/dev', (r) => { const b = JSON.parse(r.request().postData() ?? '{}'); return r.continue({ postData: JSON.stringify({ ...b, name: 'Owner' }) }); });
  await page.goto(`${APP}/admin`);
  await page.getByRole('button', { name: 'Continue as demo user' }).click();
  await page.getByRole('heading', { name: 'Overview' }).waitFor();
  await page.evaluate(async () => {
    const call = (m, p, b) => fetch(`/api/admin${p}`, { method: m, headers: { 'content-type': 'application/json', 'x-admin': '1' }, body: b && JSON.stringify(b) }).then((r) => r.json());
    const { topics } = await call('GET', '/topics');
    const by = Object.fromEntries(topics.map((t) => [t.slug, t._id]));
    await call('PUT', `/topics/${by.loss}/tags`, { tags: ['grief', 'bereavement'] });
    await call('PUT', `/topics/${by['burnt-out']}/tags`, { tags: ['work', 'exhaustion'] });
    await call('PUT', `/topics/${by['low-mood']}/tags`, { tags: ['sadness'] });
    const lines = (await call('GET', `/topics/${by['low-mood']}/lines`)).lines;
    await call('POST', `/topics/${by['low-mood']}/lines/tags`, { lineIds: lines.slice(0, 3).map((l) => l.id), add: ['sleep'] });
  });
  await context.close();
}

test('a visitor finds a topic by a word, a tag on the topic or a tag on its notes, and the pick shows as recent', async () => {
  await tagTopics();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${APP}/start`);
  const cards = page.locator('.finder .cards > button');
  await cards.first().waitFor();
  const total = await cards.count();
  const search = page.getByLabel('Search topics');

  await search.fill('break');
  await page.getByText(`1 of ${total} topics`).waitFor();
  assert.match(await cards.first().innerText(), /After a break-up/);

  await search.fill('exhaus'); // part of a topic tag
  await page.getByText(`1 of ${total} topics`).waitFor();
  assert.match(await cards.first().innerText(), /Burnt out[\s\S]*Tag: exhaustion/);

  await search.fill('sleep'); // only on some notes of Low mood
  await page.getByText(`1 of ${total} topics`).waitFor();
  assert.match(await cards.first().innerText(), /Low mood[\s\S]*Notes about: sleep/);

  await search.fill('nothing like this');
  await page.getByText(/No topic matches/).waitFor();
  await page.getByRole('button', { name: 'show all topics' }).click();

  // Tag chips narrow (all chosen tags must match); order A to Z or by notes.
  await page.getByRole('group', { name: 'Tags' }).getByRole('button', { name: 'grief' }).click();
  await page.getByText(`1 of ${total} topics`).waitFor();
  assert.match(await cards.first().innerText(), /^Loss/);
  await page.getByRole('group', { name: 'Tags' }).getByRole('button', { name: 'grief' }).click();
  await page.getByLabel('Order').selectOption('az');
  const titles = await cards.locator('strong').allInnerTexts();
  assert.deepEqual(titles, [...titles].sort((a, b) => a.localeCompare(b)));

  // Choosing a topic remembers it (and the search) on this device: it comes first under "My recent".
  await search.fill('burnt');
  await cards.first().click();
  await page.getByRole('heading', { name: 'When should a note arrive?' }).waitFor();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByLabel('Order').selectOption('recent');
  assert.match(await cards.first().innerText(), /^Burnt out[\s\S]*Chosen/);
  await page.getByRole('button', { name: 'burnt', exact: true }).waitFor(); // recent searches
  assert.deepEqual(errors, []);
  await context.close();
});
