/** G14 demo: suggestions from the device and what a person does; turning it off; the admin's Visitors page.  npm run demo:suggest */
import { devices } from './pw.mjs';
import { startDemo } from './demo-kit.mjs';
import { APP } from './stack.mjs';

const d = await startDemo({ name: 'g14-suggestions-and-visitors' });
const { say, pause } = d;
// Set-up (not recorded): tags, and a few earlier visitors so the admin page has something to show.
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
    await call('PUT', `/topics/${by['low-mood']}/tags`, { tags: ['sadness', 'sleep'] });
    const hex = (n) => n.toString(16).padStart(32, 'a');
    const people = [
      { s: { language: 'en-IN', timezone: 'Asia/Kolkata', deviceType: 'phone', os: 'Android', browser: 'Chrome', referrerHost: 'instagram.com' }, e: [['pick', by['break-up']], ['follow', by['break-up']]] },
      { s: { language: 'hi-IN', timezone: 'Asia/Kolkata', deviceType: 'phone', os: 'Android', browser: 'Samsung Internet', utmSource: 'whatsapp' }, e: [['view', by.loss], ['pick', by.loss]] },
      { s: { language: 'en-GB', timezone: 'Europe/London', deviceType: 'desktop', os: 'Windows', browser: 'Edge' }, e: [['view', by['low-mood']], ['search', null, 'cannot sleep']] },
      { s: { language: 'en-US', timezone: 'America/New_York', deviceType: 'phone', os: 'iOS', browser: 'Safari', installed: true }, e: [['pick', by['burnt-out']]] },
    ];
    return { people, hex: people.map((_, i) => hex(i + 1)) };
  }).then(async ({ people, hex }) => {
    // Sent from a separate, signed-out browser so these sample visitors are not linked to the admin's account.
    const anon = await d.browser.newContext(); const a = await anon.newPage(); await a.goto(`${APP}/privacy`);
    await a.evaluate(async ({ people, hex }) => {
      for (let i = 0; i < people.length; i++) await fetch('/api/insights/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ visitorId: hex[i], signals: people[i].s, events: people[i].e.map(([type, topicId, words]) => ({ type, ...(topicId ? { topicId } : {}), ...(words ? { words } : {}) })) }) });
    }, { people, hex });
    await anon.close();
  });
  await c.close();
}
try {
  const phone = await d.newPage(null, devices['Pixel 7']);
  await phone.goto(`${APP}/start`);
  await phone.getByRole('region', { name: 'How suggestions work' }).waitFor();
  say('First visit: a short notice says what is used for suggestions, and that it is never sold.'); await pause(4500);
  await phone.getByRole('region', { name: 'How suggestions work' }).getByRole('button', { name: 'OK' }).tap(); await pause(1500);
  say('A brand-new visitor is shown what people with the same language and region chose.');
  await phone.locator('.suggestions .card').first().waitFor(); await pause(4000);
  say('They look around: tap the “work” tag, search “exhaustion”…');
  await phone.getByRole('group', { name: 'Tags' }).getByRole('button', { name: 'work' }).tap(); await pause(1500);
  await phone.getByRole('group', { name: 'Tags' }).getByRole('button', { name: 'work' }).tap(); await pause(600);
  await phone.getByLabel('Search topics').pressSequentially('exhaustion', { delay: 90 }); await phone.getByLabel('Search topics').press('Enter'); await pause(1500);
  await phone.getByLabel('Search topics').fill(''); await pause(500);
  say('…and the next visit leads with Burnt out, saying why.');
  await phone.reload(); await phone.locator('.suggestions .card').first().waitFor(); await pause(4500);
  say('Privacy: what is used, why, and a switch. Off deletes what was kept.');
  await phone.goto(`${APP}/privacy#suggestions`); await phone.locator('#suggestions').scrollIntoViewIfNeeded(); await pause(5000);
  await phone.close();

  const page = await d.newPage('Owner');
  await page.goto(`${APP}/admin/visitors`); await page.getByRole('button', { name: 'Continue as demo user' }).click();
  await page.getByRole('heading', { name: 'Visitors' }).waitFor(); await pause(1200);
  say('Admin → Visitors: totals, interests, searches, devices, languages, places, where people came from.'); await pause(5500);
  await page.locator('table.table').scrollIntoViewIfNeeded(); await pause(800);
  say('Each browser is a made-up alias; names and emails are never shown. Search, filter and sort as in every table.'); await pause(3500);
  await page.getByLabel('Device', { exact: true }).selectOption('phone'); await pause(2200);
  await page.getByRole('button', { name: /^Last seen/ }).click(); await pause(1500);
  say('One visitor: what the browser said, what they like, and what they would be suggested now.');
  await page.locator('table.table tbody tr').first().getByRole('link').click();
  await page.getByRole('heading', { name: 'What the browser says' }).waitFor(); await pause(4000);
  await page.mouse.wheel(0, 500); await pause(3500);
} finally {
  await d.finish();
}
