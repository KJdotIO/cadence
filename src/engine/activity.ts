import { isLocal } from './local';

import type { Settings } from './settings';
import type { PlayerState } from './types';

const YOUTUBE = 'https://music.youtube.com';
const PROJECT = 'https://kjdotio.github.io/cadence/';

/** What Discord shows on a profile, in its own words. */
export type Activity = {
  /** Listening. */
  type: 2;
  /** What stands beside the name: the app, `state` or `details`. */
  status_display_type: 0 | 1 | 2;
  details: string;
  details_url?: string;
  state?: string;
  state_url?: string;
  timestamps?: { start: number; end: number };
  assets?: {
    large_image: string;
    large_text?: string;
    large_url?: string;
    small_image?: string;
    small_text?: string;
    small_url?: string;
  };
  buttons?: { label: string; url: string }[];
};

/** Discord takes from 2 to 128 characters. */
const fit = (words: string) => {
  const short = words.length > 128 ? `${words.slice(0, 127)}…` : words;
  return short.padEnd(2, '\u00A0');
};

/** `undefined` while the next song loads: what is there may stay until then. */
export const activityOf = (
  { status, song, position, at, duration, speed = 1 }: PlayerState,
  settings: Settings,
): Activity | null | undefined => {
  if (status === 'loading') return undefined;
  const playing = status === 'playing';
  const kept = status === 'paused' && settings.discordPaused;
  if (!song || !(playing || kept)) return null;

  const { discordAlbum, discordCover, discordGet, discordName } = settings;
  // A file has no page to link to, and Discord cannot reach its cover.
  const file = isLocal(song.id);
  const listen = `${YOUTUBE}/watch?v=${song.id}`;
  const artist = song.artistIds?.[0];
  const buttons = [
    ...(settings.discordListen && !file
      ? [{ label: 'Listen on YouTube Music', url: listen }]
      : []),
    ...(discordGet ? [{ label: 'Get Cadence', url: PROJECT }] : []),
  ];
  const start = Math.round(at - (position * 1000) / speed);
  // Without a picture, Discord puts in the one of the app.
  const picture =
    discordCover && !file && song.art?.replaceAll('{size}', '544');

  return {
    type: 2,
    status_display_type: { app: 0, artist: 1, song: 2 }[discordName] as 0,
    details: fit(song.title),
    ...(!file && { details_url: listen }),
    ...(song.artists.length > 0 && { state: fit(song.artists.join(', ')) }),
    ...(artist && { state_url: `${YOUTUBE}/channel/${artist}` }),
    ...(playing &&
      settings.discordTime &&
      duration > 0 && {
        timestamps: {
          start,
          end: start + Math.round((duration * 1000) / speed),
        },
      }),
    ...(picture && {
      assets: {
        large_image: picture,
        ...(discordAlbum &&
          song.album && {
            large_text: fit(song.album),
            ...(song.albumId && {
              large_url: `${YOUTUBE}/browse/${song.albumId}`,
            }),
          }),
        ...(discordGet && {
          small_image: 'cadence',
          small_text: 'Cadence',
          small_url: PROJECT,
        }),
      },
    }),
    ...(buttons.length > 0 && { buttons }),
  };
};
