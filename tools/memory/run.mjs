// Checks that Cadence's interface stays within its memory limits. Takes half
// a minute, needs macOS, and touches neither YouTube nor your own profile.
//
//   pnpm memory
//   NO_LIMITS=1 pnpm memory   what it would be without src/shell/memory.ts
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { _electron as electron } from '@playwright/test';
import { createServer } from 'vite';

/** Mostly megabytes, with some room above what we measured on an M3 Pro. */
const LIMITS = {
  'Graphics, a list that plays': 420,
  'Graphics, at rest beside another app': 220,
  'Graphics, more after 200 pictures': 160,
  'Interface, after 24 pages': 125,
  'Elements still held after leaving their page': 250,
};

if (process.platform !== 'darwin') {
  console.log('Skipped: memory is measured with `footprint`, on macOS only.');
  process.exit(0);
}

const root = path.resolve(import.meta.dirname, '../..');
const server = await createServer({
  configFile: path.join(root, 'src/ui/vite.config.mts'),
  server: { port: 0, strictPort: false },
  logLevel: 'error',
});
await server.listen();
const { port } = server.httpServer.address();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-memory-'));
const app = await electron.launch({
  args: [
    path.join(import.meta.dirname, 'window.mjs'),
    `http://localhost:${port}/demo/`,
    profile,
  ],
});

const page = await app.firstWindow();
page.setDefaultTimeout(10_000);
const wait = (ms) => page.waitForTimeout(ms);

/** What Activity Monitor calls Memory, in megabytes. */
const footprint = async (type) => {
  const pid = await app.evaluate(
    (electronModule, wanted) =>
      electronModule.app.getAppMetrics().find((one) => one.type === wanted).pid,
    type,
  );
  const text = execFileSync('footprint', ['-p', String(pid)], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const [, amount, unit] = /Footprint:\s+([\d.]+) (\w+)/.exec(text);
  return Math.round(amount * { KB: 1 / 1024, MB: 1, GB: 1024 }[unit]);
};

const results = [];
const note = (name, value) => {
  results.push({ name, value, limit: LIMITS[name], ok: value <= LIMITS[name] });
};

try {
  await page.locator('.sidebar-list .place').nth(1).click();
  await wait(600);
  await page.locator('.row').nth(1).click();
  // A list at rest takes far less, and would hide a mistake.
  await page.locator('.bars[data-moving]').first().waitFor();
  // The covers of the page before take some seconds to go.
  await wait(10_000);
  note('Graphics, a list that plays', await footprint('GPU'));

  // Beside another app the seek bar moves every five seconds, and Chromium
  // gives its working memory back in between, at times in two steps. The
  // lowest reading of two such rounds tells whether it does.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const beside = [];
  for (let i = 0; i < 20; i++) {
    await wait(500);
    beside.push(await footprint('GPU'));
  }
  note('Graphics, at rest beside another app', Math.min(...beside));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));

  // A menu, and then from artist to album and back. Nothing may hold on to
  // the pages that were left.
  await page.keyboard.press('Meta+k');
  await page.keyboard.type('maren');
  await page.keyboard.press('Enter');
  await page.locator('.shelf .tile').first().waitFor();
  for (let i = 0; i < 12; i++) {
    await page.locator('.shelf .tile-open').first().click();
    await wait(350);
    if (i === 0) {
      await page.locator('.row').first().click({ button: 'right' });
      await page.locator('.menu').waitFor();
      await page.keyboard.press('Escape');
      await wait(300);
    }
    await page.keyboard.press('Meta+[');
    await wait(350);
  }
  note('Interface, after 24 pages', await footprint('Tab'));
  const protocol = await page.context().newCDPSession(page);
  const held = async () => {
    await protocol.send('HeapProfiler.collectGarbage');
    const { result } = await protocol.send('Runtime.evaluate', {
      expression: 'HTMLElement.prototype',
    });
    const { objects } = await protocol.send('Runtime.queryObjects', {
      prototypeObjectId: result.objectId,
    });
    const left = await protocol.send('Runtime.callFunctionOn', {
      objectId: objects.objectId,
      returnByValue: true,
      functionDeclaration: `function () {
        // Prototypes are in the list too, and refuse the question.
        const left = (one) => {
          try { return !one.isConnected } catch { return false }
        };
        return this.filter(left).length;
      }`,
    });
    await protocol.send('Runtime.releaseObject', {
      objectId: objects.objectId,
    });
    return left.result.value;
  };
  // Now and then the first count still finds the last page, which goes with
  // the next collection. What is there the second time is there to stay.
  await held();
  note('Elements still held after leaving their page', await held());

  // Ten screens of twenty covers, one after the other, as browsing does.
  await wait(1500);
  const before = await footprint('GPU');
  await page.evaluate(async () => {
    const screen = document.createElement('div');
    screen.style.cssText =
      'position:fixed;inset:0;z-index:99;display:grid;grid-template-columns:repeat(5,1fr);background:#000';
    document.body.append(screen);
    const canvas = new OffscreenCanvas(544, 544);
    const brush = canvas.getContext('2d');
    for (let turn = 0; turn < 10; turn++) {
      const pictures = [];
      for (let i = 0; i < 20; i++) {
        brush.fillStyle = `hsl(${turn * 36 + i} 60% 50%)`;
        brush.fillRect(0, 0, 544, 544);
        brush.fillStyle = '#fff';
        brush.fillRect(i * 20, turn * 40, 90, 90);
        const picture = new Image();
        picture.style.width = '100%';
        picture.src = URL.createObjectURL(await canvas.convertToBlob());
        await picture.decode();
        pictures.push(picture);
      }
      screen.replaceChildren(...pictures);
      await new Promise((done) => setTimeout(done, 250));
    }
    screen.remove();
  });
  await wait(1500);
  note(
    'Graphics, more after 200 pictures',
    Math.max(0, (await footprint('GPU')) - before),
  );
} finally {
  await app.close();
  await server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}

for (const { name, value, limit, ok } of results) {
  console.log(
    `${ok ? 'ok  ' : 'OVER'} ${name.padEnd(46)} ${String(value).padStart(4)} of ${limit}`,
  );
}
if (results.some((one) => !one.ok)) process.exitCode = 1;
