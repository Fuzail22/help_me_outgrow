/**
 * A small kit for feature demo videos (G12–G14): a headless Chromium records each page with Playwright's own
 * video recorder, the script calls `say()` for captions, and `finish()` burns the captions in as a bar under the
 * picture and writes an .mp4 to e2e/demo-output/. Needs ffmpeg. Runs on the local stack (stack.mjs).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from './pw.mjs';
import { startStack } from './stack.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const OUT = resolve(process.env.DEMO_OUT ?? join(here, 'demo-output'));

export async function startDemo({ name, width = 1280, height = 800, mobile = false } = {}) {
  mkdirSync(OUT, { recursive: true });
  const stack = await startStack();
  const browser = await chromium.launch({ headless: true });
  const dir = mkdtempSync(join(tmpdir(), 'hmo-demo-'));
  const opts = { viewport: { width, height }, deviceScaleFactor: 1, timezoneId: 'Asia/Kolkata', locale: 'en-IN', recordVideo: { dir, size: { width, height } }, ...(mobile ? { isMobile: true, hasTouch: true } : {}) };
  const context = await browser.newContext(opts);
  const captions = []; let t0 = null; const pages = [];
  /**
   * A new recorded page (each page is its own video; they are joined in order, so close one before the next starts).
   * `device` (a Playwright device, e.g. a phone) records in its own browser context at its own size, shown centred.
   */
  const newPage = async (as, device) => {
    const ctx = device ? await browser.newContext({ ...device, timezoneId: 'Asia/Kolkata', locale: 'en-IN', recordVideo: { dir, size: device.viewport } }) : context;
    const page = await ctx.newPage();
    if (as) await page.route('**/auth/dev', (r) => { const b = JSON.parse(r.request().postData() ?? '{}'); return r.continue({ postData: JSON.stringify({ ...b, name: as }) }); });
    pages.push({ page, start: Date.now() }); if (t0 === null) t0 = Date.now();
    return page;
  };
  const say = (text) => { const now = (Date.now() - t0) / 1000; if (captions.length) captions.at(-1).end = now; captions.push({ start: now, end: null, text }); };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  /** A second, separate browser (another person), recorded too. */
  const otherContext = async () => browser.newContext({ ...opts, recordVideo: { dir, size: { width, height } } });

  async function finish() {
    if (captions.length) captions.at(-1).end = (Date.now() - t0) / 1000;
    const paths = [];
    for (const p of pages) { const v = p.page.video(); if (!p.page.isClosed()) await p.page.close(); if (v) paths.push(await v.path()); }
    await context.close(); await browser.close(); await stack.stop();
    // One page usually; several are fitted into the same frame (centred) and joined in the order they were opened.
    let raw = paths[0];
    if (paths.length > 1) {
      const fit = paths.map((x, i) => { const o = join(dir, `seg${i}.mp4`); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', x, '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0xe9e3da,fps=25`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', o]); return o; });
      const list = join(dir, 'list.txt'); writeFileSync(list, fit.map((x) => `file '${x}'`).join('\n'));
      raw = join(dir, 'joined.mp4'); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', raw]);
    }
    const esc = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, '\u2019').replace(/:/g, '\\:').replace(/,/g, '\\,').replace(/%/g, '\\%');
    const font = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
    // Wrapped to the picture's width (about 0.55 em a character); each caption shows from its start until the next.
    const size = width < 600 ? 17 : 22; const perLine = Math.floor((width - 24) / (size * 0.56)); const lineH = Math.round(size * 1.35);
    const wrap = (text) => text.split(' ').reduce((lines, w) => { const l = lines.at(-1); if (l && (l + ' ' + w).length <= perLine) lines[lines.length - 1] = l + ' ' + w; else lines.push(w); return lines; }, []);
    const maxLines = Math.max(1, ...captions.map((c) => wrap(c.text).length));
    const bar = Math.max(68, maxLines * lineH + 28);
    const draw = captions.flatMap((c) => { const lines = wrap(c.text); const top = height + Math.round((bar - lines.length * lineH) / 2);
      return lines.map((l, i) => `drawtext=fontfile=${font}:text='${esc(l)}':fontcolor=white:fontsize=${size}:x=(w-text_w)/2:y=${top + i * lineH}:enable='gte(t\\,${c.start.toFixed(2)})*lt(t\\,${c.end.toFixed(2)})'`); });
    const filter = [`pad=${width}:${height + bar}:0:0:color=0x1d2b2a`, ...draw].join(',');
    const out = join(OUT, `${name}.mp4`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-vf', filter, '-c:v', 'libx264', '-preset', 'medium', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out]);
    writeFileSync(join(OUT, `${name}.captions.json`), JSON.stringify(captions, null, 2));
    rmSync(dir, { recursive: true, force: true });
    console.log('wrote', out);
    return out;
  }
  return { stack, browser, context, newPage, otherContext, say, pause, finish };
}
