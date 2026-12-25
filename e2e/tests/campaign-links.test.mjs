// G16 browser test: an editor makes campaign links (a channel's own and a custom one), shares one; a person arrives
// through it on a phone, signs up, starts a course and buys; the admin sees what the link brought. An unknown source
// shows under "Arrivals from unknown links" and can be registered.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from '../pw.mjs';
import { startStack, APP } from '../stack.mjs';
import { buy, startCourse } from '../flows.mjs';
import { wirePush } from '../browser.mjs';

let stack, browser;
before(async () => { stack = await startStack(); browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); await stack?.stop(); });

async function signedIn(name, path, device = { viewport: { width: 1360, height: 900 } }) {
  const context = await browser.newContext({ ...device, timezoneId: 'Asia/Kolkata' });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/auth/dev', (r) => r.continue({ postData: JSON.stringify({ ...JSON.parse(r.request().postData() ?? '{}'), name }) }));
  await page.goto(APP + path);
  return { context, page, errors };
}

test('make a link per placement, share it, and see what it brought: visits, sign-ups, courses, purchases', async () => {
  const o = await signedIn('Owner', '/admin/campaigns');
  await o.page.getByRole('button', { name: 'Continue as demo user' }).click();
  await o.page.getByRole('heading', { name: 'Campaign links' }).waitFor();
  const form = o.page.locator('form.campaign-form');
  await o.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP });

  // Instagram reel: the source is suggested (ig_reel1) and the medium follows the channel.
  await form.getByLabel('Source (in the link)', { exact: true }).and(o.page.locator('[value="ig_reel1"]')).waitFor();
  assert.equal(await form.getByLabel('Medium', { exact: true }).inputValue(), 'social');
  await form.getByLabel('Campaign', { exact: true }).fill('launch_jan27');
  await form.getByLabel('Where it went', { exact: true }).fill('Reel: three ways to rest');
  await form.getByLabel('Posted on', { exact: true }).fill('2027-01-27');
  await o.page.getByRole('button', { name: 'Make link' }).click();
  const row = (src) => o.page.locator('table.campaigns-table tbody tr').filter({ has: o.page.locator('code', { hasText: new RegExp(`^${src}$`) }) });
  await row('ig_reel1').waitFor();
  // The next suggestion moves on.
  await form.getByLabel('Source (in the link)', { exact: true }).and(o.page.locator('[value="ig_reel2"]')).waitFor();

  // A custom channel names its own medium.
  await form.getByLabel('Channel', { exact: true }).selectOption('custom');
  await form.getByLabel('Short name', { exact: true }).fill('poster');
  await form.getByLabel('Medium', { exact: true }).fill('poster');
  await form.getByLabel('Source (in the link)', { exact: true }).fill('poster_cafe1');
  await form.getByLabel('Campaign', { exact: true }).fill('launch_jan27');
  await form.getByLabel('Where it went', { exact: true }).fill('Poster at the café, QR code');
  await o.page.getByRole('button', { name: 'Make link' }).click();
  await row('poster_cafe1').getByText('poster', { exact: true }).waitFor();

  // A used source is refused.
  await form.getByLabel('Source (in the link)', { exact: true }).fill('poster_cafe1');
  await form.getByLabel('Where it went', { exact: true }).fill('Again');
  await o.page.getByRole('button', { name: 'Make link' }).click();
  await o.page.getByRole('alert').filter({ hasText: 'already a link' }).waitFor();

  // Copy the Instagram link: home page with the three UTM values.
  await row('ig_reel1').getByRole('button', { name: 'Copy link ig_reel1' }).click();
  const url = await o.page.evaluate(() => navigator.clipboard.readText());
  assert.equal(url, `${APP}/?utm_source=ig_reel1&utm_medium=social&utm_campaign=launch_jan27`);

  // Someone opens it on their phone, looks around, signs up, starts a course and buys one more a day.
  const pc = await browser.newContext({ ...devices['Pixel 7'], timezoneId: 'Asia/Kolkata' });
  const p = { context: pc, page: await pc.newPage(), errors: [] };
  p.page.on('pageerror', (e) => p.errors.push(String(e)));
  await wirePush(pc, p.page, stack);
  await p.page.route('**/auth/dev', (r) => r.continue({ postData: JSON.stringify({ ...JSON.parse(r.request().postData() ?? '{}'), name: 'Reeler' }) }));
  let hits = 0; p.page.on('request', (r) => { if (r.url().endsWith('/api/campaigns/hit')) hits++; });
  const hit = p.page.waitForRequest((r) => r.url().endsWith('/api/campaigns/hit'));
  await p.page.goto(url); await hit;
  await p.page.reload(); await p.page.goto(url); await p.page.waitForTimeout(500);
  assert.equal(hits, 1, 'one visit per browser session, however often the link is opened');
  await p.page.getByRole('link', { name: 'Choose what you need' }).click();
  await p.page.goto(`${APP}/manage`);
  await p.page.getByRole('button', { name: 'Continue as demo user' }).click();
  await p.page.getByRole('heading', { name: 'My notes' }).waitFor();
  await startCourse(p.page, /^Loss/, 1);
  await buy(p.page, 'One more notification a day', 'Loss');
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  // Another visitor types a source we never made.
  const q = await browser.newContext(); const qp = await q.newPage();
  const h2 = qp.waitForRequest((r) => r.url().endsWith('/api/campaigns/hit'));
  await qp.goto(`${APP}/?utm_source=friend_blog`); await h2; await q.close();

  await o.page.reload();
  const cells = async (src) => (await row(src).locator('td').allInnerTexts()).map((x) => x.trim());
  await row('ig_reel1').waitFor();
  const c = await cells('ig_reel1');
  assert.deepEqual(c.slice(1, 6), ['Instagram', 'social', 'launch_jan27', 'Reel: three ways to rest', '2027-01-27']);
  assert.deepEqual(c.slice(6, 11), ['1', '1', '1', '1', '₹10'], 'visits · sign-ups · courses · paid · revenue');
  await o.page.locator('table').last().getByText('friend_blog').waitFor();

  // Register the unknown source; edit where a link went; archive one; filter and sort.
  await o.page.locator('table').last().getByRole('button', { name: 'Register' }).click();
  assert.equal(await form.getByLabel('Source (in the link)', { exact: true }).inputValue(), 'friend_blog');
  await form.getByLabel('Short name', { exact: true }).fill('blog'); await form.getByLabel('Medium', { exact: true }).fill('referral');
  await form.getByLabel('Source (in the link)', { exact: true }).fill('friend_blog');
  await form.getByLabel('Campaign', { exact: true }).fill('organic');
  await form.getByLabel('Where it went', { exact: true }).fill('A friend’s blog post');
  await o.page.getByRole('button', { name: 'Make link' }).click();
  await row('friend_blog').waitFor();
  assert.equal((await cells('friend_blog'))[6], '1', 'its earlier visit is kept');
  await row('poster_cafe1').getByRole('button', { name: 'Edit' }).click();
  await o.page.getByLabel('Where poster_cafe1 went').fill('Poster at the café (moved to the counter)');
  await o.page.getByRole('button', { name: 'Save' }).click();
  await row('poster_cafe1').getByText('moved to the counter', { exact: false }).waitFor();
  await row('poster_cafe1').getByRole('button', { name: 'Archive' }).click();
  await row('poster_cafe1').getByText('archived').waitFor();
  await o.page.getByLabel('In use only').check();
  await o.page.getByText(/Showing 2 of 3/).waitFor();
  await o.page.getByLabel('In use only').uncheck();
  await o.page.getByRole('button', { name: /^Visits/ }).click(); await o.page.getByRole('button', { name: /^Visits/ }).click();
  assert.match(await o.page.locator('table.campaigns-table tbody tr').first().innerText(), /ig_reel1|friend_blog/);
  assert.deepEqual([...o.errors, ...p.errors], []);
  await o.context.close(); await p.context.close();
});
