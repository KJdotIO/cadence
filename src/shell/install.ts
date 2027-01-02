/**
 * Puts a newer Cadence in place of the running one. The app has no Apple
 * certificate, so Electron's own updater can't be used. A release is trusted
 * only if its disk image is signed with the project's key.
 */
import { execFile } from 'node:child_process';
import { createPublicKey, verify } from 'node:crypto';
import {
  accessSync,
  constants,
  mkdtempSync,
  readdirSync,
  renameSync,
} from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
/** A download that sends nothing for this long is given up. */
const STALLED = 60_000;

/** Staging folders are beside the app, so that a rename works, and carry its
 *  name, so that Cadence and Cadence Beta leave each other's alone. */
const prefix = (bundle: string) => `.${basename(bundle)}.update-`;

export type FetchFile = (
  url: string,
  signal: AbortSignal,
) => Promise<{
  ok: boolean;
  headers: { get: (name: string) => string | null };
  body: AsyncIterable<Uint8Array> | null;
}>;

/** Why the app at `bundle` can't replace itself, or `null` if it can. */
export const blocked = (bundle: string): string | null => {
  if (!bundle.endsWith('.app')) return 'This copy of Cadence isn’t an app.';
  if (bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/')) {
    return 'Move Cadence to your Applications folder to update it here.';
  }
  try {
    accessSync(dirname(bundle), constants.W_OK);
  } catch {
    return 'Cadence can’t write to the folder it is in.';
  }
  return null;
};

const plist = async (bundle: string, key: string): Promise<string> => {
  const file = join(bundle, 'Contents', 'Info.plist');
  const { stdout } = await run('/usr/bin/plutil', [
    '-extract',
    key,
    'raw',
    '-o',
    '-',
    file,
  ]);
  return stdout.trim();
};

/** Deletes with `rm`, because Electron's `fs` treats `app.asar` as a folder. */
const remove = (path: string) => run('/bin/rm', ['-rf', path]);

const download = async (
  url: string,
  fetch: FetchFile,
  stalled: number,
  onProgress?: (percent: number) => void,
): Promise<Buffer> => {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(), stalled);
  };
  try {
    wait();
    const reply = await fetch(url, stop.signal);
    if (!reply.ok || !reply.body) throw new Error('The download failed.');
    const size = Number(reply.headers.get('content-length')) || 0;
    const parts: Uint8Array[] = [];
    let got = 0;
    let shown = 0;
    for await (const part of reply.body) {
      wait();
      parts.push(part);
      got += part.length;
      const percent = size ? Math.min(100, Math.floor((got / size) * 100)) : 0;
      if (percent > shown) {
        shown = percent;
        onProgress?.(percent);
      }
    }
    return Buffer.concat(parts);
  } catch (error) {
    throw stop.signal.aborted ? new Error('The download stopped.') : error;
  } finally {
    clearTimeout(timer);
  }
};

type Prepare = {
  /** The running app. */
  bundle: string;
  version: string;
  dmg: string;
  sig: string;
  publicKey: string;
  fetch: FetchFile;
  onProgress?: (percent: number) => void;
  onVerify?: () => void;
  stalled?: number;
};

/**
 * Downloads and checks a release, and leaves its app in a folder beside the
 * running one. Nothing that is in use changes. Returns the new app's path.
 */
export const prepare = async ({
  bundle,
  version,
  dmg,
  sig,
  publicKey,
  fetch,
  onProgress,
  onVerify,
  stalled = STALLED,
}: Prepare): Promise<string> => {
  const signature = await download(sig, fetch, stalled);
  const image = await download(dmg, fetch, stalled, onProgress);
  onVerify?.();
  if (!verify(null, image, createPublicKey(publicKey), signature)) {
    throw new Error('The download isn’t signed by Cadence.');
  }

  const temporary = await mkdtemp(join(tmpdir(), 'cadence-download-'));
  const file = join(temporary, 'update.dmg');
  const mount = join(temporary, 'mount');
  let staging: string | null = null;
  try {
    await writeFile(file, image);
    await run('/usr/bin/hdiutil', [
      'attach',
      file,
      '-nobrowse',
      '-readonly',
      '-noautoopen',
      '-mountpoint',
      mount,
    ]);
    try {
      const name = readdirSync(mount).find((one) => one.endsWith('.app'));
      if (!name) throw new Error('The download holds no app.');
      const found = join(mount, name);
      const id = 'CFBundleIdentifier';
      if ((await plist(found, id)) !== (await plist(bundle, id))) {
        throw new Error('The download is a different app.');
      }
      // A signed but older release must not pass for this one.
      const inside = await plist(found, 'CFBundleShortVersionString');
      if (inside !== version) {
        throw new Error('The download is a different version.');
      }
      await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', found]);
      staging = mkdtempSync(join(dirname(bundle), prefix(bundle)));
      const staged = join(staging, basename(bundle));
      await run('/usr/bin/ditto', [found, staged]);
      return staged;
    } finally {
      await run('/usr/bin/hdiutil', ['detach', mount, '-force']);
    }
  } catch (error) {
    if (staging) await remove(staging);
    throw error;
  } finally {
    await remove(temporary);
  }
};

/** Puts the staged app where the running one is. If that fails, the running
 *  one goes back. */
export const swap = (
  bundle: string,
  staged: string,
  rename: typeof renameSync = renameSync,
): void => {
  const old = join(dirname(staged), 'old.app');
  rename(bundle, old);
  try {
    rename(staged, bundle);
  } catch (error) {
    rename(old, bundle);
    throw error;
  }
};

/** Removes what an earlier update of this app left beside it. */
export const tidy = async (bundle: string): Promise<void> => {
  if (blocked(bundle)) return;
  const folder = dirname(bundle);
  const mine = prefix(bundle);
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    // Six characters are what `mkdtemp` adds.
    if (
      entry.isDirectory() &&
      entry.name.startsWith(mine) &&
      entry.name.length === mine.length + 6
    ) {
      await remove(join(folder, entry.name));
    }
  }
};
