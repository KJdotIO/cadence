import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  _electron as electron,
  type ElectronApplication,
  expect,
  test,
} from '@playwright/test';

import { accountPrefix, DEFAULT_ACCOUNT, partitionFor } from '@/shell/accounts';
import { openStore } from '@/shell/store';

/**
 * Opens the built app: `pnpm test:app` builds it first. The app gets a new
 * profile, never yours, and a pretend YouTube Music that nobody has signed in
 * to, so nothing here needs a network.
 */

const settings = (more: object) =>
  `<script>ytcfg.set(${JSON.stringify({ INNERTUBE_CONTEXT: { client: {} }, ...more })});</script>`;

const YOUTUBE = `<!doctype html>${settings({ LOGGED_IN: false })}`;

let profile: string;
let app: ElectronApplication;
test.beforeEach(() => {
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-test-'));
});
test.afterEach(async () => {
  await app.close();
  fs.rmSync(profile, { recursive: true, force: true });
});

const launch = async (page = YOUTUBE) => {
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
      .protocol.handle('https', (request) => {
        if (!request.url.includes('/youtubei/')) {
          return new Response(page, {
            headers: { 'content-type': 'text/html' },
          });
        }
        const menu = /<!--menu:(.*?)-->/.exec(page)?.[1];
        const asked = request.url.includes('account_menu');
        return new Response((asked && menu) || '{}');
      });
  }, page);
};

/** The window that people see. A player is a window too. */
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
  store.write('lyrics4:a', {
    songId: 'a',
    status: 'plain',
    lines: [{ time: 0, text: 'The harbour sleeps' }],
  });
  store.close();
};

// Each has its own profile, so they can run beside each other.
test.describe.configure({ mode: 'parallel' });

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
      return new Response(
        '<script>ytcfg.set({"INNERTUBE_CONTEXT":{"client":{}},"LOGGED_IN":true});</script>',
        { headers: { 'content-type': 'text/html' } },
      );
    });
  });

  await signIn.click();
  await expect(signIn).toHaveCount(0, { timeout: 5_000 });
  await expect(window.locator('.sidebar')).toBeVisible();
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

const signedInPage = (datasyncId: string, name: string) => {
  const menu = {
    actions: [
      {
        openPopupAction: {
          popup: {
            multiPageMenuRenderer: {
              header: {
                activeAccountHeaderRenderer: {
                  accountName: { runs: [{ text: name }] },
                },
              },
            },
          },
        },
      },
    ],
  };
  return `<!doctype html><!--menu:${JSON.stringify(menu)}-->${settings({ LOGGED_IN: true, DATASYNC_ID: datasyncId })}`;
};

test('existing single-account data stays signed in with queue and history intact after upgrade', async () => {
  const datasyncId = 'user-one-datasync';
  const hash = createHash('sha256').update(datasyncId).digest('hex');
  const store = openStore(path.join(profile, 'cadence.db'));
  store.write('account', hash);
  store.write('settings', { look: 'dark', freshShuffle: false });
  store.write('playing', {
    position: 45,
    queue: {
      entries: [
        {
          uid: 1,
          song: {
            id: 's1',
            title: 'Paper Lanterns',
            artists: ['Oda Finch'],
            duration: 187,
          },
        },
      ],
      index: 0,
      unshuffled: null,
      repeat: 'off',
      source: null,
      nextUid: 2,
    },
  });
  store.write('place-in-song', { uid: 1, position: 74 });
  store.write('heard', ['s1']);
  store.write('library:playlists', [
    { kind: 'playlist', id: 'p1', title: 'Evening, windows open', own: true },
  ]);
  store.close();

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
  await app.evaluate(
    ({ session }, page) => {
      session
        .fromPartition('persist:youtube')
        .protocol.handle('https', (request) => {
          if (!request.url.includes('/youtubei/')) {
            return new Response(page, {
              headers: { 'content-type': 'text/html' },
            });
          }
          const menu = /<!--menu:(.*?)-->/.exec(page)?.[1];
          const asked = request.url.includes('account_menu');
          return new Response((asked && menu) || '{}');
        });
    },
    signedInPage(datasyncId, 'Maren Vale'),
  );

  const window = await opened();
  await expect(window.locator('.bar')).toContainText('Paper Lanterns', {
    timeout: 15_000,
  });
  await expect(window.locator('.bar')).toContainText('1:14');
  await expect(
    window.locator('.sidebar .place', { hasText: 'Evening, windows open' }),
  ).toBeVisible();
  await expect(
    window.getByRole('button', { name: 'Account: Maren Vale' }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    window.getByRole('button', { name: 'Sign in again' }),
  ).toHaveCount(0);
});

test('switches between two accounts with no hidden page', async () => {
  const hash1 = createHash('sha256').update('acct-1').digest('hex');
  const hash2 = createHash('sha256').update('acct-2').digest('hex');
  const store = openStore(path.join(profile, 'cadence.db'));
  store.writeAccount('accounts', {
    active: DEFAULT_ACCOUNT,
    list: [
      { id: DEFAULT_ACCOUNT, name: 'Maren Vale', hash: hash1 },
      { id: 'second', name: 'Oda Finch', hash: hash2 },
    ],
  });
  store.writeAccount(`${accountPrefix(DEFAULT_ACCOUNT)}account`, hash1);
  store.writeAccount(`${accountPrefix(DEFAULT_ACCOUNT)}playing`, {
    position: 30,
    queue: {
      entries: [
        {
          uid: 1,
          song: {
            id: 'a1',
            title: 'Slow Tide',
            artists: ['Maren'],
            duration: 200,
          },
        },
      ],
      index: 0,
      unshuffled: null,
      repeat: 'off',
      source: null,
      nextUid: 2,
    },
  });
  store.writeAccount(`${accountPrefix('second')}account`, hash2);
  store.writeAccount(`${accountPrefix('second')}playing`, {
    position: 95,
    queue: {
      entries: [
        {
          uid: 1,
          song: {
            id: 'b1',
            title: 'Glasshouse',
            artists: ['Oda'],
            duration: 240,
          },
        },
      ],
      index: 0,
      unshuffled: null,
      repeat: 'off',
      source: null,
      nextUid: 2,
    },
  });
  store.close();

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
  await app.evaluate(
    ({ session }, pages) => {
      for (const [part, html] of pages) {
        session.fromPartition(part).protocol.handle('https', (request) => {
          if (!request.url.includes('/youtubei/')) {
            return new Response(html, {
              headers: { 'content-type': 'text/html' },
            });
          }
          const menu = /<!--menu:(.*?)-->/.exec(html)?.[1];
          const asked = request.url.includes('account_menu');
          return new Response((asked && menu) || '{}');
        });
      }
    },
    [
      [partitionFor(DEFAULT_ACCOUNT), signedInPage('acct-1', 'Maren Vale')],
      [partitionFor('second'), signedInPage('acct-2', 'Oda Finch')],
    ] as const,
  );

  const window = await opened();
  await expect(window.locator('.bar')).toContainText('Slow Tide', {
    timeout: 15_000,
  });

  const hiddenCount = () =>
    app.evaluate(
      ({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().filter(
          (w) => !w.webContents.getURL().includes('view=main'),
        ).length,
    );
  expect(await hiddenCount()).toBe(0);

  // Switch to Oda Finch from the sidebar.
  await window.getByRole('button', { name: 'Account: Maren Vale' }).click();
  await window
    .getByRole('menu')
    .getByRole('menuitemradio', { name: /Oda Finch/ })
    .click();

  await expect(window.locator('.bar')).toContainText('Glasshouse', {
    timeout: 15_000,
  });
  await expect(window.locator('.bar')).toContainText('1:35');
  expect(await hiddenCount()).toBe(0);

  // Remove Oda Finch in Settings and verify it deletes her data and switches back.
  await window.getByRole('button', { name: 'Settings' }).click();
  await window.getByRole('button', { name: 'Remove Oda Finch' }).click();
  await window
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Remove' })
    .click();

  await expect(window.locator('.bar')).toContainText('Slow Tide', {
    timeout: 15_000,
  });
  await expect.poll(hiddenCount).toBe(0);

  // Finding 11: app menu "Remove Account…" opens confirmation instead of deleting at once.
  await choose('Remove Account…');
  const confirm = window.getByRole('alertdialog');
  await expect(confirm).toContainText('Remove “Maren Vale”?');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(window.locator('.bar')).toContainText('Slow Tide');
});

const silentFile = () => {
  // Ten seconds of silence.
  const data = Buffer.alloc(160_000);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(16_000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
};

test('plays a file from a folder, edits it and keeps a Mac playlist', async () => {
  const music = path.join(profile, 'music');
  fs.mkdirSync(music);
  fs.writeFileSync(
    path.join(music, 'Maren Vale - Slow Tide.wav'),
    silentFile(),
  );
  const store = openStore(path.join(profile, 'cadence.db'));
  store.write('account', createHash('sha256').update('files').digest('hex'));
  store.write('local-folders', [music]);
  store.close();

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
  await app.evaluate(
    ({ session }, page) => {
      session
        .fromPartition('persist:youtube')
        .protocol.handle('https', (request) => {
          if (!request.url.includes('/youtubei/')) {
            return new Response(page, {
              headers: { 'content-type': 'text/html' },
            });
          }
          const menu = /<!--menu:(.*?)-->/.exec(page)?.[1];
          const asked = request.url.includes('account_menu');
          return new Response((asked && menu) || '{}');
        });
    },
    signedInPage('files', 'Maren Vale'),
  );
  const window = await opened();
  await window
    .locator('.sidebar .place', { hasText: 'On this Mac' })
    .click({ timeout: 15_000 });
  const row = (title: string) => window.locator('.row', { hasText: title });
  await row('Slow Tide').click();
  const bar = window.locator('.bar');
  await expect(bar).toContainText('Slow Tide');
  // The time only moves when the sound does.
  await expect(bar).toContainText('0:02', { timeout: 10_000 });
  await expect(bar.getByRole('button', { name: 'Like' })).toHaveCount(0);

  await row('Slow Tide').click({ button: 'right' });
  await window.getByRole('menuitem', { name: 'Edit details' }).click();
  const editor = window.getByRole('dialog', { name: 'Edit details' });
  await expect(editor.getByLabel('Title')).toBeEnabled();
  await editor.getByLabel('Title').fill('Low Water');
  await editor.getByLabel('Year').fill('2024');
  const picture = await window.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 300;
    const on = canvas.getContext('2d')!;
    on.fillStyle = '#2f6f73';
    on.fillRect(0, 0, 300, 300);
    on.fillStyle = '#e8c07d';
    on.arc(150, 150, 70, 0, 7);
    on.fill();
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await editor.getByLabel('Cover').setInputFiles({
    name: 'cover.png',
    mimeType: 'image/png',
    buffer: Buffer.from(picture, 'base64'),
  });
  await expect(
    editor.getByRole('button', { name: 'Remove cover' }),
  ).toBeVisible();
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
  await expect(row('Low Water')).toBeVisible();
  await expect(bar).toContainText('Low Water');
  // The cover in the file reaches the screen.
  await expect
    .poll(() =>
      bar
        .locator('img')
        .first()
        .evaluate((image) =>
          image instanceof HTMLImageElement ? image.naturalWidth : 0,
        ),
    )
    .toBe(300);

  await row('Low Water').click({ button: 'right' });
  await window.getByRole('menuitem', { name: 'Add to Mac playlist' }).click();
  await window.getByRole('menuitem', { name: 'New playlist' }).click();
  const naming = window.getByRole('dialog', { name: 'New Mac playlist' });
  await naming.getByLabel('Name').fill('Evening');
  await naming.getByRole('button', { name: 'Create' }).click();
  await window.locator('.sidebar .place', { hasText: 'Evening' }).click();
  await expect(window.getByRole('heading', { name: 'Evening' })).toBeVisible();
  await expect(row('Low Water')).toBeVisible();
});

test('downloads a song, and asks every time before the account is used', async () => {
  const downloads = path.join(profile, 'downloads');
  // A stand-in for yt-dlp that hands over a second of sound.
  const program = path.join(profile, 'yt-dlp', 'test');
  fs.mkdirSync(program, { recursive: true });
  const sound = path.join(profile, 'sound.m4a');
  execFileSync('/usr/bin/afconvert', [
    '-f',
    'm4af',
    '-d',
    'aac',
    '/System/Library/Sounds/Ping.aiff',
    sound,
  ]);
  fs.writeFileSync(
    path.join(program, 'yt-dlp_macos'),
    `#!/bin/sh
out=
while [ $# -gt 1 ]; do [ "$1" = -o ] && out="$2"; shift; done
cp "${sound}" "\${out%/*}/\${1##*v=}.source.m4a"
`,
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(profile, 'yt-dlp', 'current.json'),
    JSON.stringify({ version: 'test', checked: Date.now() }),
  );
  const store = openStore(path.join(profile, 'cadence.db'));
  store.write('account', createHash('sha256').update('files').digest('hex'));
  store.write('download-folder', downloads);
  store.close();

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
  await app.evaluate(
    ({ session }, page) => {
      session
        .fromPartition('persist:youtube')
        .protocol.handle('https', (request) => {
          if (!request.url.includes('/youtubei/')) {
            return new Response(page, {
              headers: { 'content-type': 'text/html' },
            });
          }
          const menu = /<!--menu:(.*?)-->/.exec(page)?.[1];
          const asked = request.url.includes('account_menu');
          return new Response((asked && menu) || '{}');
        });
    },
    signedInPage('files', 'Maren Vale'),
  );
  const window = await opened();
  await window.locator('.sidebar').waitFor({ timeout: 15_000 });
  await window.evaluate(() =>
    (
      globalThis as unknown as {
        cadence: { send: (name: string, args: unknown[]) => Promise<unknown> };
      }
    ).cadence.send('download', [
      [
        {
          id: 'aaaaaaaaaaa',
          title: 'Slow Tide',
          artists: ['Maren Vale'],
          duration: 1,
        },
      ],
    ]),
  );
  await window.locator('.sidebar .place', { hasText: 'On this Mac' }).click();
  await expect(window.locator('.row', { hasText: 'Slow Tide' })).toBeVisible();
  expect(fs.readdirSync(downloads)).toEqual(['Maren Vale - Slow Tide.m4a']);

  await window.locator('.sidebar .place', { hasText: 'Settings' }).click();
  await expect(window.getByText('1 song, 0 MB')).toBeVisible();
  const use = window.getByRole('switch', {
    name: 'Use my account for downloads',
  });
  const warning = window.getByRole('alertdialog');
  await expect(use).not.toBeChecked();
  for (const answer of ['Cancel', 'Use my account']) {
    await use.click();
    await expect(warning).toBeVisible();
    // The warning hides the page from a screen reader, so ask for it anyway.
    await expect(
      window.getByRole('switch', {
        name: 'Use my account for downloads',
        includeHidden: true,
      }),
    ).not.toBeChecked();
    await warning.getByRole('button', { name: answer }).click();
  }
  await expect(use).toBeChecked();
  // Off needs no question, and on asks again.
  await use.click();
  await expect(use).not.toBeChecked();
  await use.click();
  await expect(warning).toBeVisible();
});

test('the local player changes speed for a downloaded episode and resets it for music', async () => {
  const folder = path.join(profile, 'recordings');
  fs.mkdirSync(folder);
  const file = path.join(folder, 'Maren Vale - Talking.wav');
  fs.writeFileSync(file, silentFile());
  fs.writeFileSync(path.join(folder, 'Maren Vale - Music.wav'), silentFile());
  const store = openStore(path.join(profile, 'cadence.db'));
  store.write('account', createHash('sha256').update('files').digest('hex'));
  store.write('local-folders', [folder]);
  store.write('downloads', { aaaaaaaaaaa: file });
  store.write('download-songs', {
    aaaaaaaaaaa: {
      id: 'aaaaaaaaaaa',
      kind: 'episode',
      title: 'Talking',
      artists: ['Maren Vale'],
      duration: 10,
    },
  });
  store.close();
  await launch(signedInPage('files', 'Maren Vale'));
  const window = await opened();
  await window
    .locator('.sidebar .place', { hasText: 'On this Mac' })
    .click({ timeout: 15000 });
  await window.locator('.row', { hasText: 'Talking' }).click();
  const bar = window.locator('.bar');
  await bar.getByRole('button', { name: 'Playback speed' }).click();
  const rate = () =>
    app.evaluate(({ BrowserWindow }) => {
      const local = BrowserWindow.getAllWindows().find((one) =>
        one.webContents.getURL().startsWith('cadence-media:'),
      );
      return local?.webContents.executeJavaScript(
        'document.querySelector("audio").playbackRate',
      ) as Promise<number>;
    });
  await expect.poll(rate).toBe(1.25);
  await window.locator('.row', { hasText: 'Music' }).click();
  await expect.poll(rate).toBe(1);
  await bar.getByLabel('Pause').click();
  await expect(bar.getByRole('button', { name: 'Playback speed' })).toHaveCount(
    0,
  );
});

test('goes on playing when the page that makes the sound crashes', async () => {
  const folder = path.join(profile, 'recordings');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'Maren Vale - Music.wav'), silentFile());
  const store = openStore(path.join(profile, 'cadence.db'));
  store.write('account', createHash('sha256').update('files').digest('hex'));
  store.write('local-folders', [folder]);
  store.close();
  await launch(signedInPage('files', 'Maren Vale'));
  const window = await opened();
  await window
    .locator('.sidebar .place', { hasText: 'On this Mac' })
    .click({ timeout: 15000 });
  await window.locator('.row', { hasText: 'Music' }).click();
  /** The page that holds the audio element, and whether it plays. */
  const audio = () =>
    app.evaluate(async ({ BrowserWindow }) => {
      const page = BrowserWindow.getAllWindows().find((one) =>
        one.webContents.getURL().startsWith('cadence-media:'),
      );
      if (!page || page.webContents.isCrashed()) return null;
      const playing = (await page.webContents.executeJavaScript(
        '[...document.querySelectorAll("audio")].some((one) => !one.paused)',
      )) as boolean;
      return { id: page.id, playing };
    });
  await expect.poll(async () => (await audio())?.playing).toBe(true);
  const before = (await audio())!.id;
  await app.evaluate(({ BrowserWindow }, id) => {
    BrowserWindow.fromId(id)!.webContents.forcefullyCrashRenderer();
  }, before);
  await expect
    .poll(async () => {
      const now = await audio();
      return now !== null && now.id !== before && now.playing;
    })
    .toBe(true);
});

// A minifier once folded the timeline into the shorthand, which Chromium
// throws away, so nothing moved with scrolling any more.
test('keeps what moves with scrolling in the built app', async () => {
  await launch(signedInPage('files', 'Maren Vale'));
  const window = await opened();
  await window.locator('.toolbar').first().waitFor();
  const name = () =>
    window.evaluate(
      () =>
        getComputedStyle(document.querySelector('.toolbar')!, '::before')
          .animationName,
    );
  await expect.poll(name).toBe('toolbar-frost');
});

test('keeps each line of the settings icon level with a knob on hover', async () => {
  await launch(signedInPage('files', 'Maren Vale'));
  const window = await opened();
  await window.emulateMedia({ reducedMotion: 'no-preference' });
  const settings = window.locator('.sidebar [aria-label="Settings"]').last();
  await settings.hover();
  /** How far each line is from the row of its own knob. */
  const astray = () =>
    settings.evaluate((button) => {
      const rows = (parts: string) =>
        [...button.querySelectorAll(parts)]
          .map((one) => {
            const box = one.getBoundingClientRect();
            return box.y + box.height / 2;
          })
          .toSorted((x, y) => x - y);
      const knobs = rows('circle');
      return Math.max(
        ...rows('path').map((line, i) => Math.abs(knobs[i]! - line)),
      );
    });
  // The parts take a moment to get there.
  await window.waitForTimeout(600);
  expect(await astray()).toBeLessThan(1);
});
