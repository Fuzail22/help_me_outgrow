// G14 browser test: first-visit notice, suggestions that follow what a person does, turning it off, and the admin's
// pseudonymous Visitors page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from '../pw.mjs';
import { startStack, APP } from '../stack.mjs';

let stack, browser;
before(async () => { stack = await startStack(); browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); await stack?.stop(); });

async function asAdmin(name = 'Owner') {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.route('**/auth/dev', (r) => { const b = JSON.parse(r.request().postData() ?? '{}'); return r.continue({ postData: JSON.stringify({ ...b, name }) }); });
  await page.goto(`${APP}/admin`);
  await page.getByRole('button', { name: 'Continue as demo user' }).click();
  await page.getByRole('heading', { name: 'Overview' }).waitFor();
  return { context, page };
}

test('suggestions follow what a visitor does, can be turned off, and admins see visitors only by alias', async () => {
  const a = await asAdmin();
  await a.page.evaluate(async () => {
    const call = (m, p, b) => fetch(`/api/admin${p}`, { method: m, headers: { 'content-type': 'application/json', 'x-admin': '1' }, body: b && JSON.stringify(b) }).then((r) => r.json());
    const by = Object.fromEntries((await call('GET', '/topics')).topics.map((t) => [t.slug, t._id]));
    await call('PUT', `/topics/${by.loss}/tags`, { tags: ['grief'] });
    await call('PUT', `/topics/${by['burnt-out']}/tags`, { tags: ['work', 'exhaustion'] });
    await call('PUT', `/topics/${by['low-mood']}/tags`, { tags: ['sadness'] });
  });

  // A visitor on a phone: told on the first visit; tapping a tag makes the matching topic the first suggestion.
  const phone = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const p = await phone.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(`${APP}/start`);
  await p.getByRole('region', { name: 'How suggestions work' }).getByRole('button', { name: 'OK' }).tap();
  await p.getByRole('group', { name: 'Tags' }).getByRole('button', { name: 'work' }).tap();
  await p.getByRole('group', { name: 'Tags' }).getByRole('button', { name: 'work' }).tap();
  await p.getByLabel('Search topics').fill('exhaustion'); await p.getByLabel('Search topics').press('Enter');
  await p.reload();
  assert.equal(await p.getByRole('region', { name: 'How suggestions work' }).count(), 0, 'the notice shows once');
  const first = p.locator('.suggestions .card').first();
  await first.waitFor();
  assert.match(await first.innerText(), /^Burnt out[\s\S]*Matches your interest in work/);
  const sent = p.waitForRequest((r) => r.url().endsWith('/api/insights/events') && /suggestion_click/.test(r.postData() ?? ''));
  await first.tap();
  await p.getByRole('heading', { name: 'When should a note arrive?' }).waitFor();
  await (await sent).response();

  // A second visitor turns it off from the notice: no suggestions, and the switch on the privacy page is off.
  const other = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'hi-IN' });
  const o = await other.newPage();
  await o.goto(`${APP}/start`);
  await o.getByRole('region', { name: 'How suggestions work' }).getByRole('button', { name: 'Turn off' }).click();
  await o.locator('.finder .cards > button').first().waitFor();
  await o.waitForTimeout(300);
  assert.equal(await o.locator('.suggestions').count(), 0, 'no suggestions when off');
  await o.goto(`${APP}/privacy#suggestions`);
  assert.equal(await o.getByLabel('Suggest topics from this device and what I do here').isChecked(), false);

  // The admin's Visitors page: the phone visitor, by alias, with what their browser said and what they like.
  await a.page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Visitors' }).click();
  await a.page.getByRole('heading', { name: 'Visitors' }).waitFor();
  const rows = a.page.locator('table.table tbody tr');
  await rows.first().waitFor();
  await a.page.getByLabel('Device', { exact: true }).selectOption('phone');
  await a.page.getByText(/Showing 1 of \d+/).waitFor();
  const row = await rows.first().innerText();
  assert.match(row, /^v-[0-9a-f]{10}/);
  assert.match(row, /phone · Android · Chrome/);
  assert.match(row, /Burnt out/);
  assert.match(row, /“exhaustion”/);
  await rows.first().getByRole('link').click();
  await a.page.getByRole('heading', { name: 'What the browser says' }).waitFor();
  // Chromium names India's zone Asia/Calcutta.
  assert.match(await a.page.getByRole('row').filter({ has: a.page.getByRole('rowheader', { name: 'Time zone' }) }).innerText(), /Asia\/(Kolkata|Calcutta)/);
  await a.page.getByText('Would be suggested now').waitFor();
  // Nothing about who they are: no email or name anywhere in the visitor's page (the admin's own nav aside).
  const body = await a.page.evaluate(() => [...document.querySelectorAll('.admin > :not(nav)')].map((e) => e.textContent).join(' '));
  assert.doesNotMatch(body, /@|Asha|Owner/);
  assert.deepEqual(errors, []);
  for (const c of [a.context, phone, other]) await c.close();
});
