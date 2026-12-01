/** G13 demo: a person searches topics by words and tags, and sees their recent picks.  npm run demo:search */
import { startDemo } from './demo-kit.mjs';
import { APP } from './stack.mjs';

const d = await startDemo({ name: 'g13-topic-search', width: 430, height: 860, mobile: true });
const { say, pause } = d;
// Set-up (not recorded): an editor tags some topics and notes.
{
  const c = await d.browser.newContext(); const p = await c.newPage();
  await p.route('**/auth/dev', (r) => { const b = JSON.parse(r.request().postData() ?? '{}'); return r.continue({ postData: JSON.stringify({ ...b, name: 'Owner' }) }); });
  await p.goto(`${APP}/admin`); await p.getByRole('button', { name: 'Continue as demo user' }).click(); await p.getByRole('heading', { name: 'Overview' }).waitFor();
  await p.evaluate(async () => {
    const call = (m, path, b) => fetch(`/api/admin${path}`, { method: m, headers: { 'content-type': 'application/json', 'x-admin': '1' }, body: b && JSON.stringify(b) }).then((r) => r.json());
    const by = Object.fromEntries((await call('GET', '/topics')).topics.map((t) => [t.slug, t._id]));
    await call('PUT', `/topics/${by.loss}/tags`, { tags: ['grief', 'bereavement'] });
    await call('PUT', `/topics/${by['burnt-out']}/tags`, { tags: ['work', 'exhaustion', 'caring'] });
    await call('PUT', `/topics/${by['break-up']}/tags`, { tags: ['relationships', 'heartbreak'] });
    await call('PUT', `/topics/${by['low-mood']}/tags`, { tags: ['sadness', 'motivation'] });
    const lines = (await call('GET', `/topics/${by['low-mood']}/lines`)).lines;
    await call('POST', `/topics/${by['low-mood']}/lines/tags`, { lineIds: lines.slice(0, 5).map((l) => l.id), add: ['sleep'] });
  });
  await c.close();
}
const page = await d.newPage();
const search = page.getByLabel('Search topics');
const type = (text) => search.pressSequentially(text, { delay: 110 });
try {
  await page.goto(`${APP}/start`); await page.locator('.finder .cards > button').first().waitFor();
  say('Choosing a topic: a search box, tag chips and an order.'); await pause(3500);
  say('Type a word: titles and descriptions match…'); await type('break'); await pause(3000);
  await search.fill(''); await pause(600);
  say('…a tag on the topic matches too, and says so…'); await type('exhaus'); await pause(3500);
  await search.fill(''); await pause(600);
  say('…and so do tags on its notes.'); await type('sleep'); await pause(3500);
  await search.fill(''); await pause(800);
  say('Tap tags to narrow; every chosen tag must match.');
  await page.getByRole('group', { name: 'Tags' }).getByRole('button', { name: 'grief' }).tap(); await pause(3000);
  await page.getByRole('group', { name: 'Tags' }).getByRole('button', { name: 'grief' }).tap(); await pause(1000);
  say('Order by best match, A to Z, most notes, or My recent.'); await page.getByLabel('Order').selectOption('notes'); await pause(2500);
  say('Choose a topic…'); await type('burnt'); await pause(1200);
  await page.locator('.finder .cards > button').first().tap(); await page.getByRole('heading', { name: 'When should a note arrive?' }).waitFor(); await pause(2000);
  say('…and come back: it is first under My recent, and the search is kept on this device.');
  await page.getByRole('button', { name: 'Back' }).tap(); await pause(1000);
  await page.getByLabel('Order').selectOption('recent'); await pause(4500);
  say('Recent picks and searches stay in this browser; “Forget” clears them.'); await pause(3500);
} finally {
  await d.finish();
}
