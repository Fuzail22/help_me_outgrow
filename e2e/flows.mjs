// Shared steps for the customer-flow tests: a person on a phone, starting a course, buying, admin calls.
import { devices } from './pw.mjs';
import { APP } from './stack.mjs';
import { wirePush } from './browser.mjs';

/** A signed-in person on a phone (dev login with their name). `push` wires notifications to the local push service. */
export async function person(browser, stack, name, path = '/manage', { push = false, timezoneId = 'Asia/Kolkata', locale = 'en-IN' } = {}) {
  const context = await browser.newContext({ ...devices['Pixel 7'], timezoneId, locale });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const pushes = push ? await wirePush(context, page, stack) : null;
  await page.route('**/auth/dev', (route) => { const b = JSON.parse(route.request().postData() ?? '{}'); return route.continue({ postData: JSON.stringify({ ...b, name }) }); });
  await page.goto(APP + path);
  await page.getByRole('button', { name: 'Continue as demo user' }).click();
  return { context, page, errors, push: pushes, close: () => context.close() };
}

export const json = (page, method, path, body, headers = {}) => page.evaluate(async ({ method, path, body, headers }) => {
  const r = await fetch(path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
}, { method, path, body, headers });
export const adminCall = (page, method, path, body) => json(page, method, `/api/admin${path}`, body, { 'x-admin': '1' });
export const limits = async (page) => (await json(page, 'GET', '/api/me/limits')).body;
export const topicId = async (page, title) => (await limits(page)).topics.find((t) => t.title === title)?.id;

/** Signed in, from /start: choose the topic, `n` times a day, one week, consent, notifications on. Returns the enrolment. */
export async function startCourse(page, topic, n = 1, { duration = '1 week' } = {}) {
  await page.goto(`${APP}/start`);
  await page.locator('.finder').getByRole('button', { name: topic }).click();
  await page.getByRole('heading', { name: 'When should a note arrive?' }).waitFor();
  for (let i = 2; i <= n; i++) await page.getByRole('button', { name: '+ Add another time' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('radio', { name: duration }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('checkbox').check();
  const created = page.waitForResponse((r) => r.url().endsWith('/api/enrolments') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Turn on notifications' }).click();
  const res = await created;
  if (res.status() !== 201) throw new Error(`enrolment: ${res.status()} ${await res.text()}`);
  await page.getByRole('heading', { name: 'You are set.' }).waitFor();
  return res.json();
}

/** Buys through the upgrade page and the local test checkout (`Pay (test)` or `Fail`). */
export async function buy(page, title, topic, result = 'Pay (test)') {
  await page.goto(`${APP}/upgrade`);
  await page.getByRole('heading', { name: 'Upgrade' }).waitFor();
  if (topic) await page.getByLabel(/For which topic/).selectOption({ label: topic });
  await page.locator('.product').filter({ hasText: title }).getByRole('button', { name: 'Buy' }).click();
  await page.getByRole('heading', { name: 'Test checkout' }).waitFor();
  await page.getByRole('button', { name: result }).click();
}

/** Sends every note of a course due in the next `count` slots (platform scheduler), and hands them to the browser. */
export async function receiveNotes(stack, page, pushes, count) {
  for (let i = 0; i < count; i++) {
    const [e] = (await json(page, 'GET', '/api/enrolments')).body.enrolments.filter((x) => x.status === 'active');
    if (!e?.nextSendAt) break;
    await stack.tick(e.nextSendAt);
  }
  return pushes.deliverPending(APP);
}

export async function poll(fn, ms = 15000, every = 300) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, every)); }
}
