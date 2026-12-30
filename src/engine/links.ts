/** Reads the links that people send each other. Only what is known about a
 *  link is kept, and addresses are built anew from it. */

export type Link =
  /** `at` is the second that the link starts from. */
  | { kind: 'song'; id: string; at: number }
  /** A playlist, an album or an artist on YouTube Music. */
  | { kind: 'place'; id: string }
  | { kind: 'spotify'; type: 'track' | 'album'; id: string }
  | { kind: 'apple'; id: string; storefront: string }
  | { kind: 'soundcloud'; path: string };

const VIDEO = /^[A-Za-z0-9_-]{11}$/;
const PLACE = /^[A-Za-z0-9_-]{2,100}$/;

/** "90", "90s" or "1m30s". */
const seconds = (text: string | null): number => {
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(text ?? '');
  if (!parts) return 0;
  const [, hours = 0, minutes = 0, rest = 0] = parts;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(rest);
};

const song = (id: string | null | undefined, url: URL): Link | null =>
  id && VIDEO.test(id)
    ? { kind: 'song', id, at: seconds(url.searchParams.get('t')) }
    : null;

const place = (id: string | null | undefined): Link | null =>
  id && PLACE.test(id) ? { kind: 'place', id } : null;

export const readLink = (text: string): Link | null => {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^(www|m)\./, '');
  const path = url.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') return song(path[0], url);
  if (host === 'youtube.com' || host === 'music.youtube.com') {
    const [first, second] = path;
    if (first === 'watch') return song(url.searchParams.get('v'), url);
    if (first === 'shorts' || first === 'live') return song(second, url);
    if (first === 'playlist') return place(url.searchParams.get('list'));
    if (first === 'browse' || first === 'channel') return place(second);
    return null;
  }
  if (host === 'open.spotify.com') {
    // Some links name a country first: /intl-de/track/…
    const [type, id] = path[0]?.startsWith('intl-') ? path.slice(1) : path;
    return (type === 'track' || type === 'album') && /^\w{22}$/.test(id ?? '')
      ? { kind: 'spotify', type, id }
      : null;
  }
  if (host === 'music.apple.com') {
    const [storefront, type] = path;
    const id = url.searchParams.get('i') ?? path.at(-1);
    return /^[a-z]{2}$/.test(storefront ?? '') &&
      (type === 'album' || type === 'song') &&
      /^\d+$/.test(id ?? '')
      ? { kind: 'apple', id: id!, storefront }
      : null;
  }
  if (host === 'soundcloud.com') {
    return path.length >= 2 && path.every((part) => /^[\w-]+$/.test(part))
      ? { kind: 'soundcloud', path: path.join('/') }
      : null;
  }
  return null;
};
