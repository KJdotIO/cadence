import type { Entry, QueueState, Repeat, Song, Source } from './types';

/**
 * The queue, as plain functions. Each takes a queue and returns a new one, so
 * undo is keeping the old value.
 */

export const emptyQueue: QueueState = {
  entries: [],
  index: -1,
  unshuffled: null,
  repeat: 'off',
  source: null,
  nextUid: 1,
};

/** How lately a song was heard: 0 for not at all, 1 for the last one. */
export type Heard = (songId: string) => number;
const never: Heard = () => 0;

const TRIES = 40;

const mixed = <T>(list: T[], random: () => number): T[] => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/**
 * Pure chance often puts songs from an hour ago first again. So this makes
 * several random orders and takes the one where they come latest.
 */
const shuffled = (
  list: Entry[],
  random: () => number,
  heard: Heard,
): Entry[] => {
  // The first places matter most: few people reach the end of a long list.
  const stale = (order: Entry[]) =>
    order.reduce((sum, { song }, i) => sum + heard(song.id) / (i + 10), 0);
  let best = mixed(list, random);
  let least = stale(best);
  for (let i = 1; i < TRIES && least > 0; i++) {
    const order = mixed(list, random);
    const score = stale(order);
    if (score < least) [best, least] = [order, score];
  }
  return best;
};

const number = (queue: QueueState, songs: Song[], added?: true): Entry[] =>
  songs.map((song, i) => ({
    uid: queue.nextUid + i,
    song,
    ...(added && { added }),
  }));

export const current = (queue: QueueState): Entry | undefined =>
  queue.entries[queue.index];

/** What plays when the current song ends, or nothing at the end. */
export const upNext = (queue: QueueState): Entry | undefined => {
  if (queue.repeat === 'one') return current(queue);
  const next = queue.entries[queue.index + 1];
  return next ?? (queue.repeat === 'all' ? queue.entries[0] : undefined);
};

/** Replaces the queue with a list, starting at one of its songs or at any. */
export const playList = (
  queue: QueueState,
  songs: Song[],
  start: number | null,
  source: Source | null,
  shuffle: boolean,
  random = Math.random,
  heard = never,
): QueueState => {
  if (songs.length === 0) return queue;
  const entries = number(queue, songs);
  const base = {
    ...queue,
    source,
    nextUid: queue.nextUid + songs.length,
  };
  if (!shuffle)
    return { ...base, entries, index: start ?? 0, unshuffled: null };

  const first = start === null ? [] : [entries[start]];
  const rest = entries.filter((entry) => entry !== first[0]);
  return {
    ...base,
    entries: [...first, ...shuffled(rest, random, heard)],
    index: 0,
    unshuffled: entries,
  };
};

/** Adds the rest of a long list after it has loaded. */
export const extend = (
  queue: QueueState,
  songs: Song[],
  random = Math.random,
  heard = never,
): QueueState => {
  const entries = number(queue, songs);
  const nextUid = queue.nextUid + songs.length;
  if (!queue.unshuffled) {
    return { ...queue, nextUid, entries: [...queue.entries, ...entries] };
  }
  const played = queue.entries.slice(0, queue.index + 1);
  const waiting = queue.entries.slice(queue.index + 1);
  const byHand = waiting.filter((entry) => entry.added);
  const listed = waiting.filter((entry) => !entry.added);
  return {
    ...queue,
    nextUid,
    entries: [
      ...played,
      ...byHand,
      ...shuffled([...listed, ...entries], random, heard),
    ],
    unshuffled: [...queue.unshuffled, ...entries],
  };
};

/** Puts what has been learned about a song in its place. */
export const renew = (
  queue: QueueState,
  uid: number,
  song: Song,
): QueueState => {
  const change = (entries: Entry[]) =>
    entries.map((entry) => (entry.uid === uid ? { ...entry, song } : entry));
  return {
    ...queue,
    entries: change(queue.entries),
    unshuffled: queue.unshuffled && change(queue.unshuffled),
  };
};

/** `last` puts songs after everything; otherwise they play next. */
export const add = (
  queue: QueueState,
  songs: Song[],
  last = false,
): QueueState => {
  const entries = number(queue, songs, true);
  const insert = (list: Entry[], after: number) =>
    last ? [...list, ...entries] : list.toSpliced(after + 1, 0, ...entries);
  const playing = current(queue);
  return {
    ...queue,
    nextUid: queue.nextUid + songs.length,
    entries: insert(queue.entries, queue.index),
    index: queue.index < 0 ? 0 : queue.index,
    unshuffled:
      queue.unshuffled &&
      insert(
        queue.unshuffled,
        queue.unshuffled.findIndex((entry) => entry.uid === playing?.uid),
      ),
  };
};

export const jump = (queue: QueueState, uid: number): QueueState => {
  const index = queue.entries.findIndex((entry) => entry.uid === uid);
  return index < 0 ? queue : { ...queue, index };
};

/** Takes a waiting song out. The current song stays. */
export const remove = (queue: QueueState, uid: number): QueueState => {
  const at = queue.entries.findIndex((entry) => entry.uid === uid);
  if (at < 0 || at === queue.index) return queue;
  return {
    ...queue,
    entries: queue.entries.toSpliced(at, 1),
    index: at < queue.index ? queue.index - 1 : queue.index,
    unshuffled:
      queue.unshuffled && queue.unshuffled.filter((entry) => entry.uid !== uid),
  };
};

/** Moves a waiting song to a place among the waiting songs. */
export const move = (
  queue: QueueState,
  uid: number,
  place: number,
): QueueState => {
  const from = queue.entries.findIndex((entry) => entry.uid === uid);
  if (from <= queue.index) return queue;
  const entry = queue.entries[from];
  const entries = queue.entries.toSpliced(from, 1);
  const to = Math.min(
    Math.max(queue.index + 1 + place, queue.index + 1),
    entries.length,
  );
  return { ...queue, entries: entries.toSpliced(to, 0, entry) };
};

/** Empties everything after the current song. */
export const clearWaiting = (queue: QueueState): QueueState => {
  const entries = queue.entries.slice(0, queue.index + 1);
  // In the order they were played, or a song that came later in the list would
  // wait again once shuffle is turned off.
  return { ...queue, entries, unshuffled: queue.unshuffled && entries };
};

/**
 * Mixes the whole list behind the current song, or puts it back in order. What
 * somebody added by hand still plays next.
 */
export const setShuffle = (
  queue: QueueState,
  on: boolean,
  random = Math.random,
  heard = never,
): QueueState => {
  if (on === (queue.unshuffled !== null)) return queue;
  const playing = current(queue);
  if (!on) {
    const entries = queue.unshuffled!;
    const index = entries.findIndex((entry) => entry.uid === playing?.uid);
    return { ...queue, entries, index, unshuffled: null };
  }
  const byHand = queue.entries.filter(
    (entry, i) => i > queue.index && entry.added,
  );
  const rest = queue.entries.filter(
    (entry) => entry !== playing && !byHand.includes(entry),
  );
  return {
    ...queue,
    entries: [
      ...(playing ? [playing] : []),
      ...byHand,
      ...shuffled(rest, random, heard),
    ],
    index: playing ? 0 : -1,
    unshuffled: queue.entries,
  };
};

export const setRepeat = (queue: QueueState, repeat: Repeat): QueueState => ({
  ...queue,
  repeat,
});
