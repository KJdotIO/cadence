/** Finds out what a link is about, to play it or to search for it here. */
import { readable } from '@/engine/lyrics';

import type { Link } from '@/engine/links';
import type { Song } from '@/engine/types';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const get = async (fetch: Fetch, url: string): Promise<Response> => {
  const reply = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    headers: { 'user-agent': 'Cadence' },
    credentials: 'omit',
  });
  if (!reply.ok) throw new Error(`${new URL(url).hostname}: ${reply.status}`);
  return reply;
};

/** The song of a YouTube link, as far as YouTube tells anyone. */
export const linkedSong = async (fetch: Fetch, id: string): Promise<Song> => {
  const about = new URLSearchParams({
    format: 'json',
    url: `https://www.youtube.com/watch?v=${id}`,
  });
  const reply = await get(fetch, `https://www.youtube.com/oembed?${about}`);
  const { title, author_name } = (await reply.json()) as Record<string, string>;
  return {
    id,
    title,
    artists: [author_name.replace(/ - Topic$/, '')],
    duration: 0,
    art: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
};

/** What to search for, in place of a link to another service. */
export const linkedWords = async (
  fetch: Fetch,
  link: Extract<Link, { kind: 'spotify' | 'apple' | 'soundcloud' }>,
): Promise<string | null> => {
  if (link.kind === 'soundcloud') {
    const about = new URLSearchParams({
      format: 'json',
      url: `https://soundcloud.com/${link.path}`,
    });
    const reply = await get(fetch, `https://soundcloud.com/oembed?${about}`);
    const { title } = (await reply.json()) as { title?: string };
    return title?.replace(/ by /, ' ') ?? null;
  }
  if (link.kind === 'apple') {
    const reply = await get(
      fetch,
      `https://itunes.apple.com/lookup?id=${link.id}&country=${link.storefront}`,
    );
    const { results } = (await reply.json()) as {
      results?: Record<string, string>[];
    };
    const [found] = results ?? [];
    const name = found?.trackName ?? found?.collectionName;
    return name ? `${name} ${found.artistName}` : null;
  }
  const reply = await get(
    fetch,
    `https://open.spotify.com/${link.type}/${link.id}`,
  );
  const page = await reply.text();
  const meta = (name: string) =>
    new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`).exec(
      page,
    )?.[1];
  const title = meta('og:title');
  const artist =
    meta('music:musician_description') ??
    meta('og:description')?.split(' · ')[0];
  return title ? readable(`${title} ${artist ?? ''}`).trim() : null;
};
