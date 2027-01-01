import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';
import {
  ByteVector,
  File as TagFile,
  Picture,
  PictureType,
} from 'node-taglib-sharp';

import { createLibrary, idOf } from './library';
import { combine } from './router';
import { readDetails, readFacts, writeDetails } from './tags';

import type { Player, Store } from '@/engine/types';

let folder: string;
test.beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-music-'));
});
test.afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

/** One second of silence, as a WAV file. */
const wav = () => {
  const data = Buffer.alloc(16_000);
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

/** macOS makes a real m4a from it, as downloads are. */
const m4a = (file: string) => {
  const source = `${file}.wav`;
  fs.writeFileSync(source, wav());
  execFileSync('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac', source, file]);
  fs.rmSync(source);
};

const memory = (): Store => {
  const kept = new Map<string, unknown>();
  return {
    read: <T>(key: string) =>
      kept.has(key) ? { value: kept.get(key) as T, at: 0 } : null,
    write: (key, value) => void kept.set(key, structuredClone(value)),
    clear: () => kept.clear(),
  };
};

test('finds songs, names them from the file and forgets what is gone', async () => {
  fs.mkdirSync(path.join(folder, 'album'));
  const one = path.join(folder, 'album', 'Maren Vale - Slow Tide.wav');
  fs.writeFileSync(one, wav());
  fs.writeFileSync(path.join(folder, 'notes.txt'), 'not music');

  const store = memory();
  const library = createLibrary(store, () => undefined);
  await library.addFolder(folder);
  expect(library.view().songs).toMatchObject([
    { id: idOf(one), title: 'Slow Tide', artists: ['Maren Vale'], duration: 1 },
  ]);
  expect(library.path(idOf(one))).toBe(one);
  expect(library.path('local:../../etc/passwd')).toBeNull();

  // The list is there at the next start, without reading the files again.
  expect(createLibrary(store, () => undefined).view().songs).toHaveLength(1);

  fs.rmSync(one);
  await library.scan();
  expect(library.view().songs).toEqual([]);
});

test('keeps the songs of a folder that is away', async () => {
  const music = path.join(folder, 'disk');
  fs.mkdirSync(music);
  fs.writeFileSync(path.join(music, 'a.wav'), wav());
  const library = createLibrary(memory(), () => undefined);
  await library.addFolder(music);

  fs.renameSync(music, `${music}-away`);
  await library.scan();
  expect(library.view().songs).toHaveLength(1);

  await library.removeFolder(music);
  expect(library.view().songs).toEqual([]);
});

for (const kind of ['wav', 'm4a'] as const) {
  test(`saves new details in a ${kind} file and in its playlists`, async () => {
    const file = path.join(folder, `song.${kind}`);
    if (kind === 'm4a') m4a(file);
    else fs.writeFileSync(file, wav());
    const library = createLibrary(memory(), () => undefined);
    await library.addFolder(folder);
    const [song] = library.view().songs;
    library.createPlaylist('Mine', [song]);

    const details = {
      title: 'New name',
      artists: ['One', 'Two'],
      album: 'Record',
      albumArtist: 'One',
      genre: 'Folk; Ambient',
      year: 2024,
      track: 3,
    };
    // A one pixel picture, as the editor sends it.
    const cover =
      '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=';
    await library.edit(song.id, details, cover);

    expect(library.details(song.id)).toEqual(details);
    expect(library.view().songs[0]?.art).toMatch(/^cadence-media:/);
    await library.edit(song.id, details, null);
    expect(library.view().songs[0]?.art).toBeDefined();
    await library.edit(song.id, details, '');
    expect(library.view().songs[0]?.art).toBeUndefined();
    // Words that a file already has stay through every change.
    const tagged = TagFile.createFromPath(file);
    tagged.tag.lyrics = 'The harbour sleeps';
    tagged.save();
    tagged.dispose();
    await library.edit(song.id, details, null);
    expect(library.lyrics(song.id)).toBe('The harbour sleeps');

    expect(readFacts(file)).toMatchObject({
      title: 'New name',
      artists: ['One', 'Two'],
      album: 'Record',
      duration: 1,
    });
    expect(library.view().playlists[0]?.songs[0]?.title).toBe('New name');
  });
}

test('only one of the two players is ever heard', async () => {
  const log: string[] = [];
  const fake = (name: string): Player => ({
    play: async (id) => void log.push(`${name} play ${id}`),
    skip: async (id) => void log.push(`${name} skip ${id}`),
    prepare: async (id) => void log.push(`${name} prepare ${id}`),
    resume: () => void log.push(`${name} resume`),
    pause: () => void log.push(`${name} pause`),
    seek: () => undefined,
    volume: () => undefined,
    loop: () => undefined,
    speed: () => undefined,
  });
  const { player, active } = combine(fake('youtube'), fake('local'));

  await player.play('abc');
  await player.prepare('local:1');
  await player.skip('local:1');
  player.resume();
  expect(active()).toBe('local');
  expect(log).toEqual([
    'youtube play abc',
    'youtube prepare null',
    'youtube pause',
    'youtube prepare null',
    'local play local:1',
    'local resume',
  ]);
});

test('reads a track number and folders when a file says nothing', () => {
  const album = path.join(folder, 'Maren Vale', 'Harbour Lights');
  fs.mkdirSync(album, { recursive: true });
  const read = (name: string) => {
    const file = path.join(album, name);
    fs.writeFileSync(file, wav());
    const { title, artists, album: on } = readFacts(file, folder);
    return [title, artists[0], on];
  };
  expect(read('02. Slow_Tide (Official Audio).wav')).toEqual([
    'Slow Tide',
    'Maren Vale',
    'Harbour Lights',
  ]);
  expect(read('03 - Oda Finch - Paper Lanterns.wav')).toEqual([
    'Paper Lanterns',
    'Oda Finch',
    'Harbour Lights',
  ]);
  expect(read('99 Luftballons.wav')[0]).toBe('99 Luftballons');
  expect(read('Slow Tide [Lyrics] (Remix).wav')[0]).toBe('Slow Tide (Remix)');
});

test('changes a front cover and keeps the other pictures', () => {
  const file = path.join(folder, 'two.wav');
  fs.writeFileSync(file, wav());
  const picture = (type: PictureType) =>
    Picture.fromFullData(
      ByteVector.fromByteArray(Buffer.from([255, 216, 255, type])),
      type,
      'image/jpeg',
      'x',
    );
  const tagged = TagFile.createFromPath(file);
  tagged.tag.pictures = [
    picture(PictureType.BackCover),
    picture(PictureType.FrontCover),
  ];
  tagged.save();
  tagged.dispose();
  const details = readDetails(file);
  const kinds = () => {
    const read = TagFile.createFromPath(file);
    const found = read.tag.pictures.map((one) => one.type).toSorted();
    read.dispose();
    return found;
  };

  writeDetails(file, details, Buffer.from([255, 216, 255]).toString('base64'));
  expect(kinds()).toEqual([PictureType.FrontCover, PictureType.BackCover]);
  writeDetails(file, details, '');
  expect(kinds()).toEqual([PictureType.BackCover]);
  // A back cover alone is not taken for the front one.
  writeDetails(file, details, Buffer.from([255, 216, 255]).toString('base64'));
  expect(kinds()).toEqual([PictureType.FrontCover, PictureType.BackCover]);
  expect(fs.readdirSync(folder)).toEqual(['two.wav']);
});

test('notices a file that arrives and one that goes', async () => {
  const library = createLibrary(memory(), () => undefined, '', 10);
  await library.addFolder(folder);
  library.watch();
  const file = path.join(folder, 'Late.wav');
  try {
    // macOS can miss a change while the watcher starts. Repeat the write
    // until the watcher reports it.
    await expect
      .poll(() => {
        const titles = library.view().songs.map((song) => song.title);
        if (!titles.length) fs.writeFileSync(file, wav());
        return titles;
      })
      .toEqual(['Late']);
    fs.rmSync(file);
    await expect.poll(() => library.view().songs.length).toBe(0);
  } finally {
    library.close();
  }
});

test('plays the downloaded file of a song when YouTube is away', async () => {
  const heard: string[] = [];
  const player = (name: string) => ({
    play: async (id: string) => void heard.push(`${name} ${id}`),
    skip: async () => undefined,
    prepare: async () => undefined,
    resume: () => undefined,
    pause: () => undefined,
    seek: () => undefined,
    volume: () => undefined,
    loop: () => undefined,
    speed: () => undefined,
  });
  let away = false;
  const players = combine(player('youtube'), player('local'), (id) =>
    away && id === 'abc' ? 'local:1' : null,
  );
  await players.player.play('abc');
  away = true;
  await players.player.play('abc');
  expect(heard).toEqual(['youtube abc', 'local local:1']);
  // The engine hears of the song that it asked for.
  expect(players.asked('local:1')).toBe('abc');
});

test('gives a Mac playlist a cover and a description, and clears up', async () => {
  const covers = path.join(folder, 'covers');
  const library = createLibrary(memory(), () => undefined, covers);
  const jpeg = Buffer.from([255, 216, 255]).toString('base64');
  const id = library.createPlaylist('Mine', [], 'Late ones', jpeg);
  const list = () => library.view().playlists[0];
  const first = list().art!;
  expect(list().description).toBe('Late ones');
  expect(library.cover(first.split('/').at(-1)!)).not.toBeNull();
  library.editPlaylist(id, 'Ours', '', null);
  expect(list().art).toBe(first);
  library.editPlaylist(id, 'Ours', '', '');
  expect(list().art).toBeUndefined();
  expect(fs.readdirSync(covers)).toEqual([]);
  expect(library.cover('../cadence.db')).toBeNull();
});

test('keeps a file that was added by itself, until it goes', async () => {
  const file = path.join(folder, 'Single.wav');
  fs.writeFileSync(file, wav());
  fs.writeFileSync(path.join(folder, 'Other.wav'), wav());
  const library = createLibrary(memory(), () => undefined);
  await library.addFiles([file, path.join(folder, 'notes.txt')]);
  const titles = () => library.view().songs.map((song) => song.title);
  expect(titles()).toEqual(['Single']);
  await library.scan();
  expect(titles()).toEqual(['Single']);
  await library.removeFile(library.view().songs[0].id);
  expect(titles()).toEqual([]);
  expect(fs.existsSync(file)).toBe(true);
  await library.addFiles([file]);
  fs.rmSync(file);
  await library.scan();
  expect(titles()).toEqual([]);
});
