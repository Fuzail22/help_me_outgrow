/** G12 demo: tags on topics and notes; search, filters and sorting in the admin tables.  npm run demo:tags */
import { startDemo } from './demo-kit.mjs';
import { APP } from './stack.mjs';

const d = await startDemo({ name: 'g12-tags-and-tables' });
const page = await d.newPage('Owner');
const { say, pause } = d;
const type = (loc, text) => loc.pressSequentially(text, { delay: 70 });
try {
  await page.goto(`${APP}/admin/topics`);
  await page.getByRole('button', { name: 'Continue as demo user' }).click();
  await page.locator('table.table tbody tr').first().waitFor();
  say('Admin → Topics: every column sorts, and a search box and filters sit above the table.'); await pause(3500);
  await page.getByRole('button', { name: /^Notes/ }).click(); await pause(1500);
  say('Sorted by number of notes. Click again to reverse.'); await page.getByRole('button', { name: /^Notes/ }).click(); await pause(2500);
  say('Search matches title, short name, description and tags.'); await type(page.getByLabel(/Search topics/), 'break'); await pause(2500);
  await page.getByRole('button', { name: 'Clear filters' }).click(); await pause(1200);
  await page.getByLabel('Shown to people', { exact: true }).selectOption('public'); await pause(1800);
  say('Filters: shown to people, who sees it, tag, sensitive. The view is kept in the address, so it can be shared.'); await pause(3000);
  await page.getByRole('button', { name: 'Clear filters' }).click(); await pause(1000);

  say('Open a topic to tag it. Type a tag and press Enter; tags already in use are suggested.');
  await page.getByRole('link', { name: 'Loss', exact: true }).click(); await page.getByRole('heading', { name: 'Loss' }).waitFor(); await pause(1500);
  for (const tag of ['grief', 'bereavement']) { await type(page.getByLabel('Topic tags'), tag); await page.getByLabel('Topic tags').press('Enter'); await pause(900); }
  await pause(1500);
  await page.getByRole('heading', { name: 'Notes' }).scrollIntoViewIfNeeded(); await pause(800);
  say('Notes are a table too. Tag one note in its row…');
  await type(page.getByLabel('Tags of note 1', { exact: true }), 'mornings'); await page.getByLabel('Tags of note 1', { exact: true }).press('Enter'); await pause(2000);
  say('…or select several and tag them at once.');
  for (const n of [2, 3, 5, 8]) { await page.getByLabel(`Select note ${n}`, { exact: true }).check(); await pause(350); }
  await type(page.getByLabel('Tag for selected notes'), 'hope'); await pause(600);
  await page.getByRole('button', { name: 'Add tag' }).click(); await pause(2500);
  await page.getByRole('button', { name: 'Clear selection' }).click(); await pause(800);
  say('Filter notes by tag, by spam-like wording or likely duplicates; search text, attribution, tags or #number.');
  await page.getByLabel('Tag', { exact: true }).selectOption('hope'); await pause(3000);
  await page.getByLabel('Tag', { exact: true }).selectOption(''); await pause(800);
  await type(page.getByLabel(/Search notes/), 'breath'); await pause(2500);
  await page.getByLabel(/Search notes/).fill(''); await pause(800);
  say('Sort by number, text, length, tags or status.'); await page.getByRole('button', { name: /^Note/, exact: false }).first().click(); await pause(2500);

  say('Admin → Tags: every tag with its use. Rename (or merge into another) and delete everywhere at once.');
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Tags' }).click();
  await page.getByRole('cell', { name: 'hope', exact: true }).waitFor(); await pause(2500);
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'hope', exact: true }) }).getByRole('button', { name: 'Rename' }).click(); await pause(800);
  await page.getByLabel('New name for hope').fill(''); await type(page.getByLabel('New name for hope'), 'hopeful'); await pause(600);
  await page.getByRole('button', { name: 'Save' }).click(); await pause(2000);
  say('Clicking a tag lists the topics that use it, on the topic or on its notes.');
  await page.getByRole('link', { name: 'hopeful', exact: true }).click(); await pause(3500);
  say('Tags travel in the zip import too: a “# tags:” line for the topic and a tags column for notes.'); await pause(3500);
} finally {
  await d.finish();
}
