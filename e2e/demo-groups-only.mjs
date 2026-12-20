/** G15 demo: a group whose members see only topics shared with their groups; a person's own setting.  npm run demo:groups-only */
import { devices } from './pw.mjs';
import { startDemo } from './demo-kit.mjs';
import { APP } from './stack.mjs';

const d = await startDemo({ name: 'g15-groups-only' });
const { say, pause } = d;
// Set-up (not recorded): Asha signs in once; a "Ward staff" group with Asha in it; the Loss topic shared with that group.
{
  const asha = await d.browser.newContext(); const a = await asha.newPage();
  await a.route('**/auth/dev', (r) => { const b = JSON.parse(r.request().postData() ?? '{}'); return r.continue({ postData: JSON.stringify({ ...b, name: 'Asha' }) }); });
  await a.goto(`${APP}/manage`); await a.getByRole('button', { name: 'Continue as demo user' }).click(); await a.getByRole('heading', { name: 'My notes' }).waitFor(); await asha.close();
  const c = await d.browser.newContext(); const p = await c.newPage();
  await p.route('**/auth/dev', (r) => { const b = JSON.parse(r.request().postData() ?? '{}'); return r.continue({ postData: JSON.stringify({ ...b, name: 'Owner' }) }); });
  await p.goto(`${APP}/admin`); await p.getByRole('button', { name: 'Continue as demo user' }).click(); await p.getByRole('heading', { name: 'Overview' }).waitFor();
  await p.evaluate(async () => {
    const call = (m, path, b) => fetch(`/api/admin${path}`, { method: m, headers: { 'content-type': 'application/json', 'x-admin': '1' }, body: b && JSON.stringify(b) }).then((r) => r.json());
    const by = Object.fromEntries((await call('GET', '/topics')).topics.map((t) => [t.slug, t._id]));
    const asha = (await call('GET', '/users?q=asha@')).users[0];
    const g = await call('POST', '/groups', { name: 'Ward staff', description: 'Night-shift nurses on the pilot' });
    await call('POST', `/groups/${g._id}/members`, { userIds: [asha.id] });
    await call('PUT', `/topics/${by.loss}/audience`, { mode: 'restricted', groupIds: [g._id] });
  });
  await c.close();
}
const phone = async (caption, ms) => {
  const p = await d.newPage('Asha', devices['Pixel 7']);
  await p.goto(`${APP}/manage`); await p.getByRole('button', { name: 'Continue as demo user' }).click(); await p.getByRole('heading', { name: 'My notes' }).waitFor();
  await p.goto(`${APP}/start`); await p.locator('.finder .cards .card').first().waitFor();
  say(caption); await pause(ms); await p.mouse.wheel(0, 400); await pause(1500); await p.close();
};
try {
  await phone('Asha’s phone, before: every topic open to her (Loss is shared with her group, Ward staff).', 4500);

  let page = await d.newPage('Owner');
  await page.goto(`${APP}/admin/groups`); await page.getByRole('button', { name: 'Continue as demo user' }).click();
  await page.getByRole('heading', { name: 'Groups' }).waitFor();
  say('Admin → Groups: a new column says what each group’s members see.'); await pause(3500);
  await page.getByRole('link', { name: 'Ward staff' }).click(); await page.getByRole('heading', { name: 'What members see' }).waitFor(); await pause(1200);
  say('Open the group and switch it to “only topics shared with their groups”.'); await pause(2000);
  await page.getByLabel(/Members see only topics shared with their groups/).check(); await pause(2500);
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Groups', exact: true }).click(); await pause(2500);
  await page.close();

  await phone('Asha’s phone, after: only the topic shared with her group. Public topics are hidden from her.', 5000);

  page = await d.newPage('Owner');
  await page.goto(`${APP}/admin/people`); await page.getByRole('link', { name: 'Asha' }).click();
  await page.getByRole('heading', { name: 'Topics they see' }).waitFor(); await page.getByRole('heading', { name: 'Topics they see' }).scrollIntoViewIfNeeded();
  say('People → Asha: what she sees, why (her group), and the topics she can choose now.'); await pause(4500);
  say('Her own setting can override the group: “All topics they may see”…');
  await page.getByRole('combobox', { name: 'Topics they see' }).selectOption('all'); await page.getByText('Every topic open to them', { exact: true }).waitFor(); await pause(3500);
  say('…or turn “only their groups’ topics” on for one person, without a group. Running courses always finish.');
  await page.getByRole('combobox', { name: 'Topics they see' }).selectOption('groups'); await pause(3500);
  await page.getByRole('combobox', { name: 'Topics they see' }).selectOption('follow'); await pause(1500);
  say('Every change is in the audit log.');
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Audit log' }).click(); await pause(4000);
} finally {
  await d.finish();
}
