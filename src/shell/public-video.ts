import { net } from 'electron';

import { parseCaptions } from '@/engine/lyrics';
import { parseChapters } from '@/youtube/parse';

import type { Chapter, LyricLine } from '@/engine/types';

/**
 * What YouTube tells anybody about a video: its captions and its chapters.
 * These are asked without signing in.
 */
const ANDROID = {
  name: 'ANDROID',
  version: '20.10.38',
  agent: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
};
const WEB = { name: 'WEB', version: '2.20261220.01.00', agent: 'Mozilla/5.0' };

const get = async (url: string, init: RequestInit = {}) => {
  const reply = await net.fetch(url, {
    ...init,
    signal: AbortSignal.timeout(15_000),
    credentials: 'omit',
  });
  if (!reply.ok) throw new Error(`YouTube answered ${reply.status}`);
  return reply;
};

const ask = async (path: string, id: string, client: typeof ANDROID) => {
  const reply = await get(`https://www.youtube.com/youtubei/v1/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': client.agent },
    body: JSON.stringify({
      videoId: id,
      context: {
        client: {
          clientName: client.name,
          clientVersion: client.version,
          hl: 'en',
        },
      },
    }),
  });
  return reply.json() as Promise<unknown>;
};

type Track = { baseUrl: string; languageCode: string; kind?: string };

/** English that a person wrote, then English that a machine heard. */
const best = (tracks: Track[]) => {
  const english = tracks.filter((one) => one.languageCode.startsWith('en'));
  return (
    english.find((one) => one.kind !== 'asr') ??
    english[0] ??
    tracks.find((one) => one.kind !== 'asr') ??
    tracks[0]
  );
};

export const transcript = async (id: string): Promise<LyricLine[]> => {
  const player = (await ask('player', id, ANDROID)) as {
    captions?: {
      playerCaptionsTracklistRenderer?: { captionTracks?: Track[] };
    };
  };
  const track = best(
    player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [],
  );
  if (!track) return [];
  const address = new URL(track.baseUrl);
  if (address.hostname !== 'www.youtube.com') return [];
  const reply = await get(address.href, {
    headers: { 'user-agent': ANDROID.agent },
  });
  return parseCaptions(await reply.text());
};

export const chapters = async (id: string): Promise<Chapter[]> =>
  parseChapters(await ask('next', id, WEB).catch(() => null));
