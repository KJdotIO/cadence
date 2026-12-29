import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  _electron as electron,
  type ElectronApplication,
  expect,
  test,
} from '@playwright/test';

import { openStore } from '@/shell/store';

/**
 * Opens the built app: `pnpm test:app` builds it first. The app gets a new
 * profile, never yours, and a pretend YouTube Music that nobody has signed in
 * to, so nothing here needs a network.
 */

const YOUTUBE = `<!doctype html>
<ytmusic-app></ytmusic-app><div id="movie_player"></div><div id="queue"></div>
<script>
  const find = (selector) => document.querySelector(selector);
  find('ytmusic-app').networkManager = {};
  find('#movie_player').loadVideoById = () => {};
  find('#queue').dispatch = () => {};
</script>`;

let profile: string;
let app: ElectronApplication;
test.beforeEach(() => {
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-test-'));
});
test.afterEach(async () => {
  await app.close();
  fs.rmSync(profile, { recursive: true, force: true });
});

const launch = async () => {
  app = await electron.launch({
    args: [
      '-r',
      path.join(import.meta.dirname, 'quiet.cjs'),
      path.resolve(import.meta.dirname, '..'),
      `--user-data-dir=${profile}`,
      '--rehearse',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  });
  await app.evaluate(({ session }, page) => {
    session
      .fromPartition('persist:youtube')
      .protocol.handle(
        'https',
        () => new Response(page, { headers: { 'content-type': 'text/html' } }),
      );
  }, YOUTUBE);
};

/** The window that people see. YouTube's hidden page is a window too. */
const shown = () =>
  app.windows().find((page) => page.url().includes('view=main'));
const opened = async () => {
  await expect.poll(shown).toBeDefined();
  return shown()!;
};
const close = async () => {
  await shown()!.close();
  await expect.poll(shown).toBeUndefined();
};
const choose = (label: string) =>
  app.evaluate(({ Menu }, wanted) => {
    const items = Menu.getApplicationMenu()!.items.flatMap((item) => [
      ...(item.submenu?.items ?? []),
    ]);
    const click = items.find((item) => item.label === wanted)!.click;
    (click as () => void)();
  }, label);

const savePlaying = () => {
  const store = openStore(path.join(profile, 'cadence.db'));
  const song = { id: 'a', title: 'Slow Tide', artists: ['Oda Finch'] };
  store.write('playing', {
    position: 63,
    queue: {
      entries: [{ uid: 1, song: { ...song, duration: 200 } }],
      index: 0,
      unshuffled: null,
      repeat: 'off',
      source: null,
      nextUid: 2,
    },
  });
  store.write('lyrics3:a', {
    songId: 'a',
    status: 'plain',
    lines: [{ time: 0, text: 'The harbour sleeps' }],
  });
  store.close();
};

test('a first launch asks you to sign in', async () => {
  await launch();
  const window = await opened();
  await expect(
    window.getByRole('button', { name: 'Sign in to YouTube Music' }),
  ).toBeVisible({ timeout: 20_000 });
  // The app's own page has a stricter policy for images than the demo.
  await expect
    .poll(
      () =>
        window
          .locator('.welcome-sleeve img')
          .evaluateAll(
            (all) =>
              all.length > 0 &&
              all.every(
                (image) =>
                  image instanceof HTMLImageElement &&
                  image.src.startsWith('blob:') &&
                  image.naturalWidth > 0,
              ),
          ),
      // A busy machine draws all the sleeves slowly.
      { timeout: 20_000 },
    )
    .toBe(true);
});

test('signing in leaves the welcome screen while YouTube reloads', async () => {
  await launch();
  const window = await opened();
  const signIn = window.getByRole('button', {
    name: 'Sign in to YouTube Music',
  });
  await expect(signIn).toBeVisible({ timeout: 20_000 });

  // Pretend Google finishes and sends the sign-in window back to YouTube Music,
  // while the hidden YouTube page is still loading.
  await app.evaluate(({ session }) => {
    const part = session.fromPartition('persist:youtube');
    part.protocol.unhandle('https');
    part.protocol.handle('https', (request) => {
      if (new URL(request.url).hostname === 'accounts.google.com') {
        return Response.redirect('https://music.youtube.com/', 302);
      }
      return new Response('<!doctype html><ytmusic-app></ytmusic-app>', {
        headers: { 'content-type': 'text/html' },
      });
    });
  });

  await signIn.click();
  await expect(signIn).toHaveCount(0, { timeout: 5_000 });
  await expect(window.locator('.sidebar')).toBeVisible();
});

test('Google is told that the sign-in window has no passkeys', async () => {
  await launch();
  const signIn = (await opened()).getByRole('button', {
    name: 'Sign in to YouTube Music',
  });
  await expect(signIn).toBeVisible({ timeout: 20_000 });
  await app.evaluate(({ session }) => {
    const part = session.fromPartition('persist:youtube');
    part.protocol.unhandle('https');
    part.protocol.handle(
      'https',
      () =>
        new Response(
          '<script>document.title = typeof PublicKeyCredential</script>',
          {
            headers: { 'content-type': 'text/html' },
          },
        ),
    );
  });
  await signIn.click();
  await expect
    .poll(() =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((window) =>
            window.webContents
              .getURL()
              .startsWith('https://accounts.google.com'),
          )
          ?.webContents.getTitle(),
      ),
    )
    .toBe('undefined');
});

test('the song and its place are there after the window was closed', async () => {
  savePlaying();
  await launch();
  const window = await opened();
  await expect(window.locator('.bar')).toContainText('Slow Tide');
  await expect(window.locator('.bar')).toContainText('1:03');
  await close();

  // From the menu, while there is no window.
  await choose('Lyrics');
  await expect((await opened()).getByText('The harbour sleeps')).toBeVisible();
  await close();
  await choose('Settings…');
  await expect(
    (await opened()).getByRole('heading', { name: 'Settings' }),
  ).toBeVisible();
});

test('the window comes back after it crashed', async () => {
  savePlaying();
  await launch();
  await expect((await opened()).locator('.bar')).toContainText('Slow Tide');
  const bar = () =>
    app.evaluate(({ BrowserWindow }): Promise<string> | string => {
      const { webContents } = BrowserWindow.getAllWindows().find((window) =>
        window.webContents.getURL().includes('view=main'),
      )!;
      if (webContents.isCrashed()) return 'crashed';
      return webContents.executeJavaScript(
        `document.querySelector('.bar')?.textContent ?? ''`,
      ) as Promise<string>;
    });
  await app.evaluate(async ({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows().find((window) =>
      window.webContents.getURL().includes('view=main'),
    )!;
    const crashed = new Promise<void>((done) =>
      webContents.once('render-process-gone', () => done()),
    );
    webContents.forcefullyCrashRenderer();
    await crashed;
  });
  await expect.poll(bar, { timeout: 10_000 }).toContain('Slow Tide');
});

test('the zoom is still there in the next window', async () => {
  await launch();
  const ratio = async () =>
    (await opened()).evaluate(() => window.devicePixelRatio);
  const before = await ratio();
  await choose('Zoom In');
  await choose('Zoom In');
  await expect.poll(ratio).toBeCloseTo(before * 1.25);
  await close();
  await choose('Settings…');
  await expect.poll(ratio).toBeCloseTo(before * 1.25);
  await choose('Actual Size');
  await expect.poll(ratio).toBeCloseTo(before);
});
