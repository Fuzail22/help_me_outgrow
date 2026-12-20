// G12 browser test: tags on topics and notes, and searching, filtering and sorting the admin tables.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '../pw.mjs';
import { startStack, APP } from '../stack.mjs';

let stack, browser;
before(async () => { stack = await startStack(); browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); await stack?.stop(); });

test('an editor tags a topic and its notes, then finds them again with search, filters and sorting', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/auth/dev', (r) => { const b = JSON.parse(r.request().postData() ?? '{}'); return r.continue({ postData: JSON.stringify({ ...b, name: 'Owner' }) }); });
  await page.goto(`${APP}/admin/topics`);
  await page.getByRole('button', { name: 'Continue as demo user' }).click();
  const rows = page.locator('table.table tbody tr');
  await rows.first().waitFor();
  const total = await rows.count();

  // Sort by number of notes, then search.
  await page.getByRole('button', { name: /^Notes/ }).click();
  await page.getByRole('columnheader', { name: /Notes/ }).and(page.locator('[aria-sort="ascending"]')).waitFor();
  await page.getByLabel(/Search topics/).fill('break');
  await page.getByText(`Showing 1 of ${total}`).waitFor();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByText(`Showing ${total} of ${total}`).waitFor();

  // Tag the topic, then a single note, then three notes at once.
  await page.getByRole('link', { name: 'Loss', exact: true }).click();
  await page.getByRole('heading', { name: 'Loss' }).waitFor();
  await page.getByLabel('Topic tags').fill('grief');
  await page.getByLabel('Topic tags').press('Enter');
  await page.locator('.tag', { hasText: 'grief' }).first().waitFor();
  await page.getByLabel('Tags of note 1', { exact: true }).fill('dawnlight');
  await page.getByLabel('Tags of note 1', { exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Remove tag dawnlight' }).waitFor();
  for (const n of [2, 3, 4]) await page.getByLabel(`Select note ${n}`, { exact: true }).check();
  await page.getByText('3 selected').waitFor();
  await page.getByLabel('Tag for selected notes').fill('hope');
  await page.getByRole('button', { name: 'Add tag' }).click();
  await page.getByRole('button', { name: 'Remove tag hope' }).nth(2).waitFor();

  // Filter the notes by tag, search them, sort them.
  const notes = page.locator('table.notes-table tbody tr');
  await page.getByLabel('Tag', { exact: true }).selectOption('hope');
  await page.getByText(/Showing 3 of \d+/).waitFor();
  assert.equal(await notes.count(), 3);
  await page.getByLabel('Tag', { exact: true }).selectOption('');
  await page.getByLabel(/Search notes/).fill('dawnlight');
  await page.getByText(/Showing 1 of/).waitFor();
  await page.getByLabel(/Search notes/).fill('');
  await page.getByText(/Showing (\d+) of \1\b/).waitFor();
  await page.getByRole('button', { name: /^#/ }).click(); // reverse: highest number first
  await page.locator('table.notes-table th[aria-sort="descending"]').waitFor();
  assert.notEqual((await notes.first().locator('td').nth(1).innerText()).trim(), '1');

  // The topic list filters by a tag on the topic or on its notes; the Tags page renames everywhere.
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Tags' }).click();
  await page.getByRole('cell', { name: 'hope', exact: true }).waitFor();
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'hope', exact: true }) }).getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel('New name for hope').fill('hopeful');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('cell', { name: 'hopeful', exact: true }).waitFor();
  await page.getByRole('link', { name: 'hopeful', exact: true }).click();
  await page.getByText(`Showing 1 of ${total}`).waitFor();
  assert.equal((await rows.first().locator('td').first().innerText()).startsWith('Loss'), true);
  assert.deepEqual(errors, []);
  await context.close();
});
