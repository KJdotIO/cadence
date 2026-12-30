import { net } from 'electron';

import { masked, parseTtml, restoreWords } from '@/engine/lyrics';

import { lrclib } from './lrclib';

import type { TimedLyrics } from '@/engine/types';

/**
 * Timed lyrics from Better Lyrics (https://betterlyrics.org), a community
 * project. Its lines have an end as well as a start, which shows the breaks.
 */
const betterLyrics: TimedLyrics = {
  find: async (song) => {
    const query = new URLSearchParams({
      s: song.title,
      a: song.artists[0] ?? '',
      d: String(Math.round(song.duration)),
      ...(song.album && { al: song.album }),
    });
    const reply = await net.fetch(
      `https://api.betterlyrics.org/getLyrics?${query}`,
      {
        // There is another source to ask, so this one may not be slow.
        signal: AbortSignal.timeout(4000),
        headers: { 'user-agent': 'Cadence' },
        credentials: 'omit',
      },
    );
    // Without a key it only gives what it already has.
    if (!reply.ok) return null;
    const { ttml } = (await reply.json()) as { ttml?: string };
    const lines = parseTtml(ttml ?? '');
    const last = lines.at(-1);
    // Lines past the end belong to another version of the song.
    if (!last || last.time === 0 || last.time > song.duration + 2) return null;
    return { synced: true, lines, source: 'Better Lyrics' };
  },
};

/** Better Lyrics where it may be asked and has the song, otherwise LRCLIB. */
export const timedLyrics: TimedLyrics = {
  find: async (song, from) => {
    const best =
      from === 'all'
        ? await betterLyrics.find(song, from).catch(() => null)
        : null;
    if (!best) return lrclib.find(song, from);
    if (!best.lines.some(masked)) return best;
    const reference = await lrclib.find(song, from).catch(() => null);
    if (!reference?.synced) return best;
    const lines = best.lines.map((line) => restoreWords(line, reference.lines));
    return lines.some((line, i) => line !== best.lines[i])
      ? { ...best, lines, source: 'Better Lyrics and LRCLIB' }
      : best;
  },
};
