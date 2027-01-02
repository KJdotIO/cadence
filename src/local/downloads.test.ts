import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { createDownloads, fileName } from './downloads';
import { idOf } from './library';
import { readDetails } from './tags';

import type { Song, Store } from '@/engine/types';

let folder: string;
test.beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-downloads-'));
});
test.afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

const memory = (): Store => {
  const kept = new Map<string, string>();
  return {
    read: (key) => {
      const value = kept.get(key);
      return value ? { value: JSON.parse(value) as never, at: 0 } : null;
    },
    write: (key, value) => void kept.set(key, JSON.stringify(value)),
    clear: () => kept.clear(),
  };
};

/** A short silent M4A, made by macOS. */
const m4a = (file: string) => {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + 16_000, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(16_000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(16_000, 40);
  fs.writeFileSync(`${file}.wav`, Buffer.concat([head, Buffer.alloc(16_000)]));
  execFileSync('/usr/bin/afconvert', [
    '-f',
    'm4af',
    '-d',
    'aac',
    `${file}.wav`,
    file,
  ]);
};

const song = (id: string, title = 'Slow Tide'): Song => ({
  id,
  title,
  artists: ['Maren Vale'],
  album: 'Harbour Lights',
  duration: 1,
});

const queue = (broken: string[] = []) => {
  const out = path.join(folder, 'out');
  const failures: [string, number][] = [];
  const downloads = createDownloads({
    store: memory(),
    folder: () => out,
    temp: folder,
    fetch: async (id, into) => {
      if (broken.includes(id)) throw new Error('No.');
      const file = path.join(into, `${id}.m4a`);
      m4a(file);
      return file;
    },
    cover: async () => null,
    arrived: async () => undefined,
    wait: async () => undefined,
    changed: () => undefined,
    failed: (one, _error, rest) => void failures.push([one.id, rest]),
  });
  return { downloads, out, failures };
};

test('keeps a song as a tagged file, once', async () => {
  test.skip(process.platform !== 'darwin', 'uses a macOS tool');
  const { downloads, out } = queue();
  await downloads.add([song('aaaaaaaaaaa'), song('aaaaaaaaaaa')], 'mine');
  await downloads.add([song('aaaaaaaaaaa')], 'mine');
  // Another song of the same name does not take its place.
  await downloads.add([song('bbbbbbbbbbb')], 'mine');

  const first = path.join(out, 'Maren Vale - Slow Tide.m4a');
  expect(fs.readdirSync(out).toSorted()).toEqual([
    'Maren Vale - Slow Tide (2).m4a',
    'Maren Vale - Slow Tide.m4a',
  ]);
  expect(readDetails(first)).toMatchObject({
    title: 'Slow Tide',
    artists: ['Maren Vale'],
    album: 'Harbour Lights',
  });
  expect(downloads.view().saved.aaaaaaaaaaa).toBe(idOf(first));
  expect(downloads.view().pending).toEqual([]);

  const gone = await downloads.remove('aaaaaaaaaaa', async (file) =>
    fs.rmSync(file),
  );
  expect(gone).toBe('discarded');
  expect(downloads.view().saved.aaaaaaaaaaa).toBeUndefined();
  expect(fs.existsSync(first)).toBe(false);
});

test('gives up after three failures in a row', async () => {
  const ids = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd'];
  const { downloads, failures } = queue(ids);
  await downloads.add(
    ids.map((id) => song(id)),
    'mine',
  );
  expect(failures).toEqual([
    ['aaaaaaaaaaa', 0],
    ['bbbbbbbbbbb', 0],
    ['ccccccccccc', 1],
  ]);
  expect(downloads.view().pending).toEqual([]);
});

test('names a file so that any disk takes it', () => {
  expect(fileName(song('a', '../Up/Down: Again'))).toBe(
    'Maren Vale - ..-Up-Down- Again',
  );
  expect(fileName({ title: '...', artists: [] })).toBe('Song');
});

test('leaves alone a file that took the place of a download', async () => {
  test.skip(process.platform !== 'darwin', 'uses a macOS tool');
  const { downloads, out } = queue();
  await downloads.add([song('aaaaaaaaaaa')], 'mine');
  const file = path.join(out, 'Maren Vale - Slow Tide.m4a');
  fs.rmSync(file);
  m4a(file);
  let discarded = 0;
  expect(
    await downloads.remove('aaaaaaaaaaa', async () => {
      discarded++;
    }),
  ).toBe('kept');
  expect(discarded).toBe(0);
  expect(fs.existsSync(file)).toBe(true);
});

test('keeps what failed, and tries it again', async () => {
  const broken = ['aaaaaaaaaaa'];
  const { downloads } = queue(broken);
  await downloads.add([song('aaaaaaaaaaa')], 'mine');
  expect(downloads.view().failed).toEqual([
    { id: 'aaaaaaaaaaa', title: 'Slow Tide', reason: 'No.' },
  ]);
  broken.length = 0;
  await downloads.retry();
  expect(downloads.view().failed).toEqual([]);
  expect(downloads.list()).toMatchObject([
    { id: 'aaaaaaaaaaa', title: 'Slow Tide', key: 'aaaaaaaaaaa' },
  ]);
});

test('cancels one song and fetches the rest', async () => {
  const { downloads, failures } = queue();
  const done = downloads.add(
    [song('aaaaaaaaaaa'), song('bbbbbbbbbbb', 'Second')],
    'mine',
  );
  downloads.cancel(['aaaaaaaaaaa']);
  await done;
  expect(Object.keys(downloads.view().saved)).toEqual(['bbbbbbbbbbb']);
  expect(failures).toEqual([]);
});
