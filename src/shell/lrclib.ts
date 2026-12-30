import { jaroWinkler } from '@skyra/jaro-winkler';
import { net } from 'electron';

import { parseLrc } from '@/engine/lyrics';

import type { LyricLine, Song, TimedLyrics } from '@/engine/types';

type Found = {
  artistName: string;
  trackName: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
};

const isFound = (one: Partial<Found> | null): one is Found =>
  typeof one?.artistName === 'string' && typeof one.trackName === 'string';

/** Without what stands in brackets, unless that is the whole name. */
const plain = (name: string) => {
  const tidy = (text: string) =>
    text.toLowerCase().replaceAll(/\s+/g, ' ').trim();
  return tidy(name.replaceAll(/\(.*?\)|\[.*?\]/g, '')) || tidy(name);
};

/** Close enough to be the same name written differently. */
const alike = (a: string, b: string) => jaroWinkler(plain(a), plain(b)) > 0.88;

/** Its copies of a song, the closest in length first. */
const search = async (song: Song) => {
  const query = new URLSearchParams({
    track_name: plain(song.title),
    artist_name: song.artists[0] ?? '',
  });
  const reply = await net.fetch(`https://lrclib.net/api/search?${query}`, {
    signal: AbortSignal.timeout(10_000),
    headers: { 'user-agent': 'Cadence' },
    credentials: 'omit',
  });
  if (!reply.ok) throw new Error(`LRCLIB answered ${reply.status}`);
  const all: unknown = await reply.json();
  if (!Array.isArray(all)) throw new Error('LRCLIB answered something else');

  // A slowed, sped-up or live version has the same words at other times, so
  // timed lyrics must match in length.
  return all
    .filter(isFound)
    .filter(
      (found) =>
        !found.instrumental &&
        alike(found.trackName, song.title) &&
        found.artistName
          .split(/[,&]| feat\.? /i)
          .some((name) => song.artists.some((artist) => alike(name, artist))),
    )
    .map((found) => ({
      found,
      apart: Math.abs(found.duration - song.duration),
    }))
    .toSorted((a, b) => a.apart - b.apart);
};

/** The lines of every timed copy that is as long as the song. Copies hide and
 *  time words differently, so one is not enough to fill in a masked word. */
export const everyLine = async (song: Song): Promise<LyricLine[]> =>
  (await search(song)).flatMap(({ found, apart }) =>
    apart <= 3 ? parseLrc(found.syncedLyrics ?? '') : [],
  );

/** Timed lyrics from LRCLIB, a free and open library. */
export const lrclib: TimedLyrics = {
  find: async (song) => {
    const matches = await search(song);
    const timed = matches.find(
      ({ found, apart }) => found.syncedLyrics && apart <= 3,
    );
    const lines = parseLrc(timed?.found.syncedLyrics ?? '');
    if (lines.length > 0) return { synced: true, lines, source: 'LRCLIB' };
    const words = matches.find(({ found }) => found.plainLyrics)?.found;
    return words
      ? {
          synced: false,
          source: 'LRCLIB',
          lines: words
            .plainLyrics!.split('\n')
            .map((text) => ({ time: 0, text: text.trim() })),
        }
      : null;
  },
};
