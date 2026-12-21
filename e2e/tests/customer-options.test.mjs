// The remaining choices a customer has, and their edge cases: onboarding (days, times, back, time zone, already
// following, notes too close), "Not for me" with a comment, My notes (stopped courses under Earlier, sign out), an own
// topic's notes (edit, the 150 cap) and the journal (mood, delete one, older entries, "Journal on this", no reminders,
// delete everything).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '../pw.mjs';
import { startStack, APP } from '../stack.mjs';
import { buy, json, person, receiveNotes, startCourse } from '../flows.mjs';

let stack, browser;
before(async () => { stack = await startStack(); browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); await stack?.stop(); });
const enrolments = async (page) => (await json(page, 'GET', '/api/enrolments')).body.enrolments;

test('onboarding choices: weekdays only, own times, back keeps them, another time zone; then "already following" and "too close"', async () => {
  const p = await person(browser, stack, 'Chooser', '/manage', { push: true });
  await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder').getByRole('button', { name: /^Loss/ }).click();
  for (const d of ['Sat', 'Sun']) await p.page.getByRole('button', { name: d, exact: true }).click();
  await p.page.getByLabel('Time 1', { exact: true }).fill('06:30');
  await p.page.getByRole('button', { name: '+ Add another time' }).click();
  await p.page.getByRole('button', { name: 'Remove time 2' }).click();
  await p.page.getByRole('button', { name: 'Continue' }).click();
  await p.page.getByRole('radio', { name: '1 month' }).click();
  await p.page.getByRole('button', { name: 'Back' }).click();
  // Back keeps what was chosen.
  assert.equal(await p.page.getByLabel('Time 1', { exact: true }).inputValue(), '06:30');
  assert.equal(await p.page.getByRole('button', { name: 'Sat', exact: true }).getAttribute('aria-pressed'), 'false');
  await p.page.getByRole('button', { name: 'Continue' }).click();
  await p.page.getByLabel('Your timezone').selectOption('America/New_York');
  await p.page.getByRole('button', { name: 'Continue' }).click();
  await p.page.getByRole('checkbox').check();
  const created = p.page.waitForResponse((r) => r.url().endsWith('/api/enrolments') && r.request().method() === 'POST');
  await p.page.getByRole('button', { name: 'Turn on notifications' }).click();
  const e = await (await created).json();
  assert.equal(e.timezone, 'America/New_York');
  assert.deepEqual([...new Set(e.slots.map((s) => s.day))].sort(), [1, 2, 3, 4, 5]);
  assert.deepEqual([...new Set(e.slots.map((s) => s.time))], ['06:30']);
  await p.page.getByRole('heading', { name: 'You are set.' }).waitFor();

  // The same topic again: sent to My notes, which says so.
  await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder').getByRole('button', { name: /^Loss/ }).click();
  await p.page.getByRole('button', { name: 'Continue' }).click();
  await p.page.getByRole('button', { name: 'Continue' }).click();
  await p.page.getByRole('checkbox').check();
  await p.page.getByRole('button', { name: 'Turn on notifications' }).click();
  await p.page.waitForURL(/\/manage\?already=1/);
  await p.page.getByText('You already follow that topic. Change its times below.').waitFor();

  // Another topic at nearly the same moment: refused, with what to do.
  await p.page.goto(`${APP}/start`);
  await p.page.locator('.finder').getByRole('button', { name: /^Burnt out/ }).click();
  await p.page.getByLabel('Time 1', { exact: true }).fill('06:35');
  await p.page.getByRole('button', { name: 'Continue' }).click();
  await p.page.getByLabel('Your timezone').selectOption('America/New_York');
  await p.page.getByRole('button', { name: 'Continue' }).click();
  await p.page.getByRole('checkbox').check();
  await p.page.getByRole('button', { name: 'Turn on notifications' }).click();
  await p.page.getByText(/Notes need to be at least 15 minutes apart/).waitFor();
  assert.equal((await enrolments(p.page)).length, 1);
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('"Not for me" with a comment; a stopped course moves to Earlier; signing out', async () => {
  const p = await person(browser, stack, 'Critic', '/manage', { push: true });
  await startCourse(p.page, /^Low mood/, 1);
  const [m] = await receiveNotes(stack, p.page, p.push, 1);
  await p.page.goto(JSON.parse(m.payload).url);
  await p.page.getByRole('button', { name: 'Not for me' }).click();
  await p.page.getByLabel('What would have been better? (optional)').fill('Too long for the morning.');
  await p.page.getByRole('button', { name: 'Send' }).click();
  await p.page.getByText('Thank you. Saved.').waitFor();

  await p.page.goto(`${APP}/manage`);
  const card = p.page.locator('.enrolment').filter({ hasText: 'Low mood' });
  await card.getByRole('button', { name: 'Stop' }).click();
  await card.getByLabel(/Stop these notes?/).selectOption({ index: 1 });
  await card.getByRole('button', { name: 'Stop notes' }).click();
  await p.page.getByRole('heading', { name: 'Earlier' }).waitFor();
  await p.page.locator('.enrolment.cancelled').filter({ hasText: 'Low mood' }).getByText('Stopped').waitFor();
  assert.equal(await p.page.locator('.enrolment.cancelled').getByRole('button', { name: 'Change times' }).count(), 0, 'a stopped course cannot be changed');
  await p.page.getByRole('button', { name: 'Sign out' }).click();
  await p.page.getByRole('heading', { name: 'Sign in to see your notes' }).waitFor();
  assert.equal((await json(p.page, 'GET', '/api/enrolments')).status, 401);
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('own topic notes: add, edit one, the 150 cap says what to do', async () => {
  const p = await person(browser, stack, 'Scribe', '/upgrade');
  await buy(p.page, 'Your own topic, just for you', null);
  await p.page.getByRole('heading', { name: 'Thank you' }).waitFor();
  await p.page.goto(`${APP}/my-topic`);
  await p.page.getByLabel('Title').fill('Evenings');
  await p.page.getByRole('button', { name: 'Create' }).click();
  await p.page.getByText('Evenings', { exact: true }).waitFor();
  const lines = Array.from({ length: 150 }, (_, i) => `A quiet evening thought, number ${i + 1}.`);
  await p.page.getByLabel(/Add notes, one per line/).fill(lines.join('\n'));
  await p.page.getByRole('button', { name: 'Add', exact: true }).click();
  await p.page.getByText('150 of 150.').waitFor();
  await p.page.getByRole('button', { name: 'Edit note 2', exact: true }).click();
  await p.page.getByLabel('Note 2', { exact: true }).fill('Put the phone in another room tonight.');
  await p.page.getByRole('button', { name: 'Save' }).click();
  await p.page.getByText('Put the phone in another room tonight.').waitFor();
  assert.equal(await p.page.locator('ol.own-lines > li').count(), 150, 'editing keeps the order and the count');
  await p.page.getByLabel(/Add notes, one per line/).fill('One too many.');
  await p.page.getByRole('button', { name: 'Add', exact: true }).click();
  await p.page.getByRole('alert').filter({ hasText: /can hold 150 lines/ }).waitFor();
  assert.match(await p.page.getByRole('alert').innerText(), /support@/);
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('journal: mood, delete one entry, older entries, "Journal on this" on a topic, no reminders, delete everything', async () => {
  const p = await person(browser, stack, 'Diarist', '/manage', { push: true });
  await startCourse(p.page, /^Burnt out/, 1);
  await p.page.goto(`${APP}/journal`);
  await p.page.getByRole('heading', { name: 'Journal' }).waitFor();
  await p.page.getByLabel('Write').fill('Slept badly, but the walk helped.');
  await p.page.getByRole('radio', { name: 'Good', exact: true }).click();
  await p.page.getByRole('button', { name: 'Save', exact: true }).click();
  await p.page.getByText('Saved.').waitFor();
  const first = p.page.locator('ul.entries > li').filter({ hasText: 'Slept badly' });
  await first.locator('[title="Good"]').waitFor();
  await p.page.getByLabel('Write').fill('A line to delete.');
  await p.page.getByRole('button', { name: 'Save', exact: true }).click();
  const doomed = p.page.locator('ul.entries > li').filter({ hasText: 'A line to delete.' });
  await doomed.getByRole('button', { name: 'Delete' }).click();
  await doomed.waitFor({ state: 'detached' });
  // More than one page (30): "Older entries" adds the rest below.
  for (let i = 0; i < 31; i++) assert.equal((await json(p.page, 'POST', '/api/journal', { text: `Entry ${i + 1}` })).status, 201);
  await p.page.reload();
  await p.page.locator('ul.entries > li').nth(29).waitFor();
  assert.equal(await p.page.locator('ul.entries > li').count(), 30);
  await p.page.getByRole('button', { name: 'Older entries' }).click();
  await p.page.locator('ul.entries > li').filter({ hasText: 'Slept badly' }).waitFor();
  assert.equal(await p.page.locator('ul.entries > li').count(), 32);

  await p.page.getByText('Reminders', { exact: true }).click(); // a folded section
  // Reminders: "On my notes" adds a Journal on this button to that topic's notes, with no extra notification.
  await p.page.getByRole('radio', { name: 'On my notes' }).click();
  await p.page.getByLabel(/Add “Journal on this” to the notes of/).selectOption({ label: 'Burnt out' });
  await p.page.getByRole('button', { name: 'Save reminders' }).click();
  await p.page.getByText('Now: a “Journal on this” button on your notes.').waitFor();
  const [m] = await receiveNotes(stack, p.page, p.push, 1);
  assert.deepEqual(JSON.parse(m.payload).actions.map((a) => a.title), ['Helpful', 'Journal on this']);
  await p.page.getByRole('radio', { name: 'None' }).click();
  await p.page.getByRole('button', { name: 'Save reminders' }).click();
  await p.page.getByText('Now: no reminders.').waitFor();

  // Delete everything: only after typing the phrase (in the folded "Export or delete" section).
  await p.page.getByText('Export or delete', { exact: true }).click();
  const del = p.page.getByRole('button', { name: 'Delete all entries' });
  assert.equal(await del.isDisabled(), true);
  await p.page.getByLabel(/To delete every entry, type/).fill('delete everything');
  await del.click();
  await p.page.getByText(/Deleted 32/).waitFor();
  assert.equal((await json(p.page, 'GET', '/api/journal')).body.entries.length, 0);
  assert.deepEqual(p.errors, []);
  await p.close();
});

/** Stands in for Chrome's install prompt (beforeinstallprompt), which a headless browser never fires. */
const fakeInstallPrompt = (context) => context.addInitScript(() => {
  addEventListener('load', () => setTimeout(() => {
    window.__hmoInstall = { prompt() { window.__prompted = (window.__prompted ?? 0) + 1; }, userChoice: Promise.resolve({ outcome: 'accepted' }) };
    dispatchEvent(new Event('hmo-installable'));
  }, 200));
});

test('small options: "You might also like" starts that topic; share my link; install cards (Install, Not now); legal pages', async () => {
  const p = await person(browser, stack, 'Explorer', '/manage', { push: true });
  await fakeInstallPrompt(p.context);
  await startCourse(p.page, /^Loss/, 1);
  // A suggestion on My notes goes straight to choosing times for that topic.
  await p.page.goto(`${APP}/manage`);
  const also = p.page.getByRole('region', { name: 'You might also like' }).or(p.page.locator('section.suggestions'));
  const first = also.locator('.card').first();
  await first.waitFor();
  const title = await first.locator('strong').innerText();
  assert.notEqual(title, 'Loss', 'a topic already followed is not suggested');
  await first.click();
  await p.page.getByRole('heading', { name: 'When should a note arrive?' }).waitFor();
  await p.page.getByText(`For “${title}”`).waitFor();

  // The install card on My notes (Android, not installed yet): Not now hides it for good.
  await p.page.goto(`${APP}/manage`);
  const card = p.page.getByRole('button', { name: 'Not now' });
  await card.waitFor();
  await card.click();
  await p.page.reload(); await p.page.getByRole('heading', { name: 'My notes' }).waitFor(); await p.page.waitForTimeout(600);
  assert.equal(await p.page.getByRole('button', { name: 'Not now' }).count(), 0);
  // On the note page, after the third opened note: Install opens the browser's prompt.
  const [m] = await receiveNotes(stack, p.page, p.push, 1);
  const url = JSON.parse(m.payload).url;
  for (let i = 0; i < 3; i++) await p.page.goto(url);
  await p.page.getByText('Keep these notes coming').waitFor();
  await p.page.getByRole('button', { name: 'Install' }).click();
  assert.equal(await p.page.evaluate(() => window.__prompted), 1);
  await p.page.getByText('Keep these notes coming').waitFor({ state: 'detached' });

  // Share my link: copied when the browser has no share sheet.
  await p.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP });
  await p.page.goto(`${APP}/growth`);
  await p.page.evaluate(() => { delete Navigator.prototype.share; });
  await p.page.getByRole('button', { name: 'Share' }).click();
  await p.page.getByRole('button', { name: 'Copied' }).waitFor();
  assert.match(await p.page.evaluate(() => navigator.clipboard.readText()), new RegExp(`/r/[a-z2-9]{8}`));

  // Every legal page opens from the footer.
  for (const [link, heading] of [['Privacy', 'Privacy'], ['Terms', 'Terms of use'], ['Pricing', 'Pricing'], ['Refunds', 'Cancellations and refunds'], ['Contact', 'Contact']]) {
    await p.page.locator('footer').getByRole('link', { name: link, exact: true }).click();
    await p.page.getByRole('heading', { level: 1, name: heading }).waitFor();
  }
  assert.deepEqual(p.errors, []);
  await p.close();
});
