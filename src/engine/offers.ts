import type { Song } from './types';

/** An artist does not get more places than this while there are others. */
const MOST_OF_ONE = 2;

/** Without "(feat. …)", "[Official video]" and quotes. */
const bare = (title: string): string => {
  const words = title.toLowerCase().replace(/["“”]/g, '');
  return words.replace(/\s+[([].*$/, '').trim();
};

/** Whether a video that is called "Artist - Title" is this song. */
const isVideoOf = (video: Song, song: Song): boolean => {
  const by = `${video.title} ${video.artists.join(' ')}`.toLowerCase();
  return (
    bare(video.title).split(' - ').includes(bare(song.title)) &&
    by.includes(song.artists[0]?.toLowerCase() ?? '')
  );
};
const same = (one: Song, other: Song): boolean =>
  one.id === other.id || isVideoOf(one, other) || isVideoOf(other, one);

/** Chooses from what YouTube found, for somebody who has some songs already:
 *  nothing twice, and not one artist after another. */
export const pickOffers = (
  have: Song[],
  found: Song[],
  before: ReadonlySet<string>,
  most: number,
): Song[] => {
  const known = [...have];
  const fresh = found.filter((song) => {
    if (known.some((one) => same(song, one))) return false;
    known.push(song);
    return true;
  });
  const many = new Map<string, number>();
  const first: Song[] = [];
  const later: Song[] = [];
  for (const song of fresh) {
    const artist = song.artists[0] ?? '';
    const count = many.get(artist) ?? 0;
    many.set(artist, count + 1);
    const wanted = !before.has(song.id) && count < MOST_OF_ONE;
    (wanted ? first : later).push(song);
  }
  return [...first, ...later].slice(0, most);
};
