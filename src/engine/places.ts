import type { LibraryPart } from './types';

/**
 * Every page has an address, which is also its name in saved data and in the
 * history. Playlists, albums and artists use the names YouTube gave them.
 */

export type Only =
  | 'all'
  | 'songs'
  | 'videos'
  | 'artists'
  | 'albums'
  | 'playlists'
  | 'podcasts'
  | 'episodes';

export type Place =
  | { kind: 'library'; part: LibraryPart | null }
  | { kind: 'search'; only: Only; query: string }
  | { kind: 'grid'; id: string; params: string; title: string }
  | { kind: 'home' }
  | { kind: 'podcasts' }
  | { kind: 'explore' }
  | { kind: 'mood'; params: string; hue: number; title: string }
  | { kind: 'settings' }
  | { kind: 'downloads' }
  | { kind: 'mac'; list: string | null }
  | { kind: 'artist' | 'album' | 'playlist'; id: string };

export const podcastsPlace = 'podcasts';
export const homePlace = 'home';
export const explorePlace = 'explore';
export const settingsPlace = 'settings';
export const downloadsPlace = 'downloads';
/** The music on this computer, or one of its playlists. */
export const macPlace = (list?: string): string =>
  list ? `mac/${list}` : 'mac';
/** The playlist of every song with a heart, as YouTube calls it. */
export const likedPlace = 'LM';

/** All of the library, or one part of it. */
export const libraryPlace = (part?: LibraryPart): string =>
  part ? `library/${part}` : 'library';

export const searchPlace = (query = '', only: Only = 'all'): string =>
  `search/${only}/${query}`;

export const gridPlace = (id: string, params: string, title: string): string =>
  `grid/${id}/${encodeURIComponent(params)}/${title}`;

/** A mood or a genre. `hue` is the colour that it has on Explore. */
export const moodPlace = (params: string, hue: number, title: string): string =>
  `mood/${encodeURIComponent(params)}/${hue}/${title}`;

/** An address that was cut or damaged is still an address. */
const decode = (text = ''): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

export const readPlace = (place: string): Place => {
  if (place === podcastsPlace) return { kind: 'podcasts' };
  if (place === homePlace) return { kind: 'home' };
  if (place === explorePlace) return { kind: 'explore' };
  if (place === settingsPlace) return { kind: 'settings' };
  if (place === downloadsPlace) return { kind: 'downloads' };
  const [kind, first, second, ...rest] = place.split('/');
  if (kind === 'mac') return { kind: 'mac', list: first ?? null };
  if (kind === 'library') {
    return { kind, part: (first as LibraryPart | undefined) ?? null };
  }
  if (kind === 'search') {
    // The query can have a slash of its own: "AC/DC".
    const query = [second, ...rest].join('/');
    return { kind, only: first as Only, query };
  }
  if (kind === 'grid') {
    const params = decode(second);
    return { kind, id: first, params, title: rest.join('/') };
  }
  if (kind === 'mood') {
    const params = decode(first);
    return { kind, params, hue: Number(second) || 0, title: rest.join('/') };
  }
  if (place.startsWith('UC')) return { kind: 'artist', id: place };
  if (place.startsWith('MPRE')) return { kind: 'album', id: place };
  return { kind: 'playlist', id: place };
};
