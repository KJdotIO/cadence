import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { blocked, type FetchFile, prepare, swap, tidy } from './install';

/** Real disk images and signatures, in a folder that stands in for
 *  Applications. */

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const key = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const DMG = 'https://github.com/KJdotIO/cadence/a.dmg';

let folder: string;
let apps: string;

test.beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-install-'));
  apps = path.join(folder, 'My Applications');
  fs.mkdirSync(apps);
});
test.afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

const makeApp = (into: string, version: string, id = 'test.cadence') => {
  const app = path.join(into, 'Cadence Test.app');
  fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  fs.copyFileSync('/usr/bin/true', path.join(app, 'Contents', 'MacOS', 'run'));
  fs.writeFileSync(
    path.join(app, 'Contents', 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>run</string>
<key>CFBundleIdentifier</key><string>${id}</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
</dict></plist>`,
  );
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', app], {
    stdio: 'ignore',
  });
  return app;
};

const release = (version: string, id?: string) => {
  const source = fs.mkdtempSync(path.join(folder, 'source-'));
  makeApp(source, version, id);
  const file = path.join(folder, `${path.basename(source)}.dmg`);
  execFileSync(
    '/usr/bin/hdiutil',
    ['create', '-quiet', '-srcfolder', source, '-format', 'UDZO', file],
    { stdio: 'ignore' },
  );
  const image = fs.readFileSync(file);
  return { image, signature: sign(null, image, privateKey) };
};

const serve =
  (files: { image: Buffer; signature: Buffer }): FetchFile =>
  async (url) => {
    const bytes = url === DMG ? files.image : files.signature;
    return {
      ok: true,
      headers: { get: () => String(bytes.length) },
      body: (async function* () {
        yield bytes;
      })(),
    };
  };

const update = (bundle: string, files: ReturnType<typeof release>) =>
  prepare({
    bundle,
    version: '2.0.0',
    dmg: DMG,
    sig: `${DMG}.sig`,
    publicKey: key,
    fetch: serve(files),
  });

const versionOf = (app: string) =>
  fs
    .readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8')
    .match(/ShortVersionString<\/key><string>([^<]+)/)?.[1];

test('@image a signed release is staged, swapped in and tidied away', async () => {
  const bundle = makeApp(apps, '1.0.0');
  const staged = await update(bundle, release('2.0.0'));
  expect(versionOf(bundle)).toBe('1.0.0');

  swap(bundle, staged);
  expect(versionOf(bundle)).toBe('2.0.0');
  await tidy(bundle);
  expect(fs.readdirSync(apps)).toEqual(['Cadence Test.app']);
});

test('refuses a bad signature', async () => {
  const bundle = makeApp(apps, '1.0.0');
  const forged = { image: Buffer.from('invalid'), signature: Buffer.alloc(64) };

  await expect(update(bundle, forged)).rejects.toThrow('isn’t signed');
});
test('@image refuses another app and another version', async () => {
  const bundle = makeApp(apps, '1.0.0');
  await expect(update(bundle, release('2.0.0', 'other.app'))).rejects.toThrow(
    'different app',
  );
  await expect(update(bundle, release('0.9.0'))).rejects.toThrow(
    'different version',
  );
  expect(fs.readdirSync(apps)).toEqual(['Cadence Test.app']);
});

test('a swap that fails puts the running app back', () => {
  const bundle = makeApp(apps, '1.0.0');
  const staged = makeApp(folder, '2.0.0');
  let moves = 0;

  expect(() =>
    swap(bundle, staged, (from, to) => {
      moves++;
      if (moves === 2) throw new Error('disk full');
      fs.renameSync(from, to);
    }),
  ).toThrow('disk full');
  expect(versionOf(bundle)).toBe('1.0.0');
});

test('says why some copies cannot update themselves', () => {
  expect(blocked('/Volumes/Cadence/Cadence.app')).toContain('Applications');
  expect(blocked('/private/var/AppTranslocation/x/Cadence.app')).toContain(
    'Applications',
  );
  expect(blocked('/usr/bin')).toContain('isn’t an app');
  expect(blocked('/System/Cadence.app')).toContain('can’t write');
  expect(blocked(path.join(apps, 'Cadence.app'))).toBeNull();
});

test('tidies only its own leftovers', async () => {
  const bundle = makeApp(apps, '1.0.0');
  const others = [
    '.Cadence Other.app.update-abc123',
    '.Cadence Test.app.update-notes-of-mine',
  ];
  for (const name of [...others, '.Cadence Test.app.update-abc123']) {
    fs.mkdirSync(path.join(apps, name));
  }

  await tidy(bundle);
  expect(fs.readdirSync(apps).toSorted()).toEqual(
    [...others, 'Cadence Test.app'].toSorted(),
  );
});

test('gives up a download that stops arriving', async () => {
  const bundle = makeApp(apps, '1.0.0');
  const silent: FetchFile = (_, signal) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')));
    });

  await expect(
    prepare({
      bundle,
      version: '2.0.0',
      dmg: DMG,
      sig: `${DMG}.sig`,
      publicKey: key,
      fetch: silent,
      stalled: 20,
    }),
  ).rejects.toThrow('download stopped');
});
