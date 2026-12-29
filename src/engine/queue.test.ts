import { expect, test } from '@playwright/test';

import * as Q from './queue';

import type { QueueState, Song } from './types';

const song = (id: string): Song => ({
  id,
  title: id.toUpperCase(),
  artists: ['Somebody'],
  duration: 100,
});
const songs = (ids: string) => [...ids].map(song);
const ids = (queue: QueueState) =>
  queue.entries.map((entry) => entry.song.id).join('');
const play = (list: string, start = 0, shuffle = false) =>
  Q.playList(Q.emptyQueue, songs(list), start, null, shuffle, () => 0);

/** Chance that is the same every time. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

test('playing a list starts at the song that was chosen', () => {
  const queue = play('abcd', 2);
  expect(ids(queue)).toBe('abcd');
  expect(Q.current(queue)?.song.id).toBe('c');
  expect(Q.upNext(queue)?.song.id).toBe('d');
});

test('nothing follows the last song unless the queue repeats', () => {
  const queue = play('ab', 1);
  expect(Q.upNext(queue)).toBeUndefined();
  expect(Q.upNext(Q.setRepeat(queue, 'all'))?.song.id).toBe('a');
  expect(Q.upNext(Q.setRepeat(queue, 'one'))?.song.id).toBe('b');
});

test('shuffling mixes what follows the current song, and loses none', () => {
  const queue = Q.setShuffle(play('abcdef', 1), true, seeded(3));
  expect(Q.current(queue)?.song.id).toBe('b');
  expect(ids(queue)).not.toContain('cdef');
  expect([...ids(queue)].toSorted().join('')).toBe('abcdef');
});

test('turning shuffle off goes back to the list order at the same song', () => {
  let queue = Q.setShuffle(play('abcdef', 1), true, seeded(3));
  expect(ids(queue)).not.toBe('abcdef');
  queue = Q.jump(queue, queue.entries[3].uid);
  const playing = Q.current(queue)?.uid;
  queue = Q.setShuffle(queue, false);
  expect(ids(queue)).toBe('abcdef');
  expect(Q.current(queue)?.uid).toBe(playing);
});

test('adding to the end goes after everything', () => {
  expect(ids(Q.add(play('abc'), songs('xy'), true))).toBe('abcxy');
});

test('adding to an empty queue makes the song current', () => {
  expect(Q.current(Q.add(Q.emptyQueue, songs('x')))?.song.id).toBe('x');
});

test('takes out one of two copies of a song', () => {
  const queue = play('aba');
  const after = Q.remove(queue, queue.entries[2].uid);
  expect(ids(after)).toBe('ab');
  expect(Q.current(after)?.uid).toBe(queue.entries[0].uid);
});

test('removing an earlier song keeps the current one', () => {
  const queue = play('abcd', 2);
  const after = Q.remove(queue, queue.entries[0].uid);
  expect(ids(after)).toBe('bcd');
  expect(Q.current(after)?.song.id).toBe('c');
});

test('the current song cannot be removed or moved', () => {
  const queue = play('abc', 1);
  const { uid } = queue.entries[1];
  for (const after of [Q.remove(queue, uid), Q.move(queue, uid, 1)]) {
    expect(ids(after)).toBe('abc');
    expect(Q.current(after)?.uid).toBe(uid);
  }
});

test('moving a song counts places among the waiting songs', () => {
  const queue = play('abcde', 1);
  const last = queue.entries[4].uid;
  expect(ids(Q.move(queue, last, 0))).toBe('abecd');
  expect(ids(Q.move(queue, queue.entries[2].uid, 9))).toBe('abdec');
  expect(ids(Q.move(queue, last, -5))).toBe('abecd');
});

test('songs added by hand play next, also when the rest of a list arrives', () => {
  let queue = Q.add(play('abc', 0, true), songs('x'));
  expect(Q.upNext(queue)?.song.id).toBe('x');
  queue = Q.extend(queue, songs('de'), () => 0);
  expect(ids(queue).slice(0, 2)).toBe('ax');
  expect([...ids(queue)].toSorted().join('')).toBe('abcdex');
  expect(ids(Q.setShuffle(queue, false))).toBe('axbcde');
});

test('clearing keeps what has played', () => {
  expect(ids(Q.clearWaiting(play('abcd', 1)))).toBe('ab');
});

test('shuffle keeps songs heard lately out of the first places', () => {
  const list = Array.from({ length: 200 }, (_, i) => song(`s${i}`));
  const heard = (id: string) => (Number(id.slice(1)) < 20 ? 1 : 0);
  let near = 0;
  for (let seed = 1; seed <= 50; seed++) {
    const queue = Q.playList(
      Q.emptyQueue,
      list,
      null,
      null,
      true,
      seeded(seed * 7919),
      heard,
    );
    expect(new Set(queue.entries.map((entry) => entry.song.id)).size).toBe(200);
    near += queue.entries.slice(0, 20).filter((e) => heard(e.song.id)).length;
  }
  // Chance alone would put two of the twenty there.
  expect(near / 50).toBeLessThan(0.5);
});

test('shuffling again keeps what was added by hand next', () => {
  const queue = Q.add(play('abcdef', 2), songs('x'));
  const mixed = Q.setShuffle(queue, true, seeded(3));
  expect(ids(mixed).startsWith('cx')).toBe(true);
  expect([...ids(mixed)].toSorted().join('')).toBe('abcdefx');
});

test('a cleared queue stays empty when shuffle is turned off', () => {
  // Shuffled to d, a, b, c, with a playing.
  let queue = Q.playList(
    Q.emptyQueue,
    songs('abcd'),
    3,
    null,
    true,
    () => 0.99,
  );
  queue = Q.clearWaiting({ ...queue, index: 1 });
  queue = Q.setShuffle(queue, false);
  expect(queue.entries).toHaveLength(queue.index + 1);
});
